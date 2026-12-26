import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { App } from './App'
import { ALL, answerBox, heading, ONE_OF_TWO, TITLE } from './test-flow'
import { connectTestServer } from './test-server'

afterEach(() => vi.unstubAllGlobals())

const INTRO = 'Remember what you read'

function openApp() {
  connectTestServer()
  const user = userEvent.setup()
  const view = render(<App />)
  return { ...view, user, press: async (name: string) => user.click(await screen.findByRole('button', { name })) }
}

test('a first visit opens straight into the book, with one line about Smriti', async () => {
  const { press } = openApp()
  expect(await heading(TITLE)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 1, name: 'Smriti' })).toBeInTheDocument()
  expect(screen.getByText(INTRO)).toBeInTheDocument()
  expect(screen.getByText(/^Seed banks preserve/)).toBeInTheDocument()

  // Saving must not move the page under the student.
  await press('Save my place')
  await screen.findByText('Your place is saved on page 1.')
  expect(screen.getByText(INTRO)).toBeInTheDocument()

  await press('Next page')
  await screen.findByText('Page 2 of 2')
  expect(screen.queryByText(INTRO)).not.toBeInTheDocument()
})

test('the line about Smriti does not come back once a question is open', async () => {
  const { press } = openApp()
  await press('Next page')
  await press('Hide the page and answer')
  await press('Show in book')
  await press('Previous page')
  await screen.findByText('Page 1 of 2')
  expect(screen.queryByText(INTRO)).not.toBeInTheDocument()
})

test('a returning student gets their next step instead, also when they open page 1', async () => {
  const { press, unmount } = openApp()
  await press('Save my place')
  await screen.findByText('Your place is saved on page 1.')
  unmount()

  render(<App />)
  await heading('Welcome back')
  expect(screen.queryByText(INTRO)).not.toBeInTheDocument()
  await press('Go to page 1')
  await heading(TITLE)
  expect(screen.queryByText(INTRO)).not.toBeInTheDocument()
})

test('the whole flow says it is sample data, and shows a partial result before a full one', async () => {
  const { press, user } = openApp()
  const notice = /^Sample data: nothing reads your answer/
  expect(screen.getByText(notice)).toBeInTheDocument()

  await press('Next page')
  await press('Hide the page and answer')
  await screen.findByRole('textbox', { name: 'Your answer' })
  await user.type(answerBox(), 'Cold')
  await press('Check answer')
  await user.click(await screen.findByRole('checkbox', { name: 'Check my written answers' }))
  await press('Save my choices')
  await heading(ONE_OF_TWO)

  await press('Try again')
  await press('Check answer')
  await heading(ALL)
  expect(screen.getByText(notice)).toBeInTheDocument()
})
