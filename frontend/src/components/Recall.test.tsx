import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { Recall } from './Recall'

type Options = {
  answer?: string
  sourceViewed?: boolean
  questionLanguage?: string
  hint?: { text: string; language: string } | null
}

function show({ answer = '', sourceViewed = false, questionLanguage = 'en', hint = null }: Options = {}) {
  const onCheck = vi.fn<(answer: string) => void>()
  const onShowInBook = vi.fn<() => void>()
  function Parent() {
    const [draft, setDraft] = useState(answer)
    return (
      <Recall
        page={3}
        question="Why do seed banks test seeds?"
        questionLanguage={questionLanguage}
        hint={hint}
        answer={draft}
        onAnswerChange={setDraft}
        sourceViewed={sourceViewed}
        onCheck={() => onCheck(draft)}
        onShowInBook={onShowInBook}
      />
    )
  }
  render(<Parent />)
  return {
    user: userEvent.setup(),
    onCheck,
    onShowInBook,
    box: screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Your answer' }),
    check: screen.getByRole('button', { name: 'Check answer' }),
  }
}

test('the page is announced as hidden and the question carries its own language', () => {
  show({ questionLanguage: 'hi' })

  expect(screen.getByRole('img', { name: 'The page is hidden while you answer' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Why do seed banks test seeds?' })).toHaveAttribute('lang', 'hi')
  expect(screen.getByText('Your answer').closest('[lang]')).toBeNull()
  expect(screen.getByText('Page 3')).toBeInTheDocument()
})

test('an answer is sent exactly as it was written, with its new lines', async () => {
  const { user, onCheck, box, check } = show()

  await user.type(box, ' Thandi jagah{Enter}aur sprout test ')
  expect(onCheck).not.toHaveBeenCalled()

  await user.click(check)
  expect(onCheck).toHaveBeenCalledExactlyOnceWith(' Thandi jagah\naur sprout test ')
})

test.each([
  ['empty', ''],
  ['only spaces and new lines', ' \n  '],
])('an answer that is %s is not sent, and the message says what to do', async (_name, answer) => {
  const { user, onCheck, box, check } = show({ answer })
  expect(box).not.toBeInvalid()

  await user.click(check)
  expect(onCheck).not.toHaveBeenCalled()
  expect(box).toHaveFocus()
  expect(box).toBeInvalid()
  expect(box).toHaveAccessibleDescription(/Write what you remember first/)

  await user.type(box, 'Cold')
  expect(box).not.toBeInvalid()
  expect(screen.queryByText(/Write what you remember first/)).not.toBeInTheDocument()

  await user.click(check)
  expect(onCheck).toHaveBeenCalledOnce()
})

test('pressing twice with an empty box brings the student back to it both times', async () => {
  const { user, box, check } = show()

  await user.click(check)
  await user.click(check)
  expect(box).toHaveFocus()
})

test.each([
  [8999, null],
  [9000, '1,000 characters left'],
  [9999, '1 character left'],
  [10_000, '0 characters left'],
  [10_001, '1 character over the limit'],
])('with %i characters the counter says %s', (length, message) => {
  show({ answer: 'a'.repeat(length) })
  const counter = screen.queryByText(/characters? (left|over the limit)$/)
  expect(counter?.textContent ?? null).toBe(message)
})

test('10,000 emoji are allowed, because each one counts as one character', async () => {
  const answer = '🌱'.repeat(10_000)
  const { user, onCheck, check } = show({ answer })

  await user.click(check)
  expect(onCheck).toHaveBeenCalledExactlyOnceWith(answer)
})

test('an answer over the limit is kept in full but not sent', async () => {
  const { user, onCheck, box, check } = show({ answer: 'a'.repeat(9999) })

  await user.click(box)
  await user.paste('bcd')
  expect(box.value).toHaveLength(10_002)

  await user.click(check)
  expect(onCheck).not.toHaveBeenCalled()
  expect(box).toHaveAccessibleDescription(/Shorten your answer by 2 characters/)
})

test('a screen reader hears about the limit once, not on every key press', async () => {
  const { user, box } = show({ answer: 'a'.repeat(8999) })
  const status = screen.getByRole('status')
  expect(status).toBeEmptyDOMElement()

  await user.type(box, 'b')
  const heard = status.textContent
  expect(heard).toMatch(/close to the 10,000 character limit/)

  await user.type(box, 'cd')
  expect(status.textContent).toBe(heard)
})

test('the book can be opened before answering, and the button explains the cost first', async () => {
  const { user, onCheck, onShowInBook, box } = show()
  const button = screen.getByRole('button', { name: 'Show in book' })
  expect(button).toHaveAccessibleDescription(/10 minutes instead of 24 hours/)

  await user.click(button)
  expect(onShowInBook).toHaveBeenCalledOnce()
  expect(onCheck).not.toHaveBeenCalled()
  expect(box).not.toBeInvalid()
})

test('a question continued after opening the book says so', () => {
  show({ sourceViewed: true })
  expect(screen.getByRole('button', { name: 'Show in book' })).toHaveAccessibleDescription(
    /You opened the book for this question/,
  )
})

test('a hint appears only on a retry, in its own language, and the help text changes', () => {
  show({ hint: { text: 'बीज कैसे जाँचते हैं?', language: 'hi' } })
  expect(screen.getByText('बीज कैसे जाँचते हैं?')).toHaveAttribute('lang', 'hi')
  expect(screen.getByRole('textbox')).toHaveAccessibleDescription(/^Add to your answer or change it\./)
})

test('without a hint there is no hint panel', () => {
  show()
  expect(screen.queryByText('Hint')).not.toBeInTheDocument()
  expect(screen.getByRole('textbox')).toHaveAccessibleDescription(/^Use your own words\./)
})
