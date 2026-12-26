import { useEffect, useRef, type ReactNode } from 'react'

const button = 'min-h-12 cursor-pointer rounded-full px-6'
const mainButton = `${button} bg-bottle text-white`
const otherButton = `${button} border-bottle border-2`
const title = 'text-2xl leading-snug font-medium outline-none'

/** Says what Smriti keeps and for how long. */
export function YourData({ onDelete, onBack }: { onDelete: () => void; onBack: () => void }) {
  return (
    <div className="flex flex-col gap-6">
      <h2 tabIndex={-1} className={title}>
        Your data
      </h2>
      <p>Smriti keeps your saved place, questions, answers and review times, so you can come back to them.</p>
      <p>It deletes them 14 days after you last use it.</p>
      <div className="flex flex-col gap-3">
        <button type="button" onClick={onDelete} className={otherButton}>
          Delete my data
        </button>
        <button type="button" onClick={onBack} className={mainButton}>
          Go back
        </button>
      </div>
    </div>
  )
}

type ConfirmDeleteProps = { onDelete: () => void; onKeep: () => void; status: ReactNode }

/** The second press, so nobody deletes everything by accident. */
export function ConfirmDelete({ onDelete, onKeep, status }: ConfirmDeleteProps) {
  return (
    <div className="flex flex-col gap-6">
      <h2 tabIndex={-1} className={title}>
        Delete your data?
      </h2>
      <p>This erases your saved place, questions, answers and review times. You can’t undo it.</p>
      <p className="text-soft">It doesn’t cover answers already sent to Sarvam AI for checking.</p>
      <div className="flex flex-col gap-3">
        {/* First, because it takes the place of "Delete my data", where a double tap would land. */}
        <button type="button" onClick={onKeep} className={otherButton}>
          Keep my data
        </button>
        <button
          type="button"
          // On a narrow or zoomed screen a double tap can still land here. Its second click has detail 2.
          onClick={(event) => event.detail < 2 && onDelete()}
          className={mainButton}
        >
          Yes, delete my data
        </button>
        {status}
      </div>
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
