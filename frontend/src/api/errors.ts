const OUR_SIDE = 'Something went wrong on our side. Please try again later.'

/** What a student reads for each problem. Server text is never shown. */
const messages = {
  // Codes from the error tables in contracts/api-contract.md, v0.3, v0.4 and v0.10.
  bad_json: OUR_SIDE,
  session_expired: 'Your session has ended. Start a new one to keep reading.',
  forbidden_origin: OUR_SIDE,
  consent_required: 'This needs your permission first. Choose what you want to share, then try again.',
  not_found: 'We couldn’t find that. Go back to the book and try again.',
  method_not_allowed: OUR_SIDE,
  request_conflict: 'Your answer changed after it was sent. Check it again.',
  challenge_closed: 'You have already finished this question. Start it again from the book.',
  in_progress: 'Your answer is still being checked. Wait a moment, then try again.',
  review_not_due: 'This review isn’t due yet. You can keep reading until then.',
  book_limit: 'You already have 5 books of your own. Delete one to add another.',
  replacement_unavailable: 'This question can’t be changed now. Answer it, or go back to the book.',
  audio_too_large: 'That recording is too long. Keep it under 60 seconds, or type your answer.',
  image_too_large: 'The picture of that page is too big to send. Choose other pages, or paste the text.',
  body_too_large: 'That is too much text for one book. Choose fewer pages.',
  unsupported_media: 'We couldn’t use that recording. Record again, or type your answer.',
  invalid_input: 'We couldn’t use that. Check what you entered, then try again.',
  silence: 'We couldn’t hear anything. Record again, or type your answer.',
  no_question:
    'Smriti couldn’t write a good question for this page. You can keep reading, or try again, which uses one more of today’s requests.',
  // For a short pause and for the daily limits, which can be the student's own or the whole app's.
  rate_limited: 'Smriti has reached its limit for now, but you can keep reading.',
  internal_error: OUR_SIDE,
  unavailable: 'This isn’t available right now. Try again in a moment.',
  speech_timeout: 'The voice service took too long. Try again in a moment.',
  assessment_timeout: 'Checking took too long. Your answer is still here, so try again.',
  generation_timeout:
    'Writing the question took too long. You can keep reading, or try again, which uses one more of today’s requests.',
  scan_timeout: 'Reading took too long. Try again, which uses one more of today’s requests for each page.',
  // Problems the browser finds before the server can answer.
  page_hidden: 'That page has an open question, so it stays hidden. Continue the question, or choose to show the page.',
  no_picture: 'Your browser couldn’t make a picture of that page. Choose other pages, or paste the text.',
  no_connection: 'We couldn’t connect. Check your internet, then try again.',
  no_response: 'This is taking too long. Try again in a moment.',
  bad_response: OUR_SIDE,
}

export type ErrorCode = keyof typeof messages
/** Replaces the general words above, which are mostly about a typed answer. */
type Wording = Partial<Record<ErrorCode, string>>

const NO_VOICE = 'Voice isn’t available right now.'

export const recordingWording: Wording = {
  unavailable: `${NO_VOICE} Type your answer instead.`,
  in_progress: 'We’re still writing down what you said.',
  // The words were ready, but they never arrived and the server no longer has them.
  request_conflict: 'We couldn’t get the words from that recording. Record again, or type your answer.',
}

const ONLY_PART =
  'Smriti wrote down only part of what you said. The words are in the box, with … where some are missing. Fix them, then press Check my answer.'
/** For a long recording whose last parts can't be sent today. */
export const partWording: Wording = {
  rate_limited: `Smriti has reached its limit for now. ${ONLY_PART}`,
  unavailable: ONLY_PART,
}

export const listeningWording: Wording = {
  unavailable: `${NO_VOICE} You can still read your feedback here.`,
  in_progress: 'The sound isn’t ready yet.',
  request_conflict: 'We couldn’t get the sound. Press Listen again.',
}

export const questionSoundWording: Wording = {
  ...listeningWording,
  unavailable: `${NO_VOICE} You can still read the question here.`,
}

export const questionWording: Wording = {
  in_progress: 'Your question is still being written. Wait a moment, then try again.',
}

/** After Next question. The general words would seem to be about the page just answered.
 *  `later` is the page that the button asks about now, or null when there is none. */
export function nextQuestionWording(page: number, later: number | null): Wording {
  const onceMore = 'Press Next question to ask once more, which uses one more of today’s requests.'
  return {
    no_question: `Smriti couldn’t write a good question for page ${page}. ${later === null ? onceMore : `Press Next question to go on with page ${later}.`}`,
    generation_timeout: `Writing the next question took too long. ${onceMore}`,
  }
}

export const bookWording: Wording = {
  in_progress: 'Your book is still being added. Wait a moment, then try again.',
  // It was added by an earlier press, and then deleted.
  request_conflict: 'That book was added and then deleted. Press the button again to add it.',
}

const NO_SCANS = 'Smriti can’t read pictures of pages right now. Try again later, or paste the text.'

export const scanWording: Wording = {
  rate_limited: 'Smriti has reached its limit for now.',
  unavailable: NO_SCANS,
  unsupported_media: NO_SCANS,
  invalid_input: 'Sarvam AI couldn’t read that page. Choose other pages, or paste the text.',
  in_progress: 'That page is still being read. Wait a moment, then try again.',
}

export class ApiError extends Error {
  readonly code: ErrorCode
  /** True when sending the same request again may work, if the student asks for it. */
  readonly retryable: boolean
  /** Seconds to wait before trying again, when the server gives a time. */
  readonly retryAfter: number | null
  readonly receivedAt = new Date()
  /** True when our server itself ended the request. False when it may still
   *  have worked, for example because its reply got lost. */
  isFinal = false

  constructor(code: ErrorCode, retryable: boolean, retryAfter: number | null = null, wording: Wording = {}) {
    super(wording[code] ?? messages[code])
    this.name = 'ApiError'
    this.code = code
    this.retryable = retryable
    this.retryAfter = retryAfter
  }
}

/** For a request that failed without any answer from the server. */
export function connectionError(cause: unknown) {
  const tookTooLong = cause instanceof DOMException && cause.name === 'TimeoutError'
  return new ApiError(tookTooLong ? 'no_response' : 'no_connection', true)
}

/** Reads the error the server sent. Anything outside the contract, such as a
 *  proxy's own error page, becomes a general error instead of being shown. */
export async function serverError(response: Response, wording?: Wording) {
  const body: unknown = await response.json().catch(() => null)
  const error = body && typeof body === 'object' && 'error' in body ? body.error : null

  if (error && typeof error === 'object' && 'code' in error && 'retryable' in error) {
    const { code, retryable } = error
    if (typeof code === 'string' && Object.hasOwn(messages, code) && typeof retryable === 'boolean') {
      const wait = response.headers.get('Retry-After') ?? ''
      const problem = new ApiError(code as ErrorCode, retryable, /^\d+$/.test(wait) ? Number(wait) : null, wording)
      problem.isFinal = code !== 'in_progress'
      return problem
    }
  }
  return response.status >= 502
    ? new ApiError('unavailable', true, null, wording)
    : new ApiError('bad_response', false)
}
