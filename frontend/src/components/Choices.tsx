import { useId } from 'react'
import type { Consent } from '../api/types'
import type { Practice } from '../lib/practice'
import { Icon, type IconName } from './ui'

/** What Sarvam AI may use. `chapters` is null when the student wasn't asked, because they have no book of their own. */
export type Choices = Consent & { chapters: boolean | null }
export type Choice = keyof Choices

type ChoiceListProps = {
  choices: Choices
  onChange: (choice: Choice, allowed: boolean) => void
  practice?: Practice | undefined
}

const all: { choice: Choice; icon: IconName; label: string; note: string }[] = [
  { choice: 'speech', icon: 'mic', label: 'My voice', note: 'So I can speak my answers, and hear questions and feedback' },
  { choice: 'text_assessment', icon: 'write', label: 'My answers', note: 'So they can be checked' },
  { choice: 'chapters', icon: 'read', label: 'Pages of my own books', note: 'So it can ask questions about them' },
]

/** The choices that are asked about. The practice server has no voice. */
export const listChoices = (choices: Choices, practice?: Practice) =>
  all.filter(({ choice }) => choices[choice] !== null && !(practice && choice === 'speech'))

/** One switch for each thing that may be sent. */
export function ChoiceList({ choices, onChange, practice }: ChoiceListProps) {
  const id = useId()
  return (
    <ul className="divide-edge flex flex-col divide-y">
      {listChoices(choices, practice).map(({ choice, icon, label, note }) => {
        const isOn = choices[choice] === true
        return (
          <li key={choice}>
            <button
              type="button"
              role="switch"
              aria-checked={isOn}
              aria-labelledby={`${id}-${choice}`}
              aria-describedby={`${id}-${choice}-note`}
              onClick={() => onChange(choice, !isOn)}
              className="hover:bg-mist group flex min-h-16 w-full cursor-pointer items-center gap-3.5 rounded-xl px-1.5 py-2.5 text-left"
            >
              <Icon name={icon} />
              <span className="min-w-0 flex-1">
                <span id={`${id}-${choice}`} className="block font-medium">
                  {label}
                </span>
                <span id={`${id}-${choice}-note`} className="text-soft block text-[0.95rem] leading-snug">
                  {note}
                </span>
              </span>
              <span
                aria-hidden="true"
                className="border-bottle group-aria-checked:bg-petal flex h-8.5 w-14 shrink-0 items-center rounded-full border-2 bg-white px-1"
              >
                <span className="bg-bottle size-5.5 rounded-full transition-transform group-aria-checked:translate-x-5.5" />
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** Everything that is sent, for a student or a parent who wants to know exactly. */
export function WhatIsSent({ choices, practice }: { choices: Choices; practice?: Practice | undefined }) {
  if (practice) {
    return (
      <>
        {choices.chapters !== null && <p>{practice.permission.chapters}</p>}
        <p>{practice.permission.answers}</p>
      </>
    )
  }
  return (
    <>
      <p>
        <strong className="font-medium">My voice:</strong> your recordings, with whatever you say in them, and questions
        and feedback to be read aloud. A question is translated first if you want to hear it in another language.
      </p>
      <p>
        <strong className="font-medium">My answers:</strong> your answer and the part of the book it is about. A hint may be
        sent too, to translate it into your language, and sentences you missed, to write a short summary.
      </p>
      {choices.chapters !== null && (
        <p>
          <strong className="font-medium">Pages of my own books:</strong> the page you want a question about. Parts of it are
          sent again to check your answer. If you ask for another question, the last one is sent too.
        </p>
      )}
      <p>Smriti can’t say yet how long Sarvam AI keeps this.</p>
    </>
  )
}
