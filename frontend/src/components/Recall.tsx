import { useId, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { ANSWER_LIMIT, characters, countCharacters } from '../lib/characters'
import { Cloth } from './Cloth'
import { Hint } from './Hint'
import { WarningIcon } from './Status'
import { VoiceAnswer, type Voice } from './VoiceAnswer'

const COUNTER_STARTS_AT = 9_000

type RecallProps = {
  /** The page that the question is about. */
  page: number
  question: string
  questionLanguage: string
  /** The hint from the last feedback, when the student is trying again. */
  hint: { text: string; language: string } | null
  /** The parent keeps the answer, so it survives opening the book or a failed check. */
  answer: string
  onAnswerChange: (answer: string) => void
  /** True once the book was opened for this question, even before a reload. */
  sourceViewed: boolean
  /** True while the answer is written down or checked, or the question is replaced. It can't be changed until that ends. */
  checking?: boolean
  onCheck: () => void
  onShowInBook: () => void
  /** Left out where the question can't be replaced by another one. */
  onReplace?: (() => void) | undefined
  /** What the app is waiting for, or what went wrong. */
  status?: ReactNode
  /** Whether answers may be checked. Null until the student has been asked. */
  permission?: { allowed: boolean; onChange: () => void } | null
  /** Left out where the student can only write. */
  voice?: Voice | undefined
}

/** The student answers from memory while the page is hidden. This screen is
 *  never given the page text, so it cannot leak it. */
export function Recall({
  page,
  question,
  questionLanguage,
  hint,
  answer,
  onAnswerChange,
  sourceViewed,
  checking = false,
  onCheck,
  onShowInBook,
  onReplace,
  status,
  permission = null,
  voice,
}: RecallProps) {
  const id = useId()
  const answerBox = useRef<HTMLTextAreaElement>(null)
  const [showProblem, setShowProblem] = useState(false)
  const [isRecording, setIsRecording] = useState(false)
  /** The answer isn't complete while the student is still speaking. */
  const cannotCheck = checking || isRecording

  const length = countCharacters(answer)
  const over = length - ANSWER_LIMIT
  const nearLimit = length >= COUNTER_STARTS_AT

  let problem = ''
  if (answer.trim() === '') problem = 'Write what you remember first. A few words are enough.'
  else if (over > 0) problem = `Shorten your answer by ${characters(over)}.`

  return (
    <div className="flex flex-col gap-6">
      <Cloth height={128} label="The page is hidden while you answer" />

      <div>
        <p className="text-soft">Page {page}</p>
        <h2 lang={questionLanguage} tabIndex={-1} className="mt-1 text-2xl leading-snug font-medium outline-none">
          {question}
        </h2>
      </div>

      {hint && <Hint {...hint} />}

      <form
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault()
          if (isRecording) return
          if (!problem) return onCheck()
          // Draw the message first, so a screen reader reads it with the answer box.
          flushSync(() => setShowProblem(true))
          answerBox.current?.focus()
        }}
      >
        {voice && <VoiceAnswer {...voice} onBusyChange={setIsRecording} />}

        <div>
          <label htmlFor={`${id}-answer`} className="font-medium">
            {voice ? 'Or write it' : 'Your answer'}
          </label>
          <p id={`${id}-help`} className="text-soft">
            {hint ? 'Add to your answer or change it.' : 'Use your own words.'}
          </p>
          <textarea
            ref={answerBox}
            id={`${id}-answer`}
            rows={4}
            value={answer}
            readOnly={checking}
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
                <WarningIcon />
                {problem}
              </>
            )}
          </p>
          {/* Changes only when a limit is crossed, so it does not speak on every key press. */}
          <output className="sr-only">
            {over > 0
              ? 'Your answer is over the 10,000 character limit.'
              : nearLimit && 'Your answer is close to the 10,000 character limit.'}
          </output>
        </div>

        {/* Not `disabled`, which would drop the keyboard focus while the student waits. */}
        <button
          type="submit"
          aria-disabled={cannotCheck}
          className="bg-bottle min-h-12 cursor-pointer rounded-full px-6 text-white aria-disabled:cursor-default aria-disabled:opacity-60"
        >
          Check answer
        </button>
        {status}
      </form>

      <div>
        <button
          type="button"
          onClick={onShowInBook}
          aria-describedby={`${id}-book`}
          className="min-h-12 cursor-pointer underline"
        >
          Show in book
        </button>
        <p id={`${id}-book`} className="text-soft">
          {sourceViewed
            ? 'You opened the book for this question, so a correct answer will be reviewed in 10 minutes.'
            : 'If you open the book first, a correct answer is reviewed in 10 minutes instead of 24 hours.'}
        </p>
      </div>

      {onReplace && (
        <div>
          <button
            type="button"
            onClick={onReplace}
            aria-describedby={`${id}-replace`}
            className="min-h-12 cursor-pointer underline"
          >
            Ask me something else
          </button>
          <p id={`${id}-replace`} className="text-soft">
            Smriti writes a new question about this page and clears your answer. It uses one of today’s requests.
          </p>
        </div>
      )}

      {permission && (
        <div>
          {!permission.allowed && (
            <p className="text-soft">You chose not to have your answers checked. You can still read the book.</p>
          )}
          <button type="button" onClick={permission.onChange} className="min-h-12 cursor-pointer underline">
            Change what you share
          </button>
        </div>
      )}
    </div>
  )
}
