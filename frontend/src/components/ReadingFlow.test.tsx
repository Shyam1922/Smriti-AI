import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { FeedbackResult } from './Feedback'
import { ReadingFlow } from './ReadingFlow'

const question = 'Why do seed banks test seeds?'
const pageText = 'Cool storage slows ageing. Staff test the seeds.'

const result = (complete: boolean): FeedbackResult => ({
  language: 'en',
  result: complete ? 'complete' : 'partial',
  ideas: [
    {
      idea_id: 'i1',
      status: 'covered',
      message: 'You explained storage.',
      evidence: { page: 2, start: 0, end: 26, excerpt: 'Cool storage slows ageing.' },
    },
    {
      idea_id: 'i2',
      status: complete ? 'covered' : 'missing',
      message: 'Message about testing.',
      evidence: { page: 2, start: 27, end: 48, excerpt: 'Staff test the seeds.' },
    },
  ],
  hint: complete ? null : 'How do they know the seeds still work?',
  retry_allowed: !complete,
})

function start() {
  const checkAnswer = vi.fn((_answer: string, previous: FeedbackResult | null) => result(previous !== null))
  const page = { total_pages: 2, language: 'en' }
  const { container } = render(
    <ReadingFlow
      title="The Science of Seeds"
      titleLanguage="en"
      pages={[
        { ...page, page: 1, text: 'The first page.', recall_available: false },
        { ...page, page: 2, text: pageText, recall_available: true },
      ]}
      question={question}
      questionLanguage="en"
      checkAnswer={checkAnswer}
      notice="Sample data"
    />,
  )
  const user = userEvent.setup()
  return {
    container,
    checkAnswer,
    press: (name: string) => user.click(screen.getByRole('button', { name })),
    write: (text: string) => user.type(answerBox(), text),
  }
}

const answerBox = () => screen.getByRole('textbox', { name: 'Your answer' })
const hint = () => screen.queryByText('How do they know the seeds still work?')
const headingHasFocus = (name: string) => expect(screen.getByRole('heading', { name })).toHaveFocus()
const bookNote = () => screen.getByRole('button', { name: 'Show in book' })

test('a student reads, answers, uses the hint and adds to the same answer', async () => {
  const { press, write, checkAnswer } = start()

  await press('Next page')
  await press('Hide the page and answer')
  expect(hint()).not.toBeInTheDocument()
  await write('Cold storage')
  await press('Check answer')
  expect(screen.getByRole('heading', { name: 'You remembered 1 of 2 ideas' })).toBeInTheDocument()
  expect(checkAnswer).toHaveBeenLastCalledWith('Cold storage', null)

  await press('Try again')
  expect(hint()).toBeInTheDocument()
  expect(answerBox()).toHaveValue('Cold storage')
  await write(' and tests')
  await press('Check answer')
  expect(screen.getByRole('heading', { name: 'You remembered every idea' })).toBeInTheDocument()
  expect(checkAnswer).toHaveBeenLastCalledWith('Cold storage and tests', result(false))
})

test('the page text is gone while the student answers, on the first try and on a retry', async () => {
  const { container, press, write } = start()
  await press('Next page')
  expect(container.innerHTML).toContain('Cool storage')

  await press('Hide the page and answer')
  expect(container.innerHTML).not.toMatch(/Cool storage|Staff test/)

  await write('Cold')
  await press('Check answer')
  await press('Try again')
  expect(container.innerHTML).not.toMatch(/Cool storage|Staff test/)
})

test.each([
  ['before answering', false],
  ['after feedback', true],
])('opening the book %s is remembered, and the draft is kept', async (_name, checkFirst) => {
  const { press, write } = start()
  await press('Next page')
  await press('Hide the page and answer')
  expect(bookNote()).toHaveAccessibleDescription(/If you open the book first/)
  await write('Cold')
  if (checkFirst) await press('Check answer')

  await press('Show in book')
  expect(screen.getByText(pageText)).toBeInTheDocument()

  await press('Hide the page and answer')
  expect(answerBox()).toHaveValue('Cold')
  expect(bookNote()).toHaveAccessibleDescription(/You opened the book for this question/)
  expect(hint() !== null).toBe(checkFirst)
})

test('after every idea is remembered, the next question starts fresh', async () => {
  const { press, write, checkAnswer } = start()
  await press('Next page')
  await press('Hide the page and answer')
  await write('Cold')
  await press('Check answer')
  await press('Try again')
  await press('Check answer')
  await press('Show in book')
  await press('Hide the page and answer')

  expect(answerBox()).toHaveValue('')
  expect(hint()).not.toBeInTheDocument()
  expect(bookNote()).toHaveAccessibleDescription(/If you open the book first/)

  await write('New')
  await press('Check answer')
  expect(checkAnswer).toHaveBeenLastCalledWith('New', null)
})

test('each new screen puts the student at its heading, but the first one does not take focus', async () => {
  const { press, write } = start()
  expect(document.body).toHaveFocus()

  await press('Next page')
  await press('Hide the page and answer')
  headingHasFocus(question)

  await write('Cold')
  await press('Check answer')
  headingHasFocus('You remembered 1 of 2 ideas')

  await press('Show in book')
  headingHasFocus('The Science of Seeds')
})

test('a saved place survives answering', async () => {
  const { press } = start()
  await press('Save my place')
  await press('Next page')
  await press('Hide the page and answer')
  await press('Show in book')

  expect(screen.getByText('Your place is saved on page 1.')).toBeInTheDocument()
  expect(screen.getByText('Page 2 of 2')).toBeInTheDocument()
})

test('the sample notice stays above every screen', async () => {
  const { press, write } = start()
  expect(screen.getByText('Sample data')).toBeInTheDocument()
  await press('Next page')
  await press('Hide the page and answer')
  expect(screen.getByText('Sample data')).toBeInTheDocument()
  await write('Cold')
  await press('Check answer')
  expect(screen.getByText('Sample data')).toBeInTheDocument()
})
