import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { App } from './App'
import {
  ALL,
  answerBox,
  CHECK,
  heading,
  HIDE,
  KEEP_READING,
  MY_ANSWERS,
  MY_BOOKS,
  ONE_OF_TWO,
  QUESTION,
  TITLE,
  TRY,
  WELCOME,
} from './test-flow'
import { connectTestServer } from './test-server'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function openApp() {
  connectTestServer()
  const user = userEvent.setup()
  const view = render(<App />)
  return { ...view, user, press: async (name: string) => user.click(await screen.findByRole('button', { name })) }
}

test('a first visit says what Smriti does and shows no text from a book', async () => {
  const { container } = openApp()
  expect(await heading(WELCOME)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 1, name: 'Smriti' })).toBeInTheDocument()
  expect(container.innerHTML).not.toMatch(/Seed banks preserve|cool and dry/)
})

test('a returning student gets their next step instead', async () => {
  const { press, unmount } = openApp()
  await press(TRY)
  await press('Next page')
  await press('Save my place')
  await screen.findByText('Your place is saved on page 2.')
  unmount()

  render(<App />)
  await heading(KEEP_READING)
  expect(screen.queryByText(WELCOME)).not.toBeInTheDocument()
  await press('Read')
  await heading(TITLE)
  expect(screen.getByText('Page 2 of 2')).toBeInTheDocument()
})

test('the whole flow says it is sample data, and shows a partial result before a full one', async () => {
  const { press, user } = openApp()
  const notice = /^Sample data: nothing reads your answer/
  expect(screen.getByText(notice)).toBeInTheDocument()

  await press(TRY)
  await press('Next page')
  await press(HIDE)
  await press('Yes, allow both')
  await heading(QUESTION)
  await press('Write instead')
  await user.type(answerBox(), 'Cold')
  await press(CHECK)
  await heading(ONE_OF_TWO)

  await press('Try again')
  await press(CHECK)
  await heading(ALL)
  expect(screen.getByText(notice)).toBeInTheDocument()
})

/** Goes through every screen that says where the student's text goes, and returns their words. */
async function readAllScreens() {
  const { press, user, container } = openApp()
  const screens: Record<string, string> = {}
  const read = (name: string) => (screens[name] = container.querySelector('h2')?.closest('main')?.textContent ?? '')

  /** The screens on the way back to the main ones. */
  const goBack = async (times: number) => {
    for (let time = 0; time < times; time += 1) await press('Back')
  }

  await press(TRY)
  await press('Next page')
  await press(HIDE)
  await user.click(await screen.findByRole('switch', { name: MY_ANSWERS }))
  await user.click(screen.getByText('What exactly is sent?'))
  read('first permission')
  await press('Save my choices')
  await heading(QUESTION)
  if (!screen.queryByRole('textbox')) await press('Write instead')
  await user.type(answerBox(), 'Cold')
  await press(CHECK)
  await heading(ONE_OF_TWO)
  read('feedback')

  await goBack(3)
  await press('My books')
  await press('Add a book')
  await press('Text I copied')
  await user.type(await screen.findByRole('textbox', { name: 'Name of the book' }), 'Winds')
  await user.type(screen.getByRole('textbox', { name: 'Text from your book' }), 'Warm air rises. Moist air flows in.')
  read('add')
  await press('Read it first')
  await heading('Winds')
  await press(HIDE)
  await screen.findByRole('switch', { name: MY_BOOKS })
  await user.click(screen.getByText('What exactly is sent?'))
  read('permission for books')
  await goBack(2)

  await press('Settings')
  await heading('Your data')
  await user.click(screen.getByText('What exactly is sent?'))
  read('settings')
  const choices = screen.getAllByRole('switch').map((one) => one.textContent)
  await press('Delete my data')
  await heading('Delete your data?')
  read('delete')
  await press('Keep my data')
  await press('My books')
  await user.click(await screen.findByRole('button', { name: /^Winds/ }))
  await press('Delete this book')
  await screen.findByRole('button', { name: 'Keep the book' })
  read('delete book')
  return { screens, choices }
}

test('the practice page never says that anything goes to Sarvam or is kept, and never offers voice', async () => {
  vi.stubEnv('VITE_SAMPLE_DATA', '')
  vi.stubEnv('VITE_PRACTICE', 'true')
  const { screens, choices } = await readAllScreens()
  expect(Object.keys(screens)).toHaveLength(7)
  for (const words of Object.values(screens)) {
    expect(words).toContain('Practice server: nothing is sent to Sarvam.')
    expect(words).not.toMatch(/Sarvam AI|14 days|draft|voice(?! is switched off)|Speak instead|Listen/i)
  }

  const deleted = 'The practice server deletes its saved data when it stops. An unfinished answer can stay in this tab.'
  const intro = 'This is practice, so nothing is sent to Sarvam. Smriti compares words on this computer.'
  for (const name of ['first permission', 'permission for books', 'settings']) {
    expect(screens[name]).toContain(intro)
    expect(screens[name]).toContain('Compares your answer with words from the book.')
    expect(screens[name]).toContain(deleted)
  }
  expect(screens['first permission']).toContain('Can Smriti check your answers?')
  expect(screens['permission for books']).toContain('Can Smriti ask about your books?')
  expect(screens['settings']).toContain('What Smriti may use')
  expect(screens['add']).toContain(`Only you can see it. ${deleted}`)
  expect(choices).toEqual(['My answersSo they can be checked', 'Pages of my own booksSo it can ask questions about them'])
})

test('the real app says what goes to Sarvam and how long Smriti keeps it, and never mentions practice', async () => {
  vi.stubEnv('VITE_SAMPLE_DATA', '')
  const { screens, choices } = await readAllScreens()
  for (const words of Object.values(screens)) expect(words).not.toMatch(/practice|this computer|Sample data/i)

  expect(screens['first permission']).toContain('Can Sarvam AI help check your answers?')
  expect(screens['permission for books']).toContain('Can Sarvam AI help with your books?')
  for (const name of ['first permission', 'permission for books', 'settings']) {
    expect(screens[name]).toContain('My voice: your recordings')
    expect(screens[name]).toContain('your answer and the part of the book it is about. A hint may be sent too')
    expect(screens[name]).toContain('sentences you missed, to write a short summary')
    expect(screens[name]).toContain('Smriti can’t say yet how long Sarvam AI keeps this.')
  }
  // Their own books are asked about only once the student has one.
  expect(screens['first permission']).not.toContain(MY_BOOKS)
  for (const name of ['permission for books', 'settings']) expect(screens[name]).toContain('the page you want a question about')
  for (const name of ['first permission', 'permission for books', 'add', 'settings']) {
    expect(screens[name]).toContain('14 days')
  }
  for (const name of ['delete', 'delete book']) expect(screens[name]).toContain('already sent to Sarvam AI.')
  expect(screens['feedback']).toContain('Listen')
  expect(choices).toHaveLength(3)
})
