import { useEffect, useRef, useState, type ReactNode } from 'react'
import { LONGEST_SECONDS, RecordingError, startRecording, toPieces, type Recording } from '../lib/recording'
import { WarningIcon } from './Status'

export type Voice = {
  /** False until the student allows it. Pressing the button then asks first. */
  allowed: boolean
  onAsk: () => void
  /** The student starts speaking, so an earlier recording or problem no longer matters. */
  onStart: () => void
  /** Gets each finished recording as WAV files of at most 30 seconds. */
  onRecorded: (pieces: Blob[]) => void
  /** Sends the last recording again after a passing problem, or null. */
  onSendAgain: (() => void) | null
  /** True while the app is waiting for the server. */
  waiting: boolean
  /** What happens with the recording after Stop. */
  status?: ReactNode
}

type VoiceAnswerProps = Voice & {
  /** Says when a recording starts and ends, so the answer isn't checked in between. */
  onBusyChange: (busy: boolean) => void
}

type Stage = 'idle' | 'starting' | 'recording' | 'preparing'

const otherButton = 'border-bottle min-h-12 cursor-pointer rounded-full border-2 px-6'

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/** Records with one press to start and one to stop, which also sends the answer. Writing always stays possible. */
export function VoiceAnswer({
  allowed,
  onAsk,
  onStart,
  onRecorded,
  onSendAgain,
  waiting,
  status,
  onBusyChange,
}: VoiceAnswerProps) {
  const [stage, setStage] = useState<Stage>('idle')
  const [seconds, setSeconds] = useState(0)
  const [problem, setProblem] = useState('')
  const recording = useRef<Recording | null>(null)
  const isOpen = useRef(false)
  /** The student may write while speaking, so the words must reach the answer as it is at the end. */
  const finish = useRef(onRecorded)

  useEffect(() => {
    finish.current = onRecorded
  })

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
      setSeconds(passed)
      if (passed >= LONGEST_SECONDS) recording.current?.stop()
    }, 250)
    return () => clearInterval(timer)
  }, [stage])

  const go = (next: Stage) => {
    setStage(next)
    onBusyChange(next !== 'idle')
  }

  const record = async () => {
    onStart()
    setProblem('')
    setSeconds(0)
    go('starting')
    let pieces: Blob[] = []
    try {
      const current = await startRecording()
      if (!isOpen.current) return current.cancel()
      recording.current = current
      go('recording')
      const recorded = await current.finished
      go('preparing')
      pieces = await toPieces(recorded)
    } catch (cause) {
      if (!(cause instanceof RecordingError)) throw cause
      setProblem(cause.message)
    }
    recording.current = null
    if (!isOpen.current) return
    go('idle')
    if (pieces.length > 0) finish.current(pieces)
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
  else if (stage === 'preparing') message = 'Writing down what you said…'

  return (
    <div className="flex flex-col gap-2">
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

      {stage === 'idle' && (
        <p className="text-soft">Speak as long as you like. Smriti checks it when you stop.</p>
      )}
      <div className="flex gap-2 font-medium empty:hidden">
        <output className="empty:hidden">{message}</output>
        {/* The time is only for the eyes. Read out, it would talk over the student. */}
        {stage === 'recording' && <span aria-hidden="true">{clock(seconds)}</span>}
      </div>
      {problem && (
        <p role="alert" className="flex gap-2 font-medium">
          <WarningIcon />
          {problem}
        </p>
      )}
      {stage === 'idle' && status}
      {onSendAgain && stage === 'idle' && (
        <button type="button" onClick={onSendAgain} className={otherButton}>
          Send the recording again
        </button>
      )}
    </div>
  )
}
