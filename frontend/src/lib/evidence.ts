export type IdeaStatus = 'covered' | 'missing' | 'contradicted' | 'uncertain'

/** Where an idea sits in the page text. Positions count whole Unicode
 *  characters (code points) from zero, and `end` is not included. */
export type Evidence = {
  page: number
  start: number
  end: number
  excerpt: string
}

export type AssessedIdea = {
  idea_id: string
  status: IdeaStatus
  evidence: Evidence | null
}

/** Hidden segments never carry the hidden words, so they cannot be rendered. */
export type Segment = { kind: 'text'; start: number; text: string } | { kind: 'hidden'; start: number }

const WHOLE_PAGE_HIDDEN: Segment[] = [{ kind: 'hidden', start: 0 }]

/** Every position where a visible letter begins or ends. A Hindi letter such as
 *  "बी" is two characters, so a position between them would split it. */
function letterEdges(text: string): Set<number> {
  const edges = new Set<number>()
  // An older browser cannot find whole letters. Without edges the page stays hidden.
  if (!('Segmenter' in Intl)) return edges

  let position = 0
  edges.add(position)
  for (const letter of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)) {
    position += Array.from(letter.segment).length
    edges.add(position)
  }
  return edges
}

function isExact(
  evidence: Evidence | null,
  page: number,
  characters: string[],
  edges: Set<number>,
): evidence is Evidence {
  if (!evidence || evidence.page !== page) return false
  const { start, end, excerpt } = evidence
  if (!Number.isInteger(start) || !Number.isInteger(end)) return false
  if (start < 0 || start >= end || end > characters.length) return false
  if (!edges.has(start) || !edges.has(end)) return false
  return characters.slice(start, end).join('') === excerpt
}

/** Splits a page into the sentences the student remembered and the parts that
 *  stay under the cloth. If any position is missing, wrong, repeated,
 *  overlapping, out of page order or inside a visible letter, the whole page
 *  stays hidden. It never guesses. */
export function revealPassage(page: number, text: string, ideas: AssessedIdea[]): Segment[] {
  // Array.from counts an emoji as one character, matching the server.
  // Plain JavaScript string positions count most emoji as two.
  const characters = Array.from(text)
  const edges = letterEdges(text)

  const spans: { start: number; end: number; covered: boolean }[] = []
  const seen = new Set<string>()
  let previousEnd = 0
  for (const { idea_id, status, evidence } of ideas) {
    if (seen.has(idea_id) || !isExact(evidence, page, characters, edges)) return WHOLE_PAGE_HIDDEN
    if (evidence.start < previousEnd) return WHOLE_PAGE_HIDDEN
    seen.add(idea_id)
    previousEnd = evidence.end
    spans.push({ start: evidence.start, end: evidence.end, covered: status === 'covered' })
  }

  const segments: Segment[] = []
  const show = (start: number, end: number) => {
    const shown = characters.slice(start, end).join('')
    const last = segments.at(-1)
    if (last?.kind === 'text') last.text += shown
    else segments.push({ kind: 'text', start, text: shown })
  }
  const hide = (start: number, end: number) => {
    if (start === end) return
    // A lone space between two remembered sentences needs no cloth.
    if (characters.slice(start, end).join('').trim() === '') show(start, end)
    else segments.push({ kind: 'hidden', start })
  }

  let position = 0
  for (const span of spans) {
    if (!span.covered) continue
    hide(position, span.start)
    show(span.start, span.end)
    position = span.end
  }
  hide(position, characters.length)
  return segments
}
