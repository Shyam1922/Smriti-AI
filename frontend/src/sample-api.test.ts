import { expect, test } from 'vitest'
import scenarios from '../../contracts/fixtures/v0.4/scenarios.json'
import { createSampleApi } from '../sample-api'

/* The stand-in must show students and testers exactly what the contract approved. */

type Example = {
  method: string
  path: string
  status: number
  request: object | null
  response: unknown
  now?: string
}
const examples = import.meta.glob<Example>('../../contracts/fixtures/v0.3/*.json', { eager: true, import: 'default' })

/** The examples write times with +05:30 and the stand-in with Z, so compare the moments. */
const withMoments = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value), (key, item) =>
    key.endsWith('_at') && key !== 'expires_at' && item ? Date.parse(item) : item,
  )

function connect() {
  let time = 0
  const answer = createSampleApi(() => time)
  return {
    answer,
    /** Sends an example's request at the example's own time. */
    play(name: string) {
      const example = examples[`../../contracts/fixtures/v0.3/${name}.json`]
      if (!example) throw new Error(`no example called ${name}`)
      if (example.now) time = Date.parse(example.now)
      const reply = answer(example.method, example.path.replace('/api/v1', ''), example.request ?? {})
      // Contract v0.10 adds one field to the session.
      const body = name === 'session-created' ? Object.assign({ scans: true }, example.response) : example.response
      return { reply: withMoments(reply), approved: withMoments({ status: example.status, body }) }
    },
  }
}

const untilAnswered = ['session-created', 'opening-new', 'sample-page-one', 'sample-page', 'challenge', 'consent-granted', 'partial-answer']

test.each([['successful-retry'], ['assisted-retry']])('it repeats the approved examples up to %s', (ending) => {
  const { play } = connect()
  for (const name of [...untilAnswered, ending]) {
    const { reply, approved } = play(name)
    expect(reply).toEqual(approved)
  }
})

test('an open question comes back as in the approved example', () => {
  const { play } = connect()
  for (const name of untilAnswered) play(name)
  const { reply, approved } = play('opening-active-challenge')
  expect(reply).toEqual(approved)
})

test('a review comes due and starts a new question, as in the approved examples', () => {
  const { play, answer } = connect()
  for (const name of [...untilAnswered, 'assisted-retry']) play(name)
  expect(answer('POST', '/challenges', { book_id: 'seed', page: 2, review_of: 'q1' })).toMatchObject({
    status: 409,
    body: { error: { code: 'review_not_due' } },
  })
  answer('PUT', '/bookmarks/seed', { page: 2 })

  for (const name of ['opening-returning', 'review-challenge']) {
    const { reply, approved } = play(name)
    expect(reply).toEqual(approved)
  }
  // Pressing twice brings back the same question.
  expect(play('review-challenge').reply).toMatchObject({ status: 200, body: { challenge_id: 'q2' } })
})

test('it refuses with approved errors', () => {
  const { answer } = connect()
  expect(answer('GET', '/reader/open')).toMatchObject({ status: 401, body: { error: { code: 'session_expired' } } })

  answer('POST', '/sessions')
  expect(answer('GET', '/books/seed/pages/99')).toMatchObject({ status: 404, body: { error: { code: 'not_found' } } })
  answer('POST', '/challenges', { book_id: 'seed', page: 2 })
  expect(answer('POST', '/attempts', { challenge_id: 'q1' })).toMatchObject({
    status: 403,
    body: { error: { code: 'consent_required' } },
  })
})

test('a chapter follows the approved steps, apart from the words of its question and feedback', () => {
  const answer = createSampleApi(() => Date.parse('2026-12-27T11:30:00+05:30'))
  answer('POST', '/sessions')
  answer('PUT', '/sessions/current/consent', { text_assessment: true, speech: false })

  // The number of missed ideas came after these examples.
  const ownWords = new Set(['question', 'message', 'hint', 'idea_id', 'attempt_id', 'language', 'missed'])
  const withoutWords = (value: unknown): unknown =>
    JSON.parse(JSON.stringify(value ?? null), (key, item) => {
      if (ownWords.has(key)) return undefined
      return key.endsWith('_at') && item ? Date.parse(item) : item
    })
  for (const step of scenarios.steps) {
    const path = step.path.replace('/api/v1', '')
    const { status, body } = answer(step.method, path, step.request ?? {}, step.request_headers?.['X-Activity-ID'] ?? null)
    expect([step.name, status]).toEqual([step.name, step.status])
    expect(withoutWords(body), step.name).toEqual(withoutWords(step.response))
  }
})
