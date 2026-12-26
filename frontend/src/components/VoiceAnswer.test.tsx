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

test('a recording ends by itself after 30 seconds, and its time is not read out', async () => {
  const microphone = connectMicrophone()
  const onRecorded = vi.fn<(sound: Blob) => void>()
  const onBusyChange = vi.fn<(busy: boolean) => void>()
  render(
    <VoiceAnswer
      allowed
      onAsk={nothing}
      onRecorded={onRecorded}
      onSendAgain={null}
      waiting={false}
      added={false}
      onBusyChange={onBusyChange}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }))
  await pass(0)
  expect(screen.getByRole('status')).toHaveTextContent('Recording. Press Stop when you finish.')
  await pass(12)
  expect(screen.getByText('12 of 30 seconds')).toHaveAttribute('aria-hidden', 'true')
  await pass(17.5)
  expect(microphone.isOn()).toBe(true)
  expect(onRecorded).not.toHaveBeenCalled()

  await pass(1)
  await vi.waitFor(() => expect(onRecorded).toHaveBeenCalledOnce())
  expect(microphone.isOn()).toBe(false)
  expect(onBusyChange.mock.calls.at(0)).toEqual([true])
  expect(onBusyChange.mock.calls.at(-1)).toEqual([false])

  // The next recording counts from zero again.
  fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }))
  await pass(0)
  expect(screen.getByText('0 of 30 seconds')).toBeInTheDocument()
})
