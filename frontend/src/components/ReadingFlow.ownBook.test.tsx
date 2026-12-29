import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  ALL,
  answerBox,
  button,
  CHECK,
  type Flow,
  heading,
  HIDE,
  KEEP_READING,
  MY_ANSWERS,
  MY_BOOKS,
  MY_VOICE,
  NOW,
  ONE_OF_TWO,
  openFlow,
  openReader,
  PAGE_TWO,
  QUESTION,
  TITLE,
  WELCOME,
} from '../test-flow'
import { makePdf } from '../test-pdf'
import { connectTestServer } from '../test-server'

afterEach(() => vi.unstubAllGlobals())

const TEXT = 'Warm air rises over the land. Moist air flows in from the sea. It brings rain.'
const NAME = 'Monsoon winds'
const OWN = 'What are the two main points on this page?'
const OTHER = 'How would you explain this page to a friend?'
const ASK = 'Can Sarvam AI help with your books?'
const PAGE = 'GET /books/b1/pages/1'
const ADD = 'POST /books'
const START = 'POST /challenges'
const REPLACE = 'POST /challenges/q1/replace'

const pasted = () => screen.getByRole('textbox', { name: 'Text from your book' })

async function fillIn(flow: Flow, text = TEXT, name = NAME) {
  await flow.goTo('My books')
  await flow.press('Add a book')
  await flow.press('Text I copied')
  await heading('Paste your text')
  fireEvent.change(screen.getByRole('textbox', { name: 'Name of the book' }), { target: { value: name } })
  fireEvent.change(pasted(), { target: { value: text } })
}
/** The server of a student who allowed everything earlier. */
async function allowAll() {
  const server = connectTestServer()
  await elsewhere('POST', '/sessions', {})
  await elsewhere('PUT', '/sessions/current/consent', { text_assessment: true, speech: true })
  await elsewhere('PUT', '/sessions/current/chapter-consent', { chapter_processing: true })
  return server
}
async function addOwnBook(text = TEXT, server = connectTestServer()) {
  const flow = openFlow(server)
  await fillIn(flow, text)
  await flow.press('Read it first')
  await heading(NAME)
  return flow
}
async function allow(flow: Flow, ...choices: string[]) {
  await heading(ASK)
  await flow.allow(...choices)
}
/** Has an open question about their own book, which can still be replaced. */
async function askAboutBook(...choices: string[]) {
  const flow = await addOwnBook()
  await flow.press(HIDE)
  await allow(flow, MY_BOOKS, ...choices)
  await heading(OWN)
  return flow
}
/** Asks for another question. It becomes possible a moment after the question arrived. */
async function askSomethingElse(flow: Flow) {
  await vi.waitFor(async () => {
    await flow.press('Help')
    if (screen.queryByRole('button', { name: 'Ask me something else' })) return
    await flow.press('Go back to my answer')
    throw new Error('another question is not offered')
  })
  await flow.press('Ask me something else')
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

describe('adding a book to read it first', () => {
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

  test('adds it once when the reply is lost', async () => {
    const flow = openFlow()
    await fillIn(flow)
    flow.server.loseAnswerOnce(ADD)
    await flow.press('Read it first')
    await screen.findByRole('alert')
    await flow.press('Read it first')
    await heading(NAME)
    const [first, second] = flow.server.sentTo(ADD)
    expect(second).toEqual(first)

    await flow.goTo('My books')
    expect(await screen.findAllByText(NAME)).toHaveLength(1)
  })

  test('uses a new ID after the server refused it, and keeps the text', async () => {
    const flow = openFlow()
    await fillIn(flow)
    flow.server.refuseOnce(ADD, 'unavailable')
    await flow.press('Read it first')
    expect(await screen.findByRole('alert')).toHaveTextContent('This isn’t available right now')
    expect(pasted()).toHaveValue(TEXT)
    await flow.press('Read it first')
    await heading(NAME)
    const [first, second] = ids(flow, ADD)
    expect(second).not.toBe(first)
  })

  test('from a PDF: only the words of the chosen pages are sent, and they survive another screen', async () => {
    const flow = openFlow()
    await flow.press('Use my own book')
    await heading('Where is your book?')
    const pdf = makePdf([['Contents of this small book.'], [TEXT], ['The last page is about rivers.']])
    await flow.user.upload(screen.getByLabelText('PDF file'), new File([pdf], 'Monsoon_winds.pdf', { type: 'application/pdf' }))
    const from = await screen.findByRole('textbox', { name: 'From' })
    await flow.user.clear(from)
    await flow.user.type(from, '2')
    const to = screen.getByRole('textbox', { name: 'to' })
    await flow.user.clear(to)
    await flow.user.type(to, '2')

    await flow.goTo('Home')
    await flow.press('Use my own book')
    await flow.press('Go on with Monsoon winds')
    expect(await screen.findByRole('textbox', { name: 'From' })).toHaveValue('2')
    await flow.press('Read it first')
    await heading(NAME)
    const [sent] = flow.server.sentTo(ADD)
    expect(sent?.body).toEqual({ client_request_id: sent?.id, title: NAME, text: TEXT })
  })

  test('is not offered again when it is saved but its page cannot be opened', async () => {
    const flow = openFlow()
    await fillIn(flow)
    flow.server.refuseOnce(PAGE, 'unavailable')
    await flow.press('Read it first')
    expect(await screen.findByRole('alert')).toHaveTextContent('This isn’t available right now')
    expect(await heading(KEEP_READING)).toBeInTheDocument()
    expect(screen.getByText(NAME)).toBeInTheDocument()

    await flow.press('Add a book')
    await flow.press('Text I copied')
    expect(pasted()).toHaveValue('')
  })

  test('keeps the text while the student looks at something else', async () => {
    const flow = openFlow()
    await fillIn(flow)
    await flow.goTo('Settings')
    await flow.goTo('My books')
    await flow.press('Add a book')
    await flow.press('Text I copied')
    expect(pasted()).toHaveValue(TEXT)
  })

  test('a page that is too short for a question says so', async () => {
    await addOwnBook('Warm air rises.')
    expect(screen.getByText(/can’t ask about this page/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: HIDE })).not.toBeInTheDocument()
  })
})

