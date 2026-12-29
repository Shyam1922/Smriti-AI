import { describe, expect, test, vi } from 'vitest'
import { PdfError, readPdf } from './pdf'
import { findProblem, joinPages, readPageLines, readPages, useActualText, type PdfItem } from './pdfText'
import { makePdf } from '../test-pdf'

const signal = () => new AbortController().signal
const file = (content: BlobPart) => new File([content], 'book.pdf', { type: 'application/pdf' })
const failure = (reading: Promise<unknown>) =>
  reading.then(
    () => null,
    (cause: unknown) => (cause instanceof PdfError ? cause.code : cause),
  )

const hex = (text: string) => Array.from(text, (letter) => letter.charCodeAt(0).toString(16).padStart(4, '0')).join('')

describe('reading a real PDF file', () => {
  test('uses the real letters that the file gives for joined shapes', async () => {
    const pdf = makePdf([['Before {ActualText} after, on one line of text.']]).replace(/(.*)\{ActualText\}(.*)/, (_all, before: string, after: string) =>
      `${before}) Tj /Span <</ActualText <FEFF${hex('क्षा')}>>> BDC (xy) Tj EMC (${after}`)
    expect(await readPdf(file(pdf), () => {}, signal())).toEqual(['Before क्षा after, on one line of text.'])
  })

  test('gives the text of each page, and counts the pages', async () => {
    const progress = vi.fn<(page: number, total: number) => void>()
    const pdf = makePdf([
      ['Roots take in water from the soil.', 'Stems carry it up to the leaves.'],
      ['Leaves make food from light, water and air.'],
    ])
    expect(await readPdf(file(pdf), progress, signal())).toEqual([
      'Roots take in water from the soil. Stems carry it up to the leaves.',
      'Leaves make food from light, water and air.',
    ])
    expect(progress.mock.calls).toEqual([[1, 2], [2, 2]])
  })

  test('a file that is not a PDF, an empty one and pictures of pages each say so', async () => {
    const nothing = vi.fn<() => void>()
    expect(await failure(readPdf(file('Just some words'), nothing, signal()))).toBe('not_pdf')
    expect(await failure(readPdf(file(''), nothing, signal()))).toBe('not_pdf')
    expect(await failure(readPdf(file(makePdf([[], ['12']])), nothing, signal()))).toBe('no_text')
    const huge = Object.defineProperty(file(''), 'size', { value: 101 * 1024 * 1024 })
    expect(await failure(readPdf(huge, nothing, signal()))).toBe('too_large')
  })

  test('stops when the student leaves', async () => {
    const leaving = new AbortController()
    const reading = readPdf(file(makePdf([['One.'], ['Two.'], ['Three.']])), () => leaving.abort(), leaving.signal)
    await expect(reading).rejects.toMatchObject({ name: 'AbortError' })
  })
})

/** Lines from the top down, each 12 high and 14 apart unless it says something else. */
type Printed = string | { text: string; left?: number; width?: number; height?: number; gap?: number }
function page(...printed: Printed[]) {
  let y = 800
  const items: PdfItem[] = printed.map((line) => {
    const { text, left = 50, width = 400, height = 12, gap = 14 } = typeof line === 'string' ? { text: line } : line
    y -= gap
    return { str: text, hasEOL: true, transform: [height, 0, 0, height, left, y], width, height }
  })
  return readPageLines(items)
}
const read = (...printed: Printed[]) => readPages([page(...printed)])[0]

const item = (str: string, hasEOL = false): PdfItem => ({ str, hasEOL, transform: [12, 0, 0, 12, 0, 0], width: 5, height: 12 })
const start = (actualText: string | null = null) => ({ type: 'beginMarkedContentProps', actualText })
const end = { type: 'endMarkedContent' }
const text = (...content: Parameters<typeof useActualText>[0]) =>
  useActualText(content).map(({ str, hasEOL }) => str + (hasEOL ? '|' : '')).join('')

