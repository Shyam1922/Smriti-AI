import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Book } from '../api/types'
import type { Practice } from '../lib/practice'
import { ChoiceList, WhatIsSent, type Choice, type Choices } from './Choices'
import { HowItWorks } from './HowItWorks'
import { heading, Icon, mainButton, More, otherButton, quietButton, Top } from './ui'

/** Set on the practice server only. */
type ForPractice = { practice?: Practice | undefined }

type SettingsProps = ForPractice & {
  choices: Choices
  /** Saves one choice at once. */
  onChange: (choice: Choice, allowed: boolean) => void
  onDelete: () => void
  status?: ReactNode
}

/** What may be sent, and what Smriti keeps and for how long. */
export function Settings({ choices, onChange, practice, onDelete, status }: SettingsProps) {
  return (
    <div className="flex flex-col gap-8">
      <h2 tabIndex={-1} className={heading}>
        Settings
      </h2>
      <section aria-labelledby="sent" className="flex flex-col gap-2">
        <h3 id="sent" className="text-xl font-semibold">
          {practice ? 'What Smriti may use' : 'What Sarvam AI may use'}
        </h3>
        <p className="text-soft">
          {practice?.permission.intro ?? 'Sarvam AI checks your answers. Switch off anything you don’t want to send.'}
        </p>
        <ChoiceList choices={choices} onChange={onChange} practice={practice} />
        {status}
        <More icon="help" label="What exactly is sent?">
          <WhatIsSent choices={choices} practice={practice} />
        </More>
      </section>
      <section aria-labelledby="kept" className="flex flex-col gap-2">
        <h3 id="kept" className="text-xl font-semibold">
          Your data
        </h3>
        <p>Smriti keeps your books, saved places, questions and answers, so you can come back to them.</p>
        <p>{practice?.deletion ?? 'It deletes them 14 days after you last use it.'}</p>
        <button type="button" onClick={onDelete} className={`${quietButton} self-start`}>
          <Icon name="delete" />
          Delete my data
        </button>
      </section>
      <section aria-labelledby="how" className="flex flex-col gap-3">
        <h3 id="how" className="text-xl font-semibold">
          How Smriti works
        </h3>
        <HowItWorks />
      </section>
    </div>
  )
}

type ConfirmDeleteProps = { onDelete: () => void; onKeep: () => void; status: ReactNode }

/** The second press before one book is deleted. */
export function ConfirmDeleteBook({ book, practice, ...buttons }: ConfirmDeleteProps & ForPractice & { book: Book }) {
  return (
    <div className="flex flex-col gap-6">
      <Top>
        <p className="text-lg">My books</p>
      </Top>
      <h2 tabIndex={-1} className={`${heading} wrap-anywhere`}>
        Delete{' '}
        <span lang={book.language} className="font-book font-normal">
          {book.title}
        </span>
        ?
      </h2>
      <p>This deletes the book with its questions and answers. You can’t undo it.</p>
      {!practice && <AlreadySent />}
      <ConfirmButtons keep="Keep the book" remove="Yes, delete the book" {...buttons} />
    </div>
  )
}

/** The second press, so nobody deletes everything by accident. */
export function ConfirmDelete({ practice, ...buttons }: ConfirmDeleteProps & ForPractice) {
  return (
    <div className="flex flex-col gap-6">
      <Top>
        <p className="text-lg">Settings</p>
      </Top>
      <h2 tabIndex={-1} className={heading}>
        Delete your data?
      </h2>
      <p>This deletes all your books, saved places, questions and answers. You can’t undo it.</p>
      {!practice && <AlreadySent />}
      <ConfirmButtons keep="Keep my data" remove="Yes, delete my data" {...buttons} />
    </div>
  )
}

const AlreadySent = () => (
  <p className="text-soft">It doesn’t cover pages, answers or recordings already sent to Sarvam AI.</p>
)

function ConfirmButtons({ keep, remove, onDelete, onKeep, status }: ConfirmDeleteProps & { keep: string; remove: string }) {
  return (
    <div className="flex flex-col gap-3">
      {/* First, so that a double tap lands on it. It is yellow, because it is the safe choice. */}
      <button type="button" onClick={onKeep} className={mainButton}>
        {keep}
      </button>
      <button
        type="button"
        // On a narrow or zoomed screen a double tap can still land here. Its second click has detail 2.
        onClick={(event) => event.detail < 2 && onDelete()}
        className={otherButton}
      >
        {remove}
      </button>
      {status}
    </div>
  )
}

/** Shown only after the server has deleted everything. It waits for a press,
 *  because opening the app again starts a new session. */
export function DataDeleted({ onStartAgain }: { onStartAgain: () => void }) {
  const title = useRef<HTMLHeadingElement>(null)

  useLayoutEffect(() => {
    window.scrollTo(0, 0)
    title.current?.focus({ preventScroll: true })
  }, [])

  return (
    <div className="flex flex-col gap-6">
      <h2 ref={title} tabIndex={-1} className={heading}>
        Your data is deleted
      </h2>
      <p>Nothing new is saved until you start again.</p>
      <button type="button" onClick={onStartAgain} className={mainButton}>
        Start again
      </button>
    </div>
  )
}
