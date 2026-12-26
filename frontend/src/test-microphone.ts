import { vi } from 'vitest'

/** Replaces the browser's microphone and sound decoder. Undo it with vi.unstubAllGlobals(). */
export function connectMicrophone(channels: number[][] = [[0.5, -0.5]]) {
  const streams: { on: boolean }[] = []
  let refusal: unknown = null
  let held: Promise<void> | null = null

  const getUserMedia = vi.fn(async () => {
    await held
    if (refusal) throw refusal
    const stream = { on: true }
    streams.push(stream)
    return { getTracks: () => [{ stop: () => (stream.on = false) }] }
  })

  class Recorder {
    state = 'inactive'
    mimeType = 'audio/webm'
    ondataavailable?: (event: { data: Blob }) => void
    onstop?: () => void
    start() {
      this.state = 'recording'
    }
    stop() {
      this.state = 'inactive'
      queueMicrotask(() => {
        this.ondataavailable?.({ data: new Blob(['recorded']) })
        this.onstop?.()
      })
    }
  }

  const rates: number[] = []
  class Decoder {
    constructor(_channels: number, _length: number, rate: number) {
      rates.push(rate)
    }
    async decodeAudioData() {
      const sounds = channels.map((samples) => Float32Array.from(samples))
      if (!sounds[0]) throw new DOMException('Unable to decode', 'EncodingError')
      return {
        numberOfChannels: sounds.length,
        length: sounds[0].length,
        getChannelData: (index: number) => sounds[index],
      }
    }
  }

  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
  vi.stubGlobal('MediaRecorder', Recorder)
  vi.stubGlobal('OfflineAudioContext', Decoder)

  return {
    getUserMedia,
    rates,
    isOn: () => streams.some(({ on }) => on),
    refuse: (name: string) => (refusal = new DOMException('no', name)),
    /** The browser's own question stays open until the returned function is called. */
    holdQuestion() {
      let answer: (() => void) | undefined
      held = new Promise((done) => {
        answer = done
      })
      return () => answer?.()
    },
  }
}
