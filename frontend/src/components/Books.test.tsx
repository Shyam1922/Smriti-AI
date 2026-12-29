import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { Book, LibraryEntry, OpenChallenge } from '../api/types'
import { BookMenu, Books } from './Books'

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

function showBooks(books: LibraryEntry[]) {
  const onOpen = vi.fn<(book: Book) => void>()
  const onAdd = vi.fn<() => void>()
  const library = { books, chapter_processing: null, replaceable_ids: [] }
  render(<Books shelf={{ library, reviews: [], nextReview: null }} {...{ onOpen, onAdd }} />)
  return { user: userEvent.setup(), onOpen, onAdd }
}

function showBook(entry: LibraryEntry, isHidden = false) {
  const actions = {
    onRead: vi.fn<(page: number) => void>(),
    onAnswer: vi.fn<(page: number) => void>(),
    onAsk: vi.fn<(page: number) => void>(),
    onMissed: vi.fn<() => void>(),
    onDelete: vi.fn<() => void>(),
  }
  render(<BookMenu entry={entry} isHidden={() => isHidden} {...actions} />)
  const user = userEvent.setup()
  return { press: (name: string) => user.click(screen.getByRole('button', { name })), ...actions }
}

const names = () => screen.getAllByRole('button').map(({ textContent }) => textContent)

test('every book is a cover that opens it, and one place adds another', async () => {
  const { user, onOpen, onAdd } = showBooks([winds, seed])
  expect(names()).toEqual(['Monsoon winds1 page', 'The Science of SeedsSample, 2 pages', 'Add a book'])
  await user.click(screen.getByRole('button', { name: /^Monsoon winds/ }))
  expect(onOpen.mock.calls).toEqual([[winds.book]])
  await user.click(screen.getByRole('button', { name: 'Add a book' }))
  expect(onAdd).toHaveBeenCalledOnce()
})

test('a sixth book is not offered, and the screen says what to do', () => {
  showBooks([seed, ...[1, 2, 3, 4, 5].map((n) => ({ ...winds, book: { ...winds.book, book_id: `b${n}` } }))])
  expect(screen.queryByRole('button', { name: 'Add a book' })).not.toBeInTheDocument()
  expect(screen.getByText('You have 5 books of your own. Delete one to add another.')).toBeInTheDocument()
})

test('a book offers reading, a question, what was missed and deleting', async () => {
  const { press, onRead, onAsk, onMissed, onDelete } = showBook(saved({ ...winds, missed: 2 }, 1))
  await press('Read from page 1')
  await press('Ask me a question')
  await press('Practise what I missed (2)')
  await press('Delete this book')
  expect([onRead.mock.calls, onAsk.mock.calls]).toEqual([[[1]], [[1]]])
  expect(onMissed).toHaveBeenCalledOnce()
  expect(onDelete).toHaveBeenCalledOnce()
})

test('the sample can’t be deleted, and what was missed appears only when there is something', () => {
  showBook({ ...seed, missed: 0 })
  expect(names()).toEqual(['Read', 'Ask me a question'])
})

test('a hidden page is continued first, and showing it says what that changes', async () => {
  const { press, onAnswer, onRead } = showBook(saved({ ...seed, open_challenges: [open('seed', 2)] }, 2), true)
  expect(names()).toEqual(['Continue the question', 'Show page 2'])
  expect(screen.getByRole('button', { name: 'Show page 2' })).toHaveAccessibleDescription(
    'Page 2 is hidden until you finish its question. If you look at it, Smriti asks you again in 10 minutes, not tomorrow.',
  )
  await press('Continue the question')
  await press('Show page 2')
  expect([onAnswer.mock.calls, onRead.mock.calls]).toEqual([[[2]], [[2]]])
})
