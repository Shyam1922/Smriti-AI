import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import assistedRetry from '../contracts/fixtures/v0.3/assisted-retry.json' with { type: 'json' }
import challenge from '../contracts/fixtures/v0.3/challenge.json' with { type: 'json' }
import errors from '../contracts/fixtures/v0.3/errors.json' with { type: 'json' }
import openingNew from '../contracts/fixtures/v0.3/opening-new.json' with { type: 'json' }
import partialAnswer from '../contracts/fixtures/v0.3/partial-answer.json' with { type: 'json' }
import pageOne from '../contracts/fixtures/v0.3/sample-page-one.json' with { type: 'json' }
import pageTwo from '../contracts/fixtures/v0.3/sample-page.json' with { type: 'json' }
import sessionCreated from '../contracts/fixtures/v0.3/session-created.json' with { type: 'json' }
import successfulRetry from '../contracts/fixtures/v0.3/successful-retry.json' with { type: 'json' }
import transcript from '../contracts/fixtures/v0.3/transcript.json' with { type: 'json' }
import { SAMPLE_RATE, wavBytes } from './src/lib/wav.ts'

/* Stands in for the backend until there is one. It only chooses which approved
   example comes next: it reads no answer, sends nothing anywhere and forgets
   everything when it stops. Times are the only change: a review is due as long
   after the answer as in the example, counted from now.
   Remove it from vite.config.ts to use a real server. */

type Reply = { status: number; body?: unknown; sound?: Uint8Array<ArrayBuffer> }
type Input = Partial<{
  text_assessment: boolean
  speech: boolean
  page: number
  review_of: string | null
  challenge_id: string
  client_request_id: string
  attempt_id: string
  source_viewed: boolean
}>

const ok = (body: unknown): Reply => ({ status: 200, body })

function refuse(code: string): Reply {
  const example = errors.cases.find(({ response }) => response.error.code === code)
  if (!example) throw new Error(`no approved example for ${code}`)
  return { status: example.status, body: example.response }
}

/** Three soft notes, because the stand-in can't speak. */
function tune() {
  const samples = Float32Array.from({ length: SAMPLE_RATE * 1.5 }, (_, index) => {
    const time = index / SAMPLE_RATE
    const note = [392, 494, 587][Math.floor(time * 2)] ?? 0
    return 0.2 * Math.sin(2 * Math.PI * note * time) * (1 - ((time * 2) % 1))
  })
  return wavBytes(samples)
}

const emptySession = () => ({
  consent: null as { text_assessment?: boolean; speech?: boolean } | null,
  bookmark: null as { book_id: string; page?: number } | null,
  question: null as { challenge_id: string; source_viewed: boolean; answered: boolean; closed: boolean } | null,
  questions: 0,
  /** The next review, named by the question that was graded last. */
  review: null as { challenge_id: string; due: number } | null,
  results: new Map<string | undefined, Reply>(),
  attempts: new Set<string | undefined>(),
})

