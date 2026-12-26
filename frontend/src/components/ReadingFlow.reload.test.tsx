import { screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { button, heading, ONE_OF_TWO, openFlow, PAGE_TWO, QUESTION } from '../test-flow'

afterEach(() => vi.unstubAllGlobals())

describe('after a reload', () => {
  test('an open question comes back with its page hidden and not even loaded', async () => {
    const { startQuestion, reload, server } = openFlow()
    await startQuestion()
    const loads = server.sentTo('GET /books/seed/pages/2').length

    const { container, write, checkAndAllow } = reload()
    await heading(QUESTION)
    expect(container.innerHTML).not.toMatch(PAGE_TWO)
    expect(server.sentTo('GET /books/seed/pages/2')).toHaveLength(loads)

    // The passage is needed for the feedback, but the student didn't ask for the page.
    await write('Cold')
    await checkAndAllow()
    await heading(ONE_OF_TWO)
    expect(container.innerHTML).toContain('cool and dry')
    expect(container.innerHTML).not.toContain('Staff periodically')
    expect(server.sentTo('GET /books/seed/pages/2').at(-1)?.id).toBeNull()
  })

  test('the feedback still shows, fully covered, when the passage cannot be loaded', async () => {
    const { startQuestion, reload, server } = openFlow()
    await startQuestion()

    const { container, write, checkAndAllow } = reload()
    await heading(QUESTION)
    server.refuseOnce('GET /books/seed/pages/2', 'unavailable')
    await write('Cold')
    await checkAndAllow()

    await heading(ONE_OF_TWO)
    expect(screen.getByText('You explained how storage slows ageing.')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Rest of the page is hidden' })).toBeInTheDocument()
    expect(container.innerHTML).not.toMatch(PAGE_TWO)
  })

  test('the app still knows that the book was opened, and can open it again', async () => {
    const { startQuestion, press, reload } = openFlow()
    await startQuestion()
    await press('Show in book')
    await screen.findByText(PAGE_TWO)

    const after = reload()
    await heading(QUESTION)
    expect(button('Show in book')).toHaveAccessibleDescription(/You opened the book for this question/)
    await after.press('Show in book')
    expect(await screen.findByText(PAGE_TWO)).toBeInTheDocument()
  })

  test('if the page cannot be loaded after opening it was saved, the help still counts', async () => {
    const { startQuestion, reload, server } = openFlow()
    await startQuestion()

    const { container, write, checkAndAllow, press, attempts } = reload()
    await heading(QUESTION)
    server.refuseOnce('GET /books/seed/pages/2', 'unavailable')
    await press('Show in book')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(container.innerHTML).not.toMatch(PAGE_TWO)
    expect(button('Show in book')).toHaveAccessibleDescription(/You opened the book for this question/)

    await write('Cold')
    await checkAndAllow()
    await heading(ONE_OF_TWO)
    expect(attempts()).toMatchObject([{ source_viewed: true }])
  })

  test('a saved place is still shown', async () => {
    const { press, reload } = openFlow()
    await press('Next page')
    await screen.findByText(PAGE_TWO)
    await press('Save my place')
    await screen.findByText('Your place is saved on page 2.')

    reload()
    expect(await screen.findByText('Your place is saved on page 2.')).toBeInTheDocument()
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
  })
})
