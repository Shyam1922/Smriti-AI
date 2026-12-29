import { cleanText } from './cleanText'

/** One piece of a line, as pdf.js gives it. */
export type PdfItem = { str: string; hasEOL: boolean; transform: number[]; width: number; height: number }
/** The start or end of a group. The start may say what the group stands for (see pdf-worker.ts). */
export type PdfMark = { type: string; actualText?: string | null }
export type PdfContent = PdfItem | PdfMark

/** A printed line. `y` grows from the bottom of the page to its top. */
export type Line = { text: string; left: number; right: number; y: number; height: number }

const SENTENCE_END = /[.!?:।॥]["'”’)\]]*$/
const LIST_ITEM = /^(?:[-*•‣▪]|\p{Nd}{1,3}[.)])\s/u
/** Such as 12, - 12 -, xiv, Page 12 or 12 of 300. */
const PAGE_NUMBER = /^[^\p{L}\p{N}]*(?:page\s*)?(?:\p{Nd}+|[ivxlc]+)(?:\s*(?:of|\/)\s*\p{Nd}+)?[^\p{L}\p{N}]*$/iu
/** The same without any sign that it is a page number. It could also be a year in a table. */
const ONLY_NUMBER = /^\p{Nd}+$/u
/** How many lines at the top and bottom of a page may be its header and footer. */
const EDGE = 2
const REPEATS = 3

/** Puts in the letters that a group stands for. The shapes alone lose many joined Hindi letters. */
export function useActualText(content: PdfContent[]): PdfItem[] {
  const items: PdfItem[] = []
  const groups: { text: string | null; used: boolean }[] = []
  for (const next of content) {
    const group = groups.find(({ text }) => text !== null)
    if ('str' in next) {
      const isSpaceBefore = !next.str.trim() && !group?.used
      if (!group || isSpaceBefore) items.push(next)
      else {
        items.push({ ...next, str: group.used ? '' : (group.text ?? '') })
        group.used = true
      }
    } else if (next.type === 'endMarkedContent') {
      const ended = groups.pop()
      const last = items.at(-1)
      // The group had no shape that could be read.
      if (ended && ended === group && ended.text && !ended.used && last) {
        items.push({ ...last, str: ended.text, hasEOL: false, width: 0 })
      }
    } else groups.push({ text: next.actualText ?? null, used: false })
  }
  return items
}

function readLines(items: PdfItem[]): Line[] {
  const lines: Line[] = []
  let line: Line | null = null
  for (const { str, hasEOL, transform, width, height } of items) {
    if (str.trim()) {
      const [, , , , left = 0, y = 0] = transform
      line ??= { text: '', left, right: left, y, height: 0 }
      line.right = Math.max(line.right, left + width)
      line.height = Math.max(line.height, height)
    }
    if (line) line.text += str
    if (hasEOL && line) {
      lines.push(line)
      line = null
    }
  }
  if (line) lines.push(line)
  return lines.map((read) => ({ ...read, text: read.text.replace(/\s+/g, ' ').trim() }))
}

/** The printed lines of one page, which take far less memory than what pdf.js gives. */
export const readPageLines = (content: PdfContent[]) => readLines(useActualText(content))

/** The height of most letters in the book. */
function findUsualHeight(lines: Line[]) {
  const counts = new Map<number, number>()
  for (const { height, text } of lines) {
    const size = Math.round(height * 2) / 2
    counts.set(size, (counts.get(size) ?? 0) + text.length)
  }
  return [...counts].reduce((most, next) => (next[1] > most[1] ? next : most), [0, 0])[0]
}

/** The gap between two lines of the same paragraph. */
function findUsualGap(gaps: number[]) {
  const down = gaps.filter((gap) => gap > 0).toSorted((a, b) => a - b)
  return down[Math.floor(down.length / 4)] ?? 0
}
const isWide = (gap: number, usualGap: number, height: number) => gap > Math.max(usualGap * 1.4, height * 1.6)

/** Also reads digits such as ४२. In Unicode, 0 to 9 end in hex 0 to 9, but in Hindi and most
 *  other Indian scripts in 6 to f. */
const valueOf = (digits: string) =>
  Array.from(digits, (digit) => digit.codePointAt(0) ?? 0).reduce(
    (value, code) => value * 10 + (code & 0xf) - (code < 0x900 ? 0 : 6),
    0,
  )

/** What stays the same when this line is printed again on the next page. A page number
 *  counts the pages, so its distance to the page's own place in the file never changes. */
