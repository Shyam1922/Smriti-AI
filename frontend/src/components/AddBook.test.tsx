import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, test, vi } from 'vitest'
import { makePdf } from '../test-pdf'
import { AddBook, EMPTY_DRAFT, type BookDraft } from './AddBook'

const LIMIT = 600_000

function show(draft: Partial<BookDraft> = {}) {
  const onAdd = vi.fn<(book: { title: string; text: string }) => void>()
  function Parent() {
    const [now, setNow] = useState({ ...EMPTY_DRAFT, ...draft })
    return <AddBook draft={now} onChange={setNow} onAdd={onAdd} />
  }
  const { unmount } = render(<Parent />)
  // Without this, the test tool itself would refuse what isn't a PDF.
  const user = userEvent.setup({ applyAccept: false })
  const upload = (file: File) => user.upload(screen.getByLabelText('PDF file'), file)
  const choose = (content: string, name = 'book.pdf') => upload(new File([content], name, { type: 'application/pdf' }))
  return { user, onAdd, unmount, upload, choose, add: () => user.click(screen.getByRole('button', { name: 'Add book' })) }
}
const pdfDraft = (pages: string[], from = '1', to = String(pages.length)) => ({
  title: 'Plants',
  pdf: { name: 'plants', pages },
  from,
  to,
})

const box = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name })
const paste = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })

describe('pasting text', () => {
  test('it is sent exactly as pasted', async () => {
    const { onAdd, add } = show()
    paste(box('Name'), ' पौधे 🌱')
    paste(box('Or paste the text'), '  Roots.\n\n\tStems <b>carry</b> water.\n')
    await add()
    expect(onAdd.mock.calls).toEqual([[{ title: ' पौधे 🌱', text: '  Roots.\n\n\tStems <b>carry</b> water.\n' }]])
  })

  test.each([
    ['nothing at all', '', '', 'Or paste the text', 'Choose a PDF, or paste the text you want to learn.'],
    ['a blank name', '  ', 'Roots.', 'Name', 'Give the book a name.'],
    ['a long name', 'a'.repeat(81), 'Roots.', 'Name', 'Shorten the name by 1 character.'],
    ['a blank text', 'Plants', ' \n ', 'Or paste the text', 'Choose a PDF, or paste the text you want to learn.'],
    ['a long text', 'Plants', 'a'.repeat(LIMIT + 1234), 'Or paste the text', 'Shorten the text by 1,234 characters.'],
  ])('%s: the box says what to change and gets the focus, and nothing is sent', async (_name, title, text, name, message) => {
    const { onAdd, add } = show({ title, text })
    await add()
    expect(box(name)).toHaveFocus()
    expect(box(name)).toBeInvalid()
    expect(box(name)).toHaveAccessibleDescription(expect.stringContaining(message))
    expect(onAdd).not.toHaveBeenCalled()
  })

  test('the limits count an emoji as one character, and crossing them is announced once', async () => {
    const { onAdd, add } = show({ title: '🌱'.repeat(80), text: '🌱'.repeat(LIMIT) })
    expect(screen.getByText('0 characters left')).toBeInTheDocument()
    await add()
    expect(onAdd).toHaveBeenCalledOnce()
    paste(box('Or paste the text'), 'a'.repeat(LIMIT + 1))
    expect(screen.getByText('1 character over the limit')).toBeInTheDocument()
    expect(screen.getByText('The text is over the limit of 6 lakh characters.')).toBeInTheDocument()
  })

  test('invisible characters from a PDF or Word are cleaned, because the server refuses them', () => {
    show()
    paste(box('Or paste the text'), 'Page one.\fPage two.\vLine\u0085next\u0000 \u0007end\tand\ud800 more')
    expect(box('Or paste the text')).toHaveValue('Page one.\nPage two.\nLine\nnext end\tand more')
    paste(box('Name'), 'Plant\ttransport\u2028again')
    expect(box('Name')).toHaveValue('Plant transport again')
  })
})

