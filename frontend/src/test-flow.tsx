import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AttemptInput } from './api/types'
import { ReadingFlow } from './components/ReadingFlow'
import { connectTestServer } from './test-server'

/* Shared by the ReadingFlow tests, which are split by topic so they run side by side. */

/** The first screen of a new student. */
export const WELCOME = 'Read it. Then say it in your own words.'
/** The first screen of a returning student, with and without something to do. */
export const NOW = 'Do this now'
export const KEEP_READING = 'Keep reading'
export const TITLE = 'The Science of Seeds'
export const QUESTION = 'Why do seed banks control storage conditions and also test seeds?'
export const HINT = 'How do staff know the stored seeds are still usable?'
export const PERMISSION = 'Can Sarvam AI help check your answers?'
export const ONE_OF_TWO = 'You remembered 1 of 2 ideas'
export const ALL = 'You remembered every idea'
/** Words from page 2 only. The question and the hint don't use them. */
export const PAGE_TWO = /cool and dry|Staff periodically test|fresh crop/

export const TRY = 'Try it with a sample page'
export const HIDE = 'Hide the page and ask me'
export const CHECK = 'Check my answer'
/** The three things that may be sent, each with its own switch. */
export const MY_VOICE = 'My voice'
export const MY_ANSWERS = 'My answers'
export const MY_BOOKS = 'Pages of my own books'

export const ATTEMPTS = 'POST /attempts'
export const MARKER = 'PUT /challenges/q1/source-view'
export const CONSENT = 'PUT /sessions/current/consent'

export const heading = (name: string) => screen.findByRole('heading', { name })
export const button = (name: string) => screen.getByRole('button', { name })
export const answerBox = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Your answer' })

/** Opens the app with the sample stand-in as its server. */
export function openFlow(server = connectTestServer()) {
  const user = userEvent.setup()
  const view = render(<ReadingFlow notice="Sample data" />)
  const press = async (name: string) => user.click(await screen.findByRole('button', { name }))
  /** The answer as text. Smriti waits for the student's voice until they choose to write. */
  const box = async () => {
    if (!screen.queryByRole('textbox', { name: 'Your answer' })) await press('Write instead')
    return answerBox()
  }
  return {
    ...view,
    user,
    server,
    press,
    box,
    write: async (text: string) => user.type(await box(), text),
    /** From the first screen to the open question of the sample, after a no to the permission question. */
    async startQuestion() {
      await press(TRY)
      await press('Next page')
      await press(HIDE)
      await heading(PERMISSION)
      await press('Not now')
      await heading(QUESTION)
    },
    /** Checks the answer and gives permission when it is asked for. */
    async checkAndAllow() {
      await press(CHECK)
      await heading(PERMISSION)
      await press('Yes, allow both')
    },
    /** Switches on only these on the permission screen. */
    async allow(...names: string[]) {
      await screen.findAllByRole('switch')
      for (const name of names) await user.click(screen.getByRole('switch', { name }))
      await press(names.length > 0 ? 'Save my choices' : 'Not now')
    },
    async lookAtPage() {
      await press('Help')
      await press('Look at the page')
    },
    /** What Help says about looking at the page. */
    async helpNote() {
      await press('Help')
      const help = await screen.findByRole('dialog')
      const note = within(help).getByRole('button', { name: 'Look at the page' }).getAttribute('aria-describedby') ?? ''
      const words = document.getElementById(note)?.textContent ?? ''
      await press('Go back to my answer')
      return words
    },
    /** Goes back until the three main screens can be reached, and opens one of them. */
    async goTo(tab: 'Home' | 'My books' | 'Settings') {
      await screen.findByRole('heading', { level: 2 })
      while (!screen.queryByRole('navigation')) {
        const before = await screen.findByRole('heading', { level: 2 })
        await press('Back')
        await waitFor(() => {
          if (before.isConnected) throw new Error(`Back does not leave “${before.textContent}”`)
        })
      }
      await press(tab)
    },
    /** Opens a book from the student's books. */
    async openBook(title: string) {
      await this.goTo('My books')
      await user.click(await screen.findByRole('button', { name: new RegExp(`^${title}`) }))
      await heading(title)
    },
    /** Loads the app again, as after a refresh. The server still remembers the student. */
    reload() {
      view.unmount()
      return openFlow(server)
    },
    attempts: () => server.sentTo(ATTEMPTS).map(({ body }) => body as AttemptInput),
  }
}

export type Flow = ReturnType<typeof openFlow>

const save = (method: string, path: string, body: object) =>
  fetch(`/api/v1${path}`, { method, body: JSON.stringify(body) })

/** Opens the sample at page 1, as a student who has read there before and chose to send nothing. */
export async function openReader(server = connectTestServer()) {
  await save('POST', '/sessions', {})
  await save('PUT', '/sessions/current/consent', { text_assessment: false, speech: false })
  await save('PUT', '/bookmarks/seed', { page: 1 })
  const flow = openFlow(server)
  await flow.press('Read')
  await heading(TITLE)
  return flow
}
