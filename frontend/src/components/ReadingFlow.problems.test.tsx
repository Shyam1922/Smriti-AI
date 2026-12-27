import { screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { answerBox, ATTEMPTS, button, heading, openFlow, PAGE_TWO, QUESTION, TITLE } from '../test-flow'
import { connectTestServer } from '../test-server'

afterEach(() => vi.unstubAllGlobals())

describe('when something goes wrong', () => {
  test('the book can be opened again after a failed start', async () => {
    const server = connectTestServer()
    server.refuseOnce('GET /reader/open', 'internal_error')
    const { press } = openFlow(server)
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side')

    await press('Try again')
    expect(await heading(TITLE)).toHaveFocus()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test.each([
    ['Next page', 'GET /books/seed/pages/2', 'Page 2 of 2'],
    ['Save my place', 'PUT /bookmarks/seed', 'Your place is saved on page 1.'],
  ])('%s says so, changes nothing, and works on the next press with the same ID', async (name, route, done) => {
    const { press, server } = openFlow()
    await heading(TITLE)
    server.refuseOnce(route, 'unavailable')
    await press(name)

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
    expect(screen.queryByText(done)).not.toBeInTheDocument()

    await press(name)
    expect(await screen.findByText(done)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    const [first, second] = server.sentTo(route)
    expect(second?.id).toBe(first?.id)
  })

  test('if the question cannot be fetched, the page stays readable', async () => {
    const { press, server } = openFlow()
    await press('Next page')
    await screen.findByText(PAGE_TWO)
    server.refuseOnce('POST /challenges', 'unavailable')
    await press('Hide the page and answer')

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByText(PAGE_TWO)).toBeInTheDocument()
  })

  test('an ended session leaves nothing on the screen or in the browser, and a new one starts empty', async () => {
    const { startQuestion, write, checkAndAllow, press, attempts, server } = openFlow()
    await startQuestion()
    server.refuseOnce(ATTEMPTS, 'session_expired')
    await write('Cold')
    await checkAndAllow()
    expect(await screen.findByRole('alert')).toHaveTextContent('Your session has ended')
    expect(screen.getAllByRole('button')).toEqual([button('Start a new session')])
    expect(screen.queryByDisplayValue('Cold')).not.toBeInTheDocument()
    expect(sessionStorage).toHaveLength(0)

    // The old session is gone from the server too.
    await fetch('/api/v1/sessions/current', { method: 'DELETE' })
    await press('Start a new session')
    expect(await heading(TITLE)).toHaveFocus()
    expect(attempts()).toHaveLength(1)

    await press('Next page')
    await press('Hide the page and answer')
    await heading(QUESTION)
    expect(answerBox()).toHaveValue('')
    await press('Check answer')
    expect(screen.getByText(/Write what you remember first/)).toBeInTheDocument()
  })
})
