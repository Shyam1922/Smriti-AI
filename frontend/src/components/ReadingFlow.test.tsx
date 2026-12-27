import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import partialAnswer from '../../../contracts/fixtures/v0.3/partial-answer.json'
import {
  ALL,
  answerBox,
  ATTEMPTS,
  button,
  heading,
  HINT,
  MARKER,
  ONE_OF_TWO,
  openFlow,
  PAGE_TWO,
  PERMISSION,
  QUESTION,
  TITLE,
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
  expect(server.sentTo('PUT /sessions/current/consent')).toMatchObject([
    { body: { text_assessment: true, speech: false } },
  ])

  await press('Try again')
  expect(screen.getByText(HINT)).toBeInTheDocument()
  expect(answerBox()).toHaveValue('Cold storage')
  await write(' and tests')
  await press('Check answer')

  await heading(ALL)
  expect(attempts()).toMatchObject([
    { challenge_id: 'q1', answer: 'Cold storage', source_viewed: false, feedback_language: 'en' },
    { challenge_id: 'q1', answer: 'Cold storage and tests', source_viewed: false, feedback_language: 'en' },
  ])
  expect(server.sentTo('PUT /sessions/current/consent')).toHaveLength(1)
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
  await press('Check answer')
  await heading(ONE_OF_TWO)
  expect(attempts().map(({ feedback_language }) => feedback_language)).toEqual(['hi', 'en'])
})

test('only what the student does on purpose keeps the session alive', async () => {
  const { startQuestion, write, checkAndAllow, press, server, attempts } = openFlow()
  await startQuestion()
  await write('Cold')
  await checkAndAllow()
  await press('Show in book')
  await press('Save my place')
  await screen.findByText('Your place is saved on page 2.')

  // The app looks for a page with a question by itself.
  for (const route of ['POST /sessions', 'GET /books/seed/pages/1', 'GET /books/seed/pages/2']) {
    expect(server.sentTo(route)).toMatchObject([{ id: null }])
  }
  // It looks these up as often as it needs.
  for (const route of ['GET /reader/open', 'GET /books']) {
    expect(new Set(server.sentTo(route).map(({ id }) => id))).toEqual(new Set([null]))
  }
  const deliberate = [
    'POST /challenges',
    'PUT /sessions/current/consent',
    ATTEMPTS,
    MARKER,
    'PUT /bookmarks/seed',
  ].flatMap(server.sentTo)
  expect(deliberate).toHaveLength(5)
  expect(new Set(deliberate.map(({ id }) => id)).size).toBe(5)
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
  const { startQuestion, write, checkAndAllow, press, attempts, server } = openFlow()
  await startQuestion()
  await write('Cold')
  await checkAndAllow()
  await press('Try again')
  await press('Check answer')
  await heading(ALL)

  // The question is finished, so opening the book no longer counts as help.
  await press('Back to the book')
  await screen.findByText(PAGE_TWO)
  expect(server.sentTo(MARKER)).toEqual([])

  await press('Ask me about this page')
  await heading(QUESTION)
  expect(answerBox()).toHaveValue('')
  expect(screen.queryByText(HINT)).not.toBeInTheDocument()
  expect(button('Show in book')).toHaveAccessibleDescription(/If you open the book first/)

  await write('New')
  await press('Check answer')
  await heading(ONE_OF_TWO)
  expect(attempts().at(-1)).toMatchObject({ challenge_id: 'q2', answer: 'New' })
})

test('each new screen puts the student at its heading, but the first one does not take focus', async () => {
  const { startQuestion, write, press, user } = openFlow()
  await heading(WELCOME)
  expect(document.body).toHaveFocus()

  await startQuestion()
  expect(await heading(QUESTION)).toHaveFocus()

  await write('Cold')
  await press('Check answer')
  expect(await heading(PERMISSION)).toHaveFocus()

  await user.click(screen.getByRole('checkbox', { name: 'Check my written answers' }))
  await press('Save my choices')
  expect(await heading(ONE_OF_TWO)).toHaveFocus()

  await press('Show in book')
  expect(await heading(TITLE)).toHaveFocus()
})

test('the sample notice stays above every screen', async () => {
  const { startQuestion, write, press, user } = openFlow()
  noticeIsShown()
  await startQuestion()
  noticeIsShown()
  await write('Cold')
  await press('Check answer')
  await heading(PERMISSION)
  noticeIsShown()
  await user.click(screen.getByRole('checkbox', { name: 'Check my written answers' }))
  await press('Save my choices')
  await heading(ONE_OF_TWO)
  noticeIsShown()
})
