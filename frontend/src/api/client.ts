import { ApiError, connectionError, listeningWording, recordingWording, serverError } from './errors'
import type {
  AttemptInput,
  Bookmark,
  Challenge,
  ChallengeInput,
  Consent,
  Feedback,
  Opening,
  Page,
  ReviewSummary,
  SessionInfo,
  Transcript,
} from './types'

/* One function for each route in contracts/api-contract.md, v0.3. Every failure
   is an ApiError. Nothing here retries by itself, because some requests cost
   money: the student decides, and the same activity ID or attempt is sent again. */

// Longer than the server's own limits (2, 15 and 20 seconds), so its answer can arrive.
const WAIT = 10_000
const WAIT_FOR_SPEECH = 25_000
const WAIT_FOR_CHECKING = 30_000

type Call = {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  path: string
  body?: object
  activityId?: string | null
  wait?: number
  wording?: Parameters<typeof serverError>[1]
}

async function send<T>(
  { method, path, body, activityId, wait = WAIT, wording }: Call,
  read: (response: Response) => Promise<T>,
): Promise<T> {
  const headers = new Headers()
  if (activityId) headers.set('X-Activity-ID', activityId)
  // The browser writes the content type of a recording itself.
  const isForm = body instanceof FormData
  if (body && !isForm) headers.set('Content-Type', 'application/json')

  try {
    const response = await fetch(`/api/v1${path}`, {
      method,
      headers,
      body: isForm ? body : body && JSON.stringify(body),
      signal: AbortSignal.timeout(wait),
    })
    if (!response.ok) throw await serverError(response, wording)
    return await read(response)
  } catch (cause) {
    if (cause instanceof ApiError) throw cause
    if (cause instanceof SyntaxError) throw new ApiError('bad_response', false)
    throw connectionError(cause)
  }
}

const json = <T>(call: Call) => send<T>(call, (response) => response.json())

/** Identifies one deliberate action by the student, which keeps the session
 *  alive. Make it once per action and reuse it if that action is retried. */
export const newActivityId = () => crypto.randomUUID()

export const startSession = () => json<SessionInfo>({ method: 'POST', path: '/sessions', body: {} })

export const setConsent = (consent: Consent, activityId: string) =>
  json<Consent>({ method: 'PUT', path: '/sessions/current/consent', body: consent, activityId })

export const openReader = () => json<Opening>({ method: 'GET', path: '/reader/open' })

/** Pass null when the app loads a page by itself, not because the student asked. */
export const readPage = (bookId: string, page: number, activityId: string | null) =>
  json<Page>({ method: 'GET', path: `/books/${encodeURIComponent(bookId)}/pages/${page}`, activityId })

export const saveBookmark = (bookId: string, page: number, activityId: string) =>
  json<Bookmark>({ method: 'PUT', path: `/bookmarks/${encodeURIComponent(bookId)}`, body: { page }, activityId })

export const createChallenge = (input: ChallengeInput, activityId: string) =>
  json<Challenge>({ method: 'POST', path: '/challenges', body: input, activityId })

/** Call this and wait for it before showing the page of an open question. */
export const markSourceViewed = (challengeId: string, activityId: string) =>
  json<{ source_viewed: true }>({
    method: 'PUT',
    path: `/challenges/${encodeURIComponent(challengeId)}/source-view`,
    body: { source_viewed: true },
    activityId,
  })

export function transcribe(audio: Blob, activityId: string) {
  const form = new FormData()
  form.append('audio', audio, audio.type.startsWith('audio/webm') ? 'answer.webm' : 'answer.wav')
  return json<Transcript>({
    method: 'POST',
    path: '/speech/transcribe',
    body: form,
    activityId,
    wait: WAIT_FOR_SPEECH,
    wording: recordingWording,
  })
}

/** The contract requires the activity ID of an answer to equal its request ID. */
export const submitAttempt = (attempt: AttemptInput) =>
  json<Feedback>({
    method: 'POST',
    path: '/attempts',
    body: attempt,
    activityId: attempt.client_request_id,
    wait: WAIT_FOR_CHECKING,
  })

export const synthesize = (attemptId: string, activityId: string) =>
  send(
    {
      method: 'POST',
      path: '/speech/synthesize',
      body: { attempt_id: attemptId },
      activityId,
      wait: WAIT_FOR_SPEECH,
      wording: listeningWording,
    },
    async (response) => {
      const audio = await response.blob()
      if (!audio.type.startsWith('audio/')) throw new ApiError('bad_response', false)
      return audio
    },
  )

export const dueReviews = () => json<ReviewSummary>({ method: 'GET', path: '/reviews/due' })

export const deleteSession = () => send({ method: 'DELETE', path: '/sessions/current' }, async () => undefined)
