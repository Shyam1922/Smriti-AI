import { useState, type ReactNode } from 'react'
import { revealPassage, type AssessedIdea } from '../lib/evidence'
import { feedbackWords } from '../lib/feedbackWords'
import { reviewLabel } from '../lib/reviewTime'
import { Flower } from './Flower'
import { Hint } from './Hint'
import { Listen, type Listening } from './Listen'
import { MissedButton, type MissedButtonProps } from './Missed'
import { Sheet } from './Sheet'
import { Bar, between, heading, Icon, mainButton, More, otherButton, quietButton, Top, TopTitle } from './ui'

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
  title: string
  titleLanguage: string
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
  onBooks: () => void
  /** Given at the end of a book, while some of its ideas are still missed. */
  missed?: MissedButtonProps | undefined
  /** Left out where the feedback can't be read aloud. */
  listening?: Listening | undefined
  /** What the app is waiting for, or what went wrong. */
  status?: ReactNode
}

export function Feedback({
  title,
  titleLanguage,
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
  onBooks,
  missed,
  listening,
  status,
}: FeedbackProps) {
  const [needsHelp, setNeedsHelp] = useState(false)
  const { language, result, ideas, hint, retry_allowed, next_review_at } = feedback
  const words = feedbackWords(language)
  const remembered = ideas.filter((idea) => idea.status === 'covered')
  // What is missing comes first, because that is what the student works on next.
  const inOrder = [...ideas.filter((idea) => idea.status !== 'covered'), ...remembered]
  // If any position is wrong, no sentence of the page is shown at all.
  const maySee = revealPassage(page, pageText, ideas).some(({ kind }) => kind === 'text')

  return (
    <div className="flex flex-1 flex-col gap-5">
      <Top line={<p className="text-soft text-[0.95rem] leading-tight">Page {page}</p>}>
        <TopTitle title={title} language={titleLanguage} />
      </Top>
      <div className="flex flex-col gap-4">
        <div className="flex gap-3.5">
          {ideas.map(({ idea_id, status: idea }) => (
            <Flower key={idea_id} status={idea} className={`size-19 ${idea === 'covered' ? 'animate-bloom' : ''}`} />
          ))}
        </div>
        <h2 lang={words.language} tabIndex={-1} className={heading}>
          {result === 'partial' ? words.partial(remembered.length, ideas.length) : words[result]}
        </h2>
        {next_review_at !== null && !retry_allowed && (
          <p className="flex gap-2">
            <Icon name="time" />
            {reviewLabel(next_review_at)}.
          </p>
        )}
        {listening && <Listen {...listening} />}
      </div>
      <div className={between}>{status}</div>

      <ul className="flex flex-col gap-3.5">
        {inOrder.map((idea, index) => (
          <li key={idea.idea_id} className="flex gap-3.5 rounded-2xl bg-white p-4">
            <Flower status={idea.status} />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5 wrap-anywhere">
              <p lang={words.language} className="font-semibold">
                {words.status[idea.status]}
              </p>
              <p lang={language}>{idea.message}</p>
              {idea.status === 'covered' && maySee && (
                <p lang={pageLanguage} className="font-book text-lg leading-relaxed">
                  {idea.evidence?.excerpt}
                </p>
              )}
              {index === 0 && hint !== null && <Hint text={hint} language={language} />}
            </div>
          </li>
        ))}
      </ul>

      <More icon="write" label={wasSpoken ? 'What you said' : 'Your answer'}>
        <p lang={questionLanguage} className="text-soft">
          {question}
        </p>
        <p className="wrap-anywhere whitespace-pre-line">{answer}</p>
        {retry_allowed && (
          <button type="button" onClick={onFix} className={`${quietButton} self-start underline`}>
            {wasSpoken ? 'Fix the words' : 'Change my answer'}
          </button>
        )}
      </More>
      {missed && <MissedButton {...missed} />}

      <Bar>
        {retry_allowed ? (
          <>
            <button type="button" onClick={onTryAgain} className={mainButton}>
              Try again
            </button>
            <div className="flex justify-between gap-3">
              <button type="button" onClick={() => setNeedsHelp(true)} className={quietButton}>
                <Icon name="help" />
                Help
              </button>
              {onNext && (
                <button type="button" onClick={onNext} className={quietButton}>
                  Next question
                  <Icon name="next" className="size-5" />
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <button type="button" onClick={onNext ?? onBooks} className={mainButton}>
              {onNext ? 'Next question' : 'Go to my books'}
            </button>
            <button type="button" onClick={onShowInBook} className={otherButton}>
              Read the page again
            </button>
          </>
        )}
      </Bar>

      {needsHelp && (
        <Sheet
          title="Need help?"
          items={[
            {
              icon: 'read',
              label: 'Look at the page',
              note: 'Then answer again from memory. Smriti asks you again in 10 minutes.',
              onPress: onShowInBook,
            },
          ]}
          closeLabel="Go back"
          onClose={() => setNeedsHelp(false)}
        />
      )}
    </div>
  )
}
