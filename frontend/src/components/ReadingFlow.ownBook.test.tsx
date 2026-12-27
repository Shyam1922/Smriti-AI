import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ALL, answerBox, button, heading, ONE_OF_TWO, openFlow, PAGE_TWO, QUESTION, TITLE } from '../test-flow'
import { makePdf } from '../test-pdf'
import { connectTestServer } from '../test-server'

afterEach(() => vi.unstubAllGlobals())

const TEXT = 'Warm air rises over the land. Moist air flows in from the sea. It brings rain.'
const NAME = 'Monsoon winds'
const OWN = 'What are the two main points on this page?'
const OTHER = 'How would you explain this page to a friend?'
const ASK = 'Can Smriti use Sarvam AI for you?'
const PAGE = 'GET /books/b1/pages/1'
const ADD = 'POST /books'
const START = 'POST /challenges'
const REPLACE = 'POST /challenges/q1/replace'
const HIDE = 'Hide the page and answer'
const OWN_BOOKS = 'Ask me about my own books'
const WRITTEN = 'Check my written answers'
const VOICE = 'Let me use my voice'

type Flow = ReturnType<typeof openFlow>

async function fillIn(flow: Flow, text = TEXT, name = NAME) {
  await flow.press('Your books')
  await flow.press('Add a book')
  await heading('Add a book')
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: name } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Or paste the text' }), { target: { value: text } })
}
async function addOwnBook(text = TEXT) {
  const flow = openFlow()
  await fillIn(flow, text)
  await flow.press('Add book')
  await heading(NAME)
  return flow
}
async function allow(flow: Flow, ...choices: string[]) {
  await heading(ASK)
  for (const name of choices) await flow.user.click(screen.getByRole('checkbox', { name }))
  await flow.press('Save my choices')
}
/** Has an open question about their own book, which can still be replaced. */
async function askAboutBook(...choices: string[]) {
  const flow = await addOwnBook()
  await flow.press(HIDE)
  await allow(flow, OWN_BOOKS, ...choices)
  await heading(OWN)
  await screen.findByRole('button', { name: 'Ask me something else' })
  return flow
}
/** What another tab does, without this one knowing. */
const elsewhere = (method: string, path: string, body?: object) =>
  fetch(`/api/v1${path}`, {
    method,
    headers: { 'X-Activity-ID': crypto.randomUUID() },
    ...(body && { body: JSON.stringify(body) }),
  })
const startElsewhere = () => elsewhere('POST', '/challenges', { book_id: 'seed', page: 2, review_of: null })
const ids = ({ server }: Flow, route: string) => server.sentTo(route).map(({ id }) => id)

