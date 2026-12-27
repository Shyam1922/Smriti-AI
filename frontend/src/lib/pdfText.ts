import { cleanText } from './cleanText'

/** One piece of a line, as pdf.js gives it. */
export type PdfItem = { str: string; hasEOL: boolean; transform: number[]; width: number; height: number }
/** The start or end of a group. The start may say what the group stands for (see pdf-worker.ts). */
export type PdfMark = { type: string; actualText?: string | null }
export type PdfContent = PdfItem | PdfMark

/** A printed line. `y` grows from the bottom of the page to its top. */
type Line = { text: string; left: number; right: number; y: number; height: number }

const SENTENCE_END = /[.!?:।॥]["'”’)\]]*$/
const LIST_ITEM = /^(?:[-*•‣▪]|\p{Nd}{1,3}[.)])\s/u
/** Such as 12, - 12 -, xiv, Page 12 or 12 of 300. */
const PAGE_NUMBER = /^[^\p{L}\p{N}]*(?:page\s*)?(?:\p{Nd}+|[ivxlc]+)(?:\s*(?:of|\/)\s*\p{Nd}+)?[^\p{L}\p{N}]*$/iu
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

export function readLines(items: PdfItem[]): Line[] {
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

/** The height of most letters in the book. */
function findUsualHeight(lines: Line[]) {
  const counts = new Map<number, number>()
  for (const { height, text } of lines) {
    const size = Math.round(height * 2) / 2
    counts.set(size, (counts.get(size) ?? 0) + text.length)
  }
  return [...counts].reduce((most, next) => (next[1] > most[1] ? next : most), [0, 0])[0]
}

/** Removes page numbers, and the book or chapter title that is printed again on every page. */
export function removeHeaders(pages: Line[][]): Line[][] {
  const usualHeight = findUsualHeight(pages.flat())
  const name = ({ text }: Line) => text.replace(/\p{Nd}+/gu, '#').toLowerCase()
  const edges = pages.map((lines) => {
    const down = lines.toSorted((a, b) => b.y - a.y)
    return [down.slice(0, EDGE), down.slice(-EDGE).toReversed()]
  })
  const counts = new Map<string, number>()
  for (const edge of edges) {
    for (const key of new Set(edge.flat().map(name))) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const isHeader = (line: Line) => {
    // Chapter 1, Chapter 2 and so on are alike too, but real headings are bigger than the text.
    if (line.height > usualHeight * 1.15) return false
    return PAGE_NUMBER.test(line.text) || (!SENTENCE_END.test(line.text) && (counts.get(name(line)) ?? 0) >= REPEATS)
  }

  return pages.map((lines, index) => {
    const removed = new Set<Line>()
    // From the edge inwards, and only up to the first line that belongs to the text.
    for (const edge of edges[index] ?? []) {
      const end = edge.findIndex((line) => !isHeader(line))
      for (const line of end < 0 ? edge : edge.slice(0, end)) removed.add(line)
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

/** Printed lines are shorter or longer than a phone is wide, so they become paragraphs again. */
export function joinLines(lines: Line[], known?: Set<string>) {
  const gaps = lines.slice(1).map((line, index) => (lines[index]?.y ?? 0) - line.y)
  const down = gaps.filter((gap) => gap > 0).toSorted((a, b) => a - b)
  const usualGap = down[Math.floor(down.length / 4)] ?? 0
  const left = Math.min(...lines.map((line) => line.left))
  const right = Math.max(...lines.map((line) => line.right))

  let text = lines[0]?.text ?? ''
  for (const [index, line] of lines.slice(1).entries()) {
    const before = lines[index]
    if (!before) break
    const size = Math.max(line.height, before.height)
    const isNewSize = Math.abs(line.height - before.height) > size * 0.2
    const isNewBlock = (gaps[index] ?? 0) > Math.max(usualGap * 1.4, size * 1.6) || isNewSize
    const endsEarly = before.right < right - (right - left) * 0.12 || line.left > before.left + size * 0.8
    if (isNewBlock || (SENTENCE_END.test(before.text) && endsEarly)) text += `\n\n${line.text}`
    else if (LIST_ITEM.test(line.text)) text += `\n${line.text}`
    else text = join(text, line.text, known)
  }
  return text
}

/** The text of each PDF page, ready to read. */
export function readPages(pages: PdfContent[][]) {
  const read = removeHeaders(pages.map((content) => readLines(useActualText(content))))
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

/** Why these pages can't be used as text, or null when they can. */
export function findProblem(pages: string[]) {
  const count = (kind: RegExp) => pages.reduce((sum, page) => sum + (page.match(kind)?.length ?? 0), 0)
  // Most vowels in Hindi are marks, not letters.
  const letters = count(/[\p{L}\p{M}]/gu)
  // Signs without a meaning of their own, which some fonts use for every letter.
  if (count(/[\ufffd\p{Co}]/gu) > letters / 10) return 'unreadable'
  return letters < pages.length * FEWEST_LETTERS ? 'no_text' : null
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
