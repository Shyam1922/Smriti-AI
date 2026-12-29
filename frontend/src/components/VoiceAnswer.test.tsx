import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { connectMicrophone } from '../test-microphone'
import { VoiceAnswer } from './VoiceAnswer'

beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] }))
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const nothing = () => {}
const pass = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000))

test('a recording has no short limit, a forgotten one ends after 10 minutes, and its time is not read out', async () => {
  const microphone = connectMicrophone()
  const onRecorded = vi.fn<(pieces: Blob[]) => void>()
  const onBusyChange = vi.fn<(busy: boolean) => void>()
  render(
    <VoiceAnswer
      allowed
      onAsk={nothing}
      onStart={nothing}
      onRecorded={onRecorded}
      onSendAgain={null}
      waiting={false}
      onBusyChange={onBusyChange}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Tap and say your answer' }))
  await pass(0)
  expect(screen.getByRole('status')).toHaveTextContent('Listening. Press Stop when you finish.')
  await pass(5)
  expect(screen.getByText('0:05')).toHaveAttribute('aria-hidden', 'true')
  await pass(60)
  expect(screen.getByText('1:05')).toBeInTheDocument()
  await pass(534)
  expect(microphone.isOn()).toBe(true)
  expect(onRecorded).not.toHaveBeenCalled()

  await pass(1.5)
  await vi.waitFor(() => expect(onRecorded).toHaveBeenCalledOnce())
  expect(microphone.isOn()).toBe(false)
  expect(onBusyChange.mock.calls.at(0)).toEqual([true])
  expect(onBusyChange.mock.calls.at(-1)).toEqual([false])

  // The next recording counts from zero again.
  fireEvent.click(screen.getByRole('button', { name: 'Tap and say your answer' }))
  await pass(0)
  expect(screen.getByText('0:00')).toBeInTheDocument()
})
