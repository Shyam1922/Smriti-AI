import { useId, type ReactNode } from 'react'
import type { Book, Missed as MissedIdeas } from '../api/types'
import { feedbackWords } from '../lib/feedbackWords'
import { Flower } from './Flower'
import { between, heading, mainButton, otherButton, Row, Top, TopTitle } from './ui'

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
    <div className="flex flex-1 flex-col gap-5 pb-6">
      <Top>
        <TopTitle title={book.title} language={book.language} />
      </Top>
      <div>
        <h2 tabIndex={-1} className={heading}>
          What you missed
        </h2>
        <p className="mt-2">
          {items.length > 0
            ? 'Read these ideas, then answer again from memory.'
            : 'Nothing right now. Your last answers didn’t miss any ideas.'}
        </p>
      </div>

      {items.length > 0 &&
        (summary === null ? (
          <p className="text-soft">Smriti can’t write a summary right now. Every idea you missed is still here.</p>
        ) : (
          <section aria-labelledby={`${id}-summary`} className="bg-mist rounded-2xl p-4">
            <h3 id={`${id}-summary`} className="font-semibold">
              In short
            </h3>
            <p lang={summary_language ?? language} className="mt-1 wrap-anywhere whitespace-pre-line">
              {summary}
            </p>
          </section>
        ))}
      <div className={between}>{status}</div>

      <ul className="flex flex-col gap-4">
        {items.map(({ page, question, question_language, ideas }, index) => (
          <li key={`${page} ${question}`} className="flex flex-col gap-4 rounded-3xl bg-white p-4">
            <div>
              <p className="text-soft">Page {page}</p>
              <p id={`${id}-${index}`} lang={question_language} className="text-lg leading-snug font-medium">
                {question}
              </p>
            </div>
            <ul className="flex flex-col gap-4">
              {ideas.map((idea) => (
                <li key={idea.idea_id} className="flex gap-3.5">
                  <Flower status={idea.status} />
                  <div className="min-w-0">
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

export type MissedButtonProps = {
  /** How many ideas are missed in this book. */
  count: number
  /** True while seeing the answers would still change when a question comes back. */
  countsAsHelp: boolean
  onPress: () => void
}

/** Leads to the page above, and says first what opening it changes. */
export function MissedButton({ count, countsAsHelp, onPress }: MissedButtonProps) {
  return (
    <Row
      icon="again"
      label={`Practise what I missed (${count})`}
      note={countsAsHelp && 'This shows the answers, so Smriti asks you again in 10 minutes, not tomorrow.'}
      onPress={onPress}
    />
  )
}
