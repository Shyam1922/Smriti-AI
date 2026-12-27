import { useEffect, useRef, type ReactNode } from 'react'
import type { Book } from '../api/types'
import type { Practice } from '../lib/practice'

const button = 'min-h-12 cursor-pointer rounded-full px-6'
const mainButton = `${button} bg-bottle text-white`
const otherButton = `${button} border-bottle border-2`
const title = 'text-2xl leading-snug font-medium outline-none'

/** Set on the practice server only. */
type ForPractice = { practice?: Practice | undefined }

type YourDataProps = ForPractice & {
  /** Left out until the student has been asked for permission. */
  onPermission?: (() => void) | undefined
  onDelete: () => void
  onBack: () => void
}

/** Says what Smriti keeps and for how long. */
export function YourData({ practice, onPermission, onDelete, onBack }: YourDataProps) {
  return (
    <div className="flex flex-col gap-6">
      <h2 tabIndex={-1} className={title}>
        Your data
      </h2>
      <p>
        Smriti keeps your books, saved places, questions, answers and review times, so you can come back to them.
      </p>
      <p>{practice?.deletion ?? 'It deletes them 14 days after you last use it.'}</p>
      <div className="flex flex-col gap-3">
        <button type="button" onClick={onDelete} className={otherButton}>
          Delete my data
        </button>
        <button type="button" onClick={onBack} className={mainButton}>
          Go back
        </button>
        {onPermission && (
          <button type="button" onClick={onPermission} className="min-h-12 cursor-pointer self-start underline">
            Change what you share
          </button>
        )}
      </div>
    </div>
  )
}

type ConfirmDeleteProps = { onDelete: () => void; onKeep: () => void; status: ReactNode }

/** The second press before one book is deleted. */
export function ConfirmDeleteBook({ book, practice, ...buttons }: ConfirmDeleteProps & ForPractice & { book: Book }) {
  return (
    <div className="flex flex-col gap-6">
      <h2 tabIndex={-1} className={`${title} wrap-anywhere`}>
        Delete{' '}
        <span lang={book.language} className="font-book">
          {book.title}
        </span>
        ?
      </h2>
      <p>This erases the book with its questions, answers and review times. You can’t undo it.</p>
      {!practice && <AlreadySent />}
      <ConfirmButtons keep="Keep the book" remove="Yes, delete the book" {...buttons} />
    </div>
  )
}

/** The second press, so nobody deletes everything by accident. */
export function ConfirmDelete({ practice, ...buttons }: ConfirmDeleteProps & ForPractice) {
  return (
    <div className="flex flex-col gap-6">
      <h2 tabIndex={-1} className={title}>
        Delete your data?
      </h2>
      <p>This erases your books, saved places, questions, answers and review times. You can’t undo it.</p>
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
      {/* First, because it takes the place of the button that was pressed, where a double tap would land. */}
      <button type="button" onClick={onKeep} className={otherButton}>
        {keep}
      </button>
      <button
        type="button"
        // On a narrow or zoomed screen a double tap can still land here. Its second click has detail 2.
        onClick={(event) => event.detail < 2 && onDelete()}
        className={mainButton}
      >
        {remove}
      </button>
      {status}
    </div>
  )
}

/** Shown only after the server has deleted everything. It waits for a press,
 *  because opening the book starts a new session. */
export function DataDeleted({ onStartAgain }: { onStartAgain: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [])

  return (
    <div className="flex flex-col gap-6">
      <h2 ref={heading} tabIndex={-1} className={title}>
        Your data is deleted
      </h2>
      <p>Nothing new is saved until you start again.</p>
      <button type="button" onClick={onStartAgain} className={mainButton}>
        Start again
      </button>
    </div>
  )
}
