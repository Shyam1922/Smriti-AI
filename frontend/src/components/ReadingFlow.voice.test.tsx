import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  ALL,
  answerBox,
  ATTEMPTS,
  button,
  CHECK,
  heading,
  HIDE,
  MY_ANSWERS,
  MY_VOICE,
  ONE_OF_TWO,
  openFlow,
  PERMISSION,
  QUESTION,
  TITLE,
  TRY,
} from '../test-flow'
import { connectMicrophone } from '../test-microphone'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const HEAR = 'POST /speech/transcribe'
const SPEAK = 'POST /speech/synthesize'
const VOICE = 'Tap and say your answer'
const LISTEN = 'Listen'
const AGAIN = 'Send the recording again'
const WORDS = 'Thandi aur dry jagah mein seeds zyada time tak chalenge.'
/** 65 seconds of speech, which become three pieces. */
const LONG = () => [Array.from({ length: 65 * 16_000 }, () => 0.5)]

const audioIn = (sent?: { body: unknown }) => (sent?.body instanceof FormData ? sent.body.get('audio') : null)

/** An open question, with a working microphone and permission for voice and checking. */
async function readyToSpeak(channels?: number[][]) {
  const microphone = connectMicrophone(channels)
  const flow = openFlow()
  await flow.press(TRY)
  await flow.press('Next page')
  await flow.press(HIDE)
  await flow.press('Yes, allow both')
  await heading(QUESTION)
  return { ...flow, microphone }
}

const player = () => screen.findByLabelText<HTMLAudioElement>('Feedback read aloud')

/** Has feedback on a written answer, without permission for voice. */
async function getFeedback() {
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  const flow = openFlow()
  await flow.startQuestion()
  await flow.write('Cold')
  await flow.press(CHECK)
  await flow.allow(MY_ANSWERS)
  await heading(ONE_OF_TWO)
  return { ...flow, play }
}