describe('adding a book to be asked about it', () => {
  const ASK_ME = 'Ask me questions'
  /** More than a page without any end of a sentence, which can't have a question. */
  const LONG = 'monsoon winds and rain '.repeat(60)
  const THREE_PAGES = 'Warm air rises over the land in summer. Moist air flows in. '.repeat(50)

  test('asks for permission, then goes straight to the question', async () => {
    const flow = openFlow()
    await fillIn(flow)
    await flow.press(ASK_ME)
    await allow(flow, MY_BOOKS, MY_ANSWERS)
    expect(await heading(OWN)).toHaveFocus()
    expect(screen.getByText('Page 1')).toBeInTheDocument()
    expect(flow.server.sentTo(ADD)).toHaveLength(1)
    // The app looks for the page by itself, so it isn't the student's own action.
    expect(ids(flow, PAGE)).toEqual([null])

    // The book is added, so Back doesn't offer to add it again.
    await flow.press('Back')
    expect(await heading('My books')).toHaveFocus()
    await flow.press('Home')
    expect(await heading(NOW)).toHaveFocus()
    expect(button('Continue the question')).toBeInTheDocument()
  })

  test('without permission, the book is saved and can be read', async () => {
    const flow = openFlow()
    await fillIn(flow)
    await flow.press(ASK_ME)
    await allow(flow)
    expect(await heading('My books')).toHaveFocus()
    expect(screen.getByText(NAME)).toBeInTheDocument()
    expect(flow.server.sentTo(START)).toHaveLength(1)
  })

  test('when the question cannot be written, the page opens and the student can ask again there', async () => {
    const flow = openFlow()
    await fillIn(flow)
    await flow.press(ASK_ME)
    await heading(ASK)
    flow.server.refuseOnce(START, 'generation_timeout')
    await allow(flow, MY_BOOKS)
    expect(await screen.findByRole('alert')).toHaveTextContent('took too long')
    expect(screen.getByRole('heading', { name: NAME })).toHaveFocus()
    expect(screen.getByText('Page 1 of 1')).toBeInTheDocument()

    // The next book needs no permission first, and ends in the same place.
    await fillIn(flow, TEXT, 'Second book')
    flow.server.refuseOnce(START, 'no_question')
    await flow.press(ASK_ME)
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t write a good question')
    await heading('Second book')
    await flow.press(HIDE)
    await heading(OWN)
    expect(flow.server.sentTo(ADD)).toHaveLength(2)
    await flow.press('Back')
    await flow.press('Back')
    expect(await heading('My books')).toBeInTheDocument()
  })

  test('starts at the first page that can have a question', async () => {
    const flow = openFlow()
    await fillIn(flow, `${LONG}\n\n${TEXT}`)
    await flow.press(ASK_ME)
    await allow(flow, MY_BOOKS)
    await heading(OWN)
    expect(screen.getByText('Page 2')).toBeInTheDocument()
    expect(flow.server.sentTo(START).at(-1)?.body).toMatchObject({ page: 2 })
  })

  test('opens the book and says why when no page can have one', async () => {
    const flow = openFlow()
    await fillIn(flow, 'Warm air rises.')
    await flow.press(ASK_ME)
    await heading(NAME)
    expect(screen.getByText(/can’t ask about this page/)).toBeInTheDocument()
    expect(flow.server.sentTo(START)).toEqual([])
  })

  const answerPageOne = async () => {
    const flow = openFlow()
    await fillIn(flow, THREE_PAGES)
    await flow.press(ASK_ME)
    await allow(flow, MY_BOOKS, MY_ANSWERS)
    await flow.write('Answer 1')
    await flow.press(CHECK)
    await heading(ONE_OF_TWO)
    return flow
  }

  test('goes on with the next page after the feedback, and ends at the last one', async () => {
    const flow = openFlow()
    await fillIn(flow, THREE_PAGES)
    await flow.press(ASK_ME)
    await allow(flow, MY_BOOKS, MY_ANSWERS)
    for (const page of [1, 2, 3]) {
      await screen.findByText(`Page ${page}`)
      expect(await flow.box()).toHaveValue('')
      await flow.write(`Answer ${page}`)
      await flow.press(CHECK)
      await heading(ONE_OF_TWO)
      if (page < 3) await flow.press('Next question')
    }
    expect(screen.queryByRole('button', { name: 'Next question' })).not.toBeInTheDocument()
    expect(flow.attempts().map(({ answer }) => answer)).toEqual(['Answer 1', 'Answer 2', 'Answer 3'])
  })

  test('goes on with a later page when one page is too hard to ask about', async () => {
    const flow = await answerPageOne()
    flow.server.refuseOnce(START, 'no_question')
    await flow.press('Next question')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('for page 2. Press Next question to go on with page 3.')
    // The feedback stays, and nothing is sent until the student presses again.
    await heading(ONE_OF_TWO)
    const pagesAsked = () => flow.server.sentTo(START).map(({ body }) => (body as { page: number }).page)
    // The first one only finds out that a permission is needed.
    expect(pagesAsked()).toEqual([1, 1, 2])
    flow.server.refuseOnce(START, 'no_question')
    await flow.press('Next question')
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('for page 3. Press Next question to ask once more'))
    await flow.press('Next question')
    expect(await screen.findByText('Page 3')).toBeInTheDocument()
    expect(pagesAsked()).toEqual([1, 1, 2, 3, 3])
  })

  test('asks about the same page again when writing took too long', async () => {
    const flow = await answerPageOne()
    flow.server.refuseOnce(START, 'generation_timeout')
    await flow.press('Next question')
    expect(await screen.findByRole('alert')).toHaveTextContent('took too long. Press Next question to ask once more')
    await flow.press('Next question')
    expect(await screen.findByText('Page 2')).toBeInTheDocument()
  })
})

