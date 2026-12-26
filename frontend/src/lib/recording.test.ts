import { afterEach, expect, test, vi } from 'vitest'
import { connectMicrophone } from '../test-microphone'
import { MAX_SECONDS, startRecording, toWav } from './recording'
import { SAMPLE_RATE, wavBytes } from './wav'

afterEach(() => vi.unstubAllGlobals())

const recorded = new Blob(['recorded'])
const samplesOf = async (wav: Blob) => {
  const view = new DataView(await wav.arrayBuffer(), 44)
  return Array.from({ length: view.byteLength / 2 }, (_, index) => view.getInt16(index * 2, true))
}

test('a WAV file says exactly what is in it', () => {
  const bytes = wavBytes(Float32Array.of(0, 1, -1, 2, -2, 0.5))
  const view = new DataView(bytes.buffer)
  const text = (from: number) => String.fromCharCode(...bytes.slice(from, from + 4))
  expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data'])
  expect([view.getUint32(4, true), view.getUint32(40, true), bytes.length]).toEqual([48, 12, 56])
  // Header length, plain samples, one channel, 16,000 a second, 32,000 bytes a second, 2 bytes, 16 bits.
  const read = [16, 20, 22, 24, 28, 32, 34].map((at) => (at === 16 || at === 24 || at === 28 ? view.getUint32(at, true) : view.getUint16(at, true)))
  expect(read).toEqual([16, 1, 1, 16_000, 32_000, 2, 16])
  // Sounds that are too loud are cut off, and never wrap around into noise.
  expect([0, 1, 2, 3, 4, 5].map((index) => view.getInt16(44 + index * 2, true))).toEqual([0, 32_767, -32_767, 32_767, -32_767, 16_384])
})

test('every recording becomes one channel at the agreed rate', async () => {
  const { rates } = connectMicrophone([
    [1, 0, 0.5],
    [0, 0, -0.5],
  ])
  const wav = await toWav(recorded)
  expect(wav.type).toBe('audio/wav')
  expect(await samplesOf(wav)).toEqual([16_384, 0, 0])
  expect(rates).toEqual([SAMPLE_RATE])
})

test('nothing longer than the limit is ever sent', async () => {
  connectMicrophone([Array.from({ length: (MAX_SECONDS + 1) * SAMPLE_RATE }, () => 0.5)])
  expect((await toWav(recorded)).size).toBe(44 + 30 * 32_000)
})

test.each<[string, number[][], RegExp]>([
  ['a silent recording', [[0, 0.009, -0.009]], /couldn’t hear anything/],
  ['an empty recording', [[]], /couldn’t hear anything/],
  ['a recording that can’t be read', [], /didn’t work/],
])('%s is explained and not sent', async (_, channels, message) => {
  connectMicrophone(channels)
  await expect(toWav(recorded)).rejects.toThrow(message)
})

test.each([
  ['NotAllowedError', /Allow it in your browser’s settings/],
  ['SecurityError', /Allow it in your browser’s settings/],
  ['NotFoundError', /couldn’t find a microphone/],
  ['NotReadableError', /didn’t work/],
])('%s is explained in plain words', async (name, message) => {
  const { refuse } = connectMicrophone()
  refuse(name)
  await expect(startRecording()).rejects.toThrow(message)
})

test('a browser without a microphone feature offers typing', async () => {
  connectMicrophone()
  vi.stubGlobal('MediaRecorder', undefined)
  await expect(startRecording()).rejects.toThrow(/can’t record here/)
})

test('the microphone is turned off after stopping, and when recording can’t start', async () => {
  const { isOn } = connectMicrophone()
  const { finished, stop } = await startRecording()
  expect(isOn()).toBe(true)
  stop()
  expect((await finished).type).toBe('audio/webm')
  expect(isOn()).toBe(false)

  vi.stubGlobal(
    'MediaRecorder',
    vi.fn(function refuse() {
      throw new DOMException('no', 'NotSupportedError')
    }),
  )
  await expect(startRecording()).rejects.toThrow(/didn’t work/)
  expect(isOn()).toBe(false)
})
