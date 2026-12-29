import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { button, type Flow, heading, HIDE, MY_ANSWERS, MY_BOOKS, openFlow, QUESTION } from '../test-flow'

afterEach(() => vi.unstubAllGlobals())

const DONT_KNOW = 'I don’t know'
const SHOWN = 'Here’s the answer'
const NEXT = 'Next question'
const TRY_IT = 'Hide it and let me try'
const ANSWER = 'POST /challenges/q1/answer'
const START = 'POST /challenges'
const OWN = 'What are the two main points on this page?'
const FIRST = 'The first point of this page, in simple words.'

const ids = ({ server }: Flow, route: string) => server.sentTo(route).map(({ id }) => id)

/** Long enough for a page of its own. */
const page = (word: string) => `${word} air rises over the land. ${'It moves on slowly. '.repeat(40)}`

/** The first question about an own book with two pages. */
async function askAboutTwoPages(...choices: string[]) {
  const flow = openFlow()
  await flow.goTo('My books')
  await flow.press('Add a book')
  await flow.press('Text I copied')
  await heading('Paste your text')
  fireEvent.change(screen.getByRole('textbox', { name: 'Name of the book' }), { target: { value: 'Winds' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Text from your book' }), {
    target: { value: `${page('Warm')}\n\n${page('Cold')}` },
  })
  await flow.press('Read it first')
  await heading('Winds')
  await flow.press(HIDE)
  await flow.allow(MY_BOOKS, ...choices)
  await heading(OWN)
  return flow
}

describe('a student who doesn’t know the answer', () => {
  test('sees both parts of it with the sentences of the book, without a mark', async () => {
    const flow = openFlow()
    await flow.startQuestion()
    expect(document.body).not.toHaveTextContent('Storage slows ageing or keeps seeds usable longer.')
    await flow.press(DONT_KNOW)
    expect(await heading(SHOWN)).toHaveFocus()
    expect(screen.getByText(QUESTION)).toBeInTheDocument()
    expect(screen.getByText('Storage slows ageing or keeps seeds usable longer.')).toBeInTheDocument()
    expect(screen.getByText('Tests check whether seeds can still grow.')).toBeInTheDocument()
    expect(screen.getByText('A seed bank keeps seeds cool and dry to slow ageing.')).toBeInTheDocument()
    // They said no to the checking, and nothing was sent for it.
    expect(flow.attempts()).toEqual([])
    const [sent] = flow.server.sentTo(ANSWER)
    expect(sent).toMatchObject({ body: {}, id: expect.stringMatching(/./) })
  })

  test('goes to their books after the last page', async () => {
    const flow = openFlow()
    await flow.startQuestion()
    await flow.press(DONT_KNOW)
    await heading(SHOWN)
    expect(screen.queryByRole('button', { name: NEXT })).not.toBeInTheDocument()
    await flow.press('Go to my books')
    await heading('My books')
  })

  test('goes on with the next page, and Back doesn’t show the old answer', async () => {
    const flow = await askAboutTwoPages(MY_ANSWERS)
    await flow.press(DONT_KNOW)
    await screen.findByText(FIRST)
    await flow.press(NEXT)
    await screen.findByText('Page 2')
    expect(flow.server.sentTo(START).at(-1)?.body).toMatchObject({ page: 2 })
    expect(screen.queryByText(FIRST)).not.toBeInTheDocument()
    await flow.press('Back')
    await waitFor(() => expect(screen.queryByText('Page 2')).not.toBeInTheDocument())
    expect(screen.queryByText(FIRST)).not.toBeInTheDocument()
  })

  test('can go on with a later page after one without a good question', async () => {
    const flow = await askAboutTwoPages()
    await flow.press(DONT_KNOW)
    await heading(SHOWN)
    flow.server.refuseOnce(START, 'no_question')
    await flow.press(NEXT)
    expect(await screen.findByRole('alert')).toHaveTextContent('Smriti couldn’t write a good question for page 2.')
    expect(screen.getByText(FIRST)).toBeInTheDocument()
    await flow.press(NEXT)
    await screen.findByText('Page 2')
  })
})

describe('trying after seeing the answer', () => {
  test('hides it again, keeps the words, and says when Smriti asks again', async () => {
    const flow = openFlow()
    await flow.startQuestion()
    await flow.write('cold')
    await flow.press(DONT_KNOW)
    await heading(SHOWN)
    await flow.press(TRY_IT)
    await heading(QUESTION)
    expect(await flow.box()).toHaveValue('cold')
    expect(document.body).not.toHaveTextContent('Storage slows ageing or keeps seeds usable longer.')
    expect(await flow.helpNote()).toBe('You looked at it for this question, so Smriti asks you again in 10 minutes.')
    // Back leads past the answer, too.
    await flow.press('Back')
    await waitFor(() => expect(screen.queryByRole('heading', { name: QUESTION })).not.toBeInTheDocument())
    expect(document.body).not.toHaveTextContent('Storage slows ageing or keeps seeds usable longer.')
  })

  test('sends the answer as one with help', async () => {
    const flow = openFlow()
    await flow.startQuestion()
    await flow.press(DONT_KNOW)
    await heading(SHOWN)
    await flow.press(TRY_IT)
    await flow.write('cold slows ageing')
    await flow.checkAndAllow()
    await waitFor(() => expect(flow.attempts()).toHaveLength(1))
    expect(flow.attempts()[0]).toMatchObject({ source_viewed: true })
  })
})

test('a problem keeps the question, and another press is the same request', async () => {
  const flow = openFlow()
  await flow.startQuestion()
  flow.server.loseAnswerOnce(ANSWER)
  await flow.press(DONT_KNOW)
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(button(DONT_KNOW)).toBeInTheDocument()
  await flow.press(DONT_KNOW)
  await heading(SHOWN)
  const [first, second] = ids(flow, ANSWER)
  expect(second).toBe(first)
})

test('two quick presses ask once', async () => {
  const flow = openFlow()
  await flow.startQuestion()
  const release = flow.server.holdOnce(ANSWER)
  await flow.press(DONT_KNOW)
  await flow.press(DONT_KNOW)
  release()
  await heading(SHOWN)
  expect(flow.server.sentTo(ANSWER)).toHaveLength(1)
})
