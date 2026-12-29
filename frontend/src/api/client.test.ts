import { afterEach, beforeEach, describe, expect, expectTypeOf, test, vi } from 'vitest'
import type { FeedbackResult } from '../components/Feedback'
import type { BookPage } from '../components/Reader'
import * as api from './client'
import { ApiError, type ErrorCode } from './errors'
import type { AttemptInput, ChallengeInput, Consent, Feedback, Page } from './types'

/* The approved examples are the test data, so a difference between this client
   and the contract fails here before it can reach a student. */

type Step = {
  method: string
  path: string
  status: number
  request: unknown
  response: unknown
  request_headers?: Record<string, string>
}
type ErrorCase = {
  status: number
  headers?: Record<string, string>
  response: { error: { code: ErrorCode; retryable: boolean; message: string } }
}
type Example = Partial<Step> & { before?: Step[]; cases?: ErrorCase[] }

const examples = Object.entries(
  import.meta.glob<Example>('../../../contracts/fixtures/v0.3/*.json', { eager: true, import: 'default' }),
).map(([file, example]) => ({ name: file.split('/').at(-1)?.replace('.json', '') ?? file, ...example }))

const steps = examples.flatMap(({ name, before = [], ...example }) => {
  const all = example.method ? [...before, example as Step] : before
  return all.map((step, index) => ({ name: `${name} ${index + 1}`, ...step }))
})
const errorCases = examples.flatMap(({ cases = [] }) => cases)

const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  fetchMock.mockReset()
})

const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } }),
  )

function sent() {
  expect(fetchMock).toHaveBeenCalledOnce()
  const [path, init] = fetchMock.mock.calls[0] ?? []
  const headers = new Headers(init?.headers)
  return { path, method: init?.method, body: init?.body, headers, activityId: headers.get('X-Activity-ID') }
}

const failure = async (call: Promise<unknown>) => {
  const error = await call.then(
    () => null,
    (reason: unknown) => reason,
  )
  if (!(error instanceof ApiError)) throw new Error('expected an ApiError')
  return error
}

/** Calls the function that belongs to an example's route, using the example's own input. */
function callFor({ method, path, request, request_headers }: Step): Promise<unknown> {
  const id = request_headers?.['X-Activity-ID'] ?? null
  const parts = path.replace('/api/v1/', '').split('/')
  switch (`${method} ${parts[0]} ${parts.at(-1)}`) {
    case 'POST sessions sessions':
      return api.startSession()
    case 'PUT sessions consent':
      return api.setConsent(request as Consent, id ?? '')
    case 'GET reader open':
      return api.openReader()
    case 'POST challenges challenges':
      return api.createChallenge(request as ChallengeInput, id ?? '')
    case 'PUT challenges source-view':
      return api.markSourceViewed(parts[1] ?? '', id ?? '')
    case 'POST speech transcribe':
      return api.transcribe(new Blob(['sound'], { type: 'audio/webm;codecs=opus' }), id ?? '')
    case 'POST speech synthesize':
      return api.synthesize((request as { attempt_id: string }).attempt_id, id ?? '')
    case 'POST attempts attempts':
      return api.submitAttempt(request as AttemptInput)
    default:
      if (method === 'GET' && parts[0] === 'books') return api.readPage(parts[1] ?? '', Number(parts[3]), id)
      throw new Error(`no function for ${method} ${path}`)
  }
}

