import { useEffect, useRef, useState, type ReactNode } from 'react'
import { LONGEST_SECONDS, RecordingError, startRecording, toPieces, type Recording } from '../lib/recording'
import { ThinkingFlower } from './Flower'
import { WarningIcon } from './Status'
import { Icon, mainButton, otherButton } from './ui'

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
  /** A wide, low button for the bar at the bottom, next to an earlier answer and its hint. */
  isSmall?: boolean
}

type Stage = 'idle' | 'starting' | 'recording' | 'preparing'

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/** Records with one press to start and one to stop, which also sends the answer. */
export function VoiceAnswer({
  allowed,
  onAsk,
  onStart,
  onRecorded,
  onSendAgain,
  waiting,
  status,
  onBusyChange,
  isSmall = false,
}: VoiceAnswerProps) {
  const [stage, setStage] = useState<Stage>('idle')
  const [seconds, setSeconds] = useState(0)
  const [problem, setProblem] = useState('')
  const recording = useRef<Recording | null>(null)
  const isOpen = useRef(false)
  /** The words must reach the question as it is at the end. */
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
  else if (stage === 'recording') message = 'Listening. Press Stop when you finish.'
  else if (stage === 'preparing') message = 'Writing down what you said…'

  const isRecording = stage === 'recording'
  const isThinking = stage === 'preparing' || (stage === 'idle' && waiting)

  const label = isRecording ? 'Stop' : 'Tap and say your answer'
  const icon = isRecording ? 'stop' : 'mic'
  const smallButton = isThinking ? 'flex min-h-14 cursor-default items-center justify-center' : mainButton
  const large = (
    <>
      {isThinking ? (
        <ThinkingFlower className="size-31" />
      ) : (
        <span className="bg-marigold relative grid size-31 place-items-center rounded-full shadow-[0_7px_0_var(--color-bottle)] group-active:translate-y-1.5 group-active:shadow-[0_1px_0_var(--color-bottle)]">
          {isRecording && (
            <>
              <span className="border-bottle animate-ring absolute inset-0 rounded-full border-3" />
              <span className="border-bottle animate-ring absolute inset-0 rounded-full border-3 [animation-delay:0.9s]" />
            </>
          )}
          <Icon name={icon} className="size-13" />
        </span>
      )}
      <span className={`text-xl font-semibold ${isThinking ? 'opacity-0' : ''}`}>{label}</span>
    </>
  )
  const small = isThinking ? (
    <>
      <ThinkingFlower className="size-14" />
      <span className="sr-only">{label}</span>
    </>
  ) : (
    <>
      <Icon name={icon} />
      {label}
    </>
  )

  return (
    <div className={`flex flex-col gap-2 text-center ${isSmall ? '' : 'flex-1 items-center justify-center py-3'}`}>
      {/* One button for both, so the keyboard focus stays where the student needs it next. */}
      <button
        type="button"
        data-thinking
        onClick={press}
        aria-disabled={stage === 'starting' || stage === 'preparing' || waiting}
        className={
          isSmall
            ? smallButton
            : 'group flex cursor-pointer flex-col items-center gap-5 rounded-3xl px-4 pt-2 aria-disabled:cursor-default'
        }
      >
        {isSmall ? small : large}
      </button>

      <div className={`flex justify-center gap-2 text-lg empty:hidden ${isSmall ? 'order-first' : ''}`}>
        <output className="empty:hidden">{message}</output>
        {/* The time is only for the eyes. Read out, it would talk over the student. */}
        {isRecording && (
          <span aria-hidden="true" className="font-medium tabular-nums">
            {clock(seconds)}
          </span>
        )}
      </div>
      {stage === 'idle' && !waiting && !problem && !isSmall && <p className="text-soft">Any language is fine. Hinglish too.</p>}
      {problem && (
        <p role="alert" className="flex gap-2 rounded-xl bg-white p-3 text-left font-medium">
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