test('the letters of a group take the place of its shapes, and spaces and line ends stay', () => {
  expect(text(start(), item('प्र'), start('तीक्षा'), item(' '), item('ती'), item('ा', true), end, item('है'), end)).toBe('प्र तीक्षा|है')
  expect(text(item('म', true), start('ध्य'), item('', true), end, item('ा'))).toBe('म||ध्या')
  expect(text(start('हैं'), item('ह'), start('x'), item('y'), end, end)).toBe('हैं')
  expect(text(item('a'), start(''), item('•'), end, item('b'))).toBe('ab')
})

/** A line that is only as wide as its words, as in a list or a narrow column. */
const short = (words: string, gap: number, left = 50): Printed => ({ text: words, left, width: words.length * 6, gap })

describe('making paragraphs from printed lines', () => {
  test('lines of one paragraph become one line, and divided words are put back together', () => {
    expect(read('Water moves from the roots to the', 'leaves. This is called tran-', 'spiration, and it needs sun.')).toBe(
      'Water moves from the roots to the leaves. This is called transpiration, and it needs sun.',
    )
    expect(read('A well-kept seed grows. A well-', 'kept one lasts, as in 1987-', '88 and in the Indo-', 'Gangetic plain.')).toBe(
      'A well-kept seed grows. A well-kept one lasts, as in 1987-88 and in the Indo-Gangetic plain.',
    )
  })

  test('a gap, a bigger heading, an indent or a short last line starts a new paragraph', () => {
    expect(read('First part.', 'Still the first.', { text: 'Second part.', gap: 28 })).toBe('First part. Still the first.\n\nSecond part.')
    expect(read({ text: 'Transport', height: 18 }, 'Water moves up.', 'It needs sun.')).toBe('Transport\n\nWater moves up. It needs sun.')
    expect(read({ text: 'Transport in', height: 24 }, { text: 'plants', height: 24, gap: 34 }, { text: 'Water moves.', gap: 40 }, 'It rises.')).toBe(
      'Transport in plants\n\nWater moves. It rises.',
    )
    expect(read('It ends here.', { text: 'A new one begins.', left: 65 })).toBe('It ends here.\n\nA new one begins.')
    expect(read('A long line that', { text: 'ends here.', width: 90 }, 'A new one begins.')).toBe('A long line that ends here.\n\nA new one begins.')
  })

  test('every list item keeps its own line', () => {
    expect(read('Plants need', '• water', '• light', '1. Roots', '2. Stems')).toBe('Plants need\n• water\n• light\n1. Roots\n2. Stems')
  })

  test('the points of a slide stay apart when their bullets are drawings', () => {
    const title: Printed = { text: 'The encoder reads one word after another, up to the end.', gap: 30 }
    const points = [
      short('Reads the words in order', 17, 70),
      short('Updates its state at each step', 17, 70),
      short('Keeps the final state and', 17, 70),
      short('the cell state', 14, 70),
      short('Passes both on', 17, 70),
    ]
    expect(read(title, ...points)).toBe(
      [
        'The encoder reads one word after another, up to the end.',
        'Reads the words in order',
        'Updates its state at each step',
        'Keeps the final state and the cell state',
        'Passes both on',
      ].join('\n\n'),
    )
  })

  test('a paragraph in a narrow column stays whole, also when its lines start with names', () => {
    const wide: Printed = { text: 'A map of the river is on the next page of this book.', gap: 30 }
    const lines = ['The river flows past', 'Rishikesh and comes to', 'Haridwar, where boats', 'carry people to see', 'Kanpur far downstream']
    const column = lines.map((line, index) => short(line, index ? 14 : 30))
    expect(read(wide, ...column)).toBe(`A map of the river is on the next page of this book.\n\n${lines.join(' ')}`)
  })

  test('Hindi, joined letters and invisible characters', () => {
    expect(read('पौधे पानी लेते हैं |', 'वे बढ़ते हैं।')).toBe('पौधे पानी लेते हैं । वे बढ़ते हैं।')
    expect(read('The \ufb01rst \ufb02ower\u00ads\u0007 open.')).toBe('The first flowers open.')
  })

  test('page numbers and repeated titles are removed, and the rest of the text is not', () => {
    const pages = [1, 2, 3, 4].map((n) =>
      page('Biology for Class 10', `Page ${n} is about plants.`, 'Biology for Class 10', 'They grow.', 'Every day.', `${n + 36}`),
    )
    expect(readPages(pages)[0]).toBe('Page 1 is about plants. Biology for Class 10 They grow. Every day.')
    expect(readPages([page('- xiv -', 'Roots.', 'Stems.', 'Leaves.', '12 of 300')])[0]).toBe('Roots. Stems. Leaves.')
    expect(readPages([page('In 1947', 'India became free.')])[0]).toBe('In 1947 India became free.')
    const chapters = [1, 2, 3].map((n) => page('Biology', { text: `Chapter ${n}`, height: 20, gap: 40 }, 'Plants need water.', 'They grow.'))
    expect(readPages(chapters)[2]).toBe('Chapter 3\n\nPlants need water. They grow.')
  })

  test('page numbers are known by the way they count the pages, or by the gap before them', () => {
    const body = ['Roots take in water.', 'Stems carry it.', 'Leaves use it.', 'They need light.']
    const book = [1, 2, 3].map((n) => page(`The Life of Seeds ${n + 20}`, { text: 'Roots take in water.', gap: 40 }, ...body.slice(1), `${n + 20}`))
    expect(readPages(book)).toEqual(book.map(() => body.join(' ')))
    const hindi = ['१२', '१३'].map((number) => page(number, ...body))
    expect(readPages(hindi)[1]).toBe(body.join(' '))
    // Only one page, so nothing counts, but the number stands on its own.
    expect(readPages([page(...body, { text: '245', gap: 60 })])[0]).toBe(body.join(' '))
    expect(readPages([page(...body), page('7')])[1]).toBe('')
  })

  test('numbers that belong to the text stay, also at the top or bottom of several pages', () => {
    const rain = [1200, 900, 400].map((mm) => page('Every year', `Rainfall in mm: ${mm}`, 'More rain helps plants', `Trees counted: ${mm / 10}`))
    expect(readPages(rain)[1]).toContain('Rainfall in mm: 900')
    expect(readPages(rain)[1]).toContain('Trees counted: 90')
    const steps = [1, 2, 3].map((n) => page(`Step ${n}`, 'Take a clean glass', 'Fill it with water', `Look at picture ${n}`))
    expect(readPages(steps)[2]).toBe('Step 3 Take a clean glass Fill it with water Look at picture 3')
    const table = page('Free in', '1947', 'A republic in', '1950')
    expect(readPages([table])[0]).toBe('Free in 1947 A republic in 1950')
  })

  test('a sentence that goes on over the page stays one sentence', () => {
    expect(joinPages(['Water moves from', 'the roots.', '', 'Leaves make food.'])).toBe('Water moves from the roots.\n\nLeaves make food.')
    expect(joinPages(['It is called tran-', 'spiration.'])).toBe('It is called transpiration.')
    const long = 'तना जड़ों से पत्तियों तक पानी पहुँचाता है, जबकि पत्तियाँ अपना बनाया हुआ भोजन'
    expect(joinPages([long, 'नीचे भेजती हैं।'])).toBe(`${long} नीचे भेजती हैं।`)
    expect(joinPages(['बीजों का जीवन', 'अध्याय 1'])).toBe('बीजों का जीवन\n\nअध्याय 1')
    expect(joinPages(['', ''])).toBe('')
  })
})

test('pages without letters, or with letters that mean nothing, are noticed', () => {
  expect(findProblem(['Roots take in water from the soil, and stems carry it up.', ''])).toBeNull()
  expect(findProblem(['पौधे मिट्टी से पानी लेते हैं और बढ़ते हैं।'])).toBeNull()
  expect(findProblem(['', '12', ''])).toBe('no_text')
  // A short text with blank pages around it, and a scanned book with a printed cover.
  expect(findProblem(['', 'Roots take in water from the soil.', '', ''])).toBeNull()
  expect(findProblem(['The Life of Seeds, by A. Writer', ...Array.from({ length: 30 }, () => '')])).toBe('no_text')
  // A few readable pages in a long scan are still worth reading.
  expect(findProblem(['Roots take in water. '.repeat(60), ...Array.from({ length: 30 }, () => '')])).toBeNull()
  expect(findProblem(['\ue001\ue002\ue003 Roots take in water.'.repeat(2)])).toBe('unreadable')
  expect(findProblem(['\ufffd'.repeat(50)])).toBe('unreadable')
})
