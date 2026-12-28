import { useId, type ReactNode } from 'react'
import type { Book, Missed as MissedIdeas } from '../api/types'
import { feedbackWords } from '../lib/feedbackWords'
import { StatusIcon } from './StatusIcon'

const button = 'min-h-12 cursor-pointer rounded-full px-6'
const mainButton = `${button} bg-bottle text-white`
const otherButton = `${button} border-bottle border-2`

type MissedProps = {
  book: Book
  missed: MissedIdeas
  /** The language of the labels, which is the one asked for. */
  language: string
  /** Asks the question about this page again. */
  onAsk: (page: number) => void
  status?: ReactNode
}

/** Every idea of one book that the student hasn't remembered yet, with a short summary of them.
 *  It shows text from the book, so opening it counts as opening the book. */
export function Missed({ book, missed: { items, summary, summary_language }, language, onAsk, status }: MissedProps) {
  const id = useId()
  const words = feedbackWords(language)

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 tabIndex={-1} className="text-2xl leading-snug font-medium outline-none">
          What you missed
        </h2>
        <p lang={book.language} className="font-book mt-1 text-xl wrap-anywhere">
          {book.title}
        </p>
        <p className="mt-3">
          {items.length > 0
            ? 'Read these ideas, then answer again from memory.'
            : 'Nothing right now. Your last answers didn’t miss any ideas.'}
        </p>
      </div>

      {items.length > 0 &&
        (summary === null ? (
          <p className="text-soft">Smriti can’t write a summary right now. Every idea you missed is still here.</p>
        ) : (
          <section aria-labelledby={`${id}-summary`} className="border-bottle border-l-4 pl-4">
            <h3 id={`${id}-summary`} className="font-medium">
              In short
            </h3>
            <p lang={summary_language ?? language} className="mt-1 wrap-anywhere whitespace-pre-line">
              {summary}
            </p>
          </section>
        ))}
      {status}

      <ul className="flex flex-col gap-4">
        {items.map(({ page, question, question_language, ideas }, index) => (
          <li key={`${page} ${question}`} className="border-edge flex flex-col gap-4 rounded-lg border p-4">
            <div>
              <p className="text-soft">Page {page}</p>
              <p id={`${id}-${index}`} lang={question_language}>
                {question}
              </p>
            </div>
            <ul className="flex flex-col gap-4">
              {ideas.map((idea) => (
                <li key={idea.idea_id} className="flex gap-3">
                  <StatusIcon status={idea.status} />
                  <div>
                    <p lang={words.language} className="font-medium">
                      {words.status[idea.status]}
                    </p>
                    {idea.evidence ? (
                      <p lang={question_language} className="font-book mt-1 text-lg leading-relaxed wrap-anywhere">
                        {idea.evidence.excerpt}
                      </p>
                    ) : (
                      <p>Smriti can’t find this sentence. Read page {page} again.</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => onAsk(page)}
              aria-describedby={`${id}-${index}`}
              className={index === 0 ? mainButton : otherButton}
            >
              Ask me again
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

type MissedButtonProps = {
  /** How many ideas are missed in this book. */
  count: number
  /** True while seeing the answers would still change when a question comes back. */
  countsAsHelp: boolean
  onPress: () => void
}

/** Leads to the page above, and says first what opening it changes. */
export function MissedButton({ count, countsAsHelp, onPress }: MissedButtonProps) {
  const id = useId()
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={onPress}
        aria-describedby={countsAsHelp ? id : undefined}
        className={otherButton}
      >
        What you missed in this book ({count})
      </button>
      {countsAsHelp && (
        <p id={id} className="text-soft">
          This shows the answers, so a correct answer may be reviewed in 10 minutes instead of 24 hours.
        </p>
      )}
    </div>
  )
}
