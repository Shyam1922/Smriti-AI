import { useEffect, useRef, useState, type ReactNode } from 'react'
import { languageName, ownName } from '../lib/languages'
import { SheetFrame } from './Sheet'
import { Icon, otherButton, quietButton } from './ui'

export type QuestionSound = {
  /** The languages a question can be read in, such as en and hi. */
  languages: string[]
  /** The one the student chose, also for an earlier question, or null before the first time. */
  language: string | null
  /** The question in that language, once the student asked to hear it. */
  heard: { question: string; sound: Blob } | null
  /** True when it has just arrived. Coming back to it later doesn't start it again. */
  startAtOnce: boolean
  onListen: (language: string) => void
  /** Getting the sound, or why it didn't work. */
  status?: ReactNode
}

type ListenQuestionProps = QuestionSound & {
  /** The language the question is written in. */
  written: string
  /** True while the student speaks, so the microphone never hears the question. */
  isQuiet: boolean
}

/** Some browsers only play a sound right after a press, and refuse one that arrives later. */
function playFromStart(audio: HTMLAudioElement, onRefused: () => void) {
  audio.currentTime = 0
  audio.play().catch((cause: unknown) => {
    if (cause instanceof DOMException && cause.name === 'NotAllowedError') onRefused()
  })
}

/** Reads the question aloud in the language the student chooses. Nothing plays before they ask for it. */
export function ListenQuestion({
  languages,
  language,
  heard,
  startAtOnce,
  onListen,
  status,
  written,
  isQuiet,
}: ListenQuestionProps) {
  const player = useRef<HTMLAudioElement>(null)
  const quiet = useRef(isQuiet)
  const [isChoosing, setIsChoosing] = useState(false)
  const [isPlaying, setIsPlaying] = useState(false)
  /** True when the sound arrived but the browser didn't play it. */
  const [needsPress, setNeedsPress] = useState(false)
  const sound = heard?.sound

  useEffect(() => {
    quiet.current = isQuiet
    if (isQuiet) player.current?.pause()
  }, [isQuiet])

  useEffect(() => {
    const audio = player.current
    if (!sound || !audio) return
    const address = URL.createObjectURL(sound)
    audio.src = address
    if (startAtOnce && !quiet.current) playFromStart(audio, () => setNeedsPress(true))
    return () => {
      audio.pause()
      URL.revokeObjectURL(address)
    }
  }, [sound, startAtOnce])

  const listen = (chosen: string) => {
    setNeedsPress(false)
    if (chosen === language && sound && player.current) playFromStart(player.current, () => setNeedsPress(true))
    else onListen(chosen)
  }
  const press = () => {
    if (isPlaying) player.current?.pause()
    else if (language) listen(language)
    else setIsChoosing(true)
  }

  let label = 'Listen'
  if (isPlaying) label = 'Stop'
  else if (needsPress) label = 'Play the question'
  else if (language) label = `Listen in ${languageName(language)}`

  return (
    // It keeps its room while the student speaks, so the button to stop doesn't move away.
    <div style={{ visibility: isQuiet ? 'hidden' : undefined }} className="flex flex-col gap-2">
      {heard && language && language !== written && (
        <p lang={language} className="text-xl leading-snug">
          {heard.question}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" onClick={press} className={otherButton}>
          <Icon name={isPlaying ? 'stop' : 'listen'} />
          {label}
        </button>
        {language && (
          <button type="button" onClick={() => setIsChoosing(true)} className={`${quietButton} underline`}>
            Change language
          </button>
        )}
      </div>
      {status}
      {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- the same words are on the screen */}
      <audio
        ref={player}
        aria-label="Question read aloud"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
      />
      {isChoosing && (
        <SheetFrame title="Which language?" closeLabel="Go back to the question" onClose={() => setIsChoosing(false)}>
          <ul className="grid grid-cols-2 gap-2">
            {/* The question can be read as it is, so its own language comes first. */}
            {languages
              .toSorted((one, other) => Number(other === written) - Number(one === written))
              .map((one) => (
                <li key={one}>
                  <button
                    type="button"
                    aria-current={one === language ? true : undefined}
                    onClick={() => listen(one)}
                    className="border-edge hover:bg-mist aria-current:border-bottle flex min-h-14 w-full cursor-pointer flex-col items-center justify-center rounded-xl border-2 bg-white px-2 py-1 leading-tight"
                  >
                    <span lang={one} className="text-lg font-medium">
                      {ownName(one)}
                    </span>
                    {one !== 'en' && <span className="text-soft text-[0.95rem]"> {languageName(one)}</span>}
                  </button>
                </li>
              ))}
          </ul>
        </SheetFrame>
      )}
    </div>
  )
}
