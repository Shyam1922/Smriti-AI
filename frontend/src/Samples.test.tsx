import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { Samples } from './Samples'

test('each sample shows its own screen, and hidden ones show no book text', async () => {
  const user = userEvent.setup()
  render(<Samples />)
  const screenArea = screen.getByRole('region', { name: 'Sample screen' })
  const seen: string[] = []
  const passages = /Seed banks preserve|A seed bank keeps|Staff periodically|बीज बैंक बीजों को ठंडा और|कर्मचारी जाँचते/

  for (const radio of screen.getAllByRole<HTMLInputElement>('radio')) {
    await user.click(radio)
    const { textContent: heading } = await within(screenArea).findByRole('heading', { level: 2 })
    const bookText = passages.test(screenArea.textContent) ? 'text' : 'no text'
    seen.push(`${radio.labels?.[0]?.textContent}: ${heading} (${bookText})`)
  }

  const question = 'Why do seed banks control storage conditions and also test seeds?'
  expect(seen).toEqual([
    'First visit: Remember what you read (no text)',
    'Question left open: Welcome back (no text)',
    'Two reviews due: Welcome back (no text)',
    'Ideas missed: Welcome back (no text)',
    'Saved page is hidden: Welcome back (no text)',
    'Five books: Welcome back (no text)',
    'Empty: Add a book (no text)',
    'Pasted text: Paste the text (no text)',
    'PDF chosen: Add a book (no text)',
    'Too many pages: Add a book (no text)',
    'Scanned PDF: These pages are pictures (no text)',
    'Some scans read: These pages are pictures (no text)',
    'Text of a scan: Check the text (no text)',
    'New reader: The Science of Seeds (text)',
    'Saved place: The Science of Seeds (text)',
    'Long page: The Science of Seeds (text)',
    'Hindi book: बीजों का विज्ञान (text)',
    `New question: ${question} (no text)`,
    `After a reload: ${question} (no text)`,
    `Long answer: ${question} (no text)`,
    'Hindi question: बीज बैंक बीजों को ठंडा क्यों रखते हैं और उनकी जाँच क्यों करते हैं? (no text)',
    'Own book: Why do monsoon winds blow from the sea? (no text)',
    'One remembered: You remembered 1 of 2 ideas (text)',
    'All remembered: You remembered every idea (text)',
    'None remembered: No ideas remembered yet (no text)',
    'Wrong claim: You remembered 1 of 2 ideas (text)',
    'Unclear answer: Part of your answer isn’t clear yet (text)',
    'Bad position: You remembered 1 of 2 ideas (no text)',
    'Hindi feedback: आपको 2 में से 1 बात याद रही (text)',
    'Three ideas: What you missed (no text)',
    'Summary in Hindi: What you missed (no text)',
    'Summary fails: What you missed (no text)',
    'All remembered now: What you missed (no text)',
  ])
})

test('pressing a button is confirmed until another sample is chosen', async () => {
  const user = userEvent.setup()
  render(<Samples />)

  await user.click(screen.getByRole('radio', { name: 'One remembered' }))
  await user.click(screen.getByRole('button', { name: 'Show in book' }))
  expect(screen.getByText(/“Show in book” works/)).toBeInTheDocument()

  await user.click(screen.getByRole('radio', { name: 'All remembered' }))
  expect(screen.queryByText(/works/)).not.toBeInTheDocument()
})

test('the keyboard alone can answer, and each sample starts with its own draft', async () => {
  const user = userEvent.setup()
  render(<Samples />)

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
  render(<Samples />)

  await user.click(screen.getByRole('radio', { name: 'New reader' }))
  await user.click(screen.getByRole('button', { name: 'Next page' }))
  expect(screen.getByText(/^A seed bank keeps seeds cool/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Ask me about this page' }))
  expect(screen.getByText(/“Ask me about this page” works/)).toBeInTheDocument()

  await user.click(screen.getByRole('radio', { name: 'Hindi book' }))
  expect(screen.getByText('Page 2 of 3')).toBeInTheDocument()
  expect(screen.getByText('Your place is saved on page 1.')).toBeInTheDocument()
})