describe('choosing a PDF', () => {
  test('its name and pages are filled in, its start is shown, and only its words are added', async () => {
    const { onAdd, add, choose } = show()
    await choose(makePdf([['Roots take in water from the soil.'], ['Leaves make food from light.']]), 'Plant_life.PDF')
    expect(await screen.findByText('Plant life')).toBeInTheDocument()
    expect(document.activeElement).toHaveTextContent('Plant life2 pages')
    expect([box('Name').value, box('From').value, box('to').value]).toEqual(['Plant life', '1', '2'])
    expect(screen.getByText('How it starts').parentElement).toHaveTextContent('Roots take in water from the soil.')
    await add()
    const text = 'Roots take in water from the soil.\n\nLeaves make food from light.'
    expect(onAdd.mock.calls).toEqual([[{ title: 'Plant life', text }]])
  })

  test('a name the student already typed is kept, and the PDF can be removed again', async () => {
    const { user, choose } = show({ title: 'My notes', text: 'Pasted before.' })
    await choose(makePdf([['Roots take in water from the soil.']]))
    await user.click(await screen.findByRole('button', { name: 'Remove book' }))
    expect(screen.getByRole('button', { name: 'Choose a PDF' })).toHaveFocus()
    expect(box('Name')).toHaveValue('My notes')
    expect(box('Or paste the text')).toHaveValue('Pasted before.')
  })

  test.each([
    ['isn’t a PDF', 'Just some words', 'We couldn’t open that file.'],
    ['has only pictures', makePdf([[]]), 'That PDF holds pictures of its pages'],
  ])('a file that %s says so, and another one can be chosen', async (_name, content, message) => {
    const { choose } = show()
    await choose(content)
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    await choose(makePdf([['Roots take in water from the soil.']]))
    expect(await screen.findByText('How it starts')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('reading can be stopped, and then adds nothing', async () => {
    const { user, upload } = show()
    const file = new File([makePdf([['Roots take in water from the soil.']])], 'book.pdf')
    const content = await file.arrayBuffer()
    const waiting: ((content: ArrayBuffer) => void)[] = []
    const opening = new Promise<ArrayBuffer>((resolve) => waiting.push(resolve))
    await upload(Object.defineProperty(file, 'arrayBuffer', { value: () => opening }))
    await user.click(await screen.findByRole('button', { name: 'Stop' }))
    expect(screen.getByRole('button', { name: 'Choose a PDF' })).toHaveFocus()
    waiting[0]?.(content)
    await new Promise((done) => setTimeout(done, 200))
    expect(screen.queryByText('How it starts')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('only the chosen pages are added', async () => {
    const { onAdd, add } = show(pdfDraft(['Roots.', 'Stems.', 'Leaves.', 'Flowers.'], '2', ' 3 '))
    await add()
    expect(onAdd.mock.calls).toEqual([[{ title: 'Plants', text: 'Stems.\n\nLeaves.' }]])
  })

  test.each([
    ['0', '2'],
    ['2', '1'],
    ['1', '4'],
    ['', '2'],
    ['1', '2.5'],
    ['one', '2'],
  ])('pages from "%s" to "%s" are refused', async (from, to) => {
    const { onAdd, add } = show(pdfDraft(['Roots.', 'Stems.', 'Leaves.'], from, to))
    await add()
    expect(box('From')).toHaveFocus()
    expect(box('From')).toHaveAccessibleDescription(expect.stringContaining('Choose pages from 1 to 3.'))
    expect(onAdd).not.toHaveBeenCalled()
  })

  test('empty pages say so, and too many pages say so at once', async () => {
    const { unmount, add } = show(pdfDraft(['Roots.', ''], '2', '2'))
    await add()
    expect(box('From')).toHaveAccessibleDescription(expect.stringContaining('There is no text on these pages.'))
    unmount()
    // Pages 2 and 3 are exactly the limit, together with the empty line between them.
    show(pdfDraft(['Roots.', 'a'.repeat(LIMIT - 10), 'B'.repeat(8), 'C'], '2', '4'))
    expect(box('to')).toHaveAccessibleDescription(
      expect.stringContaining('That is too long for one book. Pages 2 to 3 fit. Add the rest as another book.'),
    )
    paste(box('to'), '3')
    expect(screen.queryByText(/too long/)).not.toBeInTheDocument()
  })
})