function findSigns(line: Line, index: number) {
  const text = line.text.toLowerCase()
  const name = text.replace(/\p{Nd}+/gu, '#')
  const numbers = text.match(/\p{Nd}+/gu) ?? []
  return { same: text, counting: numbers.map((digits, place) => `${name} ${place} ${valueOf(digits) - index}`) }
}

/** Removes page numbers, and the book or chapter title that is printed again on every page. */
export function removeHeaders(pages: Line[][]): Line[][] {
  const usualHeight = findUsualHeight(pages.flat())
  const edges = pages.map((lines, index) => {
    const down = lines.toSorted((a, b) => b.y - a.y)
    const usualGap = lines.length > 3 ? findUsualGap(down.slice(1).map((line, above) => (down[above]?.y ?? 0) - line.y)) : 0
    return [down, down.toReversed()].map((inwards) =>
      inwards.slice(0, EDGE).map((line, place) => {
        // A wide gap follows it, or follows the next line of the same header.
        const isApart =
          inwards.length === 1 ||
          inwards.slice(place, EDGE).some((from, step) => {
            const next = inwards[place + step + 1]
            return next && isWide(Math.abs(from.y - next.y), usualGap, Math.min(from.height, next.height))
          })
        return { line, isApart, ...findSigns(line, index) }
      }),
    )
  })
  const counts = new Map<string, number>()
  for (const edge of edges) {
    const signs = new Set(edge.flat().flatMap(({ same, counting }) => [same, ...counting]))
    for (const sign of signs) counts.set(sign, (counts.get(sign) ?? 0) + 1)
  }
  const isHeader = ({ line, isApart, same, counting }: (typeof edges)[number][number][number]) => {
    // Chapter 1, Chapter 2 and so on count too, but real headings are bigger than the text.
    if (line.height > usualHeight * 1.15) return false
    const pagesCounted = Math.max(0, ...counting.map((sign) => counts.get(sign) ?? 0))
    if (ONLY_NUMBER.test(line.text)) return isApart || pagesCounted > 1
    if (PAGE_NUMBER.test(line.text)) return true
    if (SENTENCE_END.test(line.text)) return false
    return (counts.get(same) ?? 0) >= REPEATS || (isApart && pagesCounted >= REPEATS)
  }

  return pages.map((lines, index) => {
    const removed = new Set<Line>()
    // From the edge inwards, and only up to the first line that belongs to the text.
    for (const edge of edges[index] ?? []) {
      const end = edge.findIndex((place) => !isHeader(place))
      for (const { line } of end < 0 ? edge : edge.slice(0, end)) removed.add(line)
    }
    return lines.filter((line) => !removed.has(line))
  })
}

/** Puts a word that was divided at the end of a line back together. `known` has the words
 *  that this book writes with a hyphen, such as well-kept. */
function join(before: string, after: string, known?: Set<string>) {
  if (before.endsWith('\u00ad')) return before.slice(0, -1) + after
  if (!/[\p{L}\p{N}][-\u2010]$/u.test(before)) return `${before} ${after}`
  const word = `${/\p{L}+.$/u.exec(before)?.[0]}${/^\p{L}+/u.exec(after)?.[0]}`.toLowerCase()
  const isDivided = /\p{Ll}.$/u.test(before) && /^\p{Ll}/u.test(after) && !known?.has(word)
  return (isDivided ? before.slice(0, -1) : before) + after
}

