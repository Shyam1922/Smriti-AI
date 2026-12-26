import { useEffect, useRef, useState } from 'react'
import { MAX_SECONDS, RecordingError, startRecording, toWav, type Recording } from '../lib/recording'
import { WarningIcon } from './Status'

export type Voice = {
  /** False until the student allows it. Pressing the button then asks first. */
  allowed: boolean
  onAsk: () => void
  /** Gets each finished recording as a WAV file. */
  onRecorded: (sound: Blob) => void
  /** Sends the last recording again after a passing problem, or null. */
  onSendAgain: (() => void) | null
  /** True while the app is waiting for the server. */
  waiting: boolean
  /** True when the words were just added to the answer. */
  added: boolean
}

type VoiceAnswerProps = Voice & {
  /** Says when a recording starts and ends, so the answer isn't checked in between. */
  onBusyChange: (busy: boolean) => void
}

type Stage = 'idle' | 'starting' | 'recording' | 'preparing'

const otherButton = 'border-bottle min-h-12 cursor-pointer rounded-full border-2 px-6'

/** Records with one press to start and one to stop. Typing always stays possible. */
export function VoiceAnswer({
  allowed,
  onAsk,
  onRecorded,
  onSendAgain,
  waiting,
  added,
  onBusyChange,
}: VoiceAnswerProps) {
  const [stage, setStage] = useState<Stage>('idle')
  const [seconds, setSeconds] = useState(0)
  const [problem, setProblem] = useState('')
  const recording = useRef<Recording | null>(null)
  const isOpen = useRef(false)

  // Leaving this screen turns the microphone off and throws the recording away.
  useEffect(() => {
    isOpen.current = true
    return () => {
      isOpen.current = false
      recording.current?.cancel()
    }
  }, [])

  useEffect(() => {
    if (stage !== 'recording') return
    const started = Date.now()
    const timer = setInterval(() => {
      const passed = Math.floor((Date.now() - started) / 1000)
      setSeconds(Math.min(passed, MAX_SECONDS))
      if (passed >= MAX_SECONDS) recording.current?.stop()
    }, 250)
    return () => clearInterval(timer)
  }, [stage])

  const go = (next: Stage) => {
    setStage(next)
    onBusyChange(next !== 'idle')
  }

  const record = async () => {
    setProblem('')
    setSeconds(0)
    go('starting')
    try {
      const current = await startRecording()
      if (!isOpen.current) return current.cancel()
      recording.current = current
      go('recording')
      const recorded = await current.finished
      go('preparing')
      const sound = await toWav(recorded)
      if (isOpen.current) onRecorded(sound)
    } catch (cause) {
      if (!(cause instanceof RecordingError)) throw cause
      setProblem(cause.message)
    }
    recording.current = null
    go('idle')
  }

  const press = () => {
    if (stage === 'recording') recording.current?.stop()
    else if (stage !== 'idle' || waiting) return
    else if (allowed) void record()
    else onAsk()
  }

  let message = ''
  if (stage === 'starting') message = 'Waiting for your microphone…'
  else if (stage === 'recording') message = 'Recording. Press Stop when you finish.'
  else if (added && !waiting && !problem) message = 'Your words are in the box. Fix any mistakes, then check your answer.'

  return (
    <div className="flex flex-col gap-3">
      {/* One button for both, so the keyboard focus stays where the student needs it next. */}
      <button
        type="button"
        onClick={press}
        aria-disabled={stage === 'starting' || stage === 'preparing' || waiting}
        className={`${otherButton} flex items-center justify-center gap-2 aria-disabled:cursor-default aria-disabled:opacity-60`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          strokeWidth="2"
          strokeLinecap="round"
          className="stroke-bottle size-5 shrink-0"
        >
          {stage === 'recording' ? (
            <rect x="5" y="5" width="14" height="14" rx="2" className="fill-bottle" />
          ) : (
            <path d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3Zm-7 8a7 7 0 0 0 14 0m-7 7v3" />
          )}
        </svg>
        {stage === 'recording' ? 'Stop' : 'Answer by voice'}
      </button>

      {/* The seconds are only for the eyes. Read out, they would talk over the student. */}
      {stage === 'recording' ? (
        <p aria-hidden="true">
          {seconds} of {MAX_SECONDS} seconds
        </p>
      ) : (
        <p className="text-soft">Speak for up to {MAX_SECONDS} seconds. You can fix the text before you check it.</p>
      )}
      <output className="block font-medium empty:hidden">{message}</output>
      {problem && (
        <p role="alert" className="flex gap-2 font-medium">
          <WarningIcon />
          {problem}
        </p>
      )}
      {onSendAgain && stage === 'idle' && (
        <button type="button" onClick={onSendAgain} className={otherButton}>
          Send the recording again
        </button>
      )}
    </div>
  )
}
