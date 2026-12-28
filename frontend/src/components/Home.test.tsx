import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { Book, DueReview, LibraryEntry, OpenChallenge } from '../api/types'
import { Home } from './Home'

const open = (book_id: string, page: number, source_viewed = false): OpenChallenge => ({
  challenge_id: `${book_id}-${page}`,
  question: `बीज ${page} क्यों?`,
  language: 'hi',
  source_viewed,
  book_id,
  page,
})
const seed: LibraryEntry = {
  book: { book_id: 'seed', title: 'The Science of Seeds', language: 'en', total_pages: 2 },
  kind: 'sample',
  bookmark: null,
  open_challenges: [],
}
const winds: LibraryEntry = {
  book: { book_id: 'b1', title: 'Monsoon winds', language: 'und', total_pages: 1 },
  kind: 'private',
  bookmark: null,
  open_challenges: [],
}
const saved = (entry: LibraryEntry, page: number) => ({ ...entry, bookmark: { book_id: entry.book.book_id, page } })
const due = (book_id: string, page: number): DueReview => ({
  challenge_id: `${book_id}-${page}`,
  book_id,
  page,
  due_at: '2026-12-27T11:40:00+05:30',
})

function show(books: LibraryEntry[], reviews: DueReview[] = [], nextReview: string | null = null) {
  const onAnswer = vi.fn<(bookId: string, page: number) => void>()
  const onRead = vi.fn<(bookId: string, page: number) => void>()
  const onMissed = vi.fn<(book: Book) => void>()
  const onDelete = vi.fn<(book: Book) => void>()
  const onAdd = vi.fn<() => void>()
  const onTry = vi.fn<(book: Book) => void>()
  const library = { books, chapter_processing: null, replaceable_ids: [] }
  render(<Home shelf={{ library, reviews, nextReview }} greeting {...{ onAnswer, onRead, onTry, onDelete, onMissed, onAdd }} />)
  return { user: userEvent.setup(), onAnswer, onRead, onTry, onDelete, onMissed, onAdd }
}

const buttons = () => screen.getAllByRole('button').map(({ textContent }) => textContent)
const bookCard = (title: string) => {
  const card = screen.getAllByRole('listitem').find((item) => item.textContent.includes(title))
  if (!card) throw new Error(`no card for ${title}`)
  return within(card)
}

test.each<[string, LibraryEntry[], DueReview[], string[]]>([
  ['a first visit', [seed], [], ['Add a book', 'Try it']],
  ['only books', [winds, seed], [], ['Read', 'Delete', 'Read', 'Add a book']],
  ['a saved place', [saved(seed, 2)], [], ['Read from page 2', 'Add a book']],
  ['an open question', [{ ...seed, open_challenges: [open('seed', 2)] }], [], ['Continue the question', 'Read', 'Add a book']],
  [
    'an open question about the saved page',
    [saved({ ...seed, open_challenges: [open('seed', 2)] }, 2)],
    [],
    ['Continue the question', 'Show page 2', 'Add a book'],
  ],
  [
    'an open question whose page was already opened',
    [saved({ ...seed, open_challenges: [open('seed', 2, true)] }, 2)],
    [],
    ['Continue the question', 'Read from page 2', 'Add a book'],
  ],
  [
    'a review of the open question, listed once',
    [{ ...seed, open_challenges: [open('seed', 2)] }],
    [due('seed', 2)],
    ['Start the review', 'Read', 'Add a book'],
  ],
  [
    'reviews and open questions in two books',
    [{ ...winds, open_challenges: [open('b1', 1)] }, seed],
    [due('seed', 2)],
    ['Start the review', 'Continue the question', 'Show page 1', 'Delete', 'Read', 'Add a book'],
  ],
  ['a review of a book that is gone', [seed], [due('b1', 1)], ['Read', 'Add a book']],
])('%s: the right buttons, most useful first', (_name, books, reviews, expected) => {
  show(books, reviews)
  expect(buttons()).toEqual(expected)
})

