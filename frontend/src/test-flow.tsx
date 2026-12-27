import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AttemptInput } from './api/types'
import { ReadingFlow } from './components/ReadingFlow'
import { connectTestServer } from './test-server'

/* Shared by the ReadingFlow tests, which are split by topic so they run side by side. */

/** The first screen of a new student. */
export const WELCOME = 'Remember what you read'
export const TITLE = 'The Science of Seeds'
export const QUESTION = 'Why do seed banks control storage conditions and also test seeds?'
export const HINT = 'How do staff know the stored seeds are still usable?'
export const PERMISSION = 'Can Smriti check your answers?'
export const ONE_OF_TWO = 'You remembered 1 of 2 ideas'
export const ALL = 'You remembered every idea'
/** Words from page 2 only. The question and the hint don't use them. */
export const PAGE_TWO = /cool and dry|Staff periodically test|fresh crop/

export const ATTEMPTS = 'POST /attempts'
export const MARKER = 'PUT /challenges/q1/source-view'

export const heading = (name: string) => screen.findByRole('heading', { name })
export const button = (name: string) => screen.getByRole('button', { name })
/** Its label is shorter below the voice button. */
export const answerBox = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: /^(Your answer|Or write it)$/ })

/** Opens the app with the sample stand-in as its server. */
export function openFlow(server = connectTestServer()) {
  const user = userEvent.setup()
  const view = render(<ReadingFlow notice="Sample data" />)
  const press = async (name: string) => user.click(await screen.findByRole('button', { name }))
  return {
    ...view,
    user,
    server,
    press,
    write: (text: string) => user.type(answerBox(), text),
    /** From the first screen to the open question of the sample. */
    async startQuestion() {
      await press('Try it')
      await heading(QUESTION)
    },
    /** Presses Check answer and gives permission when it is asked for. */
    async checkAndAllow() {
      await press('Check answer')
      await user.click(await screen.findByRole('checkbox', { name: 'Check my written answers' }))
      await press('Save my choices')
    },
    /** Loads the app again, as after a refresh. The server still remembers the student. */
    reload() {
      view.unmount()
      return openFlow(server)
    },
    attempts: () => server.sentTo(ATTEMPTS).map(({ body }) => body as AttemptInput),
  }
}

const save = (method: string, path: string, body: object) =>
  fetch(`/api/v1${path}`, { method, body: JSON.stringify(body) })

/** Opens the sample at page 1, as a student who has read there before. */
export async function openReader(server = connectTestServer()) {
  await save('POST', '/sessions', {})
  await save('PUT', '/bookmarks/seed', { page: 1 })
  const flow = openFlow(server)
  await flow.press('Read from page 1')
  await heading(TITLE)
  return flow
}
