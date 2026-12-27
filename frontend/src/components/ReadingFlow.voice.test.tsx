import { screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { answerBox, ATTEMPTS, button, heading, ONE_OF_TWO, openFlow, PERMISSION, QUESTION } from '../test-flow'
import { connectMicrophone } from '../test-microphone'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const HEAR = 'POST /speech/transcribe'
const SPEAK = 'POST /speech/synthesize'
const VOICE = 'Answer by voice'
const LISTEN = 'Listen to the feedback'
const AGAIN = 'Send the recording again'
const WORDS = 'Thandi aur dry jagah mein seeds zyada time tak chalenge.'

type Flow = ReturnType<typeof openFlow>

const audioIn = (sent?: { body: unknown }) => (sent?.body instanceof FormData ? sent.body.get('audio') : null)

async function allowVoice({ press, user }: Flow) {
  await user.click(await screen.findByRole('checkbox', { name: 'Let me use my voice' }))
  await press('Save my choices')
}

/** An open question, with voice allowed and a working microphone. */
async function readyToSpeak(channels?: number[][]) {
  const microphone = connectMicrophone(channels)
  const flow = openFlow()
  await flow.startQuestion()
  await flow.press(VOICE)
  await allowVoice(flow)
  await heading(QUESTION)
  return { ...flow, microphone }
}

const player = () => screen.findByLabelText<HTMLAudioElement>('Feedback read aloud')

async function getFeedback() {
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  const flow = openFlow()
  await flow.startQuestion()
  await flow.write('Cold')
  await flow.checkAndAllow()
  await heading(ONE_OF_TWO)
  return { ...flow, play }
}

describe('answering by voice', () => {
  test('when voice is off, it says to type, and a typed answer still works', async () => {
    const flow = await readyToSpeak()
    flow.server.refuseOnce(HEAR, 'unavailable')
    await flow.press(VOICE)
    await flow.press('Stop')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Voice isn’t available right now. Type your answer instead.',
    )
    expect(flow.microphone.isOn()).toBe(false)
    await flow.write('Cold')
    await flow.checkAndAllow()
    await heading(ONE_OF_TWO)
  })

  test('asks first, then puts the words in the box for the student to check', async () => {
    const microphone = connectMicrophone()
    const flow = openFlow()
    const { press, server, user } = flow
    await flow.startQuestion()
    await press(VOICE)
    await heading(PERMISSION)
    expect(screen.getByRole('checkbox', { name: 'Let me use my voice' })).not.toBeChecked()
    await allowVoice(flow)
    await heading(QUESTION)
    // Permission alone never turns the microphone on.
    expect(microphone.getUserMedia).not.toHaveBeenCalled()

    await press(VOICE)
    await press('Stop')
    await waitFor(() => expect(answerBox()).toHaveValue(WORDS))
    expect(microphone.isOn()).toBe(false)
    expect(screen.getByText(/Fix any mistakes, then check your answer/)).toBeInTheDocument()
    expect(button(VOICE)).toHaveFocus()

    const sent = server.sentTo(HEAR)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.id).toMatch(/^[\w-]{1,64}$/)
    expect(audioIn(sent[0])).toMatchObject({ type: 'audio/wav', size: 48 })
    // Nothing is checked until the student presses the button.
    expect(server.sentTo(ATTEMPTS)).toEqual([])

    await user.type(answerBox(), ' Aur test.')
    await flow.checkAndAllow()
    await heading(ONE_OF_TWO)
    expect(flow.attempts()).toMatchObject([{ answer: `${WORDS} Aur test.` }])
  })

  test('adds to what was typed or said before', async () => {
    const { press, write } = await readyToSpeak()
    await write('Cold. ')
    for (const expected of [`Cold. ${WORDS}`, `Cold. ${WORDS} ${WORDS}`]) {
      await press(VOICE)
      await press('Stop')
      await waitFor(() => expect(answerBox()).toHaveValue(expected))
    }
  })

  test('saying no to voice keeps typing and leaves the microphone off', async () => {
    const microphone = connectMicrophone()
    const { startQuestion, press, write, server } = openFlow()
    await startQuestion()
    await write('Cold')
    await press(VOICE)
    await press('Save my choices')
    await heading(QUESTION)
    expect(answerBox()).toHaveValue('Cold')
    expect(microphone.getUserMedia).not.toHaveBeenCalled()
    expect(server.sentTo(HEAR)).toEqual([])
  })

  test('the answer cannot be checked while the student is still speaking', async () => {
    const { press, write, server } = await readyToSpeak()
    await write('Cold')
    await press(VOICE)
    await screen.findByRole('button', { name: 'Stop' })
    expect(button('Check answer')).toHaveAttribute('aria-disabled', 'true')
    await press('Check answer')
    expect(screen.queryByRole('heading', { name: PERMISSION })).not.toBeInTheDocument()

    await press('Stop')
    await waitFor(() => expect(answerBox()).toHaveValue(`Cold ${WORDS}`))
    expect(button('Check answer')).toHaveAttribute('aria-disabled', 'false')
    expect(server.sentTo(ATTEMPTS)).toEqual([])
  })

  test('a blocked microphone is explained, and nothing is sent', async () => {
    const { press, microphone, write, server } = await readyToSpeak()
    microphone.refuse('NotAllowedError')
    await press(VOICE)
    expect(await screen.findByRole('alert')).toHaveTextContent('Smriti can’t use your microphone')
    expect(server.sentTo(HEAR)).toEqual([])
    await write('Cold')
    expect(answerBox()).toHaveValue('Cold')
  })

  test('silence is noticed here, so it is not sent and costs nothing', async () => {
    const { press, server } = await readyToSpeak([[0, 0]])
    await press(VOICE)
    await press('Stop')
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t hear anything')
    expect(server.sentTo(HEAR)).toEqual([])
    expect(button(VOICE)).toHaveAttribute('aria-disabled', 'false')
  })

  test.each([['Show in book'], ['Your data'], ['Change what you share']])(
    'leaving with %s turns the microphone off and throws the recording away',
    async (name) => {
      const { press, microphone, server } = await readyToSpeak()
      await press(VOICE)
      await screen.findByRole('button', { name: 'Stop' })
      expect(microphone.isOn()).toBe(true)
      await press(name)
      await waitFor(() => expect(microphone.isOn()).toBe(false))
      expect(server.sentTo(HEAR)).toEqual([])
    },
  )

  test('leaving before the browser gets its answer never leaves the microphone on', async () => {
    const { press, microphone } = await readyToSpeak()
    const allow = microphone.holdQuestion()
    await press(VOICE)
    await screen.findByText('Waiting for your microphone…')
    await press('Your data')
    await heading('Your data')
    allow()
    await waitFor(() => expect(microphone.getUserMedia).toHaveBeenCalledOnce())
    await waitFor(() => expect(microphone.isOn()).toBe(false))
  })

  test('after a passing problem, the same recording is sent again with the same ID', async () => {
    const { press, microphone, server } = await readyToSpeak()
    server.refuseOnce(HEAR, 'speech_timeout')
    await press(VOICE)
    await press('Stop')
    expect(await screen.findByRole('alert')).toHaveTextContent('The voice service took too long')
    expect(answerBox()).toHaveValue('')

    await press(AGAIN)
    await waitFor(() => expect(answerBox()).toHaveValue(WORDS))
    const [first, second] = server.sentTo(HEAR)
    expect(second?.id).toBe(first?.id)
    expect(audioIn(second)).toMatchObject({ type: 'audio/wav', size: 48 })
    expect(microphone.getUserMedia).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: AGAIN })).not.toBeInTheDocument()

    // A new recording is a new action.
    await press(VOICE)
    await press('Stop')
    await waitFor(() => expect(server.sentTo(HEAR)).toHaveLength(3))
    expect(server.sentTo(HEAR)[2]?.id).not.toBe(first?.id)
  })

  test('while the first try is still running, the same recording can be sent again', async () => {
    const { press, server } = await readyToSpeak()
    server.refuseOnce(HEAR, 'in_progress', { 'Retry-After': '2' })
    await press(VOICE)
    await press('Stop')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We’re still writing down what you said. You can try again in 2 seconds.',
    )
    await press(AGAIN)
    await waitFor(() => expect(answerBox()).toHaveValue(WORDS))
    const [first, second] = server.sentTo(HEAR)
    expect(second?.id).toBe(first?.id)
  })

  test('when the words are lost, the message is about the recording and not a typed answer', async () => {
    const { press, server } = await readyToSpeak()
    server.refuseOnce(HEAR, 'request_conflict')
    await press(VOICE)
    await press('Stop')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /^We couldn’t get the words from that recording\. Record again, or type your answer\.$/,
    )
    expect(screen.queryByRole('button', { name: AGAIN })).not.toBeInTheDocument()
    await press(VOICE)
    await press('Stop')
    await waitFor(() => expect(answerBox()).toHaveValue(WORDS))
    const [first, second] = server.sentTo(HEAR)
    expect(second?.id).not.toBe(first?.id)
  })

  test('recording again after a problem is a new action, and drops the old recording', async () => {
    const { press, server } = await readyToSpeak()
    server.refuseOnce(HEAR, 'speech_timeout')
    await press(VOICE)
    await press('Stop')
    await screen.findByRole('button', { name: AGAIN })
    await press(VOICE)
    await press('Stop')
    await waitFor(() => expect(answerBox()).toHaveValue(WORDS))
    const [first, second] = server.sentTo(HEAR)
    expect(second?.id).not.toBe(first?.id)
    expect(screen.queryByRole('button', { name: AGAIN })).not.toBeInTheDocument()
  })

  test('a recording the server cannot use is not offered again', async () => {
    const { press, server } = await readyToSpeak()
    server.refuseOnce(HEAR, 'silence')
    await press(VOICE)
    await press('Stop')
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t hear anything')
    expect(screen.queryByRole('button', { name: AGAIN })).not.toBeInTheDocument()
  })
})

