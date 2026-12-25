import { useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Cloth } from './Cloth'
import { Hint } from './Hint'

const LIMIT = 2000
const COUNTER_STARTS_AT = 1800

type RecallProps = {
  question: string
  questionLanguage: string
  /** The hint from the last feedback, when the student is trying again. */
  hint: { text: string; language: string } | null
  /** The parent keeps the answer, so it survives opening the book or a failed check. */
  answer: string
  onAnswerChange: (answer: string) => void
  /** True once the book was opened for this question, even before a reload. */
  sourceViewed: boolean
  onCheck: () => void
  onShowInBook: () => void
}

const characters = (count: number) => `${count} ${count === 1 ? 'character' : 'characters'}`

/** The student answers from memory while the page is hidden. This screen is
 *  never given the page text, so it cannot leak it. */
export function Recall({
  question,
  questionLanguage,
  hint,
  answer,
  onAnswerChange,
  sourceViewed,
  onCheck,
  onShowInBook,
}: RecallProps) {
  const id = useId()
  const answerBox = useRef<HTMLTextAreaElement>(null)
  const [showProblem, setShowProblem] = useState(false)

  // Counted the way the server counts, so an emoji is one character, not two.
  const length = Array.from(answer).length
  const over = length - LIMIT
  const nearLimit = length >= COUNTER_STARTS_AT

  let problem = ''
  if (answer.trim() === '') problem = 'Write what you remember first. A few words are enough.'
  else if (over > 0) problem = `Shorten your answer by ${characters(over)}.`

  return (
    <div className="flex flex-col gap-6">
      <Cloth height={192} label="The page is hidden while you answer" />

      <h2 lang={questionLanguage} tabIndex={-1} className="text-2xl leading-snug font-medium outline-none">
        {question}
      </h2>

      {hint && <Hint {...hint} />}

      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (!problem) return onCheck()
          // Draw the message first, so a screen reader reads it with the answer box.
          flushSync(() => setShowProblem(true))
          answerBox.current?.focus()
        }}
      >
        <div>
          <label htmlFor={`${id}-answer`} className="font-medium">
            Your answer
          </label>
          <p id={`${id}-help`} className="text-soft">
            {hint ? 'Add to your answer or change it.' : 'Use your own words.'}
          </p>
          <textarea
            ref={answerBox}
            id={`${id}-answer`}
            rows={4}
            value={answer}
            onChange={(event) => {
              setShowProblem(false)
              onAnswerChange(event.target.value)
            }}
            // Hinglish words are not spelling mistakes.
            spellCheck={false}
            autoCorrect="off"
            autoComplete="off"
            aria-invalid={showProblem}
            aria-describedby={`${id}-help ${id}-count ${id}-problem`}
            className="border-bottle mt-2 block field-sizing-content max-h-80 min-h-32 w-full rounded-lg border-2 px-4 py-3 wrap-anywhere"
          />
          <p id={`${id}-count`} className="text-soft mt-1 empty:hidden">
            {nearLimit && (over > 0 ? `${characters(over)} over the limit` : `${characters(-over)} left`)}
          </p>
          <p id={`${id}-problem`} className="mt-2 flex gap-2 font-medium empty:hidden">
            {showProblem && (
              <>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  strokeWidth="2"
                  strokeLinecap="round"
                  className="stroke-bottle size-6 shrink-0"
                >
                  <path d="M12 2.5 22.5 21h-21zM12 10v5m0 3v.1" strokeLinejoin="round" />
                </svg>
                {problem}
              </>
            )}
          </p>
          {/* Changes only when a limit is crossed, so it does not speak on every key press. */}
          <output className="sr-only">
            {over > 0
              ? 'Your answer is over the 2,000 character limit.'
              : nearLimit && 'Your answer is close to the 2,000 character limit.'}
          </output>
        </div>

        <button type="submit" className="bg-bottle min-h-12 cursor-pointer rounded-full px-6 text-white">
          Check answer
        </button>
      </form>

      <div className="flex flex-col gap-3">
        <p id={`${id}-book`} className="text-soft">
          {sourceViewed
            ? 'You opened the book for this question, so a correct answer will be reviewed in 10 minutes.'
            : 'If you open the book first, a correct answer is reviewed in 10 minutes instead of 24 hours.'}
        </p>
        <button
          type="button"
          onClick={onShowInBook}
          aria-describedby={`${id}-book`}
          className="border-bottle min-h-12 cursor-pointer rounded-full border-2 px-6"
        >
          Show in book
        </button>
      </div>
    </div>
  )
}
