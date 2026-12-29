import { screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { heading, MARKER, ONE_OF_TWO, openFlow, openReader, PAGE_TWO, QUESTION } from '../test-flow'

afterEach(() => vi.unstubAllGlobals())

describe('after a reload', () => {
  test('an open question comes back with its page hidden and not even loaded', async () => {
    const { startQuestion, reload, server } = openFlow()
    await startQuestion()
    expect(server.sentTo('GET /books/seed/pages/2')).toHaveLength(1)
    const loads = server.sentTo('GET /books/seed/pages/2').length

    const { container, press, write, checkAndAllow } = reload()
    await press('Continue the question')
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

  test('the feedback still shows, without the book, when the passage cannot be loaded', async () => {
    const { startQuestion, reload, server } = openFlow()
    await startQuestion()

    const { container, press, write, checkAndAllow } = reload()
    await press('Continue the question')
    await heading(QUESTION)
    server.refuseOnce('GET /books/seed/pages/2', 'unavailable')
    await write('Cold')
    await checkAndAllow()

    await heading(ONE_OF_TWO)
    expect(screen.getByText('You explained how storage slows ageing.')).toBeInTheDocument()
    expect(container.innerHTML).not.toMatch(PAGE_TWO)
  })

  test('the app still knows that the book was opened, and can open it again', async () => {
    const { startQuestion, lookAtPage, reload } = openFlow()
    await startQuestion()
    await lookAtPage()
    await screen.findByText(PAGE_TWO)

    const after = reload()
    await after.press('Continue the question')
    await heading(QUESTION)
    expect(await after.helpNote()).toMatch(/You looked at it for this question/)
    await after.lookAtPage()
    expect(await screen.findByText(PAGE_TWO)).toBeInTheDocument()
  })

  test('if the page cannot be loaded after opening it was saved, the help still counts', async () => {
    const { startQuestion, reload, server } = openFlow()
    await startQuestion()

    const { container, write, checkAndAllow, press, lookAtPage, helpNote, attempts } = reload()
    await press('Continue the question')
    await heading(QUESTION)
    server.refuseOnce('GET /books/seed/pages/2', 'unavailable')
    await lookAtPage()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(container.innerHTML).not.toMatch(PAGE_TWO)
    expect(await helpNote()).toMatch(/You looked at it for this question/)

    await write('Cold')
    await checkAndAllow()
    await heading(ONE_OF_TWO)
    expect(attempts()).toMatchObject([{ source_viewed: true }])
  })

  test('a saved place is offered, and opens as a choice of the student', async () => {
    const { press, reload, server } = await openReader()
    await press('Next page')
    await screen.findByText(PAGE_TWO)
    await press('Save my place')
    await screen.findByText('Your place is saved on page 2.')

    const { container, press: pressAfter } = reload()
    expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument()
    expect(container.innerHTML).not.toMatch(PAGE_TWO)
    await pressAfter('Read')
    expect(await screen.findByText(PAGE_TWO)).toBeInTheDocument()
    expect(server.sentTo('GET /books/seed/pages/2').at(-1)?.id).not.toBeNull()
    expect(server.sentTo(MARKER)).toHaveLength(0)
  })
})
