import { screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { answerBox, ATTEMPTS, button, heading, MARKER, ONE_OF_TWO, openFlow } from '../test-flow'

afterEach(() => vi.unstubAllGlobals())

describe('while an answer is checked', () => {
  test('the student sees that it is being checked, and cannot send or change it', async () => {
    const { startQuestion, write, checkAndAllow, press, attempts, server } = openFlow()
    const release = server.holdOnce(ATTEMPTS)
    await startQuestion()
    await write('Cold')
    await checkAndAllow()

    expect(await screen.findByText('Checking your answer…')).toBeInTheDocument()
    await write(' and dry')
    await press('Check answer')
    await press('Show in book')
    await press('Change what you share')
    expect(answerBox()).toHaveValue('Cold')
    expect(answerBox()).toHaveAttribute('readonly')
    expect(button('Check answer')).toHaveAttribute('aria-disabled', 'true')

    release()
    await heading(ONE_OF_TWO)
    expect(attempts()).toHaveLength(1)
    expect(server.sentTo(MARKER)).toEqual([])
    expect(screen.queryByText('Checking your answer…')).not.toBeInTheDocument()
  })

  test('if the result is lost, the same answer is sent with the same ID and is graded once', async () => {
    const { startQuestion, write, checkAndAllow, press, attempts, server } = openFlow()
    server.loseAnswerOnce(ATTEMPTS)
    await startQuestion()
    await write('Cold')
    await checkAndAllow()

    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t connect')
    expect(answerBox()).toHaveValue('Cold')

    await press('Check answer')
    // A second grade would show every idea.
    await heading(ONE_OF_TWO)
    const [first, second] = attempts()
    expect(second).toEqual(first)
  })

  test('a changed answer gets a new ID, and going back to the first one uses its ID again', async () => {
    const { startQuestion, write, checkAndAllow, press, attempts, server, user } = openFlow()
    server.refuseOnce(ATTEMPTS, 'assessment_timeout')
    await startQuestion()
    await write('Cold')
    await checkAndAllow()
    expect(await screen.findByRole('alert')).toHaveTextContent('Checking took too long')

    server.refuseOnce(ATTEMPTS, 'assessment_timeout')
    await write('!')
    await press('Check answer')
    await screen.findByRole('alert')

    await user.type(answerBox(), '{Backspace}')
    await press('Check answer')
    await heading(ONE_OF_TWO)

    const [first, changed, again] = attempts()
    expect(changed?.client_request_id).not.toBe(first?.client_request_id)
    expect(again).toEqual(first)
  })

  test('after a problem that a resend cannot fix, the next press is a new request', async () => {
    const { startQuestion, write, checkAndAllow, press, attempts, server } = openFlow()
    server.refuseOnce(ATTEMPTS, 'request_conflict')
    await startQuestion()
    await write('Cold')
    await checkAndAllow()
    expect(await screen.findByRole('alert')).toHaveTextContent('Your answer changed after it was sent. Check it again.')

    await press('Check answer')
    await heading(ONE_OF_TWO)
    const [first, second] = attempts()
    expect(second?.client_request_id).not.toBe(first?.client_request_id)
  })

  test('the message says how long to wait when the server gives a time', async () => {
    const { startQuestion, write, checkAndAllow, server } = openFlow()
    server.refuseOnce(ATTEMPTS, 'rate_limited', { 'Retry-After': '30' })
    await startQuestion()
    await write('Cold')
    await checkAndAllow()

    expect(await screen.findByRole('alert')).toHaveTextContent(/You can try again in 30 seconds\.$/)
  })

  test('at a daily limit the message gives a time of day, and the answer stays', async () => {
    const { startQuestion, write, checkAndAllow, server } = openFlow()
    server.refuseOnce(ATTEMPTS, 'rate_limited', { 'Retry-After': '22787' })
    await startQuestion()
    await write('Cold')
    await checkAndAllow()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /^Smriti has reached its limit for now, but you can keep reading\. You can try again (today|tomorrow) at \d+:\d\d [ap]m\.$/,
    )
    expect(answerBox()).toHaveValue('Cold')
  })
})