test('a first visit says what Smriti does, and the sample can be tried at once', async () => {
  const { user, onTry, onAdd } = show([seed])
  expect(screen.getByRole('heading', { name: 'Remember what you read' })).toBeInTheDocument()
  expect(screen.getByText(/Smriti asks you about it, and you answer in your own words/)).toBeInTheDocument()
  expect(screen.getByText('Sample · 2 pages')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Try it' }))
  expect(onTry).toHaveBeenCalledExactlyOnceWith(seed.book)
  await user.click(screen.getByRole('button', { name: 'Add a book' }))
  expect(onAdd).toHaveBeenCalledOnce()
})

test('after the sample is finished, its next review is shown instead', () => {
  show([seed], [], new Date(Date.now() + 24 * 60 * 60_000).toISOString())
  expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
  expect(screen.getByText(/^Next review: tomorrow at/)).toBeInTheDocument()
})

test('each button acts on its own book and page', async () => {
  const books = [saved(winds, 1), { ...seed, open_challenges: [open('seed', 2)] }]
  const { user, onAnswer, onRead, onDelete, onAdd } = show(books, [due('b1', 1)])
  await user.click(screen.getByRole('button', { name: 'Start the review' }))
  await user.click(screen.getByRole('button', { name: 'Continue the question' }))
  expect(onAnswer.mock.calls).toEqual([['b1', 1], ['seed', 2]])

  await user.click(bookCard('Monsoon winds').getByRole('button', { name: 'Read from page 1' }))
  await user.click(bookCard('The Science of Seeds').getByRole('button', { name: 'Read' }))
  expect(onRead.mock.calls).toEqual([['b1', 1], ['seed', 1]])

  await user.click(screen.getByRole('button', { name: 'Delete' }))
  expect(onDelete.mock.calls).toEqual([[winds.book]])
  await user.click(screen.getByRole('button', { name: 'Add a book' }))
  expect(onAdd).toHaveBeenCalledOnce()
})

test('buttons with the same name are told apart, also without seeing the cards', () => {
  show([winds, seed], [due('b1', 1), due('seed', 2)])
  const [first, second] = screen.getAllByRole('button', { name: 'Start the review' })
  // The test tool puts a space after the title. Browsers don't.
  expect(first).toHaveAccessibleDescription(/^Answer a question about Monsoon winds ?, page 1, from memory\.$/)
  expect(second).toHaveAccessibleDescription(/^Answer a question about The Science of Seeds ?, page 2, from memory\.$/)
  expect(screen.getAllByRole('button', { name: 'Read' })[0]).toHaveAccessibleDescription('Monsoon winds')
  expect(screen.getByRole('button', { name: 'Delete' })).toHaveAccessibleDescription('Monsoon winds')
})

test('the cost of opening a hidden page is read out with its button', () => {
  show([saved({ ...seed, open_challenges: [open('seed', 2)] }, 2)])
  expect(screen.getByRole('button', { name: 'Show page 2' })).toHaveAccessibleDescription(
    /Page 2 is hidden while its question is open.*10 minutes instead of 24 hours/,
  )
})

test('a sixth book is not offered', () => {
  show([seed, ...[1, 2, 3, 4, 5].map((n) => ({ ...winds, book: { ...winds.book, book_id: `b${n}` } }))])
  expect(screen.queryByRole('button', { name: 'Add a book' })).not.toBeInTheDocument()
  expect(screen.getByText('You have 5 books of your own. Delete one to add another.')).toBeInTheDocument()
})

test('a later review shows its time, and each text keeps its language', () => {
  const later = new Date(Date.now() + 24 * 60 * 60_000).toISOString()
  show([{ ...seed, open_challenges: [open('seed', 2)] }], [], later)
  expect(screen.getByText(/^Next review: tomorrow at/)).toBeInTheDocument()
  expect(screen.getByText('बीज 2 क्यों?')).toHaveAttribute('lang', 'hi')
})

test('a book says how many ideas were missed, and only when there are some', async () => {
  const { user, onMissed } = show([{ ...winds, missed: 2 }, { ...seed, missed: 0 }])
  const [only, ...others] = screen.getAllByRole('button', { name: /^What you missed/ })
  expect(others).toEqual([])
  expect(only).toHaveTextContent('What you missed in this book (2)')
  await user.click(only!)
  expect(onMissed.mock.calls).toEqual([[winds.book]])
})
