import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { Missed as MissedIdeas } from '../api/types'
import { Missed } from './Missed'

const book = { book_id: 'b1', title: 'Monsoon winds', language: 'en', total_pages: 3 }
const idea = (idea_id: string, page: number, excerpt: string) => ({
  idea_id,
  status: 'missing' as const,
  evidence: { page, start: 0, end: excerpt.length, excerpt },
})
const found: MissedIdeas = {
  book_id: 'b1',
  summary_language: 'en',
  items: [
    { page: 1, question: 'What heats up first?', question_language: 'en', ideas: [idea('i1', 1, 'Land heats up first.')] },
    { page: 3, question: 'What lifts the air?', question_language: 'en', ideas: [idea('i2', 3, 'Mountains lift the air.')] },
  ],
  summary: 'Land warms first, and mountains lift the air.',
}

function show(changes: Partial<MissedIdeas> = {}, language = 'en') {
  const onAsk = vi.fn<(page: number) => void>()
  render(<Missed book={book} missed={{ ...found, ...changes }} language={language} onAsk={onAsk} />)
  return onAsk
}

test('shows the summary, and every idea with its page and question', () => {
  show()
  expect(screen.getByRole('region', { name: 'In short' })).toHaveTextContent('Land warms first, and mountains lift the air.')
  const cards = screen.getAllByRole('listitem').filter((item) => within(item).queryByRole('button'))
  expect(cards.map(({ textContent }) => textContent)).toEqual([
    'Page 1What heats up first?MissingLand heats up first.Ask me again',
    'Page 3What lifts the air?MissingMountains lift the air.Ask me again',
  ])
})

test('each button asks about its own page, and says which question it means', async () => {
  const onAsk = show()
  const [first, second] = screen.getAllByRole('button', { name: 'Ask me again' })
  expect(first).toHaveAccessibleDescription('What heats up first?')
  await userEvent.setup().click(second!)
  expect(onAsk.mock.calls).toEqual([[3]])
})

test('without a summary, the ideas are still there, with labels in the student’s language', () => {
  show({ summary: null, summary_language: null }, 'hi')
  expect(screen.getAllByText('छूट गया')).toHaveLength(2)
  expect(screen.queryByRole('region')).not.toBeInTheDocument()
  expect(screen.getByText(/can’t write a summary right now/)).toBeInTheDocument()
  expect(screen.getByText('Land heats up first.')).toBeInTheDocument()
})

test('says so when everything is remembered by now', () => {
  show({ items: [], summary: null })
  expect(screen.getByText(/Nothing right now/)).toBeInTheDocument()
  expect(screen.queryByText(/can’t write a summary/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

test('labels and summary use the language of the answers, and the page keeps its own', () => {
  show({ summary_language: 'ta', summary: 'நிலம் முதலில் சூடாகிறது.' }, 'ta')
  expect(screen.getByText('நிலம் முதலில் சூடாகிறது.')).toHaveAttribute('lang', 'ta')
  for (const label of screen.getAllByText('விடுபட்டது')) expect(label).toHaveAttribute('lang', 'ta')
  expect(screen.getByText('Land heats up first.')).toHaveAttribute('lang', 'en')
})

test('a sentence that cannot be found points to its page', () => {
  show({ items: [{ ...found.items[0]!, ideas: [{ idea_id: 'i1', status: 'missing', evidence: null }] }] })
  expect(screen.getByText('Smriti can’t find this sentence. Read page 1 again.')).toBeInTheDocument()
})