/** A capital and a real word, so that no formula is cut into pieces. */
const STARTS_NEW = /^(?:\p{Nd}{1,3}\s+)?["'“”‘’(]?(?:\p{Lu}\p{L}|[AI]\s)/u
const NUMBERED = /^\p{Nd}{1,3}\s/u
/** The end of a line whose sentence surely goes on, so a name may follow. */
const GOES_ON = /[,\-\u2010]$|(?:^|\s)(?:an?|and|as|at|by|for|from|in|into|is|of|on|or|the|to|was|with)$/i

/** The lines that start a new point in a list whose bullets are drawn, as on most slides, so the
 *  text has no sign of them. The gap before a new point is wider than the gap inside one. In a
 *  paragraph, all gaps are the same. */
function findPoints(lines: Line[], right: number) {
  const points = new Set<Line>()
  let start = 0
  for (const [index, line] of lines.entries()) {
    const next = lines[index + 1]
    if (next && Math.abs(next.left - line.left) <= line.height * 0.3) continue
    const block = lines.slice(start, index + 1)
    const gaps: { before: number[]; inside: number[] } = { before: [], inside: [] }
    for (const [place, { text, y }] of block.slice(1).entries())
      gaps[STARTS_NEW.test(text) ? 'before' : 'inside'].push((block[place]?.y ?? y) - y)
    const isList = gaps.before.length > 1 && Math.min(...gaps.before) > Math.max(0, ...gaps.inside) * 1.1
    for (const [place, point] of block.entries()) {
      const before = lines[start + place - 1]
      if (!before || before.y <= point.y || !STARTS_NEW.test(point.text) || GOES_ON.test(before.text)) continue
      const isFirst = place === 0 && (point.left > before.left || NUMBERED.test(point.text))
      const isUnderHeading = before.height > point.height * 1.05
      // A paragraph goes to the next line only when the next word doesn't fit.
      const letters = (point.text.split(' ', 1)[0]?.length ?? 0) + 1
      const width = ((point.right - point.left) / point.text.length) * letters
      if ((isFirst || isList || isUnderHeading) && before.right + width < right) points.add(point)
    }
    start = index + 1
  }
  return points
}

/** Printed lines are shorter or longer than a phone is wide, so they become paragraphs again. */
export function joinLines(lines: Line[], known?: Set<string>) {
  const gaps = lines.slice(1).map((line, index) => (lines[index]?.y ?? 0) - line.y)
  const usualGap = findUsualGap(gaps)
  const left = Math.min(...lines.map((line) => line.left))
  const right = Math.max(...lines.map((line) => line.right))
  const points = findPoints(lines, right)

  let text = lines[0]?.text ?? ''
  for (const [index, line] of lines.slice(1).entries()) {
    const before = lines[index]
    if (!before) break
    const size = Math.max(line.height, before.height)
    const isNewSize = Math.abs(line.height - before.height) > size * 0.2
    const isNewBlock = isWide(gaps[index] ?? 0, usualGap, size) || isNewSize
    const endsEarly = before.right < right - (right - left) * 0.12 || line.left > before.left + size * 0.8
    if (isNewBlock || points.has(line) || (SENTENCE_END.test(before.text) && endsEarly)) text += `\n\n${line.text}`
    else if (LIST_ITEM.test(line.text)) text += `\n${line.text}`
    else text = join(text, line.text, known)
  }
  return text
}

/** The text of each PDF page, ready to read. It needs all pages, to find what repeats. */
export function readPages(pages: Line[][]) {
  const read = removeHeaders(pages)
  const hyphenated = read.flat().flatMap(({ text }) => text.toLowerCase().match(/\p{L}+[-\u2010]\p{L}+/gu) ?? [])
  const known = new Set(hyphenated)
  return read.map((lines) =>
    cleanText(joinLines(lines, known))
      // Some fonts print "fi" as one letter.
      .replace(/[\ufb00-\ufb06]/g, (letters) => letters.normalize('NFKC'))
      .replace(/\u00ad/g, '')
      // Many Hindi files end a sentence with this line instead of a danda.
      .replace(/(\p{Script=Devanagari}\s*)\|(?=\s|$)/gu, '$1।'),
  )
}

/** Fewer letters than this on a page usually means that it is a photo. */
const FEWEST_LETTERS = 20

const count = (page: string, kind: RegExp) => page.match(kind)?.length ?? 0

/** Why these pages can't be used as text, or null when they can. */
export function findProblem(pages: string[]) {
  // Most vowels in Hindi are marks, not letters.
  const letters = pages.map((page) => count(page, /[\p{L}\p{M}]/gu))
  const all = letters.reduce((sum, number) => sum + number, 0)
  // Signs without a meaning of their own, which some fonts use for every letter.
  const strange = pages.reduce((sum, page) => sum + count(page, /[\ufffd\p{Co}]/gu), 0)
  if (strange > all / 10) return 'unreadable'
  // Blank pages are fine. A scanned book may have one page of text, such as its cover.
  const readable = letters.filter((number) => number >= FEWEST_LETTERS).length
  return all < pages.length * FEWEST_LETTERS && readable < Math.max(1, pages.length / 4) ? 'no_text' : null
}

/** Hindi has no small letters to show that a sentence goes on, so a short last line may be a heading. */
const HEADING = 60

/** A sentence that goes on over the page stays one sentence. */
export function joinPages(pages: string[]) {
  const [first = '', ...rest] = pages.filter(Boolean)
  let text = first
  let before = first
  for (const page of rest) {
    const isLong = before.length - before.lastIndexOf('\n') > HEADING
    const goesOn = /^\p{Ll}/u.test(page) || (isLong && /^\p{Lo}/u.test(page))
    text = goesOn && !SENTENCE_END.test(before.slice(-20)) ? join(text, page) : `${text}\n\n${page}`
    before = page
  }
  return text
}
