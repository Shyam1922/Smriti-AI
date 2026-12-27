import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { choosePages, findLastPage, TEXT_LIMIT, TITLE_LIMIT, type BookDraft } from '../lib/bookDraft'
import { characters, countCharacters } from '../lib/characters'
import { cleanText, cleanTitle } from '../lib/cleanText'
import { joinPages } from '../lib/pdfText'
import type { Practice } from '../lib/practice'
import { WarningIcon } from './Status'

const COUNTER_STARTS_AT = 540_000
const PREVIEW = 300

/** What the student wants to do with the new book first. */
export type FirstStep = 'ask' | 'read'

type BookDetailsProps = {
  /** The parent keeps it, so it survives a look at another screen or a failed try. */
  draft: BookDraft
  onChange: (draft: BookDraft) => void
  onAdd: (book: { title: string; text: string }, first: FirstStep) => void
  /** Set on the practice server only. */
  practice?: Practice | undefined
  status?: ReactNode
}

const title = 'text-2xl leading-snug font-medium outline-none'
const field = 'border-bottle mt-2 block w-full rounded-lg border-2 px-4 wrap-anywhere'
const button = 'min-h-12 cursor-pointer rounded-full px-6'

/** A PDF was read, and the student chooses its pages. */
export function ChoosePages({ draft, onRemove, ...props }: BookDetailsProps & { onRemove: () => void }) {
  const id = useId()
  const box = useRef<HTMLInputElement>(null)
  const pages = useMemo(() => draft.pdf?.pages ?? [], [draft.pdf])
  const chosen = useMemo(() => choosePages(draft), [draft])
  const text = useMemo(() => joinPages(chosen ?? []), [chosen])
  const length = useMemo(() => countCharacters(text), [text])
  const empty = chosen?.filter((page) => !page.trim()).length ?? 0

  let problem = ''
  if (!chosen) problem = `Choose pages from 1 to ${pages.length}.`
  else if (!text.trim()) problem = 'There is no text on these pages. Choose others.'
  else if (length > TEXT_LIMIT) {
    const first = Number(draft.from)
    const last = findLastPage(pages, first)
    problem = last
      ? `That is too long for one book. Pages ${first} to ${last} fit. Add the rest as another book.`
      : 'This page is too long for one book. Choose another.'
  }

  return (
    <Details {...props} draft={draft} text={text} problem={problem} onProblem={() => box.current?.focus()}>
      {(showProblem, nameBox) => {
        // Too many pages are easier to fix while choosing them.
        const isShown = problem !== '' && (showProblem || length > TEXT_LIMIT)
        return (
          <>
            <h2 tabIndex={-1} className={title}>
              Add a book
            </h2>
            <div className="border-edge flex items-center justify-between gap-4 rounded-lg border p-4">
              <p className="wrap-anywhere">
                <span className="font-medium">{draft.pdf?.name}</span>
                <span className="text-soft block">{pages.length === 1 ? '1 page' : `${pages.length} pages`}</span>
              </p>
              <button
                type="button"
                onClick={onRemove}
                aria-label={`Remove ${draft.pdf?.name}`}
                className="min-h-12 shrink-0 cursor-pointer px-2 underline"
              >
                Remove
              </button>
            </div>

            <fieldset>
              <legend className="font-medium">Which pages?</legend>
              <div className="mt-2 flex items-center gap-3">
                {(['from', 'to'] as const).map((name) => (
                  <label key={name} className="flex items-center gap-3">
                    {name === 'from' ? 'From' : 'to'}
                    <input
                      ref={name === 'from' ? box : undefined}
                      inputMode="numeric"
                      autoComplete="off"
                      value={draft[name]}
                      onChange={(event) => props.onChange({ ...draft, [name]: event.target.value })}
                      aria-invalid={isShown}
                      aria-describedby={`${id}-problem`}
                      className="border-bottle min-h-12 w-24 rounded-lg border-2 px-4"
                    />
                  </label>
                ))}
              </div>
              <Problem id={`${id}-problem`}>{isShown && problem}</Problem>
              {empty > 0 && text.trim() && (
                <p className="text-soft mt-2">
                  {empty === 1
                    ? '1 of these pages has no text, so Smriti leaves it out.'
                    : `${empty} of these pages have no text, so Smriti leaves them out.`}
                </p>
              )}
            </fieldset>

            {text.trim() && (
              <div>
                <p className="font-medium">How it starts</p>
                <p className="border-edge font-book mt-2 rounded-lg border p-4 leading-loose wrap-anywhere whitespace-pre-line">
                  {Array.from(text.slice(0, PREVIEW * 2))
                    .slice(0, PREVIEW)
                    .join('')
                    .trim()}
                  {length > PREVIEW && '…'}
                </p>
                <p className="text-soft mt-2">If the letters look wrong, go back and paste the text instead.</p>
              </div>
            )}
            {nameBox}
          </>
        )
      }}
    </Details>
  )
}

