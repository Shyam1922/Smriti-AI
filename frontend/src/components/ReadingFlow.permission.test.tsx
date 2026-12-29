import { screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  answerBox,
  CHECK,
  CONSENT,
  heading,
  HIDE,
  MY_ANSWERS,
  MY_BOOKS,
  MY_VOICE,
  ONE_OF_TWO,
  openFlow,
  PAGE_TWO,
  PERMISSION,
  QUESTION,
  TRY,
} from '../test-flow'

afterEach(() => vi.unstubAllGlobals())

const REFUSED = /You chose not to have your answers checked/
const CHAPTERS = 'PUT /sessions/current/chapter-consent'
const allSwitches = () => screen.getAllByRole('switch').map((one) => [one.textContent, one.getAttribute('aria-checked')])

/** From the first visit to the permission question, which comes before the first question. */
async function reachPermission() {
  const flow = openFlow()
  await flow.press(TRY)
  await flow.press('Next page')
  await flow.press(HIDE)
  await heading(PERMISSION)
  return flow
}

describe('permission', () => {
  test('comes before the first question, with every switch off and nothing sent', async () => {
    const { server } = await reachPermission()
    expect(allSwitches()).toEqual([
      ['My voiceSo I can speak my answers, and hear questions and feedback', 'false'],
      ['My answersSo they can be checked', 'false'],
    ])
    expect(server.sentTo('POST /challenges')).toEqual([])
    expect(server.sentTo(CONSENT)).toEqual([])
  })

  test('one press allows everything that is listed, and goes on to the question', async () => {
    const { press, write, server } = await reachPermission()
    await press('Yes, allow both')
    await heading(QUESTION)
    expect(server.sentTo(CONSENT)).toMatchObject([{ body: { text_assessment: true, speech: true } }])
    // Their own books weren't listed, so they weren't allowed either.
    expect(server.sentTo(CHAPTERS)).toEqual([])
    await write('Cold')
    await press(CHECK)
    await heading(ONE_OF_TWO)
  })

  test('once a switch was changed, the button saves only what the switches show', async () => {
    const { press, user, server } = await reachPermission()
    await user.click(screen.getByRole('switch', { name: MY_VOICE }))
    expect(screen.getByText('To have what you say checked, also switch on “My answers”.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Yes, allow/ })).not.toBeInTheDocument()
    await press('Save my choices')
    await heading(QUESTION)
    expect(server.sentTo(CONSENT)).toMatchObject([{ body: { text_assessment: false, speech: true } }])
  })

  test('switching one on and off again never turns into a yes to everything', async () => {
    const { press, user, server } = await reachPermission()
    await user.click(screen.getByRole('switch', { name: MY_ANSWERS }))
    await user.click(screen.getByRole('switch', { name: MY_ANSWERS }))
    await press('Save my choices')
    await heading(QUESTION)
    expect(server.sentTo(CONSENT)).toMatchObject([{ body: { text_assessment: false, speech: false } }])
  })

  test('refusing keeps the draft and reading, and sends no answer', async () => {
    const { press, write, lookAtPage, attempts } = await reachPermission()
    await press('Not now')
    await heading(QUESTION)
    expect(screen.getByText(REFUSED)).toBeInTheDocument()
    await write('Cold')
    await press(CHECK)
    await heading(PERMISSION)
    await press('Not now')
    await heading(QUESTION)
    expect(answerBox()).toHaveValue('Cold')

    await lookAtPage()
    expect(await screen.findByText(PAGE_TWO)).toBeInTheDocument()
    expect(attempts()).toEqual([])
  })

  test('a refusal is remembered after a reload, and checking asks again only when pressed', async () => {
    const { startQuestion, write, reload } = openFlow()
    await startQuestion()
    await write('Cold')

    const after = reload()
    await after.press('Continue the question')
    await screen.findByText(REFUSED)
    await after.write(' again')
    await after.checkAndAllow()
    await heading(ONE_OF_TWO)
    expect(after.attempts()).toMatchObject([{ answer: 'Cold again' }])
  })

  test('changing a refusal from the question does not send the draft', async () => {
    const { startQuestion, write, press, attempts } = openFlow()
    await startQuestion()
    await write('Cold')
    await press('Change this')
    await heading(PERMISSION)
    await press('Yes, allow both')
    await heading(QUESTION)
    expect(screen.queryByText(REFUSED)).not.toBeInTheDocument()
    expect(answerBox()).toHaveValue('Cold')
    expect(attempts()).toEqual([])
  })

  test('if the choices cannot be saved, nothing is sent and the student can press again', async () => {
    const { startQuestion, write, checkAndAllow, press, attempts, server } = openFlow()
    await startQuestion()
    await write('Cold')
    server.refuseOnce(CONSENT, 'internal_error')
    await checkAndAllow()
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side')
    expect(attempts()).toEqual([])

    await press('Yes, allow both')
    await heading(ONE_OF_TWO)
  })
})

describe('the switches in Settings', () => {
  test('show the saved choices, and each one is saved at once', async () => {
    const { startQuestion, goTo, user, server } = openFlow()
    await startQuestion()
    await goTo('Settings')
    // The student has no book of their own, so there is nothing to allow about those.
    expect(screen.queryByRole('switch', { name: MY_BOOKS })).not.toBeInTheDocument()
    const answers = screen.getByRole('switch', { name: MY_ANSWERS })
    expect(answers).not.toBeChecked()
    await user.click(answers)
    await vi.waitFor(() => expect(answers).toBeChecked())
    expect(server.sentTo(CONSENT).at(-1)?.body).toEqual({ text_assessment: true, speech: false })

    await user.click(screen.getByRole('switch', { name: MY_VOICE }))
    await vi.waitFor(() => expect(screen.getByRole('switch', { name: MY_VOICE })).toBeChecked())
    await user.click(answers)
    await vi.waitFor(() => expect(answers).not.toBeChecked())
    expect(server.sentTo(CONSENT).at(-1)?.body).toEqual({ text_assessment: false, speech: true })
    const ids = server.sentTo(CONSENT).map(({ id }) => id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  test('a switch that cannot be saved stays as it was, and says so', async () => {
    const { startQuestion, goTo, user, server } = openFlow()
    await startQuestion()
    await goTo('Settings')
    server.refuseOnce(CONSENT, 'unavailable')
    await user.click(screen.getByRole('switch', { name: MY_ANSWERS }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This isn’t available right now')
    expect(screen.getByRole('switch', { name: MY_ANSWERS })).not.toBeChecked()
  })
})
