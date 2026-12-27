import type { ReactNode } from 'react'
import type { AssessedIdea, IdeaStatus } from '../lib/evidence'
import { reviewLabel } from '../lib/reviewTime'
import { Hint } from './Hint'
import { Listen, type Listening } from './Listen'
import { Passage } from './Passage'

export type FeedbackResult = {
  /** Language of the messages and hint. */
  language: string
  result: 'complete' | 'partial' | 'uncertain'
  ideas: (AssessedIdea & { message: string })[]
  hint: string | null
  retry_allowed: boolean
  /** Null when no review is planned yet, as after a first unclear answer. */
  next_review_at: string | null
}

type FeedbackProps = {
  question: string
  questionLanguage: string
  answer: string
  /** True when the answer came from a recording, which can hold misheard words. */
  wasSpoken?: boolean
  page: number
  pageText: string
  pageLanguage: string
  feedback: FeedbackResult
  onTryAgain: () => void
  /** Opens the same answer again, to change its words. */
  onFix: () => void
  /** Left out where no later page can have a question. */
  onNext?: (() => void) | undefined
  onShowInBook: () => void
  /** Left out where the feedback can't be read aloud. */
  listening?: Listening | undefined
  /** What the app is waiting for, or what went wrong. */
  status?: ReactNode
}

const button = 'min-h-12 cursor-pointer rounded-full px-6'
const link = 'min-h-12 cursor-pointer self-start underline'
const mainButton = `${button} bg-bottle text-white`
const otherButton = `${button} border-bottle border-2`

const statusLabels: Record<IdeaStatus, string> = {
  covered: 'Remembered',
  missing: 'Missing',
  contradicted: 'Doesn’t match the book',
  uncertain: 'Not clear yet',
}

/** Each status has its own shape, so meaning never depends on colour. */
const statusIcons: Record<IdeaStatus, ReactNode> = {
  covered: (
    <>
      <circle cx="12" cy="12" r="11" className="fill-bottle" stroke="none" />
      <path d="m7 12.5 3.5 3.5 6.5-7" className="stroke-white" />
    </>
  ),
  missing: <circle cx="12" cy="12" r="10" strokeDasharray="4 3.85" />,
  contradicted: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m8.5 8.5 7 7m0-7-7 7" />
    </>
  ),
  uncertain: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.3 9.4a2.8 2.8 0 1 1 4 2.6c-.9.4-1.3 1-1.3 1.9m0 3.1v.1" />
    </>
  ),
}

function headline({ result, ideas }: FeedbackResult) {
  if (result === 'complete') return 'You remembered every idea'
  if (result === 'uncertain') return 'Part of your answer isn’t clear yet'
  const remembered = ideas.filter((idea) => idea.status === 'covered').length
  if (remembered === 0) return 'No ideas remembered yet'
  return `You remembered ${remembered} of ${ideas.length} ideas`
}

export function Feedback({
  question,
  questionLanguage,
  answer,
  wasSpoken = false,
  page,
  pageText,
  pageLanguage,
  feedback,
  onTryAgain,
  onFix,
  onNext,
  onShowInBook,
  listening,
  status,
}: FeedbackProps) {
  const { language, ideas, hint, retry_allowed, next_review_at } = feedback

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 tabIndex={-1} className="text-2xl leading-snug font-medium outline-none">
          {headline(feedback)}
        </h2>
        <p lang={questionLanguage} className="mt-3">
          {question}
        </p>
        <p className="text-soft mt-3">{wasSpoken ? 'We heard' : 'Your answer'}</p>
        <p className="wrap-anywhere whitespace-pre-line">{answer}</p>
        {retry_allowed && (
          <button type="button" onClick={onFix} className={link}>
            {wasSpoken ? 'Fix the words' : 'Change my answer'}
          </button>
        )}
      </div>

      <Passage page={page} text={pageText} language={pageLanguage} ideas={ideas} />

      <ul className="flex flex-col gap-4">
        {ideas.map((idea) => (
          <li key={idea.idea_id} className="flex gap-3">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="stroke-bottle size-6 shrink-0"
            >
              {statusIcons[idea.status]}
            </svg>
            <div>
              <p className="font-medium">{statusLabels[idea.status]}</p>
              <p lang={language}>{idea.message}</p>
            </div>
          </li>
        ))}
      </ul>

      {hint !== null && <Hint text={hint} language={language} />}

      <div className="flex flex-col gap-3">
        {listening && <Listen {...listening} />}
        {status}
        {retry_allowed && (
          <button type="button" onClick={onTryAgain} className={mainButton}>
            Try again
          </button>
        )}
        {onNext && (
          <button type="button" onClick={onNext} className={retry_allowed ? otherButton : mainButton}>
            Next question
          </button>
        )}
        {/* After the last question, reading is the main thing left to do. */}
        <button type="button" onClick={onShowInBook} className={retry_allowed || onNext ? link : mainButton}>
          {retry_allowed ? 'Show in book' : 'Back to the book'}
        </button>
        {next_review_at !== null && <p className="text-soft">{reviewLabel(next_review_at)}</p>}
      </div>
    </div>
  )
}
