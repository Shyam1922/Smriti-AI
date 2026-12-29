import { useId, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { ANSWER_LIMIT, characters, countCharacters } from '../lib/characters'
import { Cloth } from './Cloth'
import { Hint } from './Hint'
import { ListenQuestion, type QuestionSound } from './ListenQuestion'
import { Sheet } from './Sheet'
import { WarningIcon } from './Status'
import { Bar, field, heading, Icon, mainButton, quietButton, Top, TopTitle } from './ui'
import { VoiceAnswer, type Voice } from './VoiceAnswer'

const COUNTER_STARTS_AT = 9_000

type RecallProps = {
  title: string
  titleLanguage: string
  /** The page that the question is about. */
  page: number
  question: string
  questionLanguage: string
  /** The hint from the last feedback, when the student is trying again. */
  hint: { text: string; language: string } | null
  /** The parent keeps the answer, so it survives opening the book or a failed check. */
  answer: string
  onAnswerChange: (answer: string) => void
  /** Whether the student writes instead of speaking. The parent keeps it with the answer. */
  isWriting: boolean
  onWritingChange: (isWriting: boolean) => void
  /** True once the book was opened for this question, even before a reload. */
  sourceViewed: boolean
  /** True while the answer is written down or checked, or the question is replaced. It can't be changed until that ends. */
  checking?: boolean
  onCheck: () => void
  onShowInBook: () => void
  /** For a student who doesn't know the answer. */
  onShowAnswer: () => void
  /** Left out where the question can't be replaced by another one. */
  onReplace?: (() => void) | undefined
  /** What the app is waiting for, or what went wrong. */
  status?: ReactNode
  /** Given when the student chose not to have answers checked. Asks again. */
  onAllow?: (() => void) | undefined
  /** For hearing the question. Left out where there is no voice. */
  listening?: QuestionSound | undefined
  /** Left out where the student can only write. */
  voice?: Omit<Voice, 'status'> | undefined
}

/** The student answers from memory while the page is hidden. This screen is
 *  never given the page text, so it cannot leak it. */
export function Recall({
  title,
  titleLanguage,
  page,
  question,
  questionLanguage,
  hint,
  answer,
  onAnswerChange,
  isWriting,
  onWritingChange,
  sourceViewed,
  checking = false,
  onCheck,
  onShowInBook,
  onShowAnswer,
  onReplace,
  status,
  onAllow,
  listening,
  voice,
}: RecallProps) {
  const [isRecording, setIsRecording] = useState(false)
  const [needsHelp, setNeedsHelp] = useState(false)
  const speaks = voice !== undefined && !isWriting
  /** The question is on the screen twice then, and the microphone still has to fit below it. */
  const isTranslated = Boolean(listening?.heard) && listening?.language !== questionLanguage
  /** An earlier answer and its hint need room, so the microphone moves into the bar at the bottom.
   *  Nothing moves while the student waits for the words of a first answer. */
  const isLater = hint !== null || answer.trim() !== ''
  const [isShort, setIsShort] = useState(isLater)

  const help = [
    {
      icon: 'read' as const,
      label: 'Look at the page',
      note: sourceViewed
        ? 'You looked at it for this question, so Smriti asks you again in 10 minutes.'
        : 'Then Smriti asks you again in 10 minutes, not tomorrow.',
      onPress: onShowInBook,
    },
    ...(onReplace
      ? [
          {
            icon: 'again' as const,
            label: 'Ask me something else',
            note: 'You get a new question about this page, and your answer is cleared. This uses one of today’s requests.',
            onPress: onReplace,
          },
        ]
      : []),
  ]

  /** While the student speaks or waits, there is only one thing to do. */
  const others = !isRecording && (
    <div className="flex justify-between gap-3">
      {voice ? (
        <button
          type="button"
          aria-disabled={checking}
          onClick={() => {
            if (checking) return
            setIsShort(isLater)
            onWritingChange(speaks)
          }}
          className={quietButton}
        >
          <Icon name={speaks ? 'write' : 'mic'} />
          {speaks ? 'Write' : 'Speak'}
        </button>
      ) : (
        <span />
      )}
      <button type="button" aria-disabled={checking} onClick={onShowAnswer} className={quietButton}>
        I don’t know
      </button>
      <button type="button" onClick={() => setNeedsHelp(true)} className={quietButton}>
        <Icon name="help" />
        Help
      </button>
    </div>
  )

  return (
    <div className="flex flex-1 flex-col gap-5">
      <Top line={<p className="text-soft text-[0.95rem] leading-tight">Page {page}</p>}>
        <TopTitle title={title} language={titleLanguage} />
      </Top>
      <Cloth height={speaks && !isShort && !isTranslated ? 96 : 48} label="The page is hidden while you answer" motion="fold" />
      <h2 lang={questionLanguage} tabIndex={-1} className={heading}>
        {question}
      </h2>
      {listening && <ListenQuestion {...listening} written={questionLanguage} isQuiet={isRecording} />}
      {hint && <Hint {...hint} />}
      {onAllow && (
        <div className="flex flex-col items-start rounded-2xl bg-white px-4 pt-3 pb-1">
          <p>You chose not to have your answers checked. You can still read.</p>
          <button type="button" onClick={onAllow} className={`${quietButton} -mx-2 underline`}>
            Change this
          </button>
        </div>
      )}

      {speaks && !isShort && (
        <>
          <VoiceAnswer {...voice} status={status} onBusyChange={setIsRecording} />
          <Bar>{others}</Bar>
        </>
      )}
      {speaks && isShort && (
        <>
          {answer.trim() && (
            <div className="rounded-2xl bg-white px-4 py-3">
              <p className="text-soft">Your answer so far. You can add to it.</p>
              <p className="mt-1 max-h-20 overflow-y-auto wrap-anywhere whitespace-pre-line">{answer}</p>
            </div>
          )}
          <Bar>
            <VoiceAnswer {...voice} status={status} onBusyChange={setIsRecording} isSmall />
            {others}
          </Bar>
        </>
      )}
      {!speaks && (
        <WrittenAnswer
          answer={answer}
          onAnswerChange={onAnswerChange}
          isRetry={hint !== null}
          checking={checking}
          onCheck={onCheck}
          status={status}
        >
          {others}
        </WrittenAnswer>
      )}

      {needsHelp && (
        <Sheet title="Need help?" items={help} closeLabel="Go back to my answer" onClose={() => setNeedsHelp(false)} />
      )}
    </div>
  )
}

type WrittenAnswerProps = Pick<RecallProps, 'answer' | 'onAnswerChange' | 'onCheck' | 'status'> & {
  isRetry: boolean
  checking: boolean
  children: ReactNode
}

function WrittenAnswer({ answer, onAnswerChange, isRetry, checking, onCheck, status, children }: WrittenAnswerProps) {
  const id = useId()
  const answerBox = useRef<HTMLTextAreaElement>(null)
  const [showProblem, setShowProblem] = useState(false)

  const length = countCharacters(answer)
  const over = length - ANSWER_LIMIT
  const nearLimit = length >= COUNTER_STARTS_AT

  let problem = ''
  if (answer.trim() === '') problem = 'Write what you remember first. A few words are enough.'
  else if (over > 0) problem = `Shorten your answer by ${characters(over)}.`

  return (
    <form
      noValidate
      className="flex flex-1 flex-col gap-5"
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
          {isRetry ? 'Add to your answer or change it.' : 'Use your own words. A few are enough.'}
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
          className={`${field} mt-2 field-sizing-content max-h-80 min-h-32 py-3`}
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
      <Bar>
        {status}
        {/* Not `disabled`, which would drop the keyboard focus while the student waits. */}
        <button type="submit" aria-disabled={checking} className={mainButton}>
          Check my answer
        </button>
        {children}
      </Bar>
    </form>
  )
}