describe('adding a book', () => {
  test('opens its first page, and sends nothing for a question', async () => {
    const flow = await addOwnBook()
    expect(await heading(NAME)).toHaveFocus()
    expect(screen.getByText('Page 1 of 1')).toBeInTheDocument()
    expect(screen.getByText(TEXT)).toBeInTheDocument()
    expect(flow.server.sentTo(START)).toEqual([])
    const [sent] = flow.server.sentTo(ADD)
    expect(sent?.body).toEqual({ client_request_id: sent?.id, title: NAME, text: TEXT })
    // Opening the page is an action of its own, so it has its own ID.
    expect(ids(flow, PAGE)[0]).not.toBe(sent?.id)
  })

  test('is offered on the first page of a first visit', async () => {
    const flow = openFlow()
    await flow.press('Use a book of your own')
    expect(await heading('Add a book')).toHaveFocus()
  })

  test('adds it once when the reply is lost', async () => {
    const flow = openFlow()
    await fillIn(flow)
    flow.server.loseAnswerOnce(ADD)
    await flow.press('Add book')
    await screen.findByRole('alert')
    await flow.press('Add book')
    await heading(NAME)
    const [first, second] = flow.server.sentTo(ADD)
    expect(second).toEqual(first)

    await flow.press('Your books')
    expect(await screen.findAllByText(NAME)).toHaveLength(1)
  })

  test('uses a new ID after the server refused it, and keeps the text', async () => {
    const flow = openFlow()
    await fillIn(flow)
    flow.server.refuseOnce(ADD, 'unavailable')
    await flow.press('Add book')
    expect(await screen.findByRole('alert')).toHaveTextContent('This isn’t available right now')
    expect(screen.getByRole('textbox', { name: 'Or paste the text' })).toHaveValue(TEXT)
    await flow.press('Add book')
    await heading(NAME)
    const [first, second] = ids(flow, ADD)
    expect(second).not.toBe(first)
  })

  test('from a PDF: only the words of the chosen pages are sent, and they survive another screen', async () => {
    const flow = openFlow()
    await flow.press('Your books')
    await flow.press('Add a book')
    await heading('Add a book')
    const pdf = makePdf([['Contents of this small book.'], [TEXT], ['The last page is about rivers.']])
    await flow.user.upload(screen.getByLabelText('PDF file'), new File([pdf], 'Monsoon_winds.pdf', { type: 'application/pdf' }))
    const from = await screen.findByRole('textbox', { name: 'From' })
    await flow.user.clear(from)
    await flow.user.type(from, '2')
    const to = screen.getByRole('textbox', { name: 'to' })
    await flow.user.clear(to)
    await flow.user.type(to, '2')

    await flow.press('Your books')
    await flow.press('Add a book')
    expect(await screen.findByRole('textbox', { name: 'From' })).toHaveValue('2')
    await flow.press('Add book')
    await heading(NAME)
    const [sent] = flow.server.sentTo(ADD)
    expect(sent?.body).toEqual({ client_request_id: sent?.id, title: NAME, text: TEXT })
  })

  test('is not offered again when it is saved but its page cannot be opened', async () => {
    const flow = openFlow()
    await fillIn(flow)
    flow.server.refuseOnce(PAGE, 'unavailable')
    await flow.press('Add book')
    expect(await screen.findByRole('alert')).toHaveTextContent('This isn’t available right now')
    expect(await heading('Your books')).toBeInTheDocument()
    expect(screen.getByText(NAME)).toBeInTheDocument()

    await flow.press('Add a book')
    expect(screen.getByRole('textbox', { name: 'Or paste the text' })).toHaveValue('')
  })

  test('keeps the text while the student looks at something else', async () => {
    const flow = openFlow()
    await fillIn(flow)
    await flow.press('Your books')
    await flow.press('Add a book')
    expect(screen.getByRole('textbox', { name: 'Or paste the text' })).toHaveValue(TEXT)
  })

  test('a page that is too short for a question says so', async () => {
    await addOwnBook('Warm air rises.')
    expect(screen.getByText(/can’t ask about this page/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: HIDE })).not.toBeInTheDocument()
  })
})