describe('a question about their own book', () => {
  test('asks for permission first, then hides the page and gives feedback from it', async () => {
    const flow = await addOwnBook()
    await flow.press(HIDE)
    await heading(ASK)
    for (const choice of screen.getAllByRole('switch')) expect(choice).not.toBeChecked()
    await allow(flow, MY_BOOKS, MY_ANSWERS)

    expect(await heading(OWN)).toHaveFocus()
    expect(flow.container.innerHTML).not.toContain('Warm air')
    await flow.write('Hot air goes up')
    await flow.press(CHECK)
    await heading(ONE_OF_TWO)
    expect(screen.getByText('Warm air rises over the land.')).toBeInTheDocument()
    expect(flow.container.innerHTML).not.toContain('Moist air')

    await flow.press('Try again')
    await flow.press(CHECK)
    await heading(ALL)
  })

  test('is not written without permission, and the student can keep reading', async () => {
    const flow = await addOwnBook()
    await flow.press(HIDE)
    await allow(flow, MY_ANSWERS)
    expect(await heading(NAME)).toHaveFocus()
    expect(screen.getByText(TEXT)).toBeInTheDocument()
    expect(flow.server.sentTo(START)).toEqual([])
  })

  test('is not marked without both permissions', async () => {
    const flow = await askAboutBook()
    await flow.write('Hot air')
    await flow.press(CHECK)
    await allow(flow, MY_ANSWERS)
    await heading(ONE_OF_TWO)

    await flow.goTo('Settings')
    const books = await screen.findByRole('switch', { name: MY_BOOKS })
    await flow.user.click(books)
    await vi.waitFor(() => expect(books).not.toBeChecked())
    await flow.goTo('Home')
    await flow.press('Continue the question')
    await flow.press(CHECK)
    expect(await heading(ASK)).toBeInTheDocument()
    expect(flow.attempts()).toHaveLength(1)
  })

  test('each permission is sent with its own ID', async () => {
    const flow = await askAboutBook(MY_ANSWERS, MY_VOICE)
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
    const flow = await addOwnBook(TEXT, await allowAll())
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
    const flow = await addOwnBook(TEXT, await allowAll())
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
    const flow = await askAboutBook(MY_ANSWERS)
    await flow.write('Hot air')
    await askSomethingElse(flow)
    expect(await heading(OTHER)).toHaveFocus()
    expect(await flow.box()).toHaveValue('')
    expect(flow.server.sentTo(REPLACE)).toMatchObject([{ body: {} }])
  })

  test('keeps the question and the answer when it fails', async () => {
    const flow = await askAboutBook(MY_ANSWERS)
    await flow.write('Hot air')
    flow.server.refuseOnce(REPLACE, 'no_question')
    await askSomethingElse(flow)
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t write a good question')
    expect(await heading(OWN)).toBeInTheDocument()
    expect(answerBox()).toHaveValue('Hot air')

    await askSomethingElse(flow)
    await heading(OTHER)
    const [first, second] = ids(flow, REPLACE)
    expect(second).not.toBe(first)
  })

  test('still counts an opened page as help', async () => {
    const flow = await askAboutBook(MY_ANSWERS)
    await flow.lookAtPage()
    await screen.findByText(TEXT)
    await flow.press(HIDE)
    await askSomethingElse(flow)
    await heading(OTHER)
    expect(await flow.helpNote()).toMatch(/You looked at it for this question/)
  })

  test('is not offered for the sample, or once an answer was checked', async () => {
    const flow = await askAboutBook(MY_ANSWERS)
    await flow.write('Hot air')
    await flow.press(CHECK)
    await heading(ONE_OF_TWO)
    await flow.press('Try again')
    await flow.press('Help')
    expect(button('Look at the page')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ask me something else' })).not.toBeInTheDocument()
    flow.unmount()

    const sample = openFlow(connectTestServer())
    await sample.startQuestion()
    await sample.press('Help')
    expect(button('Look at the page')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ask me something else' })).not.toBeInTheDocument()
  })
})

describe('several books', () => {
  test('each question keeps its own half-written answer, also after a reload', async () => {
    const flow = await askAboutBook()
    await flow.write('Hot air')
    await flow.openBook(TITLE)
    await flow.press('Read')
    await flow.press('Next page')
    await flow.press(HIDE)
    await heading(QUESTION)
    expect(await flow.box()).toHaveValue('')
    await flow.write('Cold')

    const back = flow.reload()
    await heading(NOW)
    expect(button('Continue the question')).toHaveAccessibleDescription(/The Science of Seeds ?Page 2$/)
    await back.press('Finish your question')
    await heading(OWN)
    expect(answerBox()).toHaveValue('Hot air')
    await back.goTo('Home')
    await back.press('Finish your question')
    await heading(QUESTION)
    expect(answerBox()).toHaveValue('Cold')
  })

  test('deleting a book needs a second press, and takes its question and draft with it', async () => {
    const flow = await askAboutBook()
    await flow.write('Hot air')
    await flow.openBook(NAME)
    await flow.press('Delete this book')
    // The test tool puts a space after the name. Browsers don't.
    expect(await screen.findByRole('heading', { name: /^Delete Monsoon winds ?\?$/ })).toHaveFocus()
    await flow.press('Keep the book')
    await flow.press('Delete this book')
    expect(flow.server.sentTo('DELETE /books/b1')).toEqual([])

    await flow.press('Yes, delete the book')
    expect(await heading('My books')).toHaveFocus()
    expect(flow.container.innerHTML).not.toContain(NAME)
    await flow.press('Home')
    await heading(WELCOME)
    expect(screen.queryByRole('button', { name: 'Continue the question' })).not.toBeInTheDocument()
    expect(sessionStorage).toHaveLength(0)
  })

  test('a book already deleted in another tab leaves without an error', async () => {
    const flow = await addOwnBook()
    await flow.openBook(NAME)
    await elsewhere('DELETE', '/books/b1')
    await flow.press('Delete this book')
    await flow.press('Yes, delete the book')
    await heading('My books')
    expect(screen.queryByText(NAME)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('a book deleted while it is being read disappears at the next press', async () => {
    const flow = await addOwnBook()
    await elsewhere('DELETE', '/books/b1')
    await flow.press('Save my place')
    expect(await screen.findByRole('navigation')).toBeInTheDocument()
    expect(flow.container.innerHTML).not.toContain('Warm air')
  })
})

describe('a question started in another tab', () => {
  test('keeps its page hidden, and says why, until the student chooses', async () => {
    const flow = await openReader()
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
    const flow = await openReader()
    await flow.press('Next page')
    await screen.findByText(PAGE_TWO)
    await startElsewhere()
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    expect(await screen.findByRole('alert')).toHaveTextContent('That page has an open question')
    expect(flow.container.innerHTML).not.toMatch(PAGE_TWO)
    expect(button('Continue the question')).toBeInTheDocument()
  })

  test('the page stays hidden when the books cannot be checked', async () => {
    const flow = await openReader()
    flow.server.refuseOnce('GET /books', 'unavailable')
    await flow.press('Next page')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(flow.container.innerHTML).not.toMatch(PAGE_TWO)
  })
})
