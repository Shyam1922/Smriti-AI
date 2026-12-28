import { screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { ALL, button, heading, ONE_OF_TWO, openFlow, QUESTION } from '../test-flow'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

const SEE = 'What you missed in this book (1)'
const PAGE = 'What you missed'
const ROUTE = 'POST /books/seed/missed'
const NOTE = /This shows the answers/
const IDEA = 'Staff periodically test whether the seeds still sprout.'

/** The sample has its only question on its last page, and the first answer misses one idea. */
async function missOne() {
  const flow = openFlow()
  await flow.startQuestion()
  await flow.write('Cool and dry storage slows ageing.')
  await flow.checkAndAllow()
  await heading(ONE_OF_TWO)
  return flow
}

test('after the last question, the student can see what they missed', async () => {
  const flow = await missOne()
  expect(button(SEE)).toHaveAccessibleDescription(NOTE)
  expect(screen.queryByText(IDEA)).not.toBeInTheDocument()

  await flow.press(SEE)
  expect(await heading(PAGE)).toHaveFocus()
  expect(screen.getByText(IDEA)).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'In short' })).toBeInTheDocument()
  expect(flow.server.sentTo(ROUTE)).toMatchObject([{ id: expect.any(String), body: { language: 'en' } }])
})

test('asks for the language of the last feedback, also on a later visit, until the data is deleted', async () => {
  const flow = openFlow()
  await flow.startQuestion()
  await flow.write('Cool and dry storage slows ageing.')
  flow.server.changeOnce('POST /attempts', (feedback) => ({ ...feedback, language: 'hi' }))
  await flow.checkAndAllow()
  await screen.findByRole('button', { name: SEE })

  flow.server.changeOnce('POST /sessions', (session) => ({ ...session, feedback_languages: ['en', 'hi'] }))
  const later = flow.reload()
  await later.press(SEE)
  await heading(PAGE)
  expect(flow.server.sentTo(ROUTE)).toMatchObject([{ body: { language: 'hi' } }])
  expect(screen.getByText('छूट गया')).toHaveAttribute('lang', 'hi')

  expect(localStorage).toHaveLength(1)
  await later.press('Your data')
  await later.press('Delete my data')
  await later.press('Yes, delete my data')
  await heading('Your data is deleted')
  expect(localStorage).toHaveLength(0)
})

test('answering again counts as answering with help, and clears the list', async () => {
  const flow = await missOne()
  await flow.press(SEE)
  await flow.press('Ask me again')
  await heading(QUESTION)
  expect(screen.getByText(/You opened the book for this question/)).toBeInTheDocument()

  await flow.press('Check answer')
  await heading(ALL)
  expect(flow.attempts().map(({ source_viewed }) => source_viewed)).toEqual([false, true])
  expect(screen.queryByRole('button', { name: SEE })).not.toBeInTheDocument()
})

test('Back never leads from a question to its answers', async () => {
  const flow = await missOne()
  await flow.press(SEE)
  await flow.press('Ask me again')
  await heading(QUESTION)
  await flow.press('Back')
  await screen.findByRole('heading', { level: 2 })
  expect(screen.queryByRole('heading', { name: PAGE })).not.toBeInTheDocument()
  expect(screen.queryByText(IDEA)).not.toBeInTheDocument()
})

test('the book card offers it too, and stops warning once it was opened', async () => {
  const flow = await missOne()
  await flow.press('Your books')
  await heading('Your books')
  expect(button(SEE)).toHaveAccessibleDescription(NOTE)
  await flow.press(SEE)
  await heading(PAGE)
  await flow.press('Your books')
  await heading('Your books')
  expect(button(SEE)).not.toHaveAccessibleDescription()
})

test('a problem is shown where the button is, and the same request can be sent again', async () => {
  const flow = await missOne()
  flow.server.refuseOnce(ROUTE, 'unavailable')
  await flow.press(SEE)
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  await heading(ONE_OF_TWO)

  await flow.press(SEE)
  await heading(PAGE)
  const [first, second] = flow.server.sentTo(ROUTE)
  expect(second?.id).toBe(first?.id)
})