describe('a question about their own book', () => {
  test('asks for permission first, then hides the page and gives feedback from it', async () => {
    const flow = await addOwnBook()
    await flow.press(HIDE)
    await heading(ASK)
    for (const box of screen.getAllByRole('checkbox')) expect(box).not.toBeChecked()
    await allow(flow, OWN_BOOKS, WRITTEN)

    expect(await heading(OWN)).toHaveFocus()
    expect(flow.container.innerHTML).not.toContain('Warm air')
    await flow.write('Hot air goes up')
    await flow.press('Check answer')
    await heading(ONE_OF_TWO)
    expect(screen.getByText('Warm air rises over the land.')).toBeInTheDocument()
    expect(flow.container.innerHTML).not.toContain('Moist air')

    await flow.press('Try again')
    await flow.press('Check answer')
    await heading(ALL)
  })

  test('is not written without permission, and the student can keep reading', async () => {
    const flow = await addOwnBook()
    await flow.press(HIDE)
    await allow(flow, WRITTEN)
    expect(await heading(NAME)).toHaveFocus()
    expect(screen.getByText(TEXT)).toBeInTheDocument()
    expect(flow.server.sentTo(START)).toHaveLength(1)
  })

  test('is not marked without both permissions', async () => {
    const flow = await askAboutBook()
    await flow.write('Hot air')
    await flow.press('Check answer')
    await allow(flow, WRITTEN)
    await heading(ONE_OF_TWO)

    await flow.press('Your data')
    await flow.press('Change what you share')
    await flow.user.click(await screen.findByRole('checkbox', { name: OWN_BOOKS }))
    await flow.press('Save my choices')
    await flow.press('Go back')
    await flow.press('Try again')
    await flow.press('Check answer')
    expect(await heading(ASK)).toBeInTheDocument()
    expect(flow.attempts()).toHaveLength(1)
  })

  test('each permission is sent with its own ID', async () => {
    const flow = await askAboutBook(WRITTEN, VOICE)
    const [chapters] = flow.server.sentTo('PUT /sessions/current/chapter-consent')
    const [answers] = flow.server.sentTo('PUT /sessions/current/consent')
    expect(chapters?.body).toEqual({ chapter_processing: true })
    expect(answers?.body).toEqual({ text_assessment: true, speech: true })
    expect(chapters?.id).not.toBe(answers?.id)
  })

  test.each([
    ['no_question', 'couldn’t write a good question', false],
    ['generation_timeout', 'took too long', false],
    ['rate_limited', 'reached its limit', false],
    ['in_progress', 'still being written', true],
  ])('%s keeps the page readable, never repeats by itself, and the next press has the right ID', async (code, words, same) => {
    const flow = await addOwnBook()
    await elsewhere('PUT', '/sessions/current/chapter-consent', { chapter_processing: true })
    flow.server.refuseOnce(START, code)
    await flow.press(HIDE)
    expect(await screen.findByRole('alert')).toHaveTextContent(words)
    expect(screen.getByText(TEXT)).toBeInTheDocument()
    expect(flow.server.sentTo(START)).toHaveLength(1)

    await flow.press(HIDE)
    await heading(OWN)
    const [first, second] = ids(flow, START)
    expect(second === first).toBe(same)
  })

  test('is written once when the connection drops', async () => {
    const flow = await addOwnBook()
    await elsewhere('PUT', '/sessions/current/chapter-consent', { chapter_processing: true })
    flow.server.loseAnswerOnce(START)
    await flow.press(HIDE)
    await screen.findByRole('alert')
    await flow.press(HIDE)
    await heading(OWN)
    const [first, second] = flow.server.sentTo(START)
    expect(second).toEqual(first)
  })
})

describe('Ask me something else', () => {
  test('gives a new question and clears the answer', async () => {
    const flow = await askAboutBook(WRITTEN)
    await flow.write('Hot air')
    await flow.press('Ask me something else')
    expect(await heading(OTHER)).toHaveFocus()
    expect(answerBox()).toHaveValue('')
    expect(flow.server.sentTo(REPLACE)).toMatchObject([{ body: {} }])
  })

  test('keeps the question and the answer when it fails', async () => {
    const flow = await askAboutBook(WRITTEN)
    await flow.write('Hot air')
    flow.server.refuseOnce(REPLACE, 'no_question')
    await flow.press('Ask me something else')
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t write a good question')
    expect(await heading(OWN)).toBeInTheDocument()
    expect(answerBox()).toHaveValue('Hot air')

    await flow.press('Ask me something else')
    await heading(OTHER)
    const [first, second] = ids(flow, REPLACE)
    expect(second).not.toBe(first)
  })

  test('still counts an opened page as help', async () => {
    const flow = await askAboutBook(WRITTEN)
    await flow.press('Show in book')
    await screen.findByText(TEXT)
    await flow.press(HIDE)
    await flow.press('Ask me something else')
    await heading(OTHER)
    expect(button('Show in book')).toHaveAccessibleDescription(/You opened the book for this question/)
  })

  test('is not offered for the sample, or once an answer was checked', async () => {
    const flow = await askAboutBook(WRITTEN)
    await flow.write('Hot air')
    await flow.press('Check answer')
    await heading(ONE_OF_TWO)
    await flow.press('Try again')
    expect(screen.queryByRole('button', { name: 'Ask me something else' })).not.toBeInTheDocument()

    const sample = openFlow(connectTestServer())
    await sample.startQuestion()
    expect(screen.queryAllByRole('button', { name: 'Ask me something else' })).toHaveLength(0)
  })
})

