import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { button, type Flow, heading, HIDE, MY_VOICE, openFlow, PERMISSION, QUESTION, TRY } from '../test-flow'
import { connectMicrophone } from '../test-microphone'
import { connectTestServer } from '../test-server'

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const LISTEN = 'Listen'
const IN_HINDI = 'Listen in Hindi'
const CHANGE = 'Change language'
const CHOOSE = 'Which language?'
const VOICE = 'Tap and say your answer'
const HEAR = 'POST /challenges/q1/listen'
const ELEVEN = ['en', 'hi', 'bn', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te']
const HINDI = 'बीज बैंक भंडारण की स्थिति को नियंत्रित क्यों करते हैं और बीजों की जाँच भी क्यों करते हैं?'
const TAMIL = 'விதை வங்கிகள் சேமிப்பு நிலைகளை ஏன் கட்டுப்படுத்துகின்றன, விதைகளை ஏன் சோதிக்கின்றன?'

const player = () => screen.getByLabelText<HTMLAudioElement>('Question read aloud')
const alertText = async () => (await screen.findByRole('alert')).textContent

/** What a browser does with a sound. Its events are what the page listens to. */
function watchSound() {
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    setTimeout(() => fireEvent.pause(this))
  })
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (this: HTMLMediaElement) {
    setTimeout(() => fireEvent.play(this))
  })
  return { play, pause }
}

/** The stand-in only offers English. The real server offers all of them. */
const offerAll = (server: Flow['server']) =>
  server.changeOnce('POST /sessions', (session) => ({ ...session, feedback_languages: ELEVEN }))

/** An open question, with a yes or a no to everything that is asked. */
async function openQuestion(answer: 'Yes, allow both' | 'Not now' = 'Yes, allow both') {
  const sound = watchSound()
  connectMicrophone()
  const server = connectTestServer()
  offerAll(server)
  const flow = openFlow(server)
  await flow.press(TRY)
  await flow.press('Next page')
  await flow.press(HIDE)
  await flow.press(answer)
  await heading(QUESTION)
  const choose = async (language: RegExp) => {
    const sheet = await screen.findByRole('dialog', { name: CHOOSE })
    await flow.user.click(within(sheet).getByRole('button', { name: language }))
  }
  return { ...flow, ...sound, choose }
}

const languagesSent = ({ server }: Pick<Flow, 'server'>) =>
  server.sentTo(HEAR).map(({ body }) => (body as { language: string }).language)

describe('hearing the question', () => {
  test('asks for the language once, then shows the words and plays them', async () => {
    const { press, choose, play, ...flow } = await openQuestion()
    // Nothing is sent or played before the student asks for it.
    expect(flow.server.sentTo(HEAR)).toEqual([])
    await press(LISTEN)
    const sheet = await screen.findByRole('dialog', { name: CHOOSE })
    const names = within(sheet)
      .getAllByRole('button')
      .map(({ textContent }) => textContent)
    expect(names).toEqual([
      'English',
      'हिन्दी Hindi',
      'বাংলা Bengali',
      'ગુજરાતી Gujarati',
      'ಕನ್ನಡ Kannada',
      'മലയാളം Malayalam',
      'मराठी Marathi',
      'ଓଡ଼ିଆ Odia',
      'ਪੰਜਾਬੀ Punjabi',
      'தமிழ் Tamil',
      'తెలుగు Telugu',
      'Go back to the question',
    ])
    await choose(/Hindi/)
    expect(await screen.findByText(HINDI)).toHaveAttribute('lang', 'hi')
    expect(screen.getByRole('heading', { name: QUESTION })).toBeInTheDocument()
    expect(player().src).toMatch(/^blob:/)
    expect(play).toHaveBeenCalledOnce()
    expect(await screen.findByRole('button', { name: 'Stop' })).toBeInTheDocument()
    const [sent] = flow.server.sentTo(HEAR)
    expect(sent).toMatchObject({ body: { language: 'hi' }, id: expect.stringMatching(/./) })
  })

  test('stops, and plays again without another request', async () => {
    const { press, choose, play, ...flow } = await openQuestion()
    await press(LISTEN)
    await choose(/Hindi/)
    await press('Stop')
    await press(IN_HINDI)
    expect(play).toHaveBeenCalledTimes(2)
    fireEvent.ended(player())
    expect(button(IN_HINDI)).toBeInTheDocument()
    expect(languagesSent(flow)).toEqual(['hi'])
  })

  test('changes the language, and going back to one is free', async () => {
    const { press, choose, play, ...flow } = await openQuestion()
    await press(LISTEN)
    await choose(/Hindi/)
    await press('Stop')
    await press(CHANGE)
    expect(await screen.findByRole('button', { name: /Hindi/, current: true })).toBeInTheDocument()
    await choose(/Tamil/)
    expect(await screen.findByText(TAMIL)).toBeInTheDocument()
    expect(screen.queryByText(HINDI)).not.toBeInTheDocument()
    await press(CHANGE)
    await choose(/Hindi/)
    expect(await screen.findByText(HINDI)).toBeInTheDocument()
    expect(play).toHaveBeenCalledTimes(3)
    expect(languagesSent(flow)).toEqual(['hi', 'ta'])
  })

  test('in its own language, the question isn’t written twice', async () => {
    const { press, choose, play } = await openQuestion()
    await press(LISTEN)
    await choose(/^English$/)
    await waitFor(() => expect(play).toHaveBeenCalledOnce())
    expect(screen.getAllByText(QUESTION)).toHaveLength(1)
  })

  test('the language is remembered for the next visit, where one press is enough', async () => {
    const { press, choose, ...flow } = await openQuestion()
    await press(LISTEN)
    await choose(/Hindi/)
    await screen.findByText(HINDI)
    offerAll(flow.server)
    flow.reload()
    await press('Continue the question')
    await press(IN_HINDI)
    expect(await screen.findByText(HINDI)).toBeInTheDocument()
    expect(languagesSent(flow)).toEqual(['hi', 'hi'])
  })

  test('closing the list sends nothing', async () => {
    const { press, ...flow } = await openQuestion()
    await press(LISTEN)
    await press('Go back to the question')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(button(LISTEN)).toBeInTheDocument()
    expect(flow.server.sentTo(HEAR)).toEqual([])
  })

  test('coming back to the question doesn’t start the sound again', async () => {
    const { press, choose, play, ...flow } = await openQuestion()
    await press(LISTEN)
    await choose(/Hindi/)
    await screen.findByText(HINDI)
    await flow.lookAtPage()
    await heading('The Science of Seeds')
    await press('Back')
    expect(await screen.findByText(HINDI)).toBeInTheDocument()
    expect(play).toHaveBeenCalledOnce()
    await press(IN_HINDI)
    expect(play).toHaveBeenCalledTimes(2)
    expect(languagesSent(flow)).toEqual(['hi'])
  })
})

