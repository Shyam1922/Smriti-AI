import { useEffect, useRef } from 'react'
import { Icon, otherButton } from './ui'

export type Listening = {
  /** The feedback read aloud, once the student has asked for it. */
  sound: Blob | null
  /** True when it has just arrived. Coming back to it later doesn't start it again. */
  startAtOnce: boolean
  onListen: () => void
}

/** Reads the feedback aloud. The same words are always on the screen too. */
export function Listen({ sound, startAtOnce, onListen }: Listening) {
  const player = useRef<HTMLAudioElement>(null)

  useEffect(() => {
    const audio = player.current
    if (!sound || !audio) return
    const address = URL.createObjectURL(sound)
    audio.src = address
    if (startAtOnce) {
      // The button that was pressed is gone now, so the keyboard focus moves here.
      audio.focus()
      // If the browser doesn't allow this, the student can still press play.
      audio.play().catch(() => undefined)
    }
    return () => {
      audio.pause()
      URL.revokeObjectURL(address)
    }
  }, [sound, startAtOnce])

  if (sound) {
    return (
      // oxlint-disable-next-line jsx-a11y/media-has-caption -- these words are written on the same screen
      <audio
        ref={player}
        controls
        aria-label="Feedback read aloud"
        className="w-full rounded-full"
      />
    )
  }
  return (
    <button type="button" onClick={onListen} className={`${otherButton} self-start`}>
      <Icon name="listen" />
      Listen
    </button>
  )
}
