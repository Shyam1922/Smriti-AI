import type { Book, DueReview, Library, OpenChallenge } from '../api/types'

/** What the student has, as the server last said. */
export type Shelf = {
  library: Library
  reviews: DueReview[]
  /** When the next review comes, or null. It is in the past when one is due. */
  nextReview: string | null
}

export const findEntry = (library: Library, bookId: string | undefined) =>
  library.books.find(({ book }) => book.book_id === bookId)

export const findQuestion = (library: Library, bookId: string, page: number) =>
  findEntry(library, bookId)?.open_challenges.find((question) => question.page === page)

/** Whether opening this page would count as help, so the student has to choose it. */
export const mustStayHidden = (library: Library, bookId: string, page: number) =>
  findQuestion(library, bookId, page)?.source_viewed === false

/** Whether there is nothing to go on with yet: only the sample, and it hasn't been used. */
export const isFirstVisit = ({ library: { books }, reviews, nextReview }: Shelf) =>
  books.length === 1 &&
  reviews.length === 0 &&
  nextReview === null &&
  books.every(({ kind, bookmark, open_challenges }) => kind === 'sample' && !bookmark && open_challenges.length === 0)

/** The same limit as on the server. */
export const MOST_BOOKS = 5

/** Whether the student can't add another book of their own. */
export const isFull = ({ library: { books } }: Shelf) => books.filter(({ kind }) => kind === 'private').length >= MOST_BOOKS

export type Task = { book: Book; page: number } & (
  | { kind: 'review'; question: null }
  | { kind: 'question'; question: OpenChallenge }
)

/** What the student can go on with, most useful first. A page with both a due
 *  review and an open question is listed once, as a review. */
export function listTasks({ library, reviews }: Shelf): Task[] {
  const due = reviews.flatMap(({ book_id, page }): Task[] => {
    const entry = findEntry(library, book_id)
    return entry ? [{ kind: 'review', book: entry.book, page, question: null }] : []
  })
  const open = library.books.flatMap(({ book, open_challenges }) =>
    open_challenges
      .filter(({ page }) => !reviews.some((review) => review.book_id === book.book_id && review.page === page))
      .map((question): Task => ({ kind: 'question', book, page: question.page, question })),
  )
  return [...due, ...open]
}
