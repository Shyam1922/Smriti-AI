import { fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  answerBox,
  type Flow,
  heading,
  button,
  HIDE,
  HINT,
  ONE_OF_TWO,
  openFlow,
  openReader,
  PAGE_TWO,
  PERMISSION,
  QUESTION,
  TRY,
  WELCOME,
} from '../test-flow'
import { connectTestServer } from '../test-server'

afterEach(() => vi.unstubAllGlobals())

const DELETE = 'DELETE /sessions/current'
const START = 'POST /sessions'
const DATA = 'Settings'
const CONFIRM = 'Delete your data?'
const DELETED = 'Your data is deleted'
const yes = 'Yes, delete my data'

const buttonNames = () => screen.getAllByRole('button').map(({ textContent }) => textContent)

/** From an open question with a draft to the last question before deleting. */
async function draftThenConfirm(flow: Flow) {
  await flow.startQuestion()
  await flow.write('Cold')
  await flow.goTo(DATA)
  await flow.press('Delete my data')
  await heading(CONFIRM)
}

describe('your data', () => {
  test('is in Settings, next to what may be sent, and shows no text from a book', async () => {
    const flow = openFlow()
    await flow.startQuestion()
    await flow.goTo(DATA)
    expect(await heading(DATA)).toHaveFocus()
    expect(screen.getByRole('heading', { name: 'Your data' })).toBeInTheDocument()
    expect(screen.getByText('It deletes them 14 days after you last use it.')).toBeInTheDocument()
    expect(flow.container.innerHTML).not.toMatch(PAGE_TWO)
  })

  test.each([['Keep my data'], ['Back']])('%s deletes nothing, and a half-written answer is kept', async (name) => {
    const flow = openFlow()
    await draftThenConfirm(flow)
    await flow.press(name)
    expect(await heading(DATA)).toHaveFocus()
    expect(flow.server.sentTo(DELETE)).toEqual([])
    await flow.press('Home')
    await flow.press('Continue the question')
    await heading(QUESTION)
    expect(answerBox()).toHaveValue('Cold')
  })

  test('is not offered before the book has opened', async () => {
    const server = connectTestServer()
    server.refuseOnce('GET /reader/open', 'internal_error')
    openFlow(server)
    await screen.findByRole('alert')
    expect(screen.queryByRole('button', { name: DATA })).not.toBeInTheDocument()
  })
})

describe('deleting', () => {
  test('a double tap lands on Keep my data, because it replaces the button that was pressed', async () => {
    const { press } = openFlow()
    await press(DATA)
    await heading(DATA)
    expect(buttonNames()).toEqual(['Home', 'My books', 'Settings', 'Delete my data'])
    await press('Delete my data')
    await heading(CONFIRM)
    expect(buttonNames()).toEqual(['Back', 'Keep my data', yes])
  })

  test('the second click of a double tap never deletes, but the keyboard does', async () => {
    const flow = openFlow()
    await draftThenConfirm(flow)
    fireEvent.click(button(yes), { detail: 2 })
    expect(flow.server.sentTo(DELETE)).toEqual([])

    button(yes).focus()
    await flow.user.keyboard('{Enter}')
    await heading(DELETED)
  })

  test('says deleted only after the server agrees, and sends one request', async () => {
    const flow = openFlow()
    await draftThenConfirm(flow)
    expect(flow.server.sentTo(DELETE)).toEqual([])

    const release = flow.server.holdOnce(DELETE)
    await flow.press(yes)
    await flow.press(yes)
    await flow.press('Keep my data')
    expect(screen.getByText('Deleting your data…')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: CONFIRM })).toBeInTheDocument()
    expect(screen.queryByText(DELETED)).not.toBeInTheDocument()

    release()
    expect(await heading(DELETED)).toHaveFocus()
    expect(flow.server.sentTo(DELETE)).toHaveLength(1)
  })

  test('starts nothing new until the student does, and then carries nothing over', async () => {
    const flow = await openReader()
    const { press, server } = flow
    await press('Next page')
    await press(HIDE)
    await heading(QUESTION)
    await flow.write('Cold')
    await flow.checkAndAllow()
    await heading(ONE_OF_TWO)
    const starts = server.sentTo(START).length
    await flow.goTo(DATA)
    await press('Delete my data')
    await press(yes)

    await heading(DELETED)
    expect(screen.getAllByRole('button')).toEqual([button('Start again')])
    expect(server.sentTo(START)).toHaveLength(starts)

    await press('Start again')
    expect(await heading(WELCOME)).toHaveFocus()
    expect(server.sentTo(START)).toHaveLength(starts + 1)
    expect(screen.queryByText(/Your place is saved/)).not.toBeInTheDocument()

    // Permission went too, so Smriti asks again before the first question.
    await press(TRY)
    await press('Next page')
    await press(HIDE)
    await heading(PERMISSION)
    for (const choice of screen.getAllByRole('switch')) expect(choice).not.toBeChecked()
    await press('Not now')
    await heading(QUESTION)
    expect(await flow.box()).toHaveValue('')
    expect(screen.queryByText(HINT)).not.toBeInTheDocument()
    expect(flow.attempts()).toHaveLength(1)
  })

  test('if it fails, says so, keeps everything and works on the next press', async () => {
    const flow = openFlow()
    await draftThenConfirm(flow)
    flow.server.refuseOnce(DELETE, 'unavailable')
    await flow.press(yes)
    expect(await screen.findByRole('alert')).toHaveTextContent('This isn’t available right now')
    expect(screen.queryByText(DELETED)).not.toBeInTheDocument()

    await flow.press('Keep my data')
    await heading(DATA)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await flow.goTo('Home')
    await flow.press('Continue the question')
    await heading(QUESTION)
    expect(answerBox()).toHaveValue('Cold')

    await flow.goTo(DATA)
    await flow.press('Delete my data')
    await flow.press(yes)
    await heading(DELETED)
  })

  test('if the server’s answer is lost, does not claim success, and pressing again finishes it', async () => {
    const flow = openFlow()
    await draftThenConfirm(flow)
    flow.server.loseAnswerOnce(DELETE)
    await flow.press(yes)
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t connect')
    expect(screen.queryByText(DELETED)).not.toBeInTheDocument()

    await flow.press(yes)
    await heading(DELETED)
  })
})