describe('permission', () => {
  test('is asked for first, and then it goes on by itself', async () => {
    const { press, choose, play, ...flow } = await openQuestion('Not now')
    await press(LISTEN)
    await choose(/Hindi/)
    await heading(PERMISSION)
    expect(flow.server.sentTo(HEAR)).toEqual([])
    await flow.allow(MY_VOICE)
    expect(await screen.findByText(HINDI)).toBeInTheDocument()
    expect(play).toHaveBeenCalledOnce()
    expect(flow.attempts()).toEqual([])
  })

  test('after a no, nothing is sent and the question is still there', async () => {
    const { press, choose, ...flow } = await openQuestion('Not now')
    await press(LISTEN)
    await choose(/Hindi/)
    await heading(PERMISSION)
    await press('Not now')
    await heading(QUESTION)
    expect(flow.server.sentTo(HEAR)).toEqual([])
  })
})

describe('together with the student’s own voice', () => {
  test('the question stops when the student starts to speak', async () => {
    const { press, choose, pause } = await openQuestion()
    await press(LISTEN)
    await choose(/Hindi/)
    await waitFor(() => expect(button('Stop')).toBeInTheDocument())
    pause.mockClear()
    await press(VOICE)
    await screen.findByText('Listening. Press Stop when you finish.')
    expect(pause).toHaveBeenCalled()
  })

  test('a sound that arrives while the student speaks stays silent', async () => {
    const { press, choose, play, server } = await openQuestion()
    const release = server.holdOnce(HEAR)
    await press(LISTEN)
    await choose(/Hindi/)
    await press(VOICE)
    await screen.findByText('Listening. Press Stop when you finish.')
    release()
    expect(await screen.findByText(HINDI)).toBeInTheDocument()
    expect(play).not.toHaveBeenCalled()
  })
})

describe('problems', () => {
  test.each([
    ['unavailable', 'Voice isn’t available right now. You can still read the question here.', true],
    ['request_conflict', 'We couldn’t get the sound. Press Listen again.', false],
  ] as const)('%s is explained next to the button, and the next press works', async (code, message, sameId) => {
    const { press, choose, server } = await openQuestion()
    server.refuseOnce(HEAR, code)
    await press(LISTEN)
    await choose(/Hindi/)
    expect(await alertText()).toBe(message)
    // It comes before the button for the answer, so it isn't about that one.
    expect(screen.getByRole('alert').compareDocumentPosition(button(VOICE))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    await press(IN_HINDI)
    expect(await screen.findByText(HINDI)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    const [first, second] = server.sentTo(HEAR)
    expect(second?.id === first?.id).toBe(sameId)
  })

  test('a reply without a sound isn’t played', async () => {
    const { press, choose, play, server } = await openQuestion()
    server.changeOnce(HEAR, (body) => ({ ...body, audio: '%' }))
    await press(LISTEN)
    await choose(/Hindi/)
    expect(await alertText()).toMatch(/^Something went wrong on our side/)
    expect(play).not.toHaveBeenCalled()
  })

  test('a browser that refuses to start by itself needs one more press', async () => {
    const { press, choose, play, server } = await openQuestion()
    play.mockRejectedValueOnce(new DOMException('no press', 'NotAllowedError'))
    await press(LISTEN)
    await choose(/Hindi/)
    await press('Play the question')
    expect(button('Stop')).toBeInTheDocument()
    expect(server.sentTo(HEAR)).toHaveLength(1)
  })
})
