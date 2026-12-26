import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { expect, test, vi } from 'vitest'
import { Resume } from './Resume'

const question = { text: 'बीज क्यों जाँचे जाते हैं?', language: 'hi' }
const later = new Date(Date.now() + 24 * 60 * 60_000).toISOString()

function show(options: Partial<ComponentProps<typeof Resume>>) {
  const onReview = vi.fn<() => void>()
  const onContinue = vi.fn<() => void>()
  const onOpenPage = vi.fn<(page: number) => void>()
  render(
    <Resume
      title="The Science of Seeds"
      titleLanguage="en"
      reviewPage={null}
      question={null}
      savedPage={null}
      hiddenPage={null}
      nextReview={null}
      onReview={onReview}
      onContinue={onContinue}
      onOpenPage={onOpenPage}
      {...options}
    />,
  )
  return { user: userEvent.setup(), onReview, onContinue, onOpenPage }
}

const buttons = () => screen.getAllByRole('button').map(({ textContent }) => textContent)

test.each<[string, Partial<ComponentProps<typeof Resume>>, string[]]>([
  ['an open question', { question, hiddenPage: 2 }, ['Continue the question', 'Read from page 1']],
  ['an open question and a saved place', { question, hiddenPage: 2, savedPage: 1 }, ['Continue the question', 'Go to page 1, your saved place']],
  ['an open question about the saved page', { question, hiddenPage: 2, savedPage: 2 }, ['Continue the question', 'Show page 2, your saved place']],
  ['an open question about page 1', { question, hiddenPage: 1 }, ['Continue the question', 'Show page 1']],
  ['a review', { reviewPage: 2 }, ['Start the review', 'Read from page 1']],
  ['a review and a saved place', { reviewPage: 2, savedPage: 2 }, ['Start the review', 'Go to page 2, your saved place']],
  ['a review of the open question', { reviewPage: 2, question, hiddenPage: 2 }, ['Start the review', 'Read from page 1']],
  ['only a saved place', { savedPage: 2 }, ['Go to page 2']],
  ['nothing left to resume', {}, ['Read from page 1']],
])('%s offers the right buttons, most useful first', (_name, options, expected) => {
  show(options)
  expect(buttons()).toEqual(expected)
})

test('each button does its own job', async () => {
  const open = show({ question, savedPage: 1, hiddenPage: 2 })
  await open.user.click(screen.getByRole('button', { name: 'Continue the question' }))
  expect(open.onContinue).toHaveBeenCalledOnce()
  await open.user.click(screen.getByRole('button', { name: /^Go to page 1/ }))
  expect(open.onOpenPage).toHaveBeenLastCalledWith(1)
  expect(open.onReview).not.toHaveBeenCalled()
})

test('a review starts as a review, even when its question is open', async () => {
  const { user, onReview, onContinue } = show({ reviewPage: 2, question, hiddenPage: 2 })
  expect(screen.getByText('Your review is due now')).toBeInTheDocument()
  expect(screen.queryByText(question.text)).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Start the review' }))
  expect(onReview).toHaveBeenCalledOnce()
  expect(onContinue).not.toHaveBeenCalled()
})

test('the cost of opening the hidden page is read out with its button, and nowhere else', () => {
  show({ question, savedPage: 2, hiddenPage: 2 })
  expect(screen.getByRole('button', { name: /^Show page 2/ })).toHaveAccessibleDescription(
    /Page 2 is hidden while its question is open.*10 minutes instead of 24 hours/,
  )
  expect(screen.getByRole('button', { name: 'Continue the question' })).not.toHaveAccessibleDescription()
})

test('a page that is not hidden has no warning', () => {
  show({ question, savedPage: 1, hiddenPage: 2 })
  expect(screen.queryByText(/is hidden while/)).not.toBeInTheDocument()
})

test('a later review shows its time, and the question keeps its language', () => {
  show({ question, hiddenPage: 2, nextReview: later })
  expect(screen.getByText(/^Next review: tomorrow at/)).toBeInTheDocument()
  expect(screen.getByText(question.text)).toHaveAttribute('lang', 'hi')
})
