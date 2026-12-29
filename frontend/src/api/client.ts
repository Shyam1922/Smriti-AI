import {
  ApiError,
  bookWording,
  connectionError,
  listeningWording,
  questionSoundWording,
  questionWording,
  recordingWording,
  scanWording,
  serverError,
} from './errors'
import type {
  AttemptInput,
  Bookmark,
  Book,
  BookInput,
  Challenge,
  ChallengeInput,
  Consent,
  Feedback,
  Library,
  Missed,
  Opening,
  Page,
  ReviewSummary,
  ScannedPage,
  ShownAnswer,
  SessionInfo,
  SpokenQuestion,
  Transcript,
} from './types'

/* One function for each route in contracts/api-contract.md, v0.3, v0.4 and v0.10 to v0.12. Every failure
   is an ApiError. Nothing here retries by itself, because some requests cost
   money: the student decides, and the same activity ID or attempt is sent again. */

// Longer than the server's own limits (2, 15 and 20 seconds), so its answer can arrive.
const WAIT = 10_000
const WAIT_FOR_SPEECH = 25_000
const WAIT_FOR_WRITING = 25_000
const WAIT_FOR_CHECKING = 30_000
/** A whole book can take this long to send from a phone. */
const WAIT_FOR_BOOK = 90_000
/** Sending the picture of a page, and then up to 20 seconds of reading it. */
const WAIT_FOR_SCAN = 60_000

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
  // The browser writes the content type of a recording or a picture itself.
  const isFile = body instanceof FormData || body instanceof Blob
  if (body && !isFile) headers.set('Content-Type', 'application/json')

  try {
    const response = await fetch(`/api/v1${path}`, {
      method,
      headers,
      body: isFile ? body : body && JSON.stringify(body),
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

/** The first question about a page of the student's own book is written by Sarvam. */
export const createChallenge = (input: ChallengeInput, activityId: string) =>
  json<Challenge>({
    method: 'POST',
    path: '/challenges',
    body: input,
    activityId,
    wait: WAIT_FOR_WRITING,
    wording: questionWording,
  })

export const replaceChallenge = (challengeId: string, activityId: string) =>
  json<Challenge>({
    method: 'POST',
    path: `/challenges/${encodeURIComponent(challengeId)}/replace`,
    body: {},
    activityId,
    wait: WAIT_FOR_WRITING,
    wording: questionWording,
  })

export const listBooks = () => json<Library>({ method: 'GET', path: '/books' })

/** The contract requires the activity ID to equal the request ID. */
export const addBook = (book: BookInput) =>
  json<Book>({
    method: 'POST',
    path: '/books',
    body: book,
    activityId: book.client_request_id,
    wait: WAIT_FOR_BOOK,
    wording: bookWording,
  })

export const deleteBook = (bookId: string, activityId: string) =>
  send({ method: 'DELETE', path: `/books/${encodeURIComponent(bookId)}`, activityId }, async () => undefined)

/** Shows text from the book, so the server first notes that for every open question in the list. */
export const openMissed = (bookId: string, language: string, activityId: string) =>
  json<Missed>({
    method: 'POST',
    path: `/books/${encodeURIComponent(bookId)}/missed`,
    body: { language },
    activityId,
    wait: WAIT_FOR_WRITING,
  })

/** Turns the picture of one page into text. The language is that of the book. */
export const readScan = (picture: Blob, language: string, activityId: string) =>
  json<ScannedPage>({
    method: 'POST',
    path: `/scans/pages?language=${encodeURIComponent(language)}`,
    body: picture,
    activityId,
    wait: WAIT_FOR_SCAN,
    wording: scanWording,
  })

export const setChapterConsent = (allowed: boolean, activityId: string) =>
  json<{ chapter_processing: boolean }>({
    method: 'PUT',
    path: '/sessions/current/chapter-consent',
    body: { chapter_processing: allowed },
    activityId,
  })

/** Call this and wait for it before showing the page of an open question. */
export const markSourceViewed = (challengeId: string, activityId: string) =>
  json<{ source_viewed: true }>({
    method: 'PUT',
    path: `/challenges/${encodeURIComponent(challengeId)}/source-view`,
    body: { source_viewed: true },
    activityId,
  })

/** Shows the answer without an attempt. The server first notes that, as for a look at the page. */
export const showAnswer = (challengeId: string, activityId: string) =>
  json<ShownAnswer>({
    method: 'POST',
    path: `/challenges/${encodeURIComponent(challengeId)}/answer`,
    body: {},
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

/** The question in this language, with its sound. */
export const hearQuestion = (challengeId: string, language: string, activityId: string) =>
  send(
    {
      method: 'POST',
      path: `/challenges/${encodeURIComponent(challengeId)}/listen`,
      body: { language },
      activityId,
      wait: WAIT_FOR_SPEECH,
      wording: questionSoundWording,
    },
    async (response) => {
      const { audio, question } = (await response.json()) as SpokenQuestion
      let bytes = ''
      try {
        bytes = atob(audio)
      } catch {
        // Not a sound, so it's handled like an empty one.
      }
      if (!bytes || !question) throw new ApiError('bad_response', false)
      return { question, sound: new Blob([Uint8Array.from(bytes, (byte) => byte.charCodeAt(0))], { type: 'audio/wav' }) }
    },
  )

export const dueReviews = () => json<ReviewSummary>({ method: 'GET', path: '/reviews/due' })

export const deleteSession = () => send({ method: 'DELETE', path: '/sessions/current' }, async () => undefined)