describe('several books', () => {
  test('each question keeps its own half-written answer, also after a reload', async () => {
    const flow = await askAboutBook()
    await flow.write('Hot air')
    await flow.press('Your books')
    await flow.user.click(within(screen.getAllByRole('listitem')[1]!).getByRole('button', { name: 'Read' }))
    await heading(TITLE)
    await flow.press('Next page')
    await flow.press(HIDE)
    await heading(QUESTION)
    expect(answerBox()).toHaveValue('')
    await flow.write('Cold')

    const back = flow.reload()
    await heading('Welcome back')
    const [recent, older] = await screen.findAllByRole('button', { name: 'Continue the question' })
    expect(recent).toHaveAccessibleDescription(/The Science of Seeds ?, page 2/)
    await back.user.click(older!)
    await heading(OWN)
    expect(answerBox()).toHaveValue('Hot air')
    await back.press('Your books')
    await back.user.click((await screen.findAllByRole('button', { name: 'Continue the question' }))[1]!)
    await heading(QUESTION)
    expect(answerBox()).toHaveValue('Cold')
  })

  test('deleting a book needs a second press, and takes its question and draft with it', async () => {
    const flow = await askAboutBook()
    await flow.write('Hot air')
    await flow.press('Your books')
    await flow.press('Delete')
    // The test tool puts a space after the name. Browsers don't.
    expect(await screen.findByRole('heading', { name: /^Delete Monsoon winds ?\?$/ })).toHaveFocus()
    await flow.press('Keep the book')
    await flow.press('Delete')
    expect(flow.server.sentTo('DELETE /books/b1')).toEqual([])

    await flow.press('Yes, delete the book')
    expect(await heading('Your books')).toHaveFocus()
    expect(flow.container.innerHTML).not.toContain(NAME)
    expect(screen.queryByRole('button', { name: 'Continue the question' })).not.toBeInTheDocument()
    expect(sessionStorage).toHaveLength(0)
  })

  test('a book already deleted in another tab leaves without an error', async () => {
    const flow = await addOwnBook()
    await flow.press('Your books')
    await elsewhere('DELETE', '/books/b1')
    await flow.press('Delete')
    await flow.press('Yes, delete the book')
    await heading('Your books')
    expect(screen.queryByText(NAME)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('a book deleted while it is being read disappears at the next press', async () => {
    const flow = await addOwnBook()
    await elsewhere('DELETE', '/books/b1')
    await flow.press('Save my place')
    expect(await heading('Your books')).toBeInTheDocument()
    expect(flow.container.innerHTML).not.toContain('Warm air')
  })
})

describe('a question started in another tab', () => {
  test('keeps its page hidden, and says why, until the student chooses', async () => {
    const flow = openFlow()
    await heading(TITLE)
    await startElsewhere()
    await flow.press('Next page')
    expect(await screen.findByRole('alert')).toHaveTextContent('That page has an open question')
    expect(flow.container.innerHTML).not.toMatch(PAGE_TWO)
    expect(flow.server.sentTo('PUT /challenges/q1/source-view')).toEqual([])

    await flow.press('Show page 2')
    expect(await screen.findByText(PAGE_TWO)).toBeInTheDocument()
    expect(flow.server.sentTo('PUT /challenges/q1/source-view')).toHaveLength(1)
  })

  test('hides a page that is already on the screen when the student comes back to this tab', async () => {
    const flow = openFlow()
    await flow.press('Next page')
    await screen.findByText(PAGE_TWO)
    await startElsewhere()
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    expect(await screen.findByRole('alert')).toHaveTextContent('That page has an open question')
    expect(flow.container.innerHTML).not.toMatch(PAGE_TWO)
    expect(button('Continue the question')).toBeInTheDocument()
  })

  test('the page stays hidden when the books cannot be checked', async () => {
    const flow = openFlow()
    await heading(TITLE)
    flow.server.refuseOnce('GET /books', 'unavailable')
    await flow.press('Next page')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(flow.container.innerHTML).not.toMatch(PAGE_TWO)
  })
})