/** The student pastes text from any book. */
export function PasteText({ draft, ...props }: BookDetailsProps) {
  const id = useId()
  const box = useRef<HTMLTextAreaElement>(null)
  const { text } = draft
  const length = useMemo(() => countCharacters(text), [text])
  const over = length - TEXT_LIMIT

  let problem = ''
  if (!text.trim()) problem = 'Paste some text first.'
  else if (over > 0) problem = `Shorten the text by ${characters(over)}.`

  return (
    <Details {...props} draft={draft} text={text} problem={problem} onProblem={() => box.current?.focus()}>
      {(showProblem, nameBox) => (
        <>
          <h2 tabIndex={-1} className={title}>
            Paste the text
          </h2>
          <div>
            <label htmlFor={`${id}-text`} className="font-medium">
              Text from your book
            </label>
            <textarea
              ref={box}
              id={`${id}-text`}
              rows={8}
              value={text}
              onChange={(event) => props.onChange({ ...draft, text: cleanText(event.target.value) })}
              // The text is copied, so its spelling isn't the student's to correct.
              spellCheck={false}
              autoCorrect="off"
              autoComplete="off"
              aria-invalid={showProblem && problem !== ''}
              aria-describedby={`${id}-count ${id}-problem`}
              className={`${field} field-sizing-content max-h-96 min-h-48 py-3`}
            />
            <p id={`${id}-count`} className="text-soft mt-1 empty:hidden">
              {length >= COUNTER_STARTS_AT && (over > 0 ? `${characters(over)} over the limit` : `${characters(-over)} left`)}
            </p>
            {/* Changes only when the limit is crossed, so it does not speak on every key press. */}
            <output className="sr-only">{over > 0 && 'The text is over the limit of 6 lakh characters.'}</output>
            <Problem id={`${id}-problem`}>{showProblem && problem}</Problem>
          </div>
          {nameBox}
        </>
      )}
    </Details>
  )
}

type DetailsProps = BookDetailsProps & {
  /** The text to add. */
  text: string
  /** What is wrong with the text, or an empty string. */
  problem: string
  /** Puts the student where the text can be fixed. */
  onProblem: () => void
  children: (showProblem: boolean, nameBox: ReactNode) => ReactNode
}

/** The name, the buttons and the checks that both ways of adding a book share. */
function Details({ draft, onChange, onAdd, practice, status, text, problem, onProblem, children }: DetailsProps) {
  const id = useId()
  const nameBox = useRef<HTMLInputElement>(null)
  const [showProblems, setShowProblems] = useState(false)
  const over = countCharacters(draft.title) - TITLE_LIMIT
  const nameProblem = over > 0 ? `Shorten the name by ${characters(over)}.` : ''

  const finish = (first: FirstStep) => {
    if (!problem && !nameProblem) return onAdd({ title: draft.title.trim() ? draft.title : 'My book', text }, first)
    // Draw the messages first, so a screen reader reads them with their box.
    flushSync(() => setShowProblems(true))
    if (problem) onProblem()
    else nameBox.current?.focus()
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault()
        finish('ask')
      }}
    >
      {children(
        showProblems,
        <div>
          <label htmlFor={`${id}-name`} className="font-medium">
            Name
          </label>
          <input
            ref={nameBox}
            id={`${id}-name`}
            value={draft.title}
            onChange={(event) => onChange({ ...draft, title: cleanTitle(event.target.value) })}
            autoComplete="off"
            aria-invalid={showProblems && nameProblem !== ''}
            aria-describedby={`${id}-problem`}
            className={`${field} min-h-12`}
          />
          <Problem id={`${id}-problem`}>{showProblems && nameProblem}</Problem>
        </div>,
      )}
      <div className="flex flex-col gap-3">
        <button type="submit" className={`${button} bg-bottle text-white`}>
          Ask me questions
        </button>
        <button type="button" onClick={() => finish('read')} className={`${button} border-bottle border-2`}>
          Read it first
        </button>
        {status}
        <p className="text-soft">
          {practice
            ? `Only you can see it. ${practice.deletion}`
            : 'Only you can see it. Smriti asks you before anything goes to Sarvam AI, and deletes the book 14 days after you last use Smriti.'}
        </p>
      </div>
    </form>
  )
}

function Problem({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="mt-2 flex gap-2 font-medium empty:hidden">
      {children && (
        <>
          <WarningIcon />
          {children}
        </>
      )}
    </p>
  )
}
