import { useId, useState, type ReactNode } from 'react'
import type { Consent } from '../api/types'

type PermissionProps = {
  /** The choices made earlier, or null when the student has not been asked yet. */
  saved: Consent | null
  onSave: (consent: Consent) => void
  status?: ReactNode
}

/** Asks what may be sent to Sarvam. Nothing is ticked until the student ticks it. */
export function Permission({ saved, onSave, status }: PermissionProps) {
  const [text, setText] = useState(saved?.text_assessment ?? false)
  const [speech, setSpeech] = useState(saved?.speech ?? false)

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault()
        onSave({ text_assessment: text, speech })
      }}
    >
      <h2 tabIndex={-1} className="text-2xl leading-snug font-medium outline-none">
        Can Smriti check your answers?
      </h2>
      <p>
        Smriti uses Sarvam AI for this, so what you allow here is sent to them. You can keep reading either way, and you
        can change this later.
      </p>

      <div className="flex flex-col gap-4">
        <Choice
          label="Check my written answers"
          help="Sends your answer and the part of the book it is about."
          checked={text}
          onChange={setText}
        />
        <Choice
          label="Let me use my voice"
          help="Sends your recordings, and feedback to be read aloud. Voice isn’t ready yet."
          checked={speech}
          onChange={setSpeech}
        />
      </div>

      {/* Replace this before anything is really sent. Sarvam's retention is not confirmed. */}
      <p className="text-soft">This wording is a draft. We are still confirming how long Sarvam AI keeps this data.</p>

      <button type="submit" className="bg-bottle min-h-12 cursor-pointer rounded-full px-6 text-white">
        Save my choices
      </button>
      {status}
    </form>
  )
}

type ChoiceProps = { label: string; help: string; checked: boolean; onChange: (checked: boolean) => void }

function Choice({ label, help, checked, onChange }: ChoiceProps) {
  const id = useId()
  return (
    <div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          aria-describedby={id}
          className="accent-bottle size-6 shrink-0"
        />
        {label}
      </label>
      <p id={id} className="text-soft pl-9">
        {help}
      </p>
    </div>
  )
}
