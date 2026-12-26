import { SAMPLE_RATE, wavBytes } from './wav'

/** Sarvam listens to at most 30 seconds at a time. */
export const MAX_SECONDS = 30
/** Quieter than this all the way through is a muted microphone, not a voice. */
const SILENCE = 0.01

const messages = {
  blocked: 'Smriti can’t use your microphone. Allow it in your browser’s settings, or type your answer.',
  no_microphone: 'We couldn’t find a microphone. You can type your answer.',
  not_supported: 'This browser can’t record here. You can type your answer.',
  failed: 'The recording didn’t work. Record again, or type your answer.',
  silence: 'We couldn’t hear anything. Record again, or type your answer.',
}

/** A problem on the student's own device. Nothing was sent anywhere. */
export class RecordingError extends Error {
  constructor(reason: keyof typeof messages) {
    super(messages[reason])
    this.name = 'RecordingError'
  }
}

export type Recording = {
  /** The sound, after `stop` or when the microphone is unplugged. */
  finished: Promise<Blob>
  stop: () => void
  /** Stops and throws the sound away. `finished` then never ends. */
  cancel: () => void
}

function microphoneError(cause: unknown) {
  const name = cause instanceof DOMException ? cause.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return new RecordingError('blocked')
  if (name === 'NotFoundError') return new RecordingError('no_microphone')
  return new RecordingError('failed')
}

/** Asks for the microphone and starts at once. */
export async function startRecording(): Promise<Recording> {
  // Browsers leave these out on pages that are not secure.
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new RecordingError('not_supported')
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch((cause: unknown) => {
    throw microphoneError(cause)
  })
  const release = () => stream.getTracks().forEach((track) => track.stop())

  try {
    const recorder = new MediaRecorder(stream)
    const pieces: Blob[] = []
    let isCancelled = false
    const finished = new Promise<Blob>((resolve) => {
      recorder.ondataavailable = ({ data }) => pieces.push(data)
      recorder.onstop = () => {
        release()
        if (!isCancelled) resolve(new Blob(pieces, { type: recorder.mimeType }))
      }
    })
    recorder.start()
    const stop = () => {
      if (recorder.state !== 'inactive') recorder.stop()
    }
    return {
      finished,
      stop,
      cancel() {
        isCancelled = true
        stop()
        release()
      },
    }
  } catch {
    release()
    throw new RecordingError('failed')
  }
}

/** Browsers record in different formats, so every recording becomes the same small WAV file. */
export async function toWav(recorded: Blob) {
  let sound: AudioBuffer
  try {
    // Decoding also changes the sound to the sample rate given here.
    const decoder = new OfflineAudioContext(1, 1, SAMPLE_RATE)
    sound = await decoder.decodeAudioData(await recorded.arrayBuffer())
  } catch {
    throw new RecordingError('failed')
  }

  const channels = Array.from({ length: sound.numberOfChannels }, (_, index) => sound.getChannelData(index))
  const samples = new Float32Array(Math.min(sound.length, MAX_SECONDS * SAMPLE_RATE))
  let loudest = 0
  for (let index = 0; index < samples.length; index += 1) {
    const sample = channels.reduce((sum, channel) => sum + (channel[index] ?? 0), 0) / channels.length
    samples[index] = sample
    loudest = Math.max(loudest, Math.abs(sample))
  }
  if (loudest < SILENCE) throw new RecordingError('silence')
  return new Blob([wavBytes(samples)], { type: 'audio/wav' })
}