describe('answering by voice', () => {
  test('Stop is the last press: the words are written down and checked at once', async () => {
    const microphone = connectMicrophone()
    const flow = openFlow()
    const { press, server } = flow
    await flow.startQuestion()
    await press(VOICE)
    await heading(PERMISSION)
    expect(screen.getByRole('switch', { name: MY_VOICE })).not.toBeChecked()
    await press('Yes, allow both')
    await heading(QUESTION)
    // Permission alone never turns the microphone on.
    expect(microphone.getUserMedia).not.toHaveBeenCalled()

    await press(VOICE)
    expect(await screen.findByText('Listening. Press Stop when you finish.')).toBeInTheDocument()
    expect(server.sentTo(HEAR)).toEqual([])
    await press('Stop')
    await heading(ONE_OF_TWO)
    expect(microphone.isOn()).toBe(false)
    expect(screen.getByText('What you said')).toBeInTheDocument()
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
    await press(CHECK)
    await heading(ALL)
    // The words were changed, so they are no longer what Smriti heard.
    expect(screen.getByText('Your answer')).toBeInTheDocument()
    expect(attempts().at(-1)).toMatchObject({ answer: `${WORDS} Aur test.` })
  })

  test('adds to what was written before, which stays on the screen', async () => {
    const { press, write, attempts } = await readyToSpeak()
    await write('Cold and dry. ')
    await press('Speak instead')
    expect(screen.getByText('Cold and dry.')).toBeInTheDocument()
    await press(VOICE)
    await press('Stop')
    await heading(ONE_OF_TWO)
    expect(attempts()).toMatchObject([{ answer: `Cold and dry. ${WORDS}` }])
  })

  test('trying again goes on by voice, and adds to the first answer', async () => {
    const { press, attempts } = await readyToSpeak()
    await press(VOICE)
    await press('Stop')
    await heading(ONE_OF_TWO)
    await press('Try again')
    expect(await screen.findByText(WORDS)).toBeInTheDocument()
    await press(VOICE)
    await press('Stop')
    await heading(ALL)
    expect(attempts().at(-1)).toMatchObject({ answer: `${WORDS} ${WORDS}` })
  })

  test('changing between speaking and writing moves the focus along', async () => {
    const { press } = await readyToSpeak()
    await press('Write instead')
    expect(answerBox()).toHaveFocus()
    await press('Speak instead')
    expect(await heading(QUESTION)).toHaveFocus()
  })

  test('without permission to check, the words are kept and Smriti asks first', async () => {
    connectMicrophone()
    const flow = openFlow()
    await flow.startQuestion()
    await flow.press(VOICE)
    await flow.allow(MY_VOICE)
    await heading(QUESTION)
    await flow.press(VOICE)
    await flow.press('Stop')
    await heading(PERMISSION)
    expect(flow.attempts()).toEqual([])
    await flow.press('Not now')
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

      await press(CHECK)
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
    expect(screen.queryByText('Your answer so far. You can add to it.')).not.toBeInTheDocument()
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
    const { press, box, attempts } = await readyToSpeak()
    fireEvent.change(await box(), { target: { value: 'a'.repeat(9_990) } })
    await press('Speak instead')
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
    expect(await screen.findByRole('alert')).toHaveTextContent('Voice isn’t available right now. Type your answer instead.')
    expect(button('Write instead')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: AGAIN })).not.toBeInTheDocument()
    expect(flow.microphone.isOn()).toBe(false)
    await flow.write('Cold')
    await flow.press(CHECK)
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
    await press(CHECK)
    await heading(ONE_OF_TWO)
    const [first, second] = attempts()
    expect(second).toEqual(first)
    expect(server.sentTo(HEAR)).toHaveLength(1)
  })

  test('saying no to voice leaves the microphone off, and writing stays possible', async () => {
    const microphone = connectMicrophone()
    const { startQuestion, press, write, server } = openFlow()
    await startQuestion()
    await press(VOICE)
    await heading(PERMISSION)
    await press('Not now')
    await heading(QUESTION)
    await write('Cold')
    expect(answerBox()).toHaveValue('Cold')
    expect(microphone.getUserMedia).not.toHaveBeenCalled()
    expect(server.sentTo(HEAR)).toEqual([])
  })

  test('while the student speaks, only Stop and Back can be pressed', async () => {
    const { press } = await readyToSpeak()
    await press(VOICE)
    await screen.findByRole('button', { name: 'Stop' })
    expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['Back', 'Stop'])
    await press('Stop')
    await heading(ONE_OF_TWO)
  })

  test('while the words are written down, writing and a new recording have to wait', async () => {
    const { press, server, microphone } = await readyToSpeak()
    const release = server.holdOnce(HEAR)
    await press(VOICE)
    await press('Stop')
    await screen.findByText('Writing down what you said…')
    await press('Write instead')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    await press(VOICE)
    expect(microphone.getUserMedia).toHaveBeenCalledOnce()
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

  test('going back turns the microphone off and throws the recording away', async () => {
    const { press, microphone, server } = await readyToSpeak()
    await press(VOICE)
    await screen.findByRole('button', { name: 'Stop' })
    expect(microphone.isOn()).toBe(true)
    await press('Back')
    await waitFor(() => expect(microphone.isOn()).toBe(false))
    expect(server.sentTo(HEAR)).toEqual([])
  })

  test('leaving before the browser gets its answer never leaves the microphone on', async () => {
    const { press, microphone } = await readyToSpeak()
    const allow = microphone.holdQuestion()
    await press(VOICE)
    await screen.findByText('Waiting for your microphone…')
    await press('Back')
    await heading(TITLE)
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
    await flow.allow(MY_VOICE)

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
    await press('Not now')
    await heading(ONE_OF_TWO)
    expect(button(LISTEN)).toBeInTheDocument()
    expect(server.sentTo(SPEAK)).toEqual([])
  })

  test('coming back keeps the sound without paying or playing again, until there is new feedback', async () => {
    const { press, server, play, ...flow } = await getFeedback()
    await press(LISTEN)
    await flow.allow(MY_VOICE)
    await player()
    await press('Try again')
    await press('Back')
    expect((await player()).src).toMatch(/^blob:/)
    expect(play).toHaveBeenCalledOnce()
    expect(server.sentTo(SPEAK)).toHaveLength(1)

    await press('Try again')
    await press(CHECK)
    await heading(ALL)
    expect(button(LISTEN)).toBeInTheDocument()
  })

  test.each([
    ['in_progress', /^The sound isn’t ready yet\. You can try again in 2 seconds\.$/, true],
    ['request_conflict', /^We couldn’t get the sound\. Press Listen again\.$/, false],
  ] as const)('%s is about the sound, and the next press works', async (code, message, sameId) => {
    const { press, server, ...flow } = await getFeedback()
    server.refuseOnce(SPEAK, code, code === 'in_progress' ? { 'Retry-After': '2' } : {})
    await press(LISTEN)
    await flow.allow(MY_VOICE)
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    await press(LISTEN)
    await player()
    const [first, second] = server.sentTo(SPEAK)
    expect(second?.id === first?.id).toBe(sameId)
  })

  test('a problem is explained, the written feedback stays, and the next press works', async () => {
    const { press, server, ...flow } = await getFeedback()
    server.refuseOnce(SPEAK, 'unavailable')
    await press(LISTEN)
    await flow.allow(MY_VOICE)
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
