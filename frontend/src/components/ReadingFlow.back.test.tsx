import { screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  ALL,
  answerBox,
  ATTEMPTS,
  heading,
  MARKER,
  ONE_OF_TWO,
  openFlow,
  openReader,
  PAGE_TWO,
  PERMISSION,
  QUESTION,
  TITLE,
  WELCOME,
} from '../test-flow'
import { makePdf } from '../test-pdf'

afterEach(() => vi.unstubAllGlobals())

type Flow = ReturnType<typeof openFlow>

/** The browser's own button moves the focus a moment after the screen is drawn. */
const arriveAt = (name: string) => waitFor(() => expect(screen.getByRole('heading', { name })).toHaveFocus())

/** Both have to lead to the same screens. */
const ways: [string, (flow: Flow) => Promise<unknown>][] = [
  ['the Back button on the screen', (flow) => flow.press('Back')],
  ['the Back button of the browser', async () => window.history.back()],
]

describe.each(ways)('%s', (_name, goBack) => {
  test('goes from the question to the first screen, which has no Back button', async () => {
    const flow = openFlow()
    await flow.startQuestion()
    await goBack(flow)
    await arriveAt('Your books')
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()
  })

  test('goes through every step of adding a book, and nothing typed is lost', async () => {
    const flow = openFlow()
    await flow.press('Add a book')
    await flow.press('Paste the text instead')
    await flow.user.type(await screen.findByRole('textbox', { name: 'Text from your book' }), 'Warm air rises.')
    await goBack(flow)
    await heading('Add a book')

    const pdf = new File([makePdf([['Roots take in water from the soil.']])], 'Plants.pdf', { type: 'application/pdf' })
    await flow.user.upload(screen.getByLabelText('PDF file'), pdf)
    await screen.findByText('Which pages?')
    await goBack(flow)
    await screen.findByRole('button', { name: 'Go on with Plants' })
    await flow.press('Paste the text instead')
    expect(await screen.findByRole('textbox', { name: 'Text from your book' })).toHaveValue('Warm air rises.')
    await goBack(flow)
    await heading('Add a book')
    await goBack(flow)
    await arriveAt(WELCOME)
  })

  test('goes from the feedback to the question with its answer, and from there to the start', async () => {
    const flow = openFlow()
    await flow.startQuestion()
    await flow.write('Cold')
    await flow.checkAndAllow()
    await heading(ONE_OF_TWO)
    await goBack(flow)
    await heading(QUESTION)
    expect(answerBox()).toHaveValue('Cold')
    await goBack(flow)
    await heading('Your books')
  })

  test('never leads back to a finished question', async () => {
    const flow = openFlow()
    await flow.startQuestion()
    await flow.write('Cold')
    await flow.checkAndAllow()
    await flow.press('Try again')
    await flow.press('Check answer')
    await heading(ALL)
    await goBack(flow)
    await heading('Your books')
  })

  test('from the question to its own page keeps that page hidden until the student chooses', async () => {
    const flow = await openReader()
    await flow.press('Next page')
    await flow.press('Ask me about this page')
    await heading(QUESTION)
    await goBack(flow)
    await arriveAt(TITLE)
    expect(screen.getByRole('img', { name: 'Page 2 is hidden' })).toBeInTheDocument()
    expect(flow.container.innerHTML).not.toMatch(PAGE_TWO)
    expect(flow.server.sentTo(MARKER)).toEqual([])

    await flow.press('Continue the question')
    await heading(QUESTION)
    await goBack(flow)
    await flow.press('Show page 2')
    expect(await screen.findByText(PAGE_TWO)).toBeInTheDocument()
    expect(flow.server.sentTo(MARKER)).toHaveLength(1)
  })

  test('leaves the permission question without saving a choice', async () => {
    const flow = openFlow()
    await flow.startQuestion()
    await flow.write('Cold')
    await flow.press('Check answer')
    await heading(PERMISSION)
    await goBack(flow)
    await heading(QUESTION)
    expect(answerBox()).toHaveValue('Cold')
    expect(flow.server.sentTo('PUT /sessions/current/consent')).toEqual([])
  })

  test('waits while an answer is checked, and works again after that', async () => {
    const flow = openFlow()
    await flow.startQuestion()
    await flow.write('Cold')
    const release = flow.server.holdOnce(ATTEMPTS)
    await flow.checkAndAllow()
    await screen.findByText('Checking your answer…')
    await goBack(flow)
    await new Promise((done) => setTimeout(done, 50))
    expect(screen.getByRole('heading', { name: QUESTION })).toBeInTheDocument()

    release()
    await heading(ONE_OF_TWO)
    await goBack(flow)
    await heading(QUESTION)
  })
})

test('the browser skips screens that Smriti left in another way', async () => {
  const flow = openFlow()
  await flow.press('Add a book')
  await flow.press('Paste the text instead')
  await heading('Paste the text')
  await flow.press('Back')
  await flow.press('Back')
  await heading(WELCOME)
  await flow.startQuestion()
  window.history.back()
  await heading('Your books')
  await flow.press('Your data')
  await heading('Your data')
  window.history.back()
  await arriveAt('Your books')
})

test('each try at the same question adds no steps to go back through', async () => {
  const flow = openFlow()
  await flow.startQuestion()
  await flow.write('Cold')
  await flow.checkAndAllow()
  for (let times = 0; times < 3; times += 1) {
    await flow.press('Change my answer')
    await heading(QUESTION)
    expect(answerBox()).toHaveFocus()
    await flow.press('Back')
    await heading(ONE_OF_TWO)
  }
  await flow.press('Back')
  await heading('Your books')
})
