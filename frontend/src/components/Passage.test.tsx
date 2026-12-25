import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { AssessedIdea } from '../lib/evidence'
import { Passage } from './Passage'

const text = 'Cool storage slows ageing. Staff test the seeds. New crops replace old ones.'
const firstIdea = (status: AssessedIdea['status']): AssessedIdea => ({
  idea_id: 'i1',
  status,
  evidence: { page: 1, start: 0, end: 26, excerpt: 'Cool storage slows ageing.' },
})
const secondIdea = (status: AssessedIdea['status']): AssessedIdea => ({
  idea_id: 'i2',
  status,
  evidence: { page: 1, start: 27, end: 48, excerpt: 'Staff test the seeds.' },
})

test('hidden words are nowhere in the page, including attributes', () => {
  const { container } = render(
    <Passage page={1} text={text} language="en" ideas={[firstIdea('covered'), secondIdea('missing')]} />,
  )

  expect(screen.getByText('Cool storage slows ageing.')).toBeInTheDocument()
  expect(container.innerHTML).not.toContain('Staff')
  expect(container.innerHTML).not.toContain('New crops')
})

test('screen readers hear that text is hidden once, even with two cloths', () => {
  const { container } = render(
    <Passage page={1} text={text} language="en" ideas={[firstIdea('missing'), secondIdea('covered')]} />,
  )

  expect(container.querySelectorAll('svg[role="img"]')).toHaveLength(2)
  expect(screen.getAllByRole('img', { name: 'Rest of the page is hidden' })).toHaveLength(1)
})

test('a missing position shows only the cloth', () => {
  const { container } = render(
    <Passage
      page={1}
      text={text}
      language="en"
      ideas={[firstIdea('covered'), { idea_id: 'i2', status: 'missing', evidence: null }]}
    />,
  )

  expect(container.innerHTML).not.toContain('Cool storage')
  expect(container.innerHTML).not.toContain('Staff')
  expect(screen.getByRole('img', { name: 'Rest of the page is hidden' })).toBeInTheDocument()
})

test('page text carries its own language and the announcement does not', () => {
  const sentence = 'बीज ठंडे रखे जाते हैं।'
  render(
    <Passage
      page={1}
      text={`${sentence} नई फसल।`}
      language="hi"
      ideas={[{ idea_id: 'i1', status: 'covered', evidence: { page: 1, start: 0, end: 22, excerpt: sentence } }]}
    />,
  )

  expect(screen.getByText(sentence)).toHaveAttribute('lang', 'hi')
  expect(screen.getByRole('img').closest('[lang="hi"]')).toBeNull()
})