describe('listening to the feedback', () => {
  test('asks first, then goes on by itself and plays once', async () => {
    const { press, server, play, ...flow } = await getFeedback()
    await press(LISTEN)
    await heading(PERMISSION)
    expect(server.sentTo(SPEAK)).toEqual([])
    await allowVoice({ press, server, ...flow })

    await player()
    expect(screen.getByRole('heading', { name: ONE_OF_TWO })).toBeInTheDocument()
    expect((await player()).src).toMatch(/^blob:/)
    expect(play).toHaveBeenCalledOnce()
    expect(server.sentTo(SPEAK)).toMatchObject([{ body: { attempt_id: 'a1' } }])
    // The answer was already checked, so permission for voice must not check it again.
    expect(flow.attempts()).toHaveLength(1)
  })

  test('saying no goes back to the feedback without any sound', async () => {
    const { press, server } = await getFeedback()
    await press(LISTEN)
    await press('Save my choices')
    await heading(ONE_OF_TWO)
    expect(button(LISTEN)).toBeInTheDocument()
    expect(server.sentTo(SPEAK)).toEqual([])
  })

  test('coming back keeps the sound without paying or playing again, until there is new feedback', async () => {
    const { press, server, play, ...flow } = await getFeedback()
    await press(LISTEN)
    await allowVoice({ press, server, ...flow })
    await player()
    await press('Your data')
    await press('Go back')
    expect((await player()).src).toMatch(/^blob:/)
    expect(play).toHaveBeenCalledOnce()
    expect(server.sentTo(SPEAK)).toHaveLength(1)

    await press('Try again')
    await press('Check answer')
    await heading('You remembered every idea')
    expect(button(LISTEN)).toBeInTheDocument()
  })

  test.each([
    ['in_progress', /^The sound isn’t ready yet\. You can try again in 2 seconds\.$/, true],
    ['request_conflict', /^We couldn’t get the sound\. Press Listen to the feedback again\.$/, false],
  ] as const)('%s is about the sound, and the next press works', async (code, message, sameId) => {
    const { press, server, ...flow } = await getFeedback()
    server.refuseOnce(SPEAK, code, code === 'in_progress' ? { 'Retry-After': '2' } : {})
    await press(LISTEN)
    await allowVoice({ press, server, ...flow })
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    await press(LISTEN)
    await player()
    const [first, second] = server.sentTo(SPEAK)
    expect(second?.id === first?.id).toBe(sameId)
  })

  test('the voice choice says that checking needs the other one', async () => {
    const { press } = await getFeedback()
    await press(LISTEN)
    expect(await screen.findByRole('checkbox', { name: 'Let me use my voice' })).toHaveAccessibleDescription(
      /To have it checked, also tick “Check my written answers”\.$/,
    )
  })

  test('a problem is explained, the written feedback stays, and the next press works', async () => {
    const { press, server, ...flow } = await getFeedback()
    server.refuseOnce(SPEAK, 'unavailable')
    await press(LISTEN)
    await allowVoice({ press, server, ...flow })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Voice isn’t available right now. You can still read your feedback here.',
    )
    expect(screen.getByText('You explained how storage slows ageing.')).toBeInTheDocument()
    await press(LISTEN)
    expect(await player()).toHaveFocus()
    const [first, second] = server.sentTo(SPEAK)
    expect(second?.id).toBe(first?.id)
  })
})
