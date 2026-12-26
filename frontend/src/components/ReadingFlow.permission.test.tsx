import { screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { answerBox, heading, ONE_OF_TWO, openFlow, PAGE_TWO, PERMISSION, QUESTION } from '../test-flow'

afterEach(() => vi.unstubAllGlobals())

describe('permission', () => {
  test('refusing keeps the draft and reading, and sends no answer', async () => {
    const { startQuestion, write, press, attempts } = openFlow()
    await startQuestion()
    await write('Cold')
    await press('Check answer')
    await heading(PERMISSION)
    await press('Save my choices')

    await heading(QUESTION)
    expect(answerBox()).toHaveValue('Cold')
    expect(screen.getByText(/You chose not to have your answers checked/)).toBeInTheDocument()

    await press('Show in book')
    expect(await screen.findByText(PAGE_TWO)).toBeInTheDocument()
    expect(attempts()).toEqual([])
  })

  test('a refusal is remembered after a reload, and checking asks again only when pressed', async () => {
    const { startQuestion, write, press, reload } = openFlow()
    await startQuestion()
    await write('Cold')
    await press('Check answer')
    await press('Save my choices')
    await screen.findByText(/You chose not to have your answers checked/)

    const after = reload()
    await after.press('Continue the question')
    await screen.findByText(/You chose not to have your answers checked/)
    await after.write('Cold again')
    await after.checkAndAllow()
    await heading(ONE_OF_TWO)
    expect(after.attempts()).toMatchObject([{ answer: 'Cold again' }])
  })

  test('changing it later shows the saved choices and does not send the draft', async () => {
    const { startQuestion, write, checkAndAllow, press, attempts, user } = openFlow()
    await startQuestion()
    expect(screen.queryByRole('button', { name: 'Change what you share' })).not.toBeInTheDocument()
    await write('Cold')
    await checkAndAllow()
    await press('Try again')

    await press('Change what you share')
    expect(await screen.findByRole('checkbox', { name: 'Check my written answers' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Let me use my voice' })).not.toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: 'Let me use my voice' }))
    await press('Save my choices')

    await heading(QUESTION)
    expect(attempts()).toHaveLength(1)
  })

  test('if the choices cannot be saved, nothing is sent and the student can press again', async () => {
    const { startQuestion, write, checkAndAllow, press, attempts, server } = openFlow()
    server.refuseOnce('PUT /sessions/current/consent', 'internal_error')
    await startQuestion()
    await write('Cold')
    await checkAndAllow()

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side')
    expect(screen.getByRole('checkbox', { name: 'Check my written answers' })).toBeChecked()
    expect(attempts()).toEqual([])

    await press('Save my choices')
    await heading(ONE_OF_TWO)
  })
})
