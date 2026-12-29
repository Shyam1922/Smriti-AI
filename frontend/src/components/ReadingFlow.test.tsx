import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import partialAnswer from '../../../contracts/fixtures/v0.3/partial-answer.json'
import {
  ALL,
  answerBox,
  ATTEMPTS,
  CHECK,
  CONSENT,
  heading,
  HIDE,
  HINT,
  MARKER,
  MY_ANSWERS,
  ONE_OF_TWO,
  openFlow,
  PAGE_TWO,
  PERMISSION,
  QUESTION,
  TITLE,
  TRY,
  WELCOME,
} from '../test-flow'
import { connectTestServer } from '../test-server'

afterEach(() => vi.unstubAllGlobals())

const noticeIsShown = () => expect(screen.getByText('Sample data')).toBeInTheDocument()

test('a student reads, answers, gives permission once, uses the hint and remembers everything', async () => {
  const { startQuestion, write, checkAndAllow, press, attempts, server } = openFlow()
  await startQuestion()
  expect(screen.queryByText(HINT)).not.toBeInTheDocument()
  await write('Cold storage')
  await checkAndAllow()

  await heading(ONE_OF_TWO)
  // Not now, and then yes to both.
  const choices = [
    { body: { text_assessment: false, speech: false } },
    { body: { text_assessment: true, speech: true } },
  ]
  expect(server.sentTo(CONSENT)).toMatchObject(choices)

  await press('Try again')
  expect(screen.getByText(HINT)).toBeInTheDocument()
  expect(answerBox()).toHaveValue('Cold storage')
  await write(' and tests')
  await press(CHECK)

  await heading(ALL)
  expect(attempts()).toMatchObject([
    { challenge_id: 'q1', answer: 'Cold storage', source_viewed: false, feedback_language: 'en' },
    { challenge_id: 'q1', answer: 'Cold storage and tests', source_viewed: false, feedback_language: 'en' },
  ])
  expect(server.sentTo(CONSENT)).toHaveLength(2)
})

test('an answer in Hindi asks for feedback in Hindi, and an English one for English', async () => {
  const server = connectTestServer()
  const session = await (await fetch('/api/v1/sessions', { method: 'POST', body: '{}' })).json()
  server.replyOnce('POST /sessions', 200, { ...session, feedback_languages: ['en', 'hi'] })
  const { startQuestion, write, checkAndAllow, press, attempts } = openFlow(server)
  await startQuestion()
  await write('ठंड में बीज देर तक चलते हैं।')
  // The stand-in answers only in English, so this reply is given by hand.
  const { response } = partialAnswer
  server.replyOnce(ATTEMPTS, 200, { ...response, language: 'hi', hint: 'बीजों की जाँच क्यों होती है?' })
  await checkAndAllow()

  await heading('आपको 2 में से 1 बात याद रही')
  await press('Try again')
  expect(screen.getByText('संकेत')).toBeInTheDocument()
  expect(screen.getByText('बीजों की जाँच क्यों होती है?')).toHaveAttribute('lang', 'hi')

  await userEvent.clear(answerBox())
  await write('Cold storage and tests')
  await press(CHECK)
  await heading(ONE_OF_TWO)
  expect(attempts().map(({ feedback_language }) => feedback_language)).toEqual(['hi', 'en'])
})

test('only what the student does on purpose keeps the session alive', async () => {
  const { startQuestion, write, checkAndAllow, lookAtPage, press, server, attempts } = openFlow()
  await startQuestion()
  await write('Cold')
  await checkAndAllow()
  await lookAtPage()
  await press('Save my place')
  await screen.findByText('Your place is saved on page 2.')

  expect(server.sentTo('POST /sessions')).toMatchObject([{ id: null }])
  // The app looks these up by itself, as often as it needs.
  for (const route of ['GET /reader/open', 'GET /books']) {
    expect(new Set(server.sentTo(route).map(({ id }) => id))).toEqual(new Set([null]))
  }
  const deliberate = [
    'GET /books/seed/pages/1',
    'GET /books/seed/pages/2',
    'POST /challenges',
    CONSENT,
    ATTEMPTS,
    MARKER,
    'PUT /bookmarks/seed',
  ].flatMap(server.sentTo)
  expect(deliberate).toHaveLength(8)
  expect(new Set(deliberate.map(({ id }) => id)).size).toBe(8)
  expect(deliberate.every(({ id }) => id)).toBe(true)

  expect(server.sentTo(ATTEMPTS)[0]?.id).toBe(attempts()[0]?.client_request_id)
})

test('the page text is gone while the student answers, on the first try and on a retry', async () => {
  const { container, startQuestion, write, checkAndAllow, press } = openFlow()
  await startQuestion()
  expect(container.innerHTML).not.toMatch(PAGE_TWO)

  await write('Cold')
  await checkAndAllow()
  await heading(ONE_OF_TWO)
  expect(container.innerHTML).toContain('cool and dry')
  expect(container.innerHTML).not.toMatch(/Staff periodically|fresh crop/)

  await press('Try again')
  expect(container.innerHTML).not.toMatch(PAGE_TWO)
})

test('after every idea is remembered, the next question starts fresh', async () => {
  const { startQuestion, write, checkAndAllow, press, box, helpNote, attempts, server } = openFlow()
  await startQuestion()
  await write('Cold')
  await checkAndAllow()
  await press('Try again')
  await press(CHECK)
  await heading(ALL)

  // The question is finished, so opening the book no longer counts as help.
  await press('Read the page again')
  await screen.findByText(PAGE_TWO)
  expect(server.sentTo(MARKER)).toEqual([])

  await press(HIDE)
  await heading(QUESTION)
  expect(await box()).toHaveValue('')
  expect(screen.queryByText(HINT)).not.toBeInTheDocument()
  expect(await helpNote()).toMatch(/^Then Smriti asks you again in 10 minutes/)

  await write('New')
  await press(CHECK)
  await heading(ONE_OF_TWO)
  expect(attempts().at(-1)).toMatchObject({ challenge_id: 'q2', answer: 'New' })
})

test('each new screen puts the student at its heading, but the first one does not take focus', async () => {
  const { write, press, allow, lookAtPage } = openFlow()
  await heading(WELCOME)
  expect(document.body).toHaveFocus()

  await press(TRY)
  expect(await heading(TITLE)).toHaveFocus()
  await press('Next page')
  await press(HIDE)
  expect(await heading(PERMISSION)).toHaveFocus()

  await allow(MY_ANSWERS)
  expect(await heading(QUESTION)).toHaveFocus()

  await write('Cold')
  await press(CHECK)
  expect(await heading(ONE_OF_TWO)).toHaveFocus()

  await lookAtPage()
  expect(await heading(TITLE)).toHaveFocus()
})

test('the sample notice stays above every screen', async () => {
  const { startQuestion, write, press, allow } = openFlow()
  noticeIsShown()
  await startQuestion()
  noticeIsShown()
  await write('Cold')
  await press(CHECK)
  await heading(PERMISSION)
  noticeIsShown()
  await allow(MY_ANSWERS)
  await heading(ONE_OF_TWO)
  noticeIsShown()
})
