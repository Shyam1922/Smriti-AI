import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { expect, test, vi } from 'vitest'
import type { Evidence, IdeaStatus } from '../lib/evidence'
import { Feedback, type FeedbackResult } from './Feedback'

const pageText = 'Cool storage slows ageing. Staff test the seeds. New crops replace old ones.'
const firstEvidence: Evidence = { page: 1, start: 0, end: 26, excerpt: 'Cool storage slows ageing.' }
const secondEvidence: Evidence = { page: 1, start: 27, end: 48, excerpt: 'Staff test the seeds.' }

function sample(second: IdeaStatus, changes: Partial<FeedbackResult> = {}): FeedbackResult {
  return {
    language: 'en',
    result: second === 'covered' ? 'complete' : second === 'uncertain' ? 'uncertain' : 'partial',
    ideas: [
      { idea_id: 'i1', status: 'covered', message: 'You explained storage.', evidence: firstEvidence },
      { idea_id: 'i2', status: second, message: 'Message about the second idea.', evidence: secondEvidence },
    ],
    hint: second === 'covered' ? null : 'How do they know the seeds still work?',
    retry_allowed: second !== 'covered',
    next_review_at: null,
    ...changes,
  }
}

function show(feedback: FeedbackResult, more: Partial<ComponentProps<typeof Feedback>> = {}) {
  const onTryAgain = vi.fn<() => void>()
  const onShowInBook = vi.fn<() => void>()
  const view = render(
    <Feedback
      question="Why do seed banks test seeds?"
      questionLanguage="en"
      answer="Cold keeps them fresh."
      page={1}
      pageText={pageText}
      pageLanguage="en"
      feedback={feedback}
      onTryAgain={onTryAgain}
      onShowInBook={onShowInBook}
      {...more}
    />,
  )
  return { ...view, onTryAgain, onShowInBook }
}

test.each<[IdeaStatus, string, string]>([
  ['covered', 'Remembered', 'You remembered every idea'],
  ['missing', 'Missing', 'You remembered 1 of 2 ideas'],
  ['contradicted', 'Doesn’t match the book', 'You remembered 1 of 2 ideas'],
  ['uncertain', 'Not clear yet', 'Part of your answer isn’t clear yet'],
])('a %s idea is described in words', (status, label, heading) => {
  show(sample(status))

  expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
  expect(screen.getAllByRole('listitem')[1]).toHaveTextContent(`${label}Message about the second idea.`)
})

test('the hint appears without the missing words from the book', () => {
  const { container } = show(sample('missing'))

  expect(screen.getByText('How do they know the seeds still work?')).toBeInTheDocument()
  expect(container.innerHTML).not.toContain('Staff test')
  expect(container.innerHTML).not.toContain('New crops')
})

test('each button does its own job', async () => {
  const user = userEvent.setup()
  const { onTryAgain, onShowInBook } = show(sample('missing'))

  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(onTryAgain).toHaveBeenCalledOnce()
  expect(onShowInBook).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'Show in book' }))
  expect(onShowInBook).toHaveBeenCalledOnce()
})

test('waiting and problems are shown between listening and the next steps, not below every button', () => {
  show(sample('missing'), {
    listening: { sound: null, startAtOnce: false, onListen: () => undefined },
    status: <p>Getting the sound…</p>,
  })

  const inOrder = ['Listen to the feedback', 'Getting the sound…', 'Try again', 'Show in book']
  const shown = screen.getAllByText((text) => inOrder.includes(text)).map((element) => element.textContent)
  expect(shown).toEqual(inOrder)
})

test('a complete answer has no hint and no retry, and leads back to the book', async () => {
  const { onShowInBook } = show(sample('covered'))

  expect(screen.queryByText('Hint')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Show in book' })).not.toBeInTheDocument()
  await userEvent.setup().click(screen.getByRole('button', { name: 'Back to the book' }))
  expect(onShowInBook).toHaveBeenCalledOnce()
})

test('a bad position covers the page but keeps all the written feedback', () => {
  const feedback = sample('missing')
  feedback.ideas[1]!.evidence = null
  const { container } = show(feedback)

  expect(container.innerHTML).not.toContain('Cool storage')
  expect(screen.getByRole('img', { name: 'Rest of the page is hidden' })).toBeInTheDocument()
  expect(screen.getByText('You explained storage.')).toBeInTheDocument()
  expect(screen.getByText('How do they know the seeds still work?')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
})

test('nothing remembered is said plainly', () => {
  const feedback = sample('missing')
  feedback.ideas[0]!.status = 'missing'
  show(feedback)

  expect(screen.getByRole('heading', { name: 'No ideas remembered yet' })).toBeInTheDocument()
})

test('question, messages and hint carry their own language, labels do not', () => {
  show(sample('missing', { language: 'hi' }), { questionLanguage: 'bn' })

  expect(screen.getByText('Why do seed banks test seeds?')).toHaveAttribute('lang', 'bn')
  expect(screen.getByText('You explained storage.')).toHaveAttribute('lang', 'hi')
  expect(screen.getByText('How do they know the seeds still work?')).toHaveAttribute('lang', 'hi')
  expect(screen.getByText('Missing').closest('[lang]')).toBeNull()
})

test('the next review is shown when one is planned', () => {
  show(sample('covered', { next_review_at: '2020-01-01T10:00:00+05:30' }))
  expect(screen.getByText('Next review: due now')).toBeInTheDocument()
})

test('nothing is said about a review when none is planned', () => {
  show(sample('uncertain'))
  expect(screen.queryByText(/Next review/)).not.toBeInTheDocument()
})
