import { useState, type ReactNode } from 'react'
import type { Consent } from '../api/types'
import type { Practice } from '../lib/practice'
import { ChoiceList, listChoices, WhatIsSent, type Choice, type Choices } from './Choices'
import { Bar, heading, mainButton, More, quietButton, Top } from './ui'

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

const AMOUNTS = ['', 'this', 'both', 'all three']

/** Asks what may be sent to Sarvam. Nothing is on until the student chooses it: one by one, or everything at once. */
export function Permission({
  saved,
  savedChapters = null,
  asksAboutChapters = false,
  practice,
  onSave,
  status,
}: PermissionProps) {
  const before: Choices = {
    text_assessment: saved?.text_assessment ?? false,
    speech: saved?.speech ?? false,
    chapters: asksAboutChapters ? (savedChapters ?? false) : null,
  }
  const [choices, setChoices] = useState(before)
  const [isChanged, setIsChanged] = useState(false)
  const asked = listChoices(choices, practice).map(({ choice }) => choice)
  const everything: Choices = { ...before, ...Object.fromEntries(asked.map((choice) => [choice, true])) }
  /** A student who chose something, or allowed everything before, saves exactly what the switches show. */
  const savesSwitches = isChanged || asked.every((choice) => choices[choice])

  const change = (choice: Choice, allowed: boolean) => {
    setChoices({ ...choices, [choice]: allowed })
    setIsChanged(true)
  }

  return (
    <form
      className="flex flex-1 flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        onSave(savesSwitches ? choices : everything)
      }}
    >
      <Top>
        <p className="text-lg">One question first</p>
      </Top>
      <h2 tabIndex={-1} className={heading}>
        {practice
          ? asksAboutChapters
            ? practice.permission.chaptersTitle
            : 'Can Smriti check your answers?'
          : asksAboutChapters
            ? 'Can Sarvam AI help with your books?'
            : 'Can Sarvam AI help check your answers?'}
      </h2>
      <p>
        {practice?.permission.intro ??
          (asksAboutChapters
            ? 'Sarvam AI writes the questions, listens to you and checks what you remember. For that, these are sent to it:'
            : 'Sarvam AI listens to you and checks what you remember. For that, these are sent to it:')}
      </p>
      <ChoiceList choices={choices} onChange={change} practice={practice} />
      {choices.speech && !choices.text_assessment && !practice && (
        <p className="font-medium">To have what you say checked, also switch on “My answers”.</p>
      )}
      <p className="text-soft">
        {practice?.deletion ??
          'You can change this in Settings. If you are under 18, ask a parent or teacher first. Smriti deletes everything 14 days after you last use it.'}
      </p>
      <More icon="help" label="What exactly is sent?">
        <WhatIsSent choices={choices} practice={practice} />
      </More>

      <Bar comesLast>
        {status}
        <button type="submit" className={mainButton}>
          {savesSwitches ? 'Save my choices' : `Yes, allow ${AMOUNTS[asked.length]}`}
        </button>
        {!isChanged && (
          <button type="button" onClick={() => onSave(before)} className={`${quietButton} self-center px-4`}>
            Not now
          </button>
        )}
      </Bar>
    </form>
  )
}
