import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { DueReview, LibraryEntry, OpenChallenge } from '../api/types'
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
  const onAdd = vi.fn<() => void>()
  const library = { books, chapter_processing: null, replaceable_ids: [] }
  render(<Home shelf={{ library, reviews, nextReview }} {...{ onAnswer, onRead, onAdd }} />)
  const user = userEvent.setup()
  return { press: (name: string) => user.click(screen.getByRole('button', { name })), onAnswer, onRead, onAdd }
}

const TRY = 'Try it with a sample page'
/** What each button does, and for which book. Browsers don't put a space before the comma, as this tool does. */
const buttons = () =>
  screen.getAllByRole('button').map((button) => {
    const about = (button.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => (id ? document.getElementById(id)?.textContent : ''))
      .join(' ')
    const label = button.getAttribute('aria-labelledby')
    const name = label ? document.getElementById(label)?.textContent : button.textContent
    return about ? `${name} | ${about}` : name
  })
const SEEDS = 'The Science of Seeds'
const ADD = 'Add a book'

test.each<[string, LibraryEntry[], DueReview[], string, string[]]>([
  ['a first visit', [seed], [], 'Read it. Then say it in your own words.', [TRY, 'Use my own book']],
  ['only books', [winds, seed], [], 'Keep reading', ['Read | Monsoon windsPage 1 of 1', ADD]],
  ['a saved place', [saved(seed, 2)], [], 'Keep reading', [`Read | ${SEEDS}Page 2 of 2`, ADD]],
  [
    'an open question',
    [{ ...seed, open_challenges: [open('seed', 2)] }],
    [],
    'Do this now',
    [`Continue the question | Finish your questionबीज 2 क्यों?${SEEDS}Page 2`, ADD],
  ],
  [
    'a review of the open question, listed once and without its old question',
    [{ ...seed, open_challenges: [open('seed', 2)] }],
    [due('seed', 2)],
    'Do this now',
    [`Start | Check what you still remember${SEEDS}Page 2`, ADD],
  ],
  [
    'reviews and open questions in two books, and a place in a third',
    [
      { ...winds, open_challenges: [open('b1', 1)] },
      seed,
      saved({ ...winds, book: { ...winds.book, book_id: 'b2', title: 'Rivers' } }, 1),
    ],
    [due('seed', 2)],
    'Do this now',
    [
      `Start | Check what you still remember${SEEDS}Page 2`,
      'Finish your question | Monsoon winds, page 1',
      'Keep reading | Rivers, page 1',
      ADD,
    ],
  ],
  ['a review of a book that is gone', [seed], [due('b1', 1)], 'Keep reading', [`Read | ${SEEDS}Page 1 of 2`, ADD]],
])('%s: one thing to do now, then the rest', (_name, books, reviews, heading, expected) => {
  show(books, reviews)
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(heading)
  expect(buttons()).toEqual(expected)
})

test('a first visit shows how it works, and the sample starts with reading', async () => {
  const { press, onRead, onAnswer, onAdd } = show([seed])
  expect(screen.getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual([
    'Read a page',
    'Smriti hides it',
    'You say what you remember',
  ])
  expect(screen.getByText(/^The sample is 2 short pages\./)).toBeInTheDocument()
  await press(TRY)
  expect(onRead.mock.calls).toEqual([['seed', 1]])
  expect(onAnswer).not.toHaveBeenCalled()
  await press('Use my own book')
  expect(onAdd).toHaveBeenCalledOnce()
})

test('after the sample is finished, its next review is shown instead', () => {
  show([seed], [], new Date(Date.now() + 24 * 60 * 60_000).toISOString())
  expect(screen.getByRole('heading', { name: 'Keep reading' })).toBeInTheDocument()
  expect(screen.getByText(/^Smriti asks you again tomorrow at/)).toBeInTheDocument()
})

test('each button acts on its own book and page', async () => {
  const third = { ...winds, book: { ...winds.book, book_id: 'b2' } }
  const { press, onAnswer, onRead, onAdd } = show(
    [winds, { ...seed, open_challenges: [open('seed', 2)] }, saved(third, 1)],
    [due('b1', 1)],
  )
  await press('Start')
  await press('Finish your question')
  expect(onAnswer.mock.calls).toEqual([
    ['b1', 1],
    ['seed', 2],
  ])
  await press('Keep reading')
  expect(onRead.mock.calls).toEqual([['b2', 1]])
  await press('Add a book')
  expect(onAdd).toHaveBeenCalledOnce()
})

test('a sixth book is not offered', () => {
  show([seed, ...[1, 2, 3, 4, 5].map((n) => ({ ...winds, book: { ...winds.book, book_id: `b${n}` } }))])
  expect(screen.queryByRole('button', { name: ADD })).not.toBeInTheDocument()
})

test('a later review shows its time, and each text keeps its language', () => {
  const later = new Date(Date.now() + 24 * 60 * 60_000).toISOString()
  show([{ ...seed, open_challenges: [open('seed', 2)] }], [], later)
  expect(screen.getByText(/^Smriti asks you again tomorrow at/)).toBeInTheDocument()
  expect(screen.getByText('बीज 2 क्यों?')).toHaveAttribute('lang', 'hi')
})
