import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { App } from './App'

const coverText = 'Seeds stay dry in sealed jars.'

test('each sample shows its own result, and only the two hidden ones show no book text', async () => {
  const user = userEvent.setup()
  render(<App />)
  const screenArea = screen.getByRole('region', { name: 'Feedback screen' })
  const seen: string[] = []

  for (const radio of screen.getAllByRole<HTMLInputElement>('radio')) {
    await user.click(radio)
    const heading = within(screenArea).getByRole('heading').textContent
    const bookText = screenArea.querySelector('.font-book') ? 'text' : 'cloth only'
    seen.push(`${radio.labels?.[0]?.textContent}: ${heading} (${bookText})`)
  }

  expect(seen).toEqual([
    'One remembered: You remembered 1 of 2 ideas (text)',
    'All remembered: You remembered every idea (text)',
    'None remembered: No ideas remembered yet (cloth only)',
    'Wrong claim: You remembered 1 of 2 ideas (text)',
    'Unclear answer: Part of your answer isn’t clear yet (text)',
    'Bad position: You remembered 1 of 2 ideas (cloth only)',
    'Hindi: You remembered 1 of 2 ideas (text)',
  ])
})

test('pressing a feedback button is confirmed until another sample is chosen', async () => {
  const user = userEvent.setup()
  render(<App />)

  await user.click(screen.getByRole('button', { name: 'Show in book' }))
  expect(screen.getByText(/“Show in book” works/)).toBeInTheDocument()

  await user.click(screen.getByRole('radio', { name: 'All remembered' }))
  expect(screen.queryByText(/works/)).not.toBeInTheDocument()
})

test('the recall cover removes the text, and the keyboard alone can bring it back', async () => {
  const user = userEvent.setup()
  render(<App />)

  screen.getByRole('button', { name: 'Cover the text' }).focus()
  await user.keyboard('{Enter}')
  expect(screen.queryByText(coverText)).not.toBeInTheDocument()

  await user.keyboard('{Enter}')
  expect(screen.getByText(coverText)).toBeInTheDocument()
})
