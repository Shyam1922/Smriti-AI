import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, test, vi } from 'vitest'
import { EMPTY_DRAFT, type BookDraft } from '../lib/bookDraft'
import { makePdf } from '../test-pdf'
import { AddBook } from './AddBook'
import { ChoosePages, PasteText, type FirstStep } from './BookDetails'

const LIMIT = 600_000

const box = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name })
const paste = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })

/** Shows the screen for pasted text, or for a PDF when the draft has one. */
function showDetails(changes: Partial<BookDraft> = {}) {
  const onAdd = vi.fn<(book: { title: string; text: string }, first: FirstStep) => void>()
  const onRemove = vi.fn<() => void>()
  function Parent() {
    const [draft, onChange] = useState({ ...EMPTY_DRAFT, ...changes })
    return draft.pdf ? (
      <ChoosePages {...{ draft, onChange, onAdd, onRemove }} />
    ) : (
      <PasteText {...{ draft, onChange, onAdd }} />
    )
  }
  const { unmount } = render(<Parent />)
  const user = userEvent.setup()
  const press = (name: string) => user.click(screen.getByRole('button', { name }))
  return { onAdd, onRemove, unmount, press, add: () => press('Ask me questions') }
}
const pdfDraft = (pages: string[], from = '1', to = String(pages.length)) => ({
  title: 'Plants',
  pdf: { name: 'plants', pages },
  from,
  to,
})

describe('pasting text', () => {
  const TEXT = 'Text from your book'

  test('it is sent exactly as pasted, whichever button is pressed', async () => {
    const { onAdd, press } = showDetails()
    paste(box('Name of the book'), ' पौधे 🌱')
    paste(box(TEXT), '  Roots.\n\n\tStems <b>carry</b> water.\n')
    await press('Ask me questions')
    await press('Read it first')
    const book = { title: ' पौधे 🌱', text: '  Roots.\n\n\tStems <b>carry</b> water.\n' }
    expect(onAdd.mock.calls).toEqual([
      [book, 'ask'],
      [book, 'read'],
    ])
  })

  test('the name can stay empty', async () => {
    const { onAdd, add } = showDetails({ title: '  ', text: 'Roots.' })
    await add()
    expect(onAdd).toHaveBeenCalledExactlyOnceWith({ title: 'My book', text: 'Roots.' }, 'ask')
  })

  test.each([
    ['nothing at all', '', '', TEXT, 'Paste some text first.'],
    ['a blank text', 'Plants', ' \n ', TEXT, 'Paste some text first.'],
    ['a long name', 'a'.repeat(81), 'Roots.', 'Name of the book', 'Shorten the name by 1 character.'],
    ['a long text', 'Plants', 'a'.repeat(LIMIT + 1234), TEXT, 'Shorten the text by 1,234 characters.'],
  ])('%s: the box says what to change and gets the focus, and nothing is sent', async (_name, title, text, name, message) => {
    const { onAdd, press } = showDetails({ title, text })
    for (const button of ['Ask me questions', 'Read it first']) {
      await press(button)
      expect(box(name)).toHaveFocus()
      expect(box(name)).toBeInvalid()
      expect(box(name)).toHaveAccessibleDescription(expect.stringContaining(message))
    }
    expect(onAdd).not.toHaveBeenCalled()
  })

  test('the limits count an emoji as one character, and crossing them is announced once', async () => {
    const { onAdd, add } = showDetails({ title: '🌱'.repeat(80), text: '🌱'.repeat(LIMIT) })
    expect(screen.getByText('0 characters left')).toBeInTheDocument()
    await add()
    expect(onAdd).toHaveBeenCalledOnce()
    paste(box(TEXT), 'a'.repeat(LIMIT + 1))
    expect(screen.getByText('1 character over the limit')).toBeInTheDocument()
    expect(screen.getByText('The text is over the limit of 6 lakh characters.')).toBeInTheDocument()
  })

  test('invisible characters from a PDF or Word are cleaned, because the server refuses them', () => {
    showDetails()
    paste(box(TEXT), 'Page one.\fPage two.\vLine\u0085next\u0000 \u0007end\tand\ud800 more')
    expect(box(TEXT)).toHaveValue('Page one.\nPage two.\nLine\nnext end\tand more')
    paste(box('Name of the book'), 'Plant\ttransport\u2028again')
    expect(box('Name of the book')).toHaveValue('Plant transport again')
  })
})

/** Shows the screen where the student chooses a file. */
function showChoice(
  chosen: { name: string; onContinue: () => void } | null = null,
  onScan?: (name: string, file: File, pages: number) => void,
) {
  const onRead = vi.fn<(name: string, pages: string[]) => void>()
  const onPaste = vi.fn<() => void>()
  render(<AddBook onRead={onRead} onScan={onScan} chosen={chosen} onPaste={onPaste} />)
  // Without this, the test tool itself would refuse what isn't a PDF.
  const user = userEvent.setup({ applyAccept: false })
  const upload = (file: File) => user.upload(screen.getByLabelText('PDF file'), file)
  const choose = (content: string, name = 'book.pdf') =>
    upload(new File([content], name, { type: 'application/pdf' }))
  return { user, onRead, onPaste, upload, choose }
}

