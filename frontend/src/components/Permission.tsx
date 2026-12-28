import { useId, useState, type ReactNode } from 'react'
import type { Consent } from '../api/types'
import type { Practice } from '../lib/practice'

export type Choices = Consent & {
  /** Null when the student wasn't asked, because they have no book of their own. */
  chapters: boolean | null
}

type PermissionProps = {
  /** The choices made earlier, or null when the student has not been asked yet. */
  saved: Consent | null
  /** The earlier choice about their own books, or null. */
  savedChapters?: boolean | null
  /** True once their own books matter. */
  asksAboutChapters?: boolean
  /** Set on the practice server only. Voice isn't asked about there, and an earlier choice is kept. */
  practice?: Practice | undefined
  onSave: (choices: Choices) => void
  status?: ReactNode
}

/** Asks what may be sent to Sarvam. Nothing is ticked until the student ticks it. */
export function Permission({
  saved,
  savedChapters = null,
  asksAboutChapters = false,
  practice,
  onSave,
  status,
}: PermissionProps) {
  const [chapters, setChapters] = useState(savedChapters ?? false)
  const [text, setText] = useState(saved?.text_assessment ?? false)
  const [speech, setSpeech] = useState(saved?.speech ?? false)

  let title = 'Can Smriti check your answers?'
  let intro = 'Smriti uses Sarvam AI for this, so what you allow here is sent to them.'
  if (asksAboutChapters) {
    title = 'Can Smriti use Sarvam AI for you?'
    intro = 'Sarvam AI writes the questions and checks the answers, so what you allow here is sent to them.'
  }
  if (practice) {
    if (asksAboutChapters) title = practice.permission.chaptersTitle
    intro = practice.permission.intro
  }

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault()
        onSave({ text_assessment: text, speech, chapters: asksAboutChapters ? chapters : null })
      }}
    >
      <h2 tabIndex={-1} className="text-2xl leading-snug font-medium outline-none">
        {title}
      </h2>
      <p>{intro} You can keep reading either way, and you can change this later.</p>

      <div className="flex flex-col gap-4">
        {asksAboutChapters && (
          <Choice
            label="Ask me about my own books"
            help={
              practice?.permission.chapters ??
              'Sends the page you want a question about. Parts of it are sent again to check your answer. If you ask for another question, the last one is sent too.'
            }
            checked={chapters}
            onChange={setChapters}
          />
        )}
        <Choice
          label="Check my written answers"
          help={practice?.permission.answers ?? 'Sends your answer and the part of the book it is about. A hint may be sent too, to translate it into your language, and sentences you missed, to write a short summary.'}
          checked={text}
          onChange={setText}
        />
        {!practice && (
          <Choice
            label="Let me use my voice"
            help="Sends your recordings, with whatever you say in them, and feedback to be read aloud. This only turns your speech into text. To have it checked, also tick “Check my written answers”."
            checked={speech}
            onChange={setSpeech}
          />
        )}
      </div>

      {/* Replace this before anything is really sent. Sarvam's retention is not confirmed. */}
      <p className="text-soft">
        {practice?.deletion ??
          'Smriti itself deletes everything 14 days after you last use it. This wording is a draft. We are still confirming how long Sarvam AI keeps this data.'}
      </p>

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