/** `now` gives the time in milliseconds. Tests pass their own clock. */
export function createSampleApi(now = Date.now) {
  let session: ReturnType<typeof emptySession> | null = null

  /** `path` comes after /api/v1. */
  return (method: string, path: string, input: Input = {}): Reply => {
    const route = `${method} ${path}`
    if (route === 'POST /sessions') {
      const status = session ? 200 : 201
      session ??= emptySession()
      return { status, body: { ...sessionCreated.response, consent: session.consent } }
    }
    if (route === 'DELETE /sessions/current') {
      session = null
      return { status: 204 }
    }
    if (!session) return refuse('session_expired')

    const { question, review } = session
    switch (route) {
      case 'PUT /sessions/current/consent':
        session.consent = { text_assessment: input.text_assessment, speech: input.speech }
        return ok(session.consent)

      case 'GET /reader/open': {
        const open = question && !question.closed
        const due_at = review && new Date(review.due).toISOString()
        return ok({
          ...openingNew.response,
          bookmark: session.bookmark,
          due_reviews:
            review && review.due <= now()
              ? [{ challenge_id: review.challenge_id, book_id: 'seed', page: 2, due_at }]
              : [],
          next_review_at: due_at,
          open_challenge: open
            ? {
                ...challenge.response,
                challenge_id: question.challenge_id,
                source_viewed: question.source_viewed,
                book_id: 'seed',
                page: 2,
              }
            : null,
        })
      }

      case 'GET /books/seed/pages/1':
        return ok(pageOne.response)

      case 'GET /books/seed/pages/2':
        return ok(pageTwo.response)

      case 'PUT /bookmarks/seed':
        session.bookmark = { book_id: 'seed', page: input.page }
        return ok(session.bookmark)

      case 'POST /challenges': {
        if (input.page !== 2) return refuse('not_found')
        if (input.review_of) {
          const isDue = review?.challenge_id === input.review_of && review.due <= now()
          if (!isDue) return refuse('review_not_due')
        }
        // Starting a review closes the question it repeats, even a half answered one.
        const isNew = !question || question.closed || question.challenge_id === input.review_of
        if (isNew) {
          session.questions += 1
          const challenge_id = `q${session.questions}`
          session.question = { challenge_id, source_viewed: false, answered: false, closed: false }
        }
        const { challenge_id, source_viewed } = session.question ?? challenge.response
        return { status: isNew ? 201 : 200, body: { ...challenge.response, challenge_id, source_viewed } }
      }

      case 'POST /attempts': {
        const earlier = session.results.get(input.client_request_id)
        if (earlier) return earlier
        if (!session.consent?.text_assessment) return refuse('consent_required')
        if (!question || input.challenge_id !== question.challenge_id) return refuse('not_found')
        if (question.closed) return refuse('challenge_closed')

        // The first answer is always partly right, and the second is always complete.
        const assisted = question.source_viewed || input.source_viewed
        const example = !question.answered ? partialAnswer : assisted ? assistedRetry : successfulRetry
        question.closed = question.answered
        question.answered = true
        const { assessed_at, next_review_at } = example.response
        const due = now() + Date.parse(next_review_at) - Date.parse(assessed_at)
        session.review = { challenge_id: question.challenge_id, due }
        const result = ok({
          ...example.response,
          challenge_id: question.challenge_id,
          assessed_at: new Date(now()).toISOString(),
          next_review_at: new Date(due).toISOString(),
        })
        session.results.set(input.client_request_id, result)
        session.attempts.add(example.response.attempt_id)
        return result
      }

      case 'POST /speech/transcribe':
        return session.consent?.speech ? ok(transcript.response) : refuse('consent_required')

      case 'POST /speech/synthesize':
        if (!session.attempts.has(input.attempt_id)) return refuse('not_found')
        return session.consent?.speech ? { status: 200, sound: tune() } : refuse('consent_required')
    }

    if (method === 'PUT' && path.endsWith('/source-view')) {
      if (!question || path !== `/challenges/${question.challenge_id}/source-view`) return refuse('not_found')
      if (question.closed && !question.source_viewed) return refuse('challenge_closed')
      question.source_viewed = true
      return ok({ source_viewed: true })
    }
    return refuse('not_found')
  }
}

/** Answers /api/v1 while `npm run dev` runs. It is never part of a build. */
export function sampleApi(): Plugin {
  return {
    name: 'smriti-sample-api',
    apply: 'serve',
    config: () => ({ define: { 'import.meta.env.VITE_SAMPLE_DATA': 'true' } }),
    configureServer({ middlewares }) {
      const answer = createSampleApi()
      const handle = async (request: IncomingMessage, response: ServerResponse) => {
        const isJson = request.headers['content-type'] === 'application/json'
        let text = ''
        // A recording is received and dropped. Nothing listens to it.
        for await (const chunk of request) if (isJson) text += chunk
        const { status, body, sound } = answer(request.method ?? '', request.url ?? '', text ? JSON.parse(text) : {})
        // Sarvam takes a few seconds, so the waiting messages can be seen here too.
        if (/^.(attempts|speech)/.test(request.url ?? '')) await new Promise((done) => setTimeout(done, 1500))
        response.writeHead(status, {
          'Content-Type': sound ? 'audio/wav' : 'application/json',
          'Cache-Control': 'no-store',
        })
        response.end(sound ?? (body === undefined ? undefined : JSON.stringify(body)))
      }
      middlewares.use('/api/v1', (request, response, next) => {
        handle(request, response).catch(next)
      })
    },
  }
}
