import { vi } from 'vitest'
import { approvedError, createSampleApi } from '../sample-api'

type Sent = { route: string; id: string | null; body: unknown }

/** Puts the sample stand-in behind `fetch`, so tests run the real API client.
 *  Undo it with vi.unstubAllGlobals(). */
export function connectTestServer() {
  let skipped = 0
  const answer = createSampleApi(() => Date.now() + skipped)
  const sent: Sent[] = []
  const faults = new Map<string, (reply: () => Response) => Response | Promise<Response>>()

  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = url.replace('/api/v1', '')
    const route = `${init.method} ${path}`
    const isFile = init.body instanceof FormData || init.body instanceof Blob
    const body = isFile ? init.body : init.body && JSON.parse(String(init.body))
    const id = new Headers(init.headers).get('X-Activity-ID')
    sent.push({ route, id, body })

    const reply = () => {
      const { status, body: content, sound } = answer(String(init.method), path, isFile ? {} : body, id)
      if (sound) return new Response(sound, { status, headers: { 'Content-Type': 'audio/wav' } })
      return new Response(content === undefined ? null : JSON.stringify(content), { status })
    }
    const fault = faults.get(route)
    faults.delete(route)
    return fault ? fault(reply) : reply()
  })

  return {
    /** Every request with this route, oldest first. */
    sentTo: (route: string) => sent.filter((request) => request.route === route),

    /** Moves only the server's clock forward, for example until a review is due. */
    skipMinutes(minutes: number) {
      skipped += minutes * 60_000
    },

    /** The next request with this route gets this answer, for cases the stand-in doesn't have. */
    replyOnce(route: string, status: number, body: unknown) {
      faults.set(route, () => new Response(JSON.stringify(body), { status }))
    },

    /** The next request with this route is answered as usual, but with this change to its reply. */
    changeOnce(route: string, change: (body: Record<string, unknown>) => unknown) {
      faults.set(route, async (reply) => {
        const response = reply()
        return new Response(JSON.stringify(change(await response.json())), { status: response.status })
      })
    },

    /** The next request with this route gets an approved error, and changes nothing. */
    refuseOnce(route: string, code: string, headers: Record<string, string> = {}) {
      const { status, body } = approvedError(code)
      faults.set(route, () => new Response(JSON.stringify(body), { status, headers }))
    },

    /** The next request arrives and is saved, but its answer never comes back. */
    loseAnswerOnce(route: string) {
      faults.set(route, (reply) => {
        reply()
        throw new TypeError('Failed to fetch')
      })
    },

    /** The next request waits until the returned function is called. */
    holdOnce(route: string) {
      let release: (() => void) | undefined
      const released = new Promise<void>((done) => {
        release = done
      })
      faults.set(route, async (reply) => {
        await released
        return reply()
      })
      return () => release?.()
    },
  }
}
