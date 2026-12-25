import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { Reader } from './Reader'

type Options = { start?: number; total?: number; recall?: boolean; saved?: number | null; pageArrives?: boolean }

function show({ start = 1, total = 3, recall = false, saved = null, pageArrives = true }: Options = {}) {
  const onTurnPage = vi.fn<(page: number) => void>()
  const onAnswer = vi.fn<() => void>()
  function Parent() {
    const [number, setNumber] = useState(start)
    const [savedPage, setSavedPage] = useState(saved)
    return (
      <Reader
        title="The Science of Seeds"
        titleLanguage="en"
        page={{
          page: number,
          total_pages: total,
          language: 'hi',
          text: `पन्ना ${number}`,
          recall_available: recall,
        }}
        savedPage={savedPage}
        onTurnPage={(next) => {
          onTurnPage(next)
          if (pageArrives) setNumber(next)
        }}
        onSavePlace={() => setSavedPage(number)}
        onAnswer={onAnswer}
      />
    )
  }
  render(<Parent />)
  return { user: userEvent.setup(), onTurnPage, onAnswer }
}

const press = (name: string) => screen.getByRole('button', { name })

test('the title, page number and text are shown, and each text carries its own language', () => {
  show({ start: 2 })

  expect(screen.getByRole('heading', { name: 'The Science of Seeds' })).toHaveAttribute('lang', 'en')
  expect(screen.getByText('पन्ना 2')).toHaveAttribute('lang', 'hi')
  expect(screen.getByText('Page 2 of 3').closest('[lang]')).toBeNull()
})

test.each<[string, number, number, string[]]>([
  ['the first page', 1, 3, ['Next page']],
  ['a middle page', 2, 3, ['Previous page', 'Next page']],
  ['the last page', 3, 3, ['Previous page']],
  ['a one-page book', 1, 1, []],
])('%s only offers pages that exist', (_name, start, total, names) => {
  show({ start, total })
  const offered = screen.getAllByRole('button').map((button) => button.textContent)
  expect(offered.filter((name) => name.endsWith('page'))).toEqual(names)
})

test('turning a page moves the reader to the top of the new page', async () => {
  const { user, onTurnPage } = show({ start: 2 })
  expect(document.body).toHaveFocus()

  await user.click(press('Next page'))
  expect(onTurnPage).toHaveBeenLastCalledWith(3)
  expect(screen.getByText('Page 3 of 3')).toHaveFocus()

  await user.click(press('Previous page'))
  expect(onTurnPage).toHaveBeenLastCalledWith(2)
  expect(screen.getByText('Page 2 of 3')).toHaveFocus()
})

test('the reader stays put until the new page arrives', async () => {
  const { user } = show({ pageArrives: false })

  await user.click(press('Next page'))
  expect(press('Next page')).toHaveFocus()
  expect(screen.getByText('पन्ना 1')).toBeInTheDocument()
})

test('answering is offered only when the page has a question', async () => {
  const { user, onAnswer } = show({ recall: true })

  await user.click(press('Hide the page and answer'))
  expect(onAnswer).toHaveBeenCalledOnce()
})

test('a page without a question has no button to answer', () => {
  show({ recall: false })
  expect(screen.queryByRole('button', { name: 'Hide the page and answer' })).not.toBeInTheDocument()
})

test('saving a place is confirmed, and the saved page stays correct after turning', async () => {
  const { user } = show()
  const status = screen.getByRole('status')
  expect(status).toBeEmptyDOMElement()

  await user.click(press('Save my place'))
  expect(status).toHaveTextContent('Your place is saved on page 1.')

  await user.click(press('Next page'))
  expect(status).toHaveTextContent('Your place is saved on page 1.')

  await user.click(press('Save my place'))
  expect(status).toHaveTextContent('Your place is saved on page 2.')
})
