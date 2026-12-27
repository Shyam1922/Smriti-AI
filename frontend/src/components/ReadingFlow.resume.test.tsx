import { screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ALL, answerBox, button, heading, MARKER, ONE_OF_TWO, openFlow, PAGE_TWO, QUESTION, TITLE } from '../test-flow'
import { connectTestServer } from '../test-server'

afterEach(() => vi.unstubAllGlobals())

const QUESTIONS = 'POST /challenges'
const LOAD_PAGE_TWO = 'GET /books/seed/pages/2'
const DUE = 'Your review is due now'
const OPEN = 'You left a question open'

type Flow = ReturnType<typeof openFlow>

/** What another tab does, without this one knowing. */
const post = (path: string, body: object) => fetch(`/api/v1${path}`, { method: 'POST', body: JSON.stringify(body) })

/** What was asked for with each new or continued question. */
const askedFor = ({ server }: Flow) => server.sentTo(QUESTIONS).map(({ body }) => (body as { review_of: string | null }).review_of)

/** Comes back with a question open, and page 2 saved if asked. */
async function leaveQuestionOpen({ save = false } = {}) {
  const flow = openFlow()
  if (save) {
    await flow.press('Next page')
    await screen.findByText(PAGE_TWO)
    await flow.press('Save my place')
    await screen.findByText('Your place is saved on page 2.')
    await flow.press('Hide the page and answer')
    await heading(QUESTION)
  } else {
    await flow.startQuestion()
  }
  const back = flow.reload()
  await screen.findByText(OPEN)
  return back
}

/** Comes back after one partial answer, once its review is due. */
async function returnForReview() {
  const flow = openFlow()
  await flow.startQuestion()
  await flow.write('Cold')
  await flow.checkAndAllow()
  await heading(ONE_OF_TWO)
  flow.server.skipMinutes(10)
  const back = flow.reload()
  await screen.findByText(DUE)
  return back
}

describe('a question left open', () => {
  test('is offered without loading any page or counting as activity', async () => {
    const flow = openFlow()
    await flow.startQuestion()
    const before = flow.server.sentTo(LOAD_PAGE_TWO).length
    const { container, server } = flow.reload()

    expect(await screen.findByText(OPEN)).toBeInTheDocument()
    expect(screen.getByText(QUESTION)).toBeInTheDocument()
    expect(container.innerHTML).not.toMatch(PAGE_TWO)
    expect(server.sentTo('GET /books/seed/pages/1')).toHaveLength(1)
    expect(server.sentTo(LOAD_PAGE_TWO)).toHaveLength(before)
    expect(server.sentTo('GET /reader/open').at(-1)?.id).toBeNull()
    expect(document.body).toHaveFocus()
  })

  test('continues as the same question', async () => {
    const flow = await leaveQuestionOpen()
    await flow.press('Continue the question')
    expect(await heading(QUESTION)).toHaveFocus()
    expect(answerBox()).toHaveValue('')
    expect(askedFor(flow)).toEqual([null, null])
    expect(flow.server.sentTo(MARKER)).toHaveLength(0)
  })

  test('can wait while the student reads page 1, with its own page still hidden', async () => {
    const flow = await leaveQuestionOpen()
    await flow.press('Read')
    expect(await heading(TITLE)).toHaveFocus()
    expect(button('Show page 2')).toHaveAccessibleDescription(/10 minutes instead of 24 hours/)
    expect(screen.queryByRole('button', { name: 'Next page' })).not.toBeInTheDocument()

    // The passage for the feedback is loaded, though another page was open.
    await flow.press('Continue the question')
    await heading(QUESTION)
    await flow.write('Cold')
    await flow.checkAndAllow()
    await heading(ONE_OF_TWO)
    expect(flow.container.innerHTML).toContain('cool and dry')
    expect(flow.container.innerHTML).not.toContain('Staff periodically')
    expect(flow.attempts()).toMatchObject([{ source_viewed: false }])
  })
})