describe('the approved examples', () => {
  test('all 30 are here', () => {
    expect(examples).toHaveLength(30)
    expect(steps.length).toBeGreaterThan(20)
  })

  test.each(steps)('$name: $method $path', async (step) => {
    reply(step.response, step.status)
    const call = callFor(step)

    if (step.status < 300) expect(await call).toEqual(step.response)
    else expect(await failure(call)).toMatchObject({ code: 'not_found', retryable: false })

    const request = sent()
    expect(request.path).toBe(step.path)
    expect(request.method).toBe(step.method)
    expect(request.activityId).toBe(step.request_headers?.['X-Activity-ID'] ?? null)
    if (request.body instanceof FormData) return
    expect(request.body === undefined ? null : JSON.parse(String(request.body))).toEqual(step.request)
    expect(request.headers.get('Content-Type')).toBe(step.request ? 'application/json' : null)
  })

  test.each(errorCases)('error $status $response.error.code', async ({ status, headers, response }) => {
    reply(response, status, headers)
    const error = await failure(api.openReader())

    expect(error.code).toBe(response.error.code)
    expect(error.retryable).toBe(response.error.retryable)
    expect(error.retryAfter).toBe(headers?.['Retry-After'] ? Number(headers['Retry-After']) : null)
    expect(error.message).not.toBe(response.error.message)
    expect(error.message).toMatch(/^[A-Z].*\.$/)
    expect(error.message).not.toMatch(/_|\d{3}|JSON|request ID|origin/)
    // Even when a retry is allowed, only the student may start it.
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  test('what the server sends fits the screens that show it', () => {
    // Checked by the type check, not while the tests run.
    expectTypeOf<Page>().toExtend<BookPage>()
    expectTypeOf<Feedback>().toExtend<FeedbackResult>()
  })
})

describe('the four routes whose examples are in the contract text', () => {
  test('saving a place', async () => {
    reply({ book_id: 'seed', page: 2 })
    expect(await api.saveBookmark('seed', 2, 'act-1')).toEqual({ book_id: 'seed', page: 2 })
    expect(sent()).toMatchObject({ path: '/api/v1/bookmarks/seed', method: 'PUT', body: '{"page":2}', activityId: 'act-1' })
  })

  test('reviews that are due', async () => {
    reply({ due_reviews: [], next_review_at: null })
    expect(await api.dueReviews()).toEqual({ due_reviews: [], next_review_at: null })
    expect(sent()).toMatchObject({ path: '/api/v1/reviews/due', method: 'GET', activityId: null })
  })

  test('spoken feedback comes back as sound', async () => {
    fetchMock.mockResolvedValueOnce(new Response('RIFF', { headers: { 'Content-Type': 'audio/wav' } }))
    const audio = await api.synthesize('a1', 'act-2')
    expect(audio.type).toBe('audio/wav')
    expect(audio.size).toBe(4)
    expect(sent()).toMatchObject({ path: '/api/v1/speech/synthesize', body: '{"attempt_id":"a1"}', activityId: 'act-2' })
  })

  test('a question comes back with its words and its sound', async () => {
    reply({ challenge_id: 'q1', language: 'hi', question: 'क्यों?', audio: btoa('RIFF') })
    const { question, sound } = await api.hearQuestion('q1', 'hi', 'act-3')
    expect(question).toBe('क्यों?')
    expect([sound.type, await sound.text()]).toEqual(['audio/wav', 'RIFF'])
    expect(sent()).toMatchObject({ path: '/api/v1/challenges/q1/listen', body: '{"language":"hi"}', activityId: 'act-3' })
  })

  test('deleting everything', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    expect(await api.deleteSession()).toBeUndefined()
    expect(sent()).toMatchObject({ path: '/api/v1/sessions/current', method: 'DELETE', body: undefined, activityId: null })
  })
})

describe('sending', () => {
  test.each([
    ['audio/webm;codecs=opus', 'answer.webm'],
    ['audio/wav', 'answer.wav'],
  ])('a %s recording is one file, and the browser sets its content type', async (type, name) => {
    // happy-dom drops the file name of a plain Blob, so check what the form was given.
    const append = vi.spyOn(FormData.prototype, 'append')
    const audio = new Blob(['sound'], { type })
    reply({ text: 'Thandi jagah', language: 'hi-Latn' })
    await api.transcribe(audio, 'act-3')
    expect(append).toHaveBeenCalledExactlyOnceWith('audio', audio, name)

    const { body, headers } = sent()
    if (!(body instanceof FormData)) throw new Error('expected a form')
    expect([...body.keys()]).toEqual(['audio'])
    expect(body.get('audio')).toMatchObject({ type, size: 5 })
    expect(headers.has('Content-Type')).toBe(false)
  })

  test('unusual characters in an ID cannot change the route', async () => {
    reply({})
    await api.readPage('a/b?c', 1, null)
    expect(sent().path).toBe('/api/v1/books/a%2Fb%3Fc/pages/1')
  })

  test('activity IDs follow the contract and are never the same twice', () => {
    const ids = Array.from({ length: 50 }, api.newActivityId)
    expect(new Set(ids).size).toBe(50)
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{1,64}$/)
  })

  test('checking and speech wait longer than the server’s own limits', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    const attempt = steps.find((step) => step.path === '/api/v1/attempts')?.request as AttemptInput
    fetchMock.mockImplementation(async () => new Response('{}', { headers: { 'Content-Type': 'audio/wav' } }))

    await api.openReader()
    await api.submitAttempt(attempt)
    await api.transcribe(new Blob(['sound']), 'act-4')
    await api.synthesize('a1', 'act-5')
    const [local = 0, checking = 0, listening = 0, speaking = 0] = timeout.mock.calls.map(([wait]) => wait)
    expect(local).toBeGreaterThan(2_000)
    expect(checking).toBeGreaterThan(20_000)
    expect(listening).toBeGreaterThan(15_000)
    expect(speaking).toBeGreaterThan(15_000)
  })
})

describe('when the server does not answer properly', () => {
  test('no connection', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await failure(api.openReader())).toMatchObject({ code: 'no_connection', retryable: true })
  })

  test('no answer in time', async () => {
    fetchMock.mockRejectedValueOnce(new DOMException('signal timed out', 'TimeoutError'))
    expect(await failure(api.openReader())).toMatchObject({ code: 'no_response', retryable: true })
  })

  test.each<[string, number, string, ErrorCode, boolean]>([
    ['a web page instead of data', 200, '<!doctype html>', 'bad_response', false],
    ['a proxy error page', 502, '<h1>Bad gateway</h1>', 'unavailable', true],
    ['a missing route on another server', 404, 'Not found', 'bad_response', false],
    ['a framework’s own error', 500, '{"detail":"Internal Server Error"}', 'bad_response', false],
    ['a code outside the contract', 400, '{"error":{"code":"toString","retryable":true}}', 'bad_response', false],
  ])('%s', async (_name, status, body, code, retryable) => {
    fetchMock.mockResolvedValueOnce(new Response(body, { status }))
    expect(await failure(api.openReader())).toMatchObject({ code, retryable, retryAfter: null })
  })

  test('a proxy error page for a recording says to type instead', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<h1>Bad gateway</h1>', { status: 502 }))
    expect(await failure(api.transcribe(new Blob(['sound']), 'act-7'))).toMatchObject({
      code: 'unavailable',
      retryable: true,
      message: 'Voice isn’t available right now. Type your answer instead.',
    })
  })

  test('a web page instead of sound', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }))
    expect(await failure(api.synthesize('a1', 'act-6'))).toMatchObject({ code: 'bad_response', retryable: false })
  })
})
