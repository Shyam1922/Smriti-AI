import { screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ALL, answerBox, button, heading, HINT, MARKER, ONE_OF_TWO, openFlow, PAGE_TWO, QUESTION } from '../test-flow'

afterEach(() => vi.unstubAllGlobals())

describe('opening the book for a question', () => {
  test.each([
    ['before answering', false],
    ['after feedback', true],
  ])('%s is saved and remembered, and the draft is kept', async (_name, checkFirst) => {
    const { startQuestion, write, checkAndAllow, press, server, attempts } = openFlow()
    await startQuestion()
    expect(button('Show in book')).toHaveAccessibleDescription(/If you open the book first/)
    await write('Cold')
    if (checkFirst) await checkAndAllow()
    await press('Show in book')
    expect(await screen.findByText(PAGE_TWO)).toBeInTheDocument()

    await press('Hide the page and answer')
    await heading(QUESTION)
    expect(answerBox()).toHaveValue('Cold')
    expect(button('Show in book')).toHaveAccessibleDescription(/You opened the book for this question/)
    expect(screen.queryByText(HINT) !== null).toBe(checkFirst)

    // Already saved, so it isn't sent again.
    await press('Show in book')
    await screen.findByText(PAGE_TWO)
    expect(server.sentTo(MARKER)).toHaveLength(1)

    await press('Hide the page and answer')
    await heading(QUESTION)
    if (checkFirst) await press('Check answer')
    else await checkAndAllow()
    await heading(checkFirst ? ALL : ONE_OF_TWO)
    expect(attempts().at(-1)).toMatchObject({ source_viewed: true })
  })

  test('the page stays hidden until opening it is saved', async () => {
    const { container, startQuestion, press, server } = openFlow()
    await startQuestion()
    const release = server.holdOnce(MARKER)
    await press('Show in book')
    expect(await screen.findByText('Opening the book…')).toBeInTheDocument()
    expect(container.innerHTML).not.toMatch(PAGE_TWO)

    release()
    expect(await screen.findByText(PAGE_TWO)).toBeInTheDocument()
  })

  test('if that cannot be saved, the page stays hidden and the student can try again', async () => {
    const { container, startQuestion, press, server } = openFlow()
    await startQuestion()
    server.refuseOnce(MARKER, 'unavailable')
    await press('Show in book')

    expect(await screen.findByRole('alert')).toHaveTextContent('This isn’t available right now')
    expect(container.innerHTML).not.toMatch(PAGE_TWO)
    expect(button('Show in book')).toHaveAccessibleDescription(/If you open the book first/)

    await press('Show in book')
    await screen.findByText(PAGE_TWO)
    const [first, second] = server.sentTo(MARKER)
    expect(second?.id).toBe(first?.id)
  })

  test('a question finished in another tab does not keep the page hidden', async () => {
    const { startQuestion, press, server } = openFlow()
    await startQuestion()
    server.refuseOnce(MARKER, 'challenge_closed')
    await press('Show in book')

    expect(await screen.findByText(PAGE_TWO)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
