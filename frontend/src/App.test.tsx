import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { App } from './App'
import { ALL, answerBox, heading, ONE_OF_TWO, QUESTION, TITLE, WELCOME } from './test-flow'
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
  await press('Try it')
  await press('Show in book')
  await press('Save my place')
  await screen.findByText('Your place is saved on page 2.')
  unmount()

  render(<App />)
  await heading('Welcome back')
  expect(screen.queryByText(WELCOME)).not.toBeInTheDocument()
  await press('Read from page 2')
  await heading(TITLE)
})

test('the whole flow says it is sample data, and shows a partial result before a full one', async () => {
  const { press, user } = openApp()
  const notice = /^Sample data: nothing reads your answer/
  expect(screen.getByText(notice)).toBeInTheDocument()

  await press('Try it')
  await heading(QUESTION)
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

/** Goes through every screen that says where the student's text goes, and returns their words. */
async function readAllScreens() {
  const { press, user, container } = openApp()
  const screens: Record<string, string> = {}
  const read = (name: string) => (screens[name] = container.querySelector('h2')?.closest('main')?.textContent ?? '')

  await press('Try it')
  await heading(QUESTION)
  await user.type(answerBox(), 'Cold')
  await press('Check answer')
  await user.click(await screen.findByRole('checkbox', { name: 'Check my written answers' }))
  read('first permission')
  await press('Save my choices')
  await heading(ONE_OF_TWO)
  read('feedback')

  await press('Your books')
  await press('Add a book')
  await press('Paste the text instead')
  await user.type(await screen.findByRole('textbox', { name: 'Name' }), 'Winds')
  await user.type(screen.getByRole('textbox', { name: 'Text from your book' }), 'Warm air rises. Moist air flows in.')
  read('add')
  await press('Read it first')
  await heading('Winds')

  await press('Your data')
  await heading('Your data')
  read('data')
  await press('Change what you share')
  await screen.findByRole('checkbox', { name: 'Ask me about my own books' })
  read('changed permission')
  const choices = screen.getAllByRole('checkbox').map((box) => box.closest('label')?.textContent)

  await press('Your data')
  await press('Delete my data')
  await heading('Delete your data?')
  read('delete')
  await press('Keep my data')
  await press('Your books')
  await press('Delete')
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
    expect(words).not.toMatch(/Sarvam AI|sent to them|Sends |14 days|draft|by voice|Speak as long|Listen to/)
  }

  const deleted = 'The practice server deletes its saved data when it stops. An unfinished answer can stay in this tab.'
  const intro =
    'This is practice, so nothing is sent to Sarvam. Smriti compares words on this computer. You can keep reading either way, and you can change this later.'
  for (const words of [screens['first permission'], screens['changed permission']]) {
    expect(words).toContain(intro)
    expect(words).toContain('Compares your answer with words from the book.')
    expect(words).toContain(deleted)
  }
  expect(screens['first permission']).toContain('Can Smriti check your answers?')
  expect(screens['changed permission']).toContain('Can Smriti ask about your books?')
  expect(screens['add']).toContain(`Only you can see it. ${deleted}`)
  expect(screens['data']).toContain(deleted)
  expect(choices).toEqual(['Ask me about my own books', 'Check my written answers'])
})

test('the real app says what goes to Sarvam and how long Smriti keeps it, and never mentions practice', async () => {
  vi.stubEnv('VITE_SAMPLE_DATA', '')
  const { screens, choices } = await readAllScreens()
  for (const words of Object.values(screens)) expect(words).not.toMatch(/practice|this computer|Sample data/i)

  expect(screens['first permission']).toContain('Smriti uses Sarvam AI for this, so what you allow here is sent to them.')
  expect(screens['changed permission']).toContain('Can Smriti use Sarvam AI for you?')
  for (const words of [screens['first permission'], screens['changed permission']]) {
    expect(words).toContain('Sends your answer and the part of the book it is about. A hint may be sent too')
    expect(words).toContain('sentences you missed, to write a short summary')
    expect(words).toContain('We are still confirming how long Sarvam AI keeps this data.')
  }
  for (const name of ['first permission', 'changed permission', 'add', 'data']) expect(screens[name]).toContain('14 days')
  for (const name of ['delete', 'delete book']) expect(screens[name]).toContain('already sent to Sarvam AI.')
  expect(screens['feedback']).toContain('Listen to the feedback')
  expect(choices).toHaveLength(3)
})
