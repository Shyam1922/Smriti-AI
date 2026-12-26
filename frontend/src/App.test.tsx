import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from './App'
import { connectTestServer } from './test-server'

beforeEach(() => void connectTestServer())
afterEach(() => vi.unstubAllGlobals())

test('each sample shows its own screen, and hidden ones show no book text', async () => {
  const user = userEvent.setup()
  render(<App />)
  const screenArea = screen.getByRole('region', { name: 'Sample screen' })
  const seen: string[] = []
  const passages = /Seed banks preserve|A seed bank keeps|Staff periodically|बीज बैंक बीजों को ठंडा और|कर्मचारी जाँचते/

  for (const radio of screen.getAllByRole<HTMLInputElement>('radio')) {
    await user.click(radio)
    const { textContent: heading } = await within(screenArea).findByRole('heading')
    const bookText = passages.test(screenArea.textContent) ? 'text' : 'no text'
    seen.push(`${radio.labels?.[0]?.textContent}: ${heading} (${bookText})`)
  }

  const question = 'Why do seed banks control storage conditions and also test seeds?'
  expect(seen).toEqual([
    'Read to feedback: The Science of Seeds (text)',
    'Question left open: Welcome back (no text)',
    'Review due: Welcome back (no text)',
    'Only a saved place: Welcome back (no text)',
    'Saved page is hidden: Welcome back (no text)',
    'New reader: The Science of Seeds (text)',
    'Saved place: The Science of Seeds (text)',
    'Long page: The Science of Seeds (text)',
    'Hindi book: बीजों का विज्ञान (text)',
    `New question: ${question} (no text)`,
    `After a reload: ${question} (no text)`,
    `Long answer: ${question} (no text)`,
    'Hindi question: बीज बैंक बीजों को ठंडा क्यों रखते हैं और उनकी जाँच क्यों करते हैं? (no text)',
    'One remembered: You remembered 1 of 2 ideas (text)',
    'All remembered: You remembered every idea (text)',
    'None remembered: No ideas remembered yet (no text)',
    'Wrong claim: You remembered 1 of 2 ideas (text)',
    'Unclear answer: Part of your answer isn’t clear yet (text)',
    'Bad position: You remembered 1 of 2 ideas (no text)',
    'Hindi feedback: You remembered 1 of 2 ideas (text)',
  ])
})

test('pressing a button is confirmed until another sample is chosen', async () => {
  const user = userEvent.setup()
  render(<App />)

  await user.click(screen.getByRole('radio', { name: 'One remembered' }))
  await user.click(screen.getByRole('button', { name: 'Show in book' }))
  expect(screen.getByText(/“Show in book” works/)).toBeInTheDocument()

  await user.click(screen.getByRole('radio', { name: 'All remembered' }))
  expect(screen.queryByText(/works/)).not.toBeInTheDocument()
})

test('the keyboard alone can answer, and each sample starts with its own draft', async () => {
  const user = userEvent.setup()
  render(<App />)

  await user.click(screen.getByRole('radio', { name: 'New question' }))
  screen.getByRole('textbox', { name: 'Your answer' }).focus()
  await user.keyboard('Cold storage')
  await user.tab()
  await user.keyboard('{Enter}')
  expect(screen.getByText(/“Check answer” works/)).toBeInTheDocument()

  await user.click(screen.getByRole('radio', { name: 'After a reload' }))
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveValue('')
})

test('the sample book turns pages, and each sample opens at its own place', async () => {
  const user = userEvent.setup()
  render(<App />)

  await user.click(screen.getByRole('radio', { name: 'New reader' }))
  await user.click(screen.getByRole('button', { name: 'Next page' }))
  expect(screen.getByText(/^A seed bank keeps seeds cool/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Hide the page and answer' }))
  expect(screen.getByText(/“Hide the page and answer” works/)).toBeInTheDocument()

  await user.click(screen.getByRole('radio', { name: 'Hindi book' }))
  expect(screen.getByText('Page 2 of 3')).toBeInTheDocument()
  expect(screen.getByText('Your place is saved on page 1.')).toBeInTheDocument()
})

test('the whole flow says it is sample data, and shows a partial result before a full one', async () => {
  const user = userEvent.setup()
  render(<App />)
  const press = async (name: string) => user.click(await screen.findByRole('button', { name }))
  expect(screen.getByText(/^Sample data: nothing reads your answer/)).toBeInTheDocument()

  await press('Next page')
  await press('Hide the page and answer')
  await user.type(await screen.findByRole('textbox', { name: 'Your answer' }), 'Cold')
  await press('Check answer')
  await user.click(await screen.findByRole('checkbox', { name: 'Check my written answers' }))
  await press('Save my choices')
  expect(await screen.findByRole('heading', { name: 'You remembered 1 of 2 ideas' })).toBeInTheDocument()

  await press('Try again')
  await press('Check answer')
  expect(await screen.findByRole('heading', { name: 'You remembered every idea' })).toBeInTheDocument()
})
