import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { Reader } from './Reader'

type Options = { start?: number; total?: number; recall?: boolean; saved?: number | null; pageArrives?: boolean; hidden?: number | number[] }

function show({ start = 1, total = 3, recall = false, saved = null, pageArrives = true, hidden }: Options = {}) {
  const onTurnPage = vi.fn<(page: number) => void>()
  const onAnswer = vi.fn<() => void>()
  const onBooks = vi.fn<() => void>()
  const onContinue = vi.fn<(page: number) => void>()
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
        onBooks={onBooks}
        hiddenPages={hidden === undefined ? [] : [hidden].flat()}
        onContinue={onContinue}
      />
    )
  }
  render(<Parent />)
  return { user: userEvent.setup(), onTurnPage, onAnswer, onBooks, onContinue }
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

  await user.click(press('Hide the page and ask me'))
  expect(onAnswer).toHaveBeenCalledOnce()
})

test('a page without a question has no button to answer', () => {
  show({ recall: false })
  expect(screen.queryByRole('button', { name: 'Hide the page and ask me' })).not.toBeInTheDocument()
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

test.each<[string, number, string[]]>([
  ['after this one', 3, ['Show page 3', 'Previous page']],
  ['before this one', 1, ['Show page 1', 'Next page']],
])('a hidden page %s is named, explained and still reachable', async (_name, hidden, names) => {
  const { user, onTurnPage, onContinue } = show({ start: 2, hidden })
  const offered = screen.getAllByRole('button').map((button) => button.textContent)
  expect(offered.filter((name) => / page/.test(name))).toEqual(names)
  expect(press(`Show page ${hidden}`)).toHaveAccessibleDescription(/is hidden until you finish its question/)

  await user.click(press('Continue the question'))
  expect(onContinue.mock.calls).toEqual([[hidden]])
  await user.click(press(`Show page ${hidden}`))
  expect(onTurnPage).toHaveBeenLastCalledWith(hidden)
})

test('a hidden page further away changes nothing here', () => {
  show({ start: 1, hidden: 3 })
  expect(press('Next page')).not.toHaveAccessibleDescription()
  expect(screen.queryByRole('button', { name: 'Continue the question' })).not.toBeInTheDocument()
})

test('two hidden pages, one on each side, can be told apart', async () => {
  const { user, onContinue } = show({ start: 2, hidden: [1, 3] })
  await user.click(press('Continue the question on page 3'))
  expect(onContinue.mock.calls).toEqual([[3]])
  expect(press('Show page 1')).toHaveAccessibleDescription(/^Page 1 is hidden/)
  expect(press('Show page 3')).toHaveAccessibleDescription(/^Page 3 is hidden/)
  expect(press('Continue the question on page 1')).toBeInTheDocument()
})

const goTo = async (user: ReturnType<typeof userEvent.setup>, page: string) => {
  const box = screen.getByRole('textbox', { name: 'Page' })
  await user.clear(box)
  await user.type(box, `${page}{Enter}`)
  return box
}

test('any page of a longer book can be opened by its number', async () => {
  const { user, onTurnPage } = show({ total: 40 })
  const box = await goTo(user, '27')
  expect(onTurnPage.mock.calls).toEqual([[27]])
  expect(screen.getByText('Page 27 of 40')).toHaveFocus()
  expect(box).toHaveValue('')
})

test('a short book has no box for a page number', () => {
  show({ total: 3 })
  expect(screen.queryByRole('textbox', { name: 'Page' })).not.toBeInTheDocument()
})

test.each(['', '0', '41', '-1', '2.5', 'two', '9999999'])('"%s" is not a page of the book', async (typed) => {
  const { user, onTurnPage } = show({ total: 40 })
  const box = typed ? await goTo(user, typed) : (await user.click(press('Go')), screen.getByRole('textbox', { name: 'Page' }))
  expect(box).toHaveFocus()
  expect(box).toBeInvalid()
  expect(box).toHaveAccessibleDescription('Choose a page from 1 to 40.')
  expect(onTurnPage).not.toHaveBeenCalled()
})

test('a page with an open question asks first, because opening it counts as help', async () => {
  const { user, onTurnPage, onContinue } = show({ total: 40, hidden: 27 })
  await goTo(user, '27')
  expect(onTurnPage).not.toHaveBeenCalled()
  expect(press('Open page 27')).toHaveAccessibleDescription(/hidden until you finish its question/)
  await user.click(press('Continue its question'))
  expect(onContinue.mock.calls).toEqual([[27]])
  await user.click(press('Open page 27'))
  expect(onTurnPage.mock.calls).toEqual([[27]])
})

test('after the last page there is a way on, also when no page can have a question', async () => {
  const { user, onBooks } = show({ start: 3 })
  await user.click(press('Go to my books'))
  expect(onBooks).toHaveBeenCalledOnce()
})
