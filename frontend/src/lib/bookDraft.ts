import { countCharacters } from './characters'

/** The same limits as on the server. */
export const TITLE_LIMIT = 80
export const TEXT_LIMIT = 600_000

/** The book the student is about to add. */
export type BookDraft = {
  title: string
  /** What was pasted. */
  text: string
  pdf: { name: string; pages: string[] } | null
  /** The chosen pages of the PDF, as typed. */
  from: string
  to: string
}
export const EMPTY_DRAFT: BookDraft = { title: '', text: '', pdf: null, from: '', to: '' }

/** The chosen pages, or null when they aren't pages of this PDF. */
export function choosePages({ pdf, from, to }: BookDraft) {
  if (!pdf || !/^\d{1,6}$/.test(from.trim()) || !/^\d{1,6}$/.test(to.trim())) return null
  const [first, last] = [Number(from), Number(to)]
  return first >= 1 && first <= last && last <= pdf.pages.length ? pdf.pages.slice(first - 1, last) : null
}

/** The last page that still fits in one book, or 0 when even the first one doesn't. */
export function findLastPage(pages: string[], first: number) {
  let length = 0
  for (let number = first; number <= pages.length; number += 1) {
    // Two pages are joined by an empty line.
    length += countCharacters(pages[number - 1] ?? '') + (number > first ? 2 : 0)
    if (length > TEXT_LIMIT) return number - 1 < first ? 0 : number - 1
  }
  return pages.length
}
