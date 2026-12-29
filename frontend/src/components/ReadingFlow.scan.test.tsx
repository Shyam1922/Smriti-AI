import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { button, heading, openFlow } from '../test-flow'
import { makePdf } from '../test-pdf'
import { connectTestServer } from '../test-server'

/* The test browser can't draw, so each picture only holds the number of its page. */
const { draw, close } = vi.hoisted(() => ({
  draw: vi.fn<(page: number) => Promise<Blob>>(),
  close: vi.fn<() => void>(),
}))
vi.mock('../lib/pagePictures', () => ({ openPictures: async () => ({ draw, close }) }))

beforeEach(() => {
  draw.mockImplementation(async (page) => new Blob([`page ${page}`], { type: 'image/jpeg' }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const HINDI = 'POST /scans/pages?language=hi'
const PICTURES = 'These pages are pictures'
const CHECK = 'Check the text'
const textBox = () => screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Text from your book' })
const box = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name })
/** Page 2 is drawn only once the returned function is called. */
function holdPageTwo() {
  let finish: (() => void) | undefined
  const held = new Promise<void>((done) => {
    finish = done
  })
  const drawAtOnce = draw.getMockImplementation()
  draw.mockImplementation(async (page) => {
    if (page === 2) await held
    return drawAtOnce?.(page) ?? new Blob()
  })
  return () => finish?.()
}
const sentPages = async (flow: Flow, route = HINDI) =>
  Promise.all(flow.server.sentTo(route).map(({ body }) => (body as Blob).text()))

type Flow = ReturnType<typeof openFlow>

/** Chooses a PDF that holds only pictures. */
async function chooseScan(total: number, server = connectTestServer()) {
  const flow = openFlow(server)
  await flow.press('Use my own book')
  await heading('Where is your book?')
  const pdf = makePdf(Array.from({ length: total }, () => []))
  await flow.user.upload(screen.getByLabelText('PDF file'), new File([pdf], 'Old_book.pdf', { type: 'application/pdf' }))
  return flow
}
const setPages = (from: string, to: string) => {
  fireEvent.change(box('From'), { target: { value: from } })
  fireEvent.change(box('to'), { target: { value: to } })
}
const chooseLanguage = (flow: Flow, name = 'Hindi') =>
  flow.user.selectOptions(screen.getByRole('combobox', { name: 'Language of the book' }), name)

async function openScan(total: number) {
  const server = connectTestServer()
  server.changeOnce('POST /sessions', (session) => ({ ...session, feedback_languages: ['en', 'hi', 'or'] }))
  const flow = await chooseScan(total, server)
  await heading(PICTURES)
  return flow
}

test('nothing is sent before the student has seen what it means and pressed the button', async () => {
  const flow = await openScan(3)
  expect(screen.getByText(/Smriti sends/)).toHaveTextContent(
    'Smriti sends pictures of 3 pages to Sarvam AI. This uses 3 of today’s requests. Sarvam AI may keep the pictures for up to 45 days. Smriti doesn’t keep them.',
  )
  const languages = screen.getAllByRole('option').map(({ textContent }) => textContent)
  expect(languages).toEqual(['Choose a language', 'English', 'Hindi', 'Odia'])

  await flow.press('Read these 3 pages')
  const select = screen.getByRole('combobox', { name: 'Language of the book' })
  expect(select).toHaveFocus()
  expect(select).toHaveAccessibleDescription('Choose the language of the book.')
  expect(draw).not.toHaveBeenCalled()
  expect(flow.server.sentTo(HINDI)).toEqual([])
})

test('only the chosen pages are sent, and the student checks their text before it becomes a book', async () => {
  const flow = await openScan(40)
  expect([box('From').value, box('to').value]).toEqual(['1', '10'])
  setPages('7', '9')
  await chooseLanguage(flow)
  flow.server.changeOnce(HINDI, () => ({ text: 'बीज सोते\u0000 हैं।', left_out: 0 }))
  await flow.press('Read these 3 pages')
  await heading(CHECK)
  expect(await sentPages(flow)).toEqual(['page 7', 'page 8', 'page 9'])
  expect(new Set(flow.server.sentTo(HINDI).map(({ id }) => id)).size).toBe(3)
  expect(close).toHaveBeenCalledOnce()

  expect((await textBox()).value).toMatch(/^बीज सोते हैं।\n\nRoots take in water from the soil\./)
  expect(screen.getByText(/some words can be wrong/)).toHaveTextContent('Tables, pictures, footnotes and page numbers are left out.')
  expect(box('Name of the book')).toHaveValue('Old book')

  fireEvent.change(await textBox(), { target: { value: 'Seeds sleep. They wake up in spring.' } })
  await flow.press('Read it first')
  await heading('Old book')
  const [sent] = flow.server.sentTo('POST /books')
  expect(sent?.body).toMatchObject({ title: 'Old book', text: 'Seeds sleep. They wake up in spring.' })
})

describe('choosing pages', () => {
  test('more than ten say so at once, and pages the PDF does not have are refused', async () => {
    const flow = await openScan(40)
    await chooseLanguage(flow)
    setPages('1', '11')
    expect(box('From')).toHaveAccessibleDescription('Smriti can read 10 scanned pages for one book. Choose fewer.')
    await flow.press('Read the pages')
    setPages('40', '41')
    expect(box('From')).toHaveAccessibleDescription('Choose pages from 1 to 40.')
    await flow.press('Read the pages')
    expect(box('From')).toHaveFocus()
    expect(draw).not.toHaveBeenCalled()
  })

  test('a page that was read is never sent twice in one language, and corrections survive a look back', async () => {
    const flow = await openScan(3)
    await chooseLanguage(flow)
    setPages('1', '2')
    await flow.press('Read these 2 pages')
    await heading(CHECK)
    fireEvent.change(await textBox(), { target: { value: 'My correction.' } })
    await flow.press('Back')
    await heading(PICTURES)
    expect(screen.queryByText(/Smriti sends/)).not.toBeInTheDocument()
    await flow.press('Go on')
    expect(await textBox()).toHaveValue('My correction.')

    await flow.press('Back')
    await heading(PICTURES)
    setPages('1', '3')
    await flow.press('Read the other page')
    await heading(CHECK)
    expect(await sentPages(flow)).toEqual(['page 1', 'page 2', 'page 3'])

    await flow.press('Back')
    await heading(PICTURES)
    await chooseLanguage(flow, 'Odia')
    await flow.press('Read these 3 pages')
    await heading(CHECK)
    expect(await sentPages(flow, 'POST /scans/pages?language=or')).toHaveLength(3)
  })
})

describe('when something goes wrong', () => {
  test('one slow page leaves the others, and trying again has a new ID', async () => {
    const flow = await openScan(3)
    await chooseLanguage(flow)
    flow.server.replyOnce(HINDI, 504, { error: { code: 'scan_timeout', retryable: true, message: 'x', language: 'en' } })
    await flow.press('Read these 3 pages')
    expect(await screen.findByRole('alert')).toHaveTextContent('Reading took too long.')
    expect(screen.getByText(/Still missing/)).toHaveTextContent('Smriti has read 2 of 3 pages. Still missing: page 1.')
    await flow.press('Read the other page')
    await heading(CHECK)
    expect(await sentPages(flow)).toEqual(['page 1', 'page 2', 'page 3', 'page 1'])
    const ids = flow.server.sentTo(HINDI).map(({ id }) => id)
    expect(new Set(ids).size).toBe(4)
  })

  test('at the daily limit no more pages are sent, and the ones that were read can be used', async () => {
    const flow = await openScan(6)
    await chooseLanguage(flow)
    const release = flow.server.holdOnce(HINDI)
    await flow.press('Read these 6 pages')
    // The second page arrives first. The limit is then reached at the third.
    await vi.waitFor(() => expect(flow.server.sentTo(HINDI)).toHaveLength(2))
    flow.server.refuseOnce(HINDI, 'rate_limited')
    release()
    expect(await screen.findByRole('alert')).toHaveTextContent('Smriti has reached its limit for now.')
    expect(flow.server.sentTo(HINDI)).toHaveLength(4)
    expect(screen.getByText(/Still missing/)).toHaveTextContent('Smriti has read 3 of 6 pages. Still missing: pages 3, 5 and 6.')
    await flow.press('Go on with the 3 pages already read')
    await heading(CHECK)
  })

  test('while scans are not available, one press sends no more than it must', async () => {
    const flow = await openScan(8)
    await chooseLanguage(flow)
    flow.server.refuseOnce(HINDI, 'unavailable')
    await flow.press('Read these 8 pages')
    expect(await screen.findByRole('alert')).toHaveTextContent('Smriti can’t read pictures of pages right now.')
    expect(flow.server.sentTo(HINDI)).toHaveLength(2)
  })

  test('a page the browser cannot draw is never sent', async () => {
    const flow = await openScan(2)
    await chooseLanguage(flow)
    draw.mockRejectedValueOnce(new Error('strange picture'))
    await flow.press('Read these 2 pages')
    expect(await screen.findByRole('alert')).toHaveTextContent('Your browser couldn’t make a picture of that page.')
    expect(await sentPages(flow)).toEqual(['page 2'])
  })

  test('pages without any words say so', async () => {
    const flow = await openScan(1)
    await chooseLanguage(flow)
    flow.server.changeOnce(HINDI, () => ({ text: ' ', left_out: 2 }))
    await flow.press('Read this page')
    expect(await screen.findByText('Sarvam AI found no words on this page. Choose others.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Go on' })).not.toBeInTheDocument()
  })
})

test('Stop keeps what was already sent and sends nothing more', async () => {
  const flow = await openScan(5)
  await chooseLanguage(flow)
  const release = flow.server.holdOnce(HINDI)
  await flow.press('Read these 5 pages')
  // The second page has arrived by now, but the button keeps its words.
  expect(await screen.findByText('1 of 5 done')).toBeInTheDocument()
  expect(button('Read these 5 pages')).toHaveAttribute('aria-disabled', 'true')
  await flow.press('Stop')
  expect(screen.getByText(/^Stopping\./)).toBeInTheDocument()
  release()
  expect(await screen.findByText(/Still missing/)).toHaveTextContent('Smriti has read 2 of 5 pages. Still missing: pages 3, 4 and 5.')
  await waitFor(() => expect(button('Read the other 3 pages')).toHaveFocus())
  expect(flow.server.sentTo(HINDI)).toHaveLength(2)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

describe('a page that is still being drawn', () => {
  test('is not sent after Stop, and the page that was read is kept', async () => {
    const flow = await openScan(3)
    await chooseLanguage(flow)
    const finish = holdPageTwo()
    await flow.press('Read these 3 pages')
    expect(await screen.findByText('1 of 3 done')).toBeInTheDocument()
    await flow.press('Stop')
    finish()
    expect(await screen.findByText(/Still missing/)).toHaveTextContent('Smriti has read 1 of 3 pages. Still missing: pages 2 and 3.')
    expect(await sentPages(flow)).toEqual(['page 1'])
    await flow.press('Go on with the page already read')
    await heading(CHECK)
    expect((await textBox()).value).toContain('Roots take in water from the soil.')
  })

  test('is not sent when the limit was reached meanwhile', async () => {
    const flow = await openScan(3)
    await chooseLanguage(flow)
    const finish = holdPageTwo()
    flow.server.refuseOnce(HINDI, 'rate_limited')
    await flow.press('Read these 3 pages')
    await vi.waitFor(() => expect(flow.server.sentTo(HINDI)).toHaveLength(1))
    // Let the refusal arrive first.
    await new Promise((done) => setTimeout(done, 20))
    finish()
    expect(await screen.findByRole('alert')).toHaveTextContent('Smriti has reached its limit for now.')
    expect(await sentPages(flow)).toEqual(['page 1'])
  })
})

test('a chosen scan survives another screen, and can be removed', async () => {
  const flow = await openScan(2)
  await flow.goTo('My books')
  await flow.press('Add a book')
  await flow.press('Go on with Old book')
  await heading(PICTURES)
  await flow.press('Remove Old book')
  await heading('Where is your book?')
  expect(button('A PDF file')).toBeInTheDocument()
})

test('where the server does not offer it, the old message stays', async () => {
  const server = connectTestServer()
  server.changeOnce('POST /sessions', (session) => ({ ...session, scans: undefined }))
  await chooseScan(2, server)
  expect(await screen.findByRole('alert')).toHaveTextContent('That PDF holds pictures of its pages')
})
