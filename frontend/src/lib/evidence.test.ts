import { afterEach, describe, expect, test, vi } from 'vitest'
import { revealPassage, type AssessedIdea, type Evidence, type IdeaStatus } from './evidence'

const page =
  'A seed bank keeps seeds cool and dry to slow ageing. Staff periodically test whether the seeds still sprout. If too few sprout, staff grow a fresh crop to replace the stored seeds.'
const first = 'A seed bank keeps seeds cool and dry to slow ageing.'
const second = 'Staff periodically test whether the seeds still sprout.'
const firstEvidence: Evidence = { page: 2, start: 0, end: 52, excerpt: first }
const secondEvidence: Evidence = { page: 2, start: 53, end: 108, excerpt: second }

const idea = (idea_id: string, status: IdeaStatus, evidence: Evidence | null): AssessedIdea => ({
  idea_id,
  status,
  evidence,
})
const wholePageHidden = [{ kind: 'hidden', start: 0 }]

describe('what the student sees', () => {
  test.each(['missing', 'contradicted', 'uncertain'] as const)('a %s idea stays hidden', (status) => {
    const ideas = [idea('i1', 'covered', firstEvidence), idea('i2', status, secondEvidence)]
    expect(revealPassage(2, page, ideas)).toEqual([
      { kind: 'text', start: 0, text: first },
      { kind: 'hidden', start: 52 },
    ])
  })

  test('two remembered sentences join up, and the unasked third stays hidden', () => {
    const ideas = [idea('i1', 'covered', firstEvidence), idea('i2', 'covered', secondEvidence)]
    expect(revealPassage(2, page, ideas)).toEqual([
      { kind: 'text', start: 0, text: `${first} ${second}` },
      { kind: 'hidden', start: 108 },
    ])
  })

  test('a remembered middle sentence has cloth on both sides', () => {
    const ideas = [idea('i1', 'missing', firstEvidence), idea('i2', 'covered', secondEvidence)]
    expect(revealPassage(2, page, ideas)).toEqual([
      { kind: 'hidden', start: 0 },
      { kind: 'text', start: 53, text: second },
      { kind: 'hidden', start: 108 },
    ])
  })

  test('nothing remembered hides the whole page', () => {
    const ideas = [idea('i1', 'missing', firstEvidence), idea('i2', 'missing', secondEvidence)]
    expect(revealPassage(2, page, ideas)).toEqual(wholePageHidden)
  })
})

describe('a bad position hides the whole page, even beside a good one', () => {
  test.each<[string, Evidence | null]>([
    ['missing', null],
    ['on another page', { ...secondEvidence, page: 1 }],
    ['one character too long', { ...secondEvidence, end: 109 }],
    ['past the end of the page', { ...secondEvidence, end: 9999 }],
    ['negative', { ...secondEvidence, start: -1 }],
    ['empty', { page: 2, start: 60, end: 60, excerpt: '' }],
    ['not a whole number', { ...secondEvidence, start: 53.5 }],
    ['for different words', { ...secondEvidence, excerpt: 'Staff never test the seeds.' }],
    ['overlapping the first', { page: 2, start: 40, end: 52, excerpt: page.slice(40, 52) }],
    ['a repeat of the first', firstEvidence],
  ])('%s', (_name, evidence) => {
    const ideas = [idea('i1', 'covered', firstEvidence), idea('i2', 'missing', evidence)]
    expect(revealPassage(2, page, ideas)).toEqual(wholePageHidden)
  })

  test('the same idea twice', () => {
    const ideas = [idea('i1', 'covered', firstEvidence), idea('i1', 'covered', secondEvidence)]
    expect(revealPassage(2, page, ideas)).toEqual(wholePageHidden)
  })

  test('ideas out of page order', () => {
    const ideas = [idea('i2', 'covered', secondEvidence), idea('i1', 'covered', firstEvidence)]
    expect(revealPassage(2, page, ideas)).toEqual(wholePageHidden)
  })

  test('no ideas at all', () => {
    expect(revealPassage(2, page, [])).toEqual(wholePageHidden)
  })
})

describe('a position inside a visible letter hides the whole page', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const hindi = 'बीज बैंक। बीज ठंडे रखे जाते हैं।'
  test.each([
    ['ending after ब in बी', hindi, 10, 11],
    ['starting after ब in बी', hindi, 11, 32],
    ['ending inside a farmer emoji made of three characters', '👩‍🌾 stores seeds.', 0, 1],
  ])('%s', (_name, text, start, end) => {
    const excerpt = Array.from(text).slice(start, end).join('')
    expect(revealPassage(2, text, [idea('i1', 'covered', { page: 2, start, end, excerpt })])).toEqual(wholePageHidden)
  })

  test('a browser that cannot find whole letters shows nothing', () => {
    const ideas = [idea('i1', 'covered', firstEvidence)]
    expect(revealPassage(2, page, ideas)).not.toEqual(wholePageHidden)

    vi.stubGlobal('Intl', {})
    expect(revealPassage(2, page, ideas)).toEqual(wholePageHidden)
  })
})

describe('other scripts', () => {
  test('an emoji before the sentence does not shift it', () => {
    const text = 'Seed banks protect plants 🌱. Cool, dry storage slows ageing. Staff test the seeds.'
    const excerpt = 'Cool, dry storage slows ageing.'
    expect(revealPassage(1, text, [idea('i1', 'covered', { page: 1, start: 29, end: 60, excerpt })])).toEqual([
      { kind: 'hidden', start: 0 },
      { kind: 'text', start: 29, text: excerpt },
      { kind: 'hidden', start: 60 },
    ])
  })

  test('Hindi vowel signs and joined letters stay whole', () => {
    const text = 'बीज बैंक। बीज ठंडे रखे जाते हैं।'
    const excerpt = 'बीज ठंडे रखे जाते हैं।'
    expect(revealPassage(2, text, [idea('i1', 'covered', { page: 2, start: 10, end: 32, excerpt })])).toEqual([
      { kind: 'hidden', start: 0 },
      { kind: 'text', start: 10, text: excerpt },
    ])
  })
})
