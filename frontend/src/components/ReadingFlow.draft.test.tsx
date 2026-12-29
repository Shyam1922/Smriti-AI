import { screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ALL, answerBox, ATTEMPTS, CHECK, heading, ONE_OF_TWO, openFlow, QUESTION } from '../test-flow'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a half-written answer', () => {
  test('is still there after a reload', async () => {
    const { startQuestion, write, reload } = openFlow()
    await startQuestion()
    await write('Cold and dry')

    const { press } = reload()
    await press('Continue the question')
    await heading(QUESTION)
    expect(answerBox()).toHaveValue('Cold and dry')
  })

  test('can be improved after a reload when only part of it was right', async () => {
    const { startQuestion, write, checkAndAllow, reload } = openFlow()
    await startQuestion()
    await write('Cold')
    await checkAndAllow()
    await heading(ONE_OF_TWO)

    const { press } = reload()
    await press('Continue the question')
    await heading(QUESTION)
    expect(answerBox()).toHaveValue('Cold')
  })

  test('is not kept once the question is finished', async () => {
    const { startQuestion, write, checkAndAllow, press } = openFlow()
    await startQuestion()
    await write('Cold')
    await checkAndAllow()
    await press('Try again')
    await press(CHECK)
    await heading(ALL)
    expect(sessionStorage).toHaveLength(0)
  })

  test('is gone as soon as the student deletes their data', async () => {
    const { startQuestion, write, goTo, press } = openFlow()
    await startQuestion()
    await write('Cold')
    expect(sessionStorage).toHaveLength(1)
    await goTo('Settings')
    await press('Delete my data')
    await press('Yes, delete my data')
    await heading('Your data is deleted')
    expect(sessionStorage).toHaveLength(0)
  })

  test('never appears under a different question', async () => {
    const { startQuestion, write, reload, server } = openFlow()
    await startQuestion()
    await write('Cold')
    const kept = sessionStorage.getItem(sessionStorage.key(0)!)!
    sessionStorage.setItem(sessionStorage.key(0)!, kept.replace('q1', 'another'))

    const { press, box } = reload()
    await press('Continue the question')
    await heading(QUESTION)
    expect(await box()).toHaveValue('')
    expect(server.sentTo(ATTEMPTS)).toEqual([])
  })

  test('can still be written and checked when the browser refuses to keep anything', async () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('Blocked', 'SecurityError')
      })
    }
    const { startQuestion, write, checkAndAllow } = openFlow()
    await startQuestion()
    await write('Cold')
    await checkAndAllow()
    await heading(ONE_OF_TWO)
  })
})

test('buttons look unavailable while a press would do nothing, and only then', async () => {
  const { startQuestion, write, checkAndAllow, server } = openFlow()
  await startQuestion()
  await write('Cold')
  const release = server.holdOnce(ATTEMPTS)
  await checkAndAllow()
  await screen.findByText('Checking your answer…')
  for (const button of screen.getAllByRole('button')) expect(button.closest('[data-busy]')).not.toBeNull()

  release()
  await heading(ONE_OF_TWO)
  expect(document.querySelector('[data-busy]')).toBeNull()
})
