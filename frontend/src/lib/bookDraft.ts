import type { ScannedPage } from '../api/types'
import { countCharacters } from './characters'

/** The same limits as on the server. */
export const TITLE_LIMIT = 80
export const TEXT_LIMIT = 600_000

/** The server reads one scanned page for each of the day's requests, so a student sends only a few at once. */
export const SCAN_LIMIT = 10

/** A PDF whose pages can only be read as pictures. */
export type Scan = {
  name: string
  file: File
  total: number
  /** The language of the book, or an empty string until it is chosen. */
  language: string
  /** The pages read so far (see `scanKey`), so that none is sent twice. */
  read: Record<string, ScannedPage>
  /** The text of the chosen pages as it was read, and with the student's changes. */
  original: string
  text: string
}

export const scanKey = (language: string, page: number) => `${language} ${page}`

/** The book the student is about to add. */
export type BookDraft = {
  title: string
  /** What was pasted. */
  text: string
  pdf: { name: string; pages: string[] } | null
  scan: Scan | null
  /** The chosen pages of the PDF, as typed. */
  from: string
  to: string
}
export const EMPTY_DRAFT: BookDraft = { title: '', text: '', pdf: null, scan: null, from: '', to: '' }

/** The first and last chosen page, or null when a PDF with this many pages doesn't have them. */
function readRange({ from, to }: BookDraft, total: number) {
  if (!/^\d{1,6}$/.test(from.trim()) || !/^\d{1,6}$/.test(to.trim())) return null
  const [first, last] = [Number(from), Number(to)]
  return first >= 1 && first <= last && last <= total ? { first, last } : null
}

/** The chosen pages, or null when they aren't pages of this PDF. */
export function choosePages(draft: BookDraft) {
  const range = draft.pdf && readRange(draft, draft.pdf.pages.length)
  return range ? (draft.pdf?.pages.slice(range.first - 1, range.last) ?? null) : null
}

/** The numbers of the chosen scanned pages, or null when they aren't pages of this PDF. */
export function chooseScans(draft: BookDraft) {
  const range = draft.scan && readRange(draft, draft.scan.total)
  return range ? Array.from({ length: range.last - range.first + 1 }, (_, index) => range.first + index) : null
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
