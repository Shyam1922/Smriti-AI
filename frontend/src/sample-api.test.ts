import { expect, test } from 'vitest'
import { createSampleApi } from '../sample-api'

/* The stand-in must show students and testers exactly what the contract approved. */

type Example = { method: string; path: string; status: number; request: object | null; response: unknown }
const examples = import.meta.glob<Example>('../../contracts/fixtures/v0.3/*.json', { eager: true, import: 'default' })

function play(names: string[]) {
  const answer = createSampleApi()
  return names.map((name) => {
    const example = examples[`../../contracts/fixtures/v0.3/${name}.json`]
    if (!example) throw new Error(`no example called ${name}`)
    const reply = answer(example.method, example.path.replace('/api/v1', ''), example.request ?? {})
    return { reply, expected: { status: example.status, body: example.response } }
  })
}

test.each([['successful-retry'], ['assisted-retry']])('it repeats the approved examples up to %s', (ending) => {
  const steps = play([
    'session-created',
    'opening-new',
    'sample-page-one',
    'sample-page',
    'challenge',
    'consent-granted',
    'partial-answer',
    ending,
  ])
  for (const { reply, expected } of steps) expect(reply).toEqual(expected)
})

test('it describes an open question the way the approved example does', () => {
  const steps = play(['session-created', 'challenge', 'opening-active-challenge'])
  const { open_challenge } = steps[2]!.expected.body as { open_challenge: object }
  expect(steps[2]!.reply.body).toMatchObject({ open_challenge })
})

test('it refuses with approved errors', () => {
  const answer = createSampleApi()
  expect(answer('GET', '/reader/open')).toMatchObject({ status: 401, body: { error: { code: 'session_expired' } } })

  answer('POST', '/sessions')
  expect(answer('GET', '/books/seed/pages/99')).toMatchObject({ status: 404, body: { error: { code: 'not_found' } } })
  answer('POST', '/challenges', { page: 2 })
  expect(answer('POST', '/attempts', { challenge_id: 'q1' })).toMatchObject({
    status: 403,
    body: { error: { code: 'consent_required' } },
  })
})
