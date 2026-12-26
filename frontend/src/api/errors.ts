const OUR_SIDE = 'Something went wrong on our side. Please try again later.'

/** What a student reads for each problem. Server text is never shown. */
const messages = {
  // Codes from the error table in contracts/api-contract.md, v0.3.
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
  audio_too_large: 'That recording is too long. Keep it under 60 seconds, or type your answer.',
  unsupported_media: 'We couldn’t use that recording. Record again, or type your answer.',
  invalid_input: 'We couldn’t use that. Check what you entered, then try again.',
  silence: 'We couldn’t hear anything. Record again, or type your answer.',
  // For a short pause and for the daily limits, which can be the student's own or the whole app's.
  rate_limited: 'Smriti has reached its limit for now, but you can keep reading.',
  internal_error: OUR_SIDE,
  unavailable: 'This isn’t available right now. Try again in a moment.',
  speech_timeout: 'The voice service took too long. Try again in a moment.',
  assessment_timeout: 'Checking took too long. Your answer is still here, so try again.',
  // Problems the browser finds before the server can answer.
  no_connection: 'We couldn’t connect. Check your internet, then try again.',
  no_response: 'This is taking too long. Try again in a moment.',
  bad_response: OUR_SIDE,
}

export type ErrorCode = keyof typeof messages
/** Replaces the general words above, which are mostly about a typed answer. */
type Wording = Partial<Record<ErrorCode, string>>

export const recordingWording: Wording = {
  in_progress: 'We’re still writing down what you said.',
  // The words were ready, but they never arrived and the server no longer has them.
  request_conflict: 'We couldn’t get the words from that recording. Record again, or type your answer.',
}

export const listeningWording: Wording = {
  in_progress: 'The sound isn’t ready yet.',
  request_conflict: 'We couldn’t get the sound. Press Listen to the feedback again.',
}

export class ApiError extends Error {
  readonly code: ErrorCode
  /** True when sending the same request again may work, if the student asks for it. */
  readonly retryable: boolean
  /** Seconds to wait before trying again, when the server gives a time. */
  readonly retryAfter: number | null
  readonly receivedAt = new Date()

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
      return new ApiError(code as ErrorCode, retryable, /^\d+$/.test(wait) ? Number(wait) : null, wording)
    }
  }
  return response.status >= 502 ? new ApiError('unavailable', true) : new ApiError('bad_response', false)
}