describe('choosing a PDF', () => {
  test('its name and the words of each page are read', async () => {
    const { onRead, choose } = showChoice()
    await choose(makePdf([['Roots take in water from the soil.'], ['Leaves make food from light.']]), 'Plant_life.PDF')
    const pages = ['Roots take in water from the soil.', 'Leaves make food from light.']
    await vi.waitFor(() => expect(onRead).toHaveBeenCalledExactlyOnceWith('Plant life', pages))
  })

  test('a PDF from before can be used again, and pasting stays possible', async () => {
    const onContinue = vi.fn<() => void>()
    const { user, onPaste } = showChoice({ name: 'Plant life', onContinue })
    expect(screen.getByRole('button', { name: 'Another PDF file' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Go on with Plant life' }))
    expect(onContinue).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Text I copied' }))
    expect(onPaste).toHaveBeenCalledOnce()
  })

  test.each([
    ['isn’t a PDF', 'Just some words', 'We couldn’t open that file.'],
    ['has only pictures', makePdf([[]]), 'That PDF holds pictures of its pages'],
  ])('a file that %s says so, and another one can be chosen', async (_name, content, message) => {
    const { onRead, choose } = showChoice()
    await choose(content)
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(onRead).not.toHaveBeenCalled()
    await choose(makePdf([['Roots take in water from the soil.']]))
    await vi.waitFor(() => expect(onRead).toHaveBeenCalledOnce())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test.each([
    ['only pictures', makePdf([[], ['12'], []]), 3],
    ['letters that can’t be read', makePdf([['Roots take in water']]).replace('Roots take in water', '\x80'.repeat(19)), 1],
  ])('a PDF with %s is offered as a scan where Smriti can read those', async (_name, content, pages) => {
    const onScan = vi.fn<(name: string, file: File, pages: number) => void>()
    const { onRead, choose } = showChoice(null, onScan)
    expect(screen.getByRole('button', { name: 'A PDF file' })).toHaveAccessibleDescription(/Scanned pages work too/)
    expect(screen.getByText(/it asks you before it sends any of them/)).toBeInTheDocument()
    await choose(content, 'Old_book.pdf')
    await vi.waitFor(() => expect(onScan).toHaveBeenCalledExactlyOnceWith('Old book', expect.any(File), pages))
    expect(onRead).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('other problems still say what is wrong', async () => {
    const onScan = vi.fn<(name: string, file: File, pages: number) => void>()
    const { choose } = showChoice(null, onScan)
    await choose('Just some words')
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t open that file.')
    expect(onScan).not.toHaveBeenCalled()
  })

  test('reading can be stopped, and then adds nothing', async () => {
    const { user, onRead, upload } = showChoice()
    const file = new File([makePdf([['Roots take in water from the soil.']])], 'book.pdf')
    const content = await file.arrayBuffer()
    const waiting: ((content: ArrayBuffer) => void)[] = []
    const opening = new Promise<ArrayBuffer>((resolve) => waiting.push(resolve))
    await upload(Object.defineProperty(file, 'arrayBuffer', { value: () => opening }))
    await user.click(await screen.findByRole('button', { name: 'Stop' }))
    expect(screen.getByRole('button', { name: 'A PDF file' })).toHaveFocus()
    waiting[0]?.(content)
    await new Promise((done) => setTimeout(done, 200))
    expect(onRead).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('choosing the pages of a PDF', () => {
  test('its name, size and start are shown, and it can be removed', async () => {
    const { press, onRemove } = showDetails(pdfDraft(['Roots take in water.', 'Leaves make food.']))
    expect(screen.getByText('2 pages').parentElement).toHaveTextContent('plants2 pages')
    expect([box('From').value, box('to').value, box('Name of the book').value]).toEqual(['1', '2', 'Plants'])
    expect(screen.getByText('How it starts').parentElement).toHaveTextContent('Roots take in water.')
    await press('Remove plants')
    expect(onRemove).toHaveBeenCalledOnce()
  })

  test('only the chosen pages are added', async () => {
    const { onAdd, add } = showDetails(pdfDraft(['Roots.', 'Stems.', 'Leaves.', 'Flowers.'], '2', ' 3 '))
    await add()
    expect(onAdd.mock.calls).toEqual([[{ title: 'Plants', text: 'Stems.\n\nLeaves.' }, 'ask']])
  })

  test.each([
    ['0', '2'],
    ['2', '1'],
    ['1', '4'],
    ['', '2'],
    ['1', '2.5'],
    ['one', '2'],
  ])('pages from "%s" to "%s" are refused', async (from, to) => {
    const { onAdd, add } = showDetails(pdfDraft(['Roots.', 'Stems.', 'Leaves.'], from, to))
    await add()
    expect(box('From')).toHaveFocus()
    expect(box('From')).toHaveAccessibleDescription(expect.stringContaining('Choose pages from 1 to 3.'))
    expect(onAdd).not.toHaveBeenCalled()
  })

  test('pages without text are counted, so a photo in the middle is no surprise', () => {
    showDetails(pdfDraft(['Roots.', '', 'Leaves.', ' ']))
    expect(screen.getByText('2 of these pages have no text, so Smriti leaves them out.')).toBeInTheDocument()
    paste(box('to'), '3')
    expect(screen.getByText('1 of these pages has no text, so Smriti leaves it out.')).toBeInTheDocument()
    paste(box('to'), '1')
    expect(screen.queryByText(/no text/)).not.toBeInTheDocument()
  })

  test('empty pages say so, and too many pages say so at once', async () => {
    const { unmount, add } = showDetails(pdfDraft(['Roots.', ''], '2', '2'))
    await add()
    expect(box('From')).toHaveAccessibleDescription(expect.stringContaining('There is no text on these pages.'))
    unmount()
    // Pages 2 and 3 are exactly the limit, together with the empty line between them.
    showDetails(pdfDraft(['Roots.', 'a'.repeat(LIMIT - 10), 'B'.repeat(8), 'C'], '2', '4'))
    expect(box('to')).toHaveAccessibleDescription(
      expect.stringContaining('That is too long for one book. Pages 2 to 3 fit. Add the rest as another book.'),
    )
    paste(box('to'), '3')
    expect(screen.queryByText(/too long/)).not.toBeInTheDocument()
  })
})
