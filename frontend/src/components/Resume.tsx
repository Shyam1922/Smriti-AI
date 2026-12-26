import { useId, type ReactNode } from 'react'
import { reviewLabel } from '../lib/reviewTime'
import { HiddenPageNote } from './HiddenPageNote'

type ResumeProps = {
  title: string
  titleLanguage: string
  /** The page of a review that is due, or null. It comes before everything else. */
  reviewPage: number | null
  /** The question the student left open, or null. */
  question: { text: string; language: string } | null
  savedPage: number | null
  /** The page that opening would count as help for, or null. */
  hiddenPage: number | null
  /** When a review comes later, or null. */
  nextReview: string | null
  onReview: () => void
  onContinue: () => void
  onOpenPage: (page: number) => void
  status?: ReactNode
}

const button = 'min-h-12 cursor-pointer rounded-full px-6'
const mainButton = `${button} bg-bottle text-white`
const otherButton = `${button} border-bottle border-2`

/** The first screen for a student who comes back. It shows one card with the
 *  most useful next step, and never any book text. */
export function Resume({
  title,
  titleLanguage,
  reviewPage,
  question,
  savedPage,
  hiddenPage,
  nextReview,
  onReview,
  onContinue,
  onOpenPage,
  status,
}: ResumeProps) {
  const noteId = useId()
  const reading = savedPage ?? 1
  const isHidden = reading === hiddenPage

  // A question that is both open and due is shown once, as a review.
  let card: ReactNode = null
  if (reviewPage !== null) {
    card = (
      <>
        <p className="font-medium">Your review is due now</p>
        <p>Answer a question about page {reviewPage} from memory.</p>
        <button type="button" onClick={onReview} className={mainButton}>
          Start the review
        </button>
      </>
    )
  } else if (question) {
    card = (
      <>
        <p className="font-medium">You left a question open</p>
        <p lang={question.language}>{question.text}</p>
        <button type="button" onClick={onContinue} className={mainButton}>
          Continue the question
        </button>
      </>
    )
  } else if (savedPage !== null) {
    card = (
      <>
        <p className="font-medium">Your place is saved on page {savedPage}</p>
        <button type="button" onClick={() => onOpenPage(savedPage)} className={mainButton}>
          Go to page {savedPage}
        </button>
      </>
    )
  }

  let readingLabel = 'Read from page 1'
  if (savedPage !== null) readingLabel = `Go to page ${savedPage}, your saved place`
  if (isHidden) readingLabel = `Show page ${reading}${savedPage === null ? '' : ', your saved place'}`

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 tabIndex={-1} className="text-2xl leading-snug font-medium outline-none">
          Welcome back
        </h2>
        <p lang={titleLanguage} className="font-book text-soft mt-1">
          {title}
        </p>
      </div>

      {card && (
        <div className="border-edge flex flex-col gap-4 rounded-lg border p-4">
          {card}
          {nextReview !== null && <p className="text-soft">{reviewLabel(nextReview)}</p>}
        </div>
      )}

      {(reviewPage !== null || question || savedPage === null) && (
        <div className="flex flex-col gap-3">
          {isHidden && <HiddenPageNote id={noteId} page={reading} />}
          <button
            type="button"
            onClick={() => onOpenPage(reading)}
            aria-describedby={isHidden ? noteId : undefined}
            className={otherButton}
          >
            {readingLabel}
          </button>
        </div>
      )}
      {status}
    </div>
  )
}
