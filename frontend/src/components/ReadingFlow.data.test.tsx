import { fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { answerBox, ATTEMPTS, button, heading, ONE_OF_TWO, openFlow, PAGE_TWO, PERMISSION, QUESTION, TITLE } from '../test-flow'
import { connectTestServer } from '../test-server'

afterEach(() => vi.unstubAllGlobals())

const DELETE = 'DELETE /sessions/current'
const START = 'POST /sessions'
const DATA = 'Your data'
const CONFIRM = 'Delete your data?'
const DELETED = 'Your data is deleted'
const yes = 'Yes, delete my data'

type Flow = ReturnType<typeof openFlow>

const buttonNames = () => screen.getAllByRole('button').map(({ textContent }) => textContent)

/** From an open question with a draft to the last question before deleting. */
async function draftThenConfirm(flow: Flow) {
  await flow.startQuestion()
  await flow.write('Cold')
  await flow.press(DATA)
  await flow.press('Delete my data')
  await heading(CONFIRM)
}

describe('your data', () => {
  const places: [string, string, (flow: Flow) => Promise<unknown>][] = [
    ['the book', TITLE, (flow) => flow.press('Next page')],
    ['an open question', QUESTION, (flow) => flow.startQuestion()],
    [
      'the permission question',
      PERMISSION,
      async (flow) => {
        await flow.startQuestion()
        await flow.write('Cold')
        await flow.press('Check answer')
      },
    ],
    [
      'feedback',
      ONE_OF_TWO,
      async (flow) => {
        await flow.startQuestion()
        await flow.write('Cold')
        await flow.checkAndAllow()
      },
    ],
  ]
  test.each(places)('opens from %s and goes back there, without deleting anything', async (_, title, arrive) => {
    const flow = openFlow()
    await arrive(flow)
    await heading(title)

    for (const leave of [['Go back'], ['Delete my data', 'Keep my data']]) {
      await flow.press(DATA)
      expect(await heading(DATA)).toHaveFocus()
      expect(screen.queryByRole('button', { name: DATA })).not.toBeInTheDocument()
      expect(flow.container.innerHTML).not.toMatch(PAGE_TWO)
      for (const name of leave) await flow.press(name)
      expect(await heading(title)).toHaveFocus()
    }
    expect(flow.server.sentTo(DELETE)).toEqual([])
  })

  test('opens from the first screen of a returning student', async () => {
    const flow = openFlow()
    await flow.startQuestion()
    const { press } = flow.reload()
    await heading('Welcome back')
    await press(DATA)
    await press('Go back')
    expect(await heading('Welcome back')).toHaveFocus()
  })

  test('keeps a half-written answer', async () => {
    const flow = openFlow()
    await draftThenConfirm(flow)
    await flow.press('Keep my data')
    await heading(QUESTION)
    expect(answerBox()).toHaveValue('Cold')
  })

  test('waits while an answer is being checked, so its feedback is not lost', async () => {
    const { startQuestion, write, checkAndAllow, press, server } = openFlow()
    await startQuestion()
    await write('Cold')
    const release = server.holdOnce(ATTEMPTS)
    await checkAndAllow()
    await screen.findByText('Checking your answer…')
    await press(DATA)
    expect(screen.queryByRole('heading', { name: DATA })).not.toBeInTheDocument()

    release()
    await heading(ONE_OF_TWO)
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
    expect(buttonNames()).toEqual(['Delete my data', 'Go back'])
    await press('Delete my data')
    await heading(CONFIRM)
    expect(buttonNames()).toEqual(['Keep my data', yes])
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
    const flow = openFlow()
    const { press, server, user } = flow
    await heading(TITLE)
    await press('Save my place')
    await flow.startQuestion()
    await flow.write('Cold')
    await flow.checkAndAllow()
    await heading(ONE_OF_TWO)
    const starts = server.sentTo(START).length
    await press(DATA)
    await press('Delete my data')
    await press(yes)

    await heading(DELETED)
    expect(screen.getAllByRole('button')).toEqual([button('Start again')])
    expect(server.sentTo(START)).toHaveLength(starts)

    await press('Start again')
    expect(await heading(TITLE)).toHaveFocus()
    expect(server.sentTo(START)).toHaveLength(starts + 1)
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
    expect(screen.queryByText(/Your place is saved/)).not.toBeInTheDocument()

    await flow.startQuestion()
    expect(answerBox()).toHaveValue('')
    expect(screen.queryByText('How do staff know the stored seeds are still usable?')).not.toBeInTheDocument()
    // Permission went too, so Smriti asks again before it sends an answer.
    await user.type(answerBox(), 'Dry')
    await press('Check answer')
    await heading(PERMISSION)
    expect(screen.getByRole('checkbox', { name: 'Check my written answers' })).not.toBeChecked()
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
    await heading(QUESTION)
    expect(answerBox()).toHaveValue('Cold')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    await flow.press(DATA)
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
