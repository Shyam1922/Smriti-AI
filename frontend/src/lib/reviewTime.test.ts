import { expect, test } from 'vitest'
import { reviewLabel, waitLabel } from './reviewTime'

/* Local times, so the tests pass in every time zone. */
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute)

test.each([
  ['a time that has passed', at(26, 15, 59), 'Smriti can ask you again now'],
  ['this very moment', at(26, 16), 'Smriti can ask you again now'],
  ['later today', at(26, 16, 10), 'Smriti asks you again today at 4:10 pm'],
  ['the last minute of today', at(26, 23, 59), 'Smriti asks you again today at 11:59 pm'],
  ['just after midnight', at(27, 0, 5), 'Smriti asks you again tomorrow at 12:05 am'],
  ['the end of tomorrow', at(27, 23, 59), 'Smriti asks you again tomorrow at 11:59 pm'],
  ['the day after tomorrow', at(28, 9), 'Smriti asks you again on 28 December at 9:00 am'],
  ['tomorrow in a new year', new Date(2027, 0, 1, 10), 'Smriti asks you again tomorrow at 10:00 am', at(31, 16)],
])('%s', (_name, due, label, now = at(26, 16)) => {
  expect(reviewLabel(due.toISOString(), now)).toBe(label)
})

test('the time zone of the server does not matter', () => {
  const now = new Date('2026-12-26T10:00:00Z')
  expect(reviewLabel('2026-12-26T15:40:00+05:30', now)).toBe(reviewLabel('2026-12-26T10:10:00Z', now))
  expect(reviewLabel('2026-12-26T15:30:00+05:30', now)).toBe('Smriti can ask you again now')
})

test.each([
  [1, 'in 1 second'],
  [59, 'in 59 seconds'],
  [60, 'in 1 minute'],
  [61, 'in 2 minutes'],
  [59 * 60, 'in 59 minutes'],
  [59 * 60 + 1, 'today at 4:59 pm'],
  [2 * 3600, 'today at 6:00 pm'],
  [8 * 3600, 'tomorrow at 12:00 am'],
])('a wait of %i seconds', (seconds, label) => {
  expect(waitLabel(seconds, at(26, 16))).toBe(label)
})
