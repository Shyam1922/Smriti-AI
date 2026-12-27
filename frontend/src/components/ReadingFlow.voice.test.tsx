import { fireEvent, screen, waitFor } from '@testing-library/react'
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
/** 65 seconds of speech, which become three pieces. */
const LONG = () => [Array.from({ length: 65 * 16_000 }, () => 0.5)]

type Flow = ReturnType<typeof openFlow>

const audioIn = (sent?: { body: unknown }) => (sent?.body instanceof FormData ? sent.body.get('audio') : null)

async function allowVoice({ press, user }: Flow, { checks = false } = {}) {
  await user.click(await screen.findByRole('checkbox', { name: 'Let me use my voice' }))
  if (checks) await user.click(screen.getByRole('checkbox', { name: 'Check my written answers' }))
  await press('Save my choices')
}

/** An open question, with a working microphone and permission for voice and checking. */
async function readyToSpeak(channels?: number[][]) {
  const microphone = connectMicrophone(channels)
  const flow = openFlow()
  await flow.startQuestion()
  await flow.press(VOICE)
  await allowVoice(flow, { checks: true })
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
  test('Stop is the last press: the words are written down and checked at once', async () => {
    const microphone = connectMicrophone()
    const flow = openFlow()
    const { press, server } = flow
    await flow.startQuestion()
    expect(screen.getByText('Speak as long as you like. Smriti checks it when you stop.')).toBeInTheDocument()
    await press(VOICE)
    await heading(PERMISSION)
    expect(screen.getByRole('checkbox', { name: 'Let me use my voice' })).not.toBeChecked()
    await allowVoice(flow, { checks: true })
    await heading(QUESTION)
    // Permission alone never turns the microphone on.
    expect(microphone.getUserMedia).not.toHaveBeenCalled()

    await press(VOICE)
    expect(await screen.findByText('Recording. Press Stop when you finish.')).toBeInTheDocument()
    expect(server.sentTo(HEAR)).toEqual([])
    await press('Stop')
    await heading(ONE_OF_TWO)
    expect(microphone.isOn()).toBe(false)
    expect(screen.getByText('We heard')).toBeInTheDocument()
    expect(screen.getByText(WORDS)).toBeInTheDocument()

    const sent = server.sentTo(HEAR)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.id).toMatch(/^[\w-]{1,64}$/)
    expect(audioIn(sent[0])).toMatchObject({ type: 'audio/wav', size: 48 })
    expect(flow.attempts()).toMatchObject([{ answer: WORDS }])
  })

  test('misheard words can be fixed after the feedback, and are then the student’s own', async () => {
    const { press, write, attempts } = await readyToSpeak()
    await press(VOICE)
    await press('Stop')
    await heading(ONE_OF_TWO)
    await press('Fix the words')
    await heading(QUESTION)
    expect(answerBox()).toHaveFocus()
    expect(answerBox()).toHaveValue(WORDS)
    await write(' Aur test.')
    await press('Check answer')
    await screen.findByText('Your answer')
    expect(attempts().at(-1)).toMatchObject({ answer: `${WORDS} Aur test.` })
  })

  test('adds to what was written before, also while speaking', async () => {
    const { press, write, attempts } = await readyToSpeak()
    await write('Cold')
    await press(VOICE)
    await screen.findByRole('button', { name: 'Stop' })
    await write(' and dry. ')
    await press('Stop')
    await heading(ONE_OF_TWO)
    expect(attempts()).toMatchObject([{ answer: `Cold and dry. ${WORDS}` }])
  })

  test('without permission to check, the words are kept and Smriti asks first', async () => {
    connectMicrophone()
    const flow = openFlow()
    await flow.startQuestion()
    await flow.press(VOICE)
    await allowVoice(flow)
    await flow.press(VOICE)
    await flow.press('Stop')
    await heading(PERMISSION)
    expect(flow.attempts()).toEqual([])
    await flow.press('Save my choices')
    await heading(QUESTION)
    expect(answerBox()).toHaveValue(WORDS)

    await flow.checkAndAllow()
    await heading(ONE_OF_TWO)
    expect(flow.attempts()).toMatchObject([{ answer: WORDS }])
  })

  test('a long answer is sent in pieces, and its words are joined in order', async () => {
    const { press, server, attempts } = await readyToSpeak(LONG())
    await press(VOICE)
    await press('Stop')
    await heading(ONE_OF_TWO)
    const sent = server.sentTo(HEAR)
    expect(sent).toHaveLength(3)
    expect(new Set(sent.map(({ id }) => id)).size).toBe(3)
    expect(attempts()).toMatchObject([{ answer: `${WORDS} ${WORDS} ${WORDS}` }])
  })

  test('when one piece fails, only that one is sent again, with the same ID', async () => {
    const { press, server, attempts } = await readyToSpeak(LONG())
    server.refuseOnce(HEAR, 'speech_timeout')
    await press(VOICE)
    await press('Stop')
    expect(await screen.findByRole('alert')).toHaveTextContent('The voice service took too long')
    expect(attempts()).toEqual([])
    await press(AGAIN)
    await heading(ONE_OF_TWO)
    const sent = server.sentTo(HEAR)
    expect(sent).toHaveLength(4)
    expect(sent[3]?.id).toBe(sent[0]?.id)
    expect(attempts()).toMatchObject([{ answer: `${WORDS} ${WORDS} ${WORDS}` }])
  })

  test.each([['rate_limited'], ['unavailable']] as const)(
    'when the rest cannot be sent (%s), the words that arrived are kept, the gap is marked and nothing is checked',
    async (code) => {
      const { press, server, attempts } = await readyToSpeak(LONG())
      server.refuseOnce(HEAR, code)
      await press(VOICE)
      await press('Stop')
      expect(await screen.findByRole('alert')).toHaveTextContent('Smriti wrote down only part of what you said')
      expect(answerBox()).toHaveValue(`… ${WORDS} ${WORDS}`)
      expect(attempts()).toEqual([])
      expect(screen.queryByRole('button', { name: AGAIN })).not.toBeInTheDocument()

      await press('Check answer')
      await heading(ONE_OF_TWO)
      expect(attempts()).toMatchObject([{ answer: `… ${WORDS} ${WORDS}` }])
    },
  )

  test('at the limit, a short recording is kept, so it can be sent later', async () => {
    const { press, server } = await readyToSpeak()
    server.refuseOnce(HEAR, 'rate_limited')
    await press(VOICE)
    await press('Stop')
    expect(await screen.findByRole('alert')).toHaveTextContent('Smriti has reached its limit for now')
    expect(answerBox()).toHaveValue('')
    await press(AGAIN)
    await heading(ONE_OF_TWO)
  })

  test('a silent piece in the middle is no problem', async () => {
    const { press, server, attempts } = await readyToSpeak(LONG())
    server.refuseOnce(HEAR, 'silence')
    await press(VOICE)
    await press('Stop')
    await heading(ONE_OF_TWO)
    expect(attempts()).toMatchObject([{ answer: `${WORDS} ${WORDS}` }])
  })

  test('words that make the answer too long wait in the box, which says how much to cut', async () => {
    const { press, attempts } = await readyToSpeak()
    fireEvent.change(answerBox(), { target: { value: 'a'.repeat(9_990) } })
    await press(VOICE)
    await press('Stop')
    expect(await screen.findByText('47 characters over the limit')).toBeInTheDocument()
    expect(attempts()).toEqual([])
  })

  test('when voice is off, it says so at the button, offers nothing useless, and a written answer works', async () => {
    const flow = await readyToSpeak()
    flow.server.refuseOnce(HEAR, 'unavailable')
    await flow.press(VOICE)
    await flow.press('Stop')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Voice isn’t available right now. Type your answer instead.')
    // It comes before the box, where the student is looking.
    expect(alert.compareDocumentPosition(answerBox())).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(screen.queryByRole('button', { name: AGAIN })).not.toBeInTheDocument()
    expect(flow.microphone.isOn()).toBe(false)
    await flow.write('Cold')
    await flow.press('Check answer')
    await heading(ONE_OF_TWO)
  })

  test('when only the check fails, the words stay and are not sent as sound again', async () => {
    const { press, server, attempts } = await readyToSpeak()
    server.refuseOnce(ATTEMPTS, 'assessment_timeout')
    await press(VOICE)
    await press('Stop')
    expect(await screen.findByRole('alert')).toHaveTextContent('Checking took too long')
    expect(answerBox()).toHaveValue(WORDS)
    expect(screen.queryByRole('button', { name: AGAIN })).not.toBeInTheDocument()
    await press('Check answer')
    await heading(ONE_OF_TWO)
    const [first, second] = attempts()
    expect(second).toEqual(first)
    expect(server.sentTo(HEAR)).toHaveLength(1)
  })

  test('saying no to voice keeps writing and leaves the microphone off', async () => {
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

  test('the answer cannot be checked with the button while the student is still speaking', async () => {
    const { press, write, attempts } = await readyToSpeak()
    await write('Cold')
    await press(VOICE)
    await screen.findByRole('button', { name: 'Stop' })
    expect(button('Check answer')).toHaveAttribute('aria-disabled', 'true')
    await press('Check answer')
    expect(attempts()).toEqual([])
    await press('Stop')
    await heading(ONE_OF_TWO)
    expect(attempts()).toHaveLength(1)
  })

  test('the box cannot be changed while the words are written down', async () => {
    const { press, server } = await readyToSpeak()
    const release = server.holdOnce(HEAR)
    await press(VOICE)
    await press('Stop')
    await screen.findByText('Writing down what you said…')
    await waitFor(() => expect(answerBox()).toHaveAttribute('readonly'))
    release()
    await heading(ONE_OF_TWO)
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

  test.each([['Back'], ['Show in book'], ['Your data'], ['Change what you share']])(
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

  test('while the first try is still running, the same recording can be sent again', async () => {
    const { press, microphone, server } = await readyToSpeak()
    server.refuseOnce(HEAR, 'in_progress', { 'Retry-After': '2' })
    await press(VOICE)
    await press('Stop')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We’re still writing down what you said. You can try again in 2 seconds.',
    )
    await press(AGAIN)
    await heading(ONE_OF_TWO)
    const [first, second] = server.sentTo(HEAR)
    expect(second?.id).toBe(first?.id)
    expect(microphone.getUserMedia).toHaveBeenCalledOnce()
  })

  test('when the words are lost, the message is about the recording and not a written answer', async () => {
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
    await heading(ONE_OF_TWO)
    const [first, second] = server.sentTo(HEAR)
    expect(second?.id).not.toBe(first?.id)
  })

  test('recording again after a problem is a new action, and drops the old recording and its message', async () => {
    const { press, server, attempts } = await readyToSpeak()
    server.refuseOnce(HEAR, 'speech_timeout')
    await press(VOICE)
    await press('Stop')
    await screen.findByRole('button', { name: AGAIN })
    await press(VOICE)
    await screen.findByRole('button', { name: 'Stop' })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await press('Stop')
    await heading(ONE_OF_TWO)
    const [first, second] = server.sentTo(HEAR)
    expect(second?.id).not.toBe(first?.id)
    expect(attempts()).toMatchObject([{ answer: WORDS }])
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
    await press('Back')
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
