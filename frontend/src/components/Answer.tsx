import type { ReactNode } from 'react'
import type { ShownAnswer } from '../api/types'
import { Bar, between, heading, Icon, mainButton, otherButton, Top, TopTitle } from './ui'

type AnswerProps = {
  title: string
  titleLanguage: string
  page: number
  question: string
  questionLanguage: string
  ideas: ShownAnswer['ideas']
  /** Left out where no later page can have a question. */
  onNext?: (() => void) | undefined
  onBooks: () => void
  /** Hides the answer again, so the student can say it from memory. */
  onTry: () => void
  /** What the app is waiting for, or what went wrong. */
  status?: ReactNode
}

/** For a student who doesn't know the answer. Nothing here is a mark: it only shows what a good answer says. */
export function Answer({
  title,
  titleLanguage,
  page,
  question,
  questionLanguage,
  ideas,
  onNext,
  onBooks,
  onTry,
  status,
}: AnswerProps) {
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Top line={<p className="text-soft text-[0.95rem] leading-tight">Page {page}</p>}>
        <TopTitle title={title} language={titleLanguage} />
      </Top>
      <div>
        <h2 tabIndex={-1} className={heading}>
          Here’s the answer
        </h2>
        <p lang={questionLanguage} className="text-soft mt-2 wrap-anywhere">
          {question}
        </p>
      </div>
      <div className={between}>{status}</div>

      <ul className="flex flex-col gap-3.5">
        {ideas.map(({ idea_id, answer, evidence }) => (
          <li key={idea_id} className="flex flex-col gap-3 rounded-2xl bg-white p-4 wrap-anywhere">
            <p lang={questionLanguage} className="text-lg leading-snug font-semibold">
              {answer}
            </p>
            {evidence && evidence.excerpt !== answer && (
              <div>
                <p className="text-soft text-[0.95rem]">In your book</p>
                <p lang={questionLanguage} className="font-book text-lg leading-relaxed">
                  {evidence.excerpt}
                </p>
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="flex gap-2">
        <Icon name="time" />
        Say it from memory now or later. Then Smriti asks you again in 10 minutes.
      </p>

      <Bar>
        <button type="button" onClick={onNext ?? onBooks} className={mainButton}>
          {onNext ? 'Next question' : 'Go to my books'}
        </button>
        <button type="button" onClick={onTry} className={otherButton}>
          Hide it and let me try
        </button>
      </Bar>
    </div>
  )
}
