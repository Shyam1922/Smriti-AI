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
    'First visit: Read it. Then say it in your own words. (no text)',
    'Question left open: Do this now (no text)',
    'Two reviews due: Do this now (no text)',
    'Ideas missed: Do this now (no text)',
    'Saved page is hidden: Do this now (no text)',
    'Five books: Keep reading (no text)',
    'Few books: My books (no text)',
    'No more books: My books (no text)',
    'Own book: Monsoon winds (no text)',
    'Hidden page: The Science of Seeds (no text)',
    'Empty: Where is your book? (no text)',
    'Pasted text: Paste your text (no text)',
    'PDF chosen: Which pages do you want to learn? (no text)',
    'Too many pages: Which pages do you want to learn? (no text)',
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
    'Answer shown: Here’s the answer (no text)',
    'Last page, in Hindi: Here’s the answer (text)',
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
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(screen.getByText(/“Try again” works/)).toBeInTheDocument()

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
  expect(screen.getByText(/“Check my answer” works/)).toBeInTheDocument()

  await user.click(screen.getByRole('radio', { name: 'After a reload' }))
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveValue('')
})

test('the sample book turns pages, and each sample opens at its own place', async () => {
  const user = userEvent.setup()
  render(<Samples />)

  await user.click(screen.getByRole('radio', { name: 'New reader' }))
  await user.click(screen.getByRole('button', { name: 'Next page' }))
  expect(screen.getByText(/^A seed bank keeps seeds cool/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Hide the page and ask me' }))
  expect(screen.getByText(/“Hide the page and ask me” works/)).toBeInTheDocument()

  await user.click(screen.getByRole('radio', { name: 'Hindi book' }))
  expect(screen.getByText('Page 2 of 3')).toBeInTheDocument()
  expect(screen.getByText('Your place is saved on page 1.')).toBeInTheDocument()
})
