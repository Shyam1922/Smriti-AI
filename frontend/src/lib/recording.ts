import { SAMPLE_RATE, wavBytes } from './wav'

/** Sarvam listens to at most 30 seconds at a time. */
export const PIECE_SECONDS = 30
/** A forgotten microphone turns itself off after this long. */
export const LONGEST_SECONDS = 10 * 60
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
  // A phone that locks its screen stops recording. Some browsers can't prevent that.
  const awake = navigator.wakeLock?.request('screen').catch(() => null)
  const release = () => {
    stream.getTracks().forEach((track) => track.stop())
    void awake?.then((lock) => lock?.release())
  }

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

/** The sound as one channel of samples. */
async function decode(recorded: Blob) {
  let sound: AudioBuffer
  try {
    // Decoding also changes the sound to the sample rate given here.
    const decoder = new OfflineAudioContext(1, 1, SAMPLE_RATE)
    sound = await decoder.decodeAudioData(await recorded.arrayBuffer())
  } catch {
    throw new RecordingError('failed')
  }
  const samples = new Float32Array(sound.length)
  for (let number = 0; number < sound.numberOfChannels; number += 1) {
    sound.getChannelData(number).forEach((sample, index) => {
      samples[index] = (samples[index] ?? 0) + sample / sound.numberOfChannels
    })
  }
  return samples
}

/** The quietest moment between these two positions, which is most likely a pause between words. */
function findPause(samples: Float32Array, from: number, to: number) {
  const step = SAMPLE_RATE / 10
  let pause = to
  let quietest = Infinity
  for (let start = from; start + step <= to; start += step) {
    const loudness = samples.subarray(start, start + step).reduce((sum, sample) => sum + Math.abs(sample), 0)
    if (loudness < quietest) {
      quietest = loudness
      pause = start + step / 2
    }
  }
  return pause
}

const isSilent = (samples: Float32Array) => samples.every((sample) => Math.abs(sample) < SILENCE)

/** Browsers record in different formats, so every recording becomes small WAV files.
 *  A long one is cut at pauses, and its silent parts are left out. */
export async function toPieces(recorded: Blob) {
  const samples = await decode(recorded)
  const pieces: Blob[] = []
  let start = 0
  while (start < samples.length) {
    const longest = start + PIECE_SECONDS * SAMPLE_RATE
    const end = longest >= samples.length ? samples.length : findPause(samples, longest - 10 * SAMPLE_RATE, longest)
    const piece = samples.subarray(start, end)
    if (!isSilent(piece)) pieces.push(new Blob([wavBytes(piece)], { type: 'audio/wav' }))
    start = end
  }
  if (pieces.length === 0) throw new RecordingError('silence')
  return pieces
}