describe('opening the hidden page', () => {
  test.each([
    ['from the card', true, ['Show page 2']],
    ['by turning the page', false, ['Read', 'Show page 2']],
  ])('%s is saved first, and then counts as help', async (_name, save, presses) => {
    const flow = await leaveQuestionOpen({ save })
    const loads = flow.server.sentTo(LOAD_PAGE_TWO).length
    const release = flow.server.holdOnce(MARKER)
    for (const name of presses) await flow.press(name)

    await screen.findByText('Opening the book…')
    expect(flow.server.sentTo(LOAD_PAGE_TWO)).toHaveLength(loads)
    expect(flow.container.innerHTML).not.toMatch(PAGE_TWO)

    release()
    expect(await screen.findByText(PAGE_TWO)).toBeInTheDocument()
    await flow.press('Hide the page and answer')
    await heading(QUESTION)
    await flow.write('Cold')
    await flow.checkAndAllow()
    await heading(ONE_OF_TWO)
    expect(flow.attempts()).toMatchObject([{ source_viewed: true }])
  })

  test('fails safely: if the help cannot be saved, the page stays hidden', async () => {
    const flow = await leaveQuestionOpen({ save: true })
    const loads = flow.server.sentTo(LOAD_PAGE_TWO).length
    flow.server.refuseOnce(MARKER, 'unavailable')
    await flow.press('Show page 2')

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(flow.server.sentTo(LOAD_PAGE_TWO)).toHaveLength(loads)
    expect(flow.container.innerHTML).not.toMatch(PAGE_TWO)

    await flow.press('Show page 2')
    expect(await screen.findByText(PAGE_TWO)).toBeInTheDocument()
    const [first, second] = flow.server.sentTo(MARKER)
    expect(second?.id).toBe(first?.id)
  })

  test('is free when the question was finished somewhere else', async () => {
    const flow = await leaveQuestionOpen({ save: true })
    flow.server.refuseOnce(MARKER, 'challenge_closed')
    await flow.press('Show page 2')

    expect(await screen.findByText(PAGE_TWO)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('a review', () => {
  test('is shown once when its question is still open, and starts a new question', async () => {
    const flow = await returnForReview()
    expect(screen.queryByText(OPEN)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Continue the question' })).not.toBeInTheDocument()

    await flow.press('Start the review')
    await heading(QUESTION)
    expect(askedFor(flow)).toEqual([null, 'q1'])
    expect(answerBox()).toHaveValue('')
    expect(screen.queryByText('Hint')).not.toBeInTheDocument()

    await flow.write('Cold')
    await flow.press('Check answer')
    await heading(ONE_OF_TWO)
    expect(flow.attempts()).toMatchObject([{ challenge_id: 'q1' }, { challenge_id: 'q2', source_viewed: false }])
  })

  test('is not repeated once it has been answered', async () => {
    const flow = await returnForReview()
    await flow.press('Start the review')
    await heading(QUESTION)
    await flow.write('Cold')
    await flow.press('Check answer')
    await heading(ONE_OF_TWO)
    await flow.press('Show in book')
    await screen.findByText(PAGE_TWO)
    await flow.press('Hide the page and answer')
    await heading(QUESTION)
    expect(askedFor(flow)).toEqual([null, 'q1', null])
  })

  test('also starts from its page, after reading it freely when no question is open', async () => {
    const flow = openFlow()
    await flow.startQuestion()
    await flow.write('Cold')
    await flow.checkAndAllow()
    await flow.press('Try again')
    await flow.press('Check answer')
    await heading(ALL)
    flow.server.skipMinutes(24 * 60)

    const back = flow.reload()
    await screen.findByText(DUE)
    await back.press('Read')
    await back.press('Next page')
    await screen.findByText(PAGE_TWO)
    expect(back.server.sentTo(MARKER)).toHaveLength(0)
    await back.press('Hide the page and answer')
    await heading(QUESTION)
    expect(askedFor(back)).toEqual([null, 'q1'])
  })

  test('that is not due yet shows its time and leaves the question as it was', async () => {
    const flow = openFlow()
    await flow.startQuestion()
    await flow.write('Cold')
    await flow.checkAndAllow()
    await heading(ONE_OF_TWO)
    expect(screen.getByText(/^Next review: (today|tomorrow) at /)).toBeInTheDocument()

    flow.server.skipMinutes(9)
    flow.reload()
    expect(await screen.findByText(OPEN)).toBeInTheDocument()
    expect(screen.getByText(/^Next review: (today|tomorrow) at /)).toBeInTheDocument()
    expect(screen.queryByText(DUE)).not.toBeInTheDocument()
  })

  test('already answered in another tab is explained, and the question can still be continued', async () => {
    const flow = await returnForReview()
    await post('/challenges', { book_id: 'seed', page: 2, review_of: 'q1' })
    await post('/attempts', { challenge_id: 'q2', client_request_id: 'other-tab', answer: 'Cold' })
    await flow.press('Start the review')
    expect(await screen.findByRole('alert')).toHaveTextContent('This review isn’t due yet.')

    await flow.press('Continue the question')
    await heading(QUESTION)
    expect(askedFor(flow)).toEqual([null, 'q1', 'q1', null])
  })

  test('keeps the same question and its help after an unclear answer', async () => {
    const server = connectTestServer()
    const flow = openFlow(server)
    await heading(TITLE)
    // The stand-in never gives an unclear result, so these two replies follow the contract.
    const question = { challenge_id: 'q2', question: QUESTION, language: 'en', source_viewed: true }
    server.replyOnce('GET /reader/open', 200, {
      book: { book_id: 'seed', title: TITLE, language: 'en', total_pages: 2 },
      bookmark: null,
      due_reviews: [{ challenge_id: 'q2', book_id: 'seed', page: 2, due_at: '2026-12-25T10:12:00+05:30' }],
      next_review_at: '2026-12-25T10:12:00+05:30',
      open_challenge: { ...question, book_id: 'seed', page: 2 },
    })
    server.replyOnce('GET /books', 200, {
      books: [
        {
          book: { book_id: 'seed', title: TITLE, language: 'en', total_pages: 2 },
          kind: 'sample',
          bookmark: null,
          open_challenges: [{ ...question, book_id: 'seed', page: 2 }],
        },
      ],
      chapter_processing: null,
      replaceable_ids: [],
    })
    const back = flow.reload()
    await screen.findByText(DUE)
    expect(screen.queryByText(OPEN)).not.toBeInTheDocument()

    server.replyOnce(QUESTIONS, 200, question)
    await back.press('Start the review')
    await heading(QUESTION)
    expect(askedFor(back)).toEqual(['q2'])
    expect(button('Show in book')).toHaveAccessibleDescription(/You opened the book for this question/)
  })

  test('is started once when the connection drops', async () => {
    const flow = await returnForReview()
    flow.server.loseAnswerOnce(QUESTIONS)
    await flow.press('Start the review')
    await screen.findByRole('alert')
    await flow.press('Start the review')
    await heading(QUESTION)
    const [, first, second] = flow.server.sentTo(QUESTIONS)
    expect(second).toEqual(first)
  })
})

test('a session that ended while the card was open starts again at page 1', async () => {
  const flow = await leaveQuestionOpen({ save: true })
  await fetch('/api/v1/sessions/current', { method: 'DELETE' })
  await flow.press('Continue the question')
  await flow.press('Start a new session')

  expect(await heading(TITLE)).toHaveFocus()
  expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
  expect(screen.queryByText(/Your place is saved/)).not.toBeInTheDocument()
})
