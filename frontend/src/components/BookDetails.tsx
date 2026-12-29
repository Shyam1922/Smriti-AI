import { useId, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { choosePages, findLastPage, TEXT_LIMIT, TITLE_LIMIT, type BookDraft } from '../lib/bookDraft'
import { characters, countCharacters } from '../lib/characters'
import { cleanText, cleanTitle } from '../lib/cleanText'
import { joinPages } from '../lib/pdfText'
import type { Practice } from '../lib/practice'
import { WarningIcon } from './Status'
import { Bar, field, heading, Icon, mainButton, otherButton, quietButton, Top } from './ui'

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

/** The PDF the student chose. */
export function ChosenFile({ name, pages, onRemove }: { name: string; pages: number; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-3.5 rounded-2xl bg-white p-4">
      <Icon name="file" />
      <p className="min-w-0 flex-1 wrap-anywhere">
        <span className="font-medium">{name}</span>
        <span className="text-soft block">{pages === 1 ? '1 page' : `${pages} pages`}</span>
      </p>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${name}`}
        className={`${quietButton} shrink-0`}
      >
        Remove
      </button>
    </div>
  )
}

type PageRangeProps = {
  /** The first box, for putting the focus there. */
  ref: Ref<HTMLInputElement>
  draft: BookDraft
  onChange: (draft: BookDraft) => void
  /** What is wrong with the pages, once it should be shown. */
  problem: string | false
  children?: ReactNode
}

/** Two boxes for the first and the last page. */
export function PageRange({ ref, draft, onChange, problem, children }: PageRangeProps) {
  const id = useId()
  return (
    <fieldset>
      <legend className="font-medium">Pages</legend>
      <div className="mt-2 flex items-center gap-3">
        {(['from', 'to'] as const).map((name) => (
          <label key={name} className="flex items-center gap-3">
            {name === 'from' ? 'From' : 'to'}
            <input
              ref={name === 'from' ? ref : undefined}
              inputMode="numeric"
              autoComplete="off"
              value={draft[name]}
              onChange={(event) => onChange({ ...draft, [name]: event.target.value })}
              aria-invalid={Boolean(problem)}
              aria-describedby={id}
              className={`${field} min-h-14 max-w-24`}
            />
          </label>
        ))}
      </div>
      <Problem id={id}>{problem}</Problem>
      {children}
    </fieldset>
  )
}

/** A PDF was read, and the student chooses its pages. */
export function ChoosePages({ draft, onRemove, ...props }: BookDetailsProps & { onRemove: () => void }) {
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
            <h2 tabIndex={-1} className={heading}>
              Which pages do you want to learn?
            </h2>
            <ChosenFile name={draft.pdf?.name ?? ''} pages={pages.length} onRemove={onRemove} />

            <PageRange ref={box} draft={draft} onChange={props.onChange} problem={isShown && problem}>
              {empty > 0 && text.trim() && (
                <p className="text-soft mt-2">
                  {empty === 1
                    ? '1 of these pages has no text, so Smriti leaves it out.'
                    : `${empty} of these pages have no text, so Smriti leaves them out.`}
                </p>
              )}
            </PageRange>

            {text.trim() && (
              <div>
                <p className="font-medium">How it starts</p>
                <p className="font-book mt-2 rounded-2xl bg-white p-4 leading-loose wrap-anywhere whitespace-pre-line">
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

/** The student pastes text from any book, or checks the text that was read from pictures of its pages. */
export function PasteText({ draft, scanned, ...props }: BookDetailsProps & { scanned?: { leftOut: number } }) {
  const id = useId()
  const box = useRef<HTMLTextAreaElement>(null)
  const { text } = draft
  const length = useMemo(() => countCharacters(text), [text])
  const over = length - TEXT_LIMIT

  let problem = ''
  if (!text.trim()) problem = scanned ? 'Write some text first.' : 'Paste some text first.'
  else if (over > 0) problem = `Shorten the text by ${characters(over)}.`

  return (
    <Details {...props} draft={draft} text={text} problem={problem} onProblem={() => box.current?.focus()}>
      {(showProblem, nameBox) => (
        <>
          <h2 tabIndex={-1} className={heading}>
            {scanned ? 'Check the text' : 'Paste your text'}
          </h2>
          {scanned && (
            <p>
              Sarvam AI read this from pictures, so some words can be wrong. Compare it with your book and fix them here.
              {scanned.leftOut > 0 && ' Tables, pictures, footnotes and page numbers are left out.'}
            </p>
          )}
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
              className={`${field} mt-2 field-sizing-content max-h-96 min-h-48 py-3`}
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
      className="flex flex-1 flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        finish('ask')
      }}
    >
      <Top>
        <p className="text-lg">Add a book</p>
      </Top>
      {children(
        showProblems,
        <div>
          <label htmlFor={`${id}-name`} className="font-medium">
            Name of the book
          </label>
          <input
            ref={nameBox}
            id={`${id}-name`}
            value={draft.title}
            onChange={(event) => onChange({ ...draft, title: cleanTitle(event.target.value) })}
            autoComplete="off"
            aria-invalid={showProblems && nameProblem !== ''}
            aria-describedby={`${id}-problem`}
            className={`${field} mt-2 min-h-14`}
          />
          <Problem id={`${id}-problem`}>{showProblems && nameProblem}</Problem>
        </div>,
      )}
      <p className="text-soft">
        {practice
          ? `Only you can see it. ${practice.deletion}`
          : 'Only you can see it. Smriti asks you before anything goes to Sarvam AI, and deletes the book 14 days after you last use Smriti.'}
      </p>
      <Bar>
        {status}
        <div className="flex flex-col gap-3 sm:flex-row-reverse sm:*:flex-1">
          <button type="submit" className={mainButton}>
            Ask me questions
          </button>
          <button type="button" onClick={() => finish('read')} className={`${otherButton} sm:mb-1.5`}>
            Read it first
          </button>
        </div>
      </Bar>
    </form>
  )
}

/** What is wrong with a box. Nothing is drawn while all is well. */
export function Problem({ id, children }: { id: string; children: ReactNode }) {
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
