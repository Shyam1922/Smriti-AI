import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { characters, countCharacters } from '../lib/characters'
import { cleanText, cleanTitle } from '../lib/cleanText'
import { PdfError, readPdf } from '../lib/pdf'
import { joinPages } from '../lib/pdfText'
import type { Practice } from '../lib/practice'
import { WarningIcon } from './Status'

// The same limits as on the server.
const TITLE_LIMIT = 80
const TEXT_LIMIT = 600_000
const COUNTER_STARTS_AT = 540_000
const PREVIEW = 300

export type BookDraft = {
  title: string
  /** What was pasted. A PDF takes its place. */
  text: string
  pdf: { name: string; pages: string[] } | null
  /** The chosen pages of the PDF, as typed. */
  from: string
  to: string
}
export const EMPTY_DRAFT: BookDraft = { title: '', text: '', pdf: null, from: '', to: '' }

type AddBookProps = {
  /** The parent keeps it, so it survives a look at another screen or a failed try. */
  draft: BookDraft
  onChange: (draft: BookDraft) => void
  onAdd: (book: { title: string; text: string }) => void
  /** Set on the practice server only. */
  practice?: Practice | undefined
  status?: ReactNode
}

const field = 'border-bottle mt-2 block w-full rounded-lg border-2 px-4 wrap-anywhere'
const otherButton = 'border-bottle min-h-12 cursor-pointer rounded-full border-2 px-6'

/** The chosen pages, or null when they aren't pages of this PDF. */
function choosePages({ pdf, from, to }: BookDraft) {
  if (!pdf || !/^\d{1,6}$/.test(from.trim()) || !/^\d{1,6}$/.test(to.trim())) return null
  const [first, last] = [Number(from), Number(to)]
  return first >= 1 && first <= last && last <= pdf.pages.length ? pdf.pages.slice(first - 1, last) : null
}

/** The last page that still fits in one book, or 0 when even the first one doesn't. */
function findLastPage(pages: string[], first: number) {
  let length = 0
  for (let number = first; number <= pages.length; number += 1) {
    // Two pages are joined by an empty line.
    length += countCharacters(pages[number - 1] ?? '') + (number > first ? 2 : 0)
    if (length > TEXT_LIMIT) return number - 1 < first ? 0 : number - 1
  }
  return pages.length
}

/** The student adds a book of their own, from a PDF or by pasting. A PDF is read
 *  here in the browser, and nothing goes to Sarvam from this screen. */
export function AddBook({ draft, onChange, onAdd, practice, status }: AddBookProps) {
  const id = useId()
  const { title, pdf } = draft
  const titleBox = useRef<HTMLInputElement>(null)
  const textBox = useRef<HTMLTextAreaElement>(null)
  const pagesBox = useRef<HTMLInputElement>(null)
  const fileName = useRef<HTMLParagraphElement>(null)
  const chooseButton = useRef<HTMLButtonElement>(null)
  const [showProblems, setShowProblems] = useState(false)
  const reader = usePdfReader((name, pages) => {
    // The button that was pressed goes away, so the focus moves to what takes its place.
    flushSync(() => {
      setShowProblems(false)
      onChange({
        title: title.trim() ? title : cleanTitle(Array.from(name).slice(0, TITLE_LIMIT).join('')),
        text: draft.text,
        pdf: { name, pages },
        from: '1',
        to: String(pages.length),
      })
    })
    fileName.current?.focus()
  })
  const removePdf = () => {
    flushSync(() => {
      setShowProblems(false)
      onChange({ ...draft, pdf: null })
    })
    chooseButton.current?.focus()
  }

  const chosen = useMemo(() => choosePages(draft), [draft])
  const text = useMemo(() => (pdf ? joinPages(chosen ?? []) : draft.text), [pdf, chosen, draft.text])
  const length = useMemo(() => countCharacters(text), [text])
  const over = length - TEXT_LIMIT

  let titleProblem = ''
  const titleOver = countCharacters(title) - TITLE_LIMIT
  if (!title.trim()) titleProblem = 'Give the book a name.'
  else if (titleOver > 0) titleProblem = `Shorten the name by ${characters(titleOver)}.`

  let textProblem = ''
  if (pdf) {
    if (!chosen) textProblem = `Choose pages from 1 to ${pdf.pages.length}.`
    else if (!text.trim()) textProblem = 'There is no text on these pages. Choose others.'
    else if (over > 0) {
      const first = Number(draft.from)
      const last = findLastPage(pdf.pages, first)
      textProblem = last
        ? `That is too long for one book. Pages ${first} to ${last} fit. Add the rest as another book.`
        : 'This page is too long for one book. Choose another.'
    }
  } else if (!text.trim()) textProblem = 'Choose a PDF, or paste the text you want to learn.'
  else if (over > 0) textProblem = `Shorten the text by ${characters(over)}.`
  // Too many pages are easier to fix while choosing them.
  const showTextProblem = showProblems || (pdf !== null && over > 0)

  return (
    <form
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault()
        if (reader.progress) return
        if (!titleProblem && !textProblem) return onAdd({ title, text })
        // Draw the messages first, so a screen reader reads them with their box.
        flushSync(() => setShowProblems(true))
        ;(textProblem ? (pdf ? pagesBox : textBox) : titleBox).current?.focus()
      }}
    >
      <h2 tabIndex={-1} className="text-2xl leading-snug font-medium outline-none">
        Add a book
      </h2>

      {pdf ? (
        <>
          <div className="border-edge flex items-center justify-between gap-4 rounded-lg border p-4">
            <p ref={fileName} tabIndex={-1} className="wrap-anywhere outline-none">
              <span className="font-medium">{pdf.name}</span>
              <span className="text-soft block">{pdf.pages.length === 1 ? '1 page' : `${pdf.pages.length} pages`}</span>
            </p>
            <button
              type="button"
              onClick={removePdf}
              aria-label={`Remove ${pdf.name}`}
              className="min-h-12 shrink-0 cursor-pointer px-2 underline"
            >
              Remove
            </button>
          </div>

          <fieldset>
            <legend className="font-medium">Pages of the PDF</legend>
            <p id={`${id}-pages-help`} className="text-soft">
              Add all of them, or only the ones you are studying.
            </p>
            <div className="mt-2 flex items-center gap-3">
              {(['from', 'to'] as const).map((name) => (
                <label key={name} className="flex items-center gap-3">
                  {name === 'from' ? 'From' : 'to'}
                  <input
                    ref={name === 'from' ? pagesBox : undefined}
                    inputMode="numeric"
                    autoComplete="off"
                    value={draft[name]}
                    onChange={(event) => onChange({ ...draft, [name]: event.target.value })}
                    aria-invalid={showTextProblem && textProblem !== ''}
                    aria-describedby={`${id}-pages-help ${id}-text-problem`}
                    className="border-bottle min-h-12 w-24 rounded-lg border-2 px-4"
                  />
                </label>
              ))}
            </div>
            <Problem id={`${id}-text-problem`}>{showTextProblem && textProblem}</Problem>
          </fieldset>

          {text.trim() && (
            <div>
              <p className="font-medium">How it starts</p>
              <p className="text-soft">If the letters look wrong, paste the text instead.</p>
              <p className="border-edge font-book mt-2 rounded-lg border p-4 leading-loose wrap-anywhere whitespace-pre-line">
                {Array.from(text.slice(0, PREVIEW * 2))
                  .slice(0, PREVIEW)
                  .join('')
                  .trim()}
                {length > PREVIEW && '…'}
              </p>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            {reader.progress ? (
              <button type="button" onClick={reader.stop} className={otherButton}>
                Stop
              </button>
            ) : (
              <button
                ref={chooseButton}
                type="button"
                onClick={reader.choose}
                aria-describedby={`${id}-file-help`}
                className={otherButton}
              >
                Choose a PDF
              </button>
            )}
            <input
              ref={reader.input}
              type="file"
              accept="application/pdf,.pdf"
              hidden
              aria-label="PDF file"
              onChange={reader.onFile}
            />
            {reader.progress && (
              <p aria-hidden="true">
                {reader.progress.page > 0
                  ? `Reading page ${reader.progress.page} of ${reader.progress.total}…`
                  : 'Opening the PDF…'}
              </p>
            )}
            {/* Said once. The page numbers would talk over the student. */}
            <output className="sr-only">{reader.progress && 'Reading the PDF…'}</output>
            <p id={`${id}-file-help`} className="text-soft">
              Smriti reads the words here in your browser. The file itself isn’t sent anywhere.
            </p>
            {reader.problem && (
              <p role="alert" className="flex gap-2 font-medium">
                <WarningIcon />
                {reader.problem}
              </p>
            )}
          </div>

          <div>
            <label htmlFor={`${id}-text`} className="font-medium">
              Or paste the text
            </label>
            <textarea
              ref={textBox}
              id={`${id}-text`}
              rows={8}
              value={draft.text}
              onChange={(event) => onChange({ ...draft, text: cleanText(event.target.value) })}
              // The text is copied, so its spelling isn't the student's to correct.
              spellCheck={false}
              autoCorrect="off"
              autoComplete="off"
              aria-invalid={showProblems && textProblem !== ''}
              aria-describedby={`${id}-count ${id}-text-problem`}
              className={`${field} field-sizing-content max-h-96 min-h-48 py-3`}
            />
            <p id={`${id}-count`} className="text-soft mt-1 empty:hidden">
              {length >= COUNTER_STARTS_AT && (over > 0 ? `${characters(over)} over the limit` : `${characters(over)} left`)}
            </p>
            {/* Changes only when the limit is crossed, so it does not speak on every key press. */}
            <output className="sr-only">{over > 0 && 'The text is over the limit of 6 lakh characters.'}</output>
            <Problem id={`${id}-text-problem`}>{showProblems && textProblem}</Problem>
          </div>
        </>
      )}

      <div>
        <label htmlFor={`${id}-title`} className="font-medium">
          Name
        </label>
        <input
          ref={titleBox}
          id={`${id}-title`}
          value={title}
          onChange={(event) => onChange({ ...draft, title: cleanTitle(event.target.value) })}
          autoComplete="off"
          aria-invalid={showProblems && titleProblem !== ''}
          aria-describedby={`${id}-title-problem`}
          className={`${field} min-h-12`}
        />
        <Problem id={`${id}-title-problem`}>{showProblems && titleProblem}</Problem>
      </div>

      <p className="text-soft">
        {practice
          ? `Only you can see it. ${practice.deletion}`
          : 'Only you can see it, and adding it sends nothing to Sarvam AI. Smriti deletes it 14 days after you last use Smriti.'}
      </p>
      <button type="submit" className="bg-bottle min-h-12 cursor-pointer rounded-full px-6 text-white">
        Add book
      </button>
      {status}
    </form>
  )
}

/** Reads one chosen file at a time, and stops when the student leaves this screen. */
function usePdfReader(onRead: (name: string, pages: string[]) => void) {
  const input = useRef<HTMLInputElement>(null)
  const reading = useRef<AbortController | null>(null)
  const [progress, setProgress] = useState<{ page: number; total: number } | null>(null)
  const [problem, setProblem] = useState('')

  useEffect(() => () => reading.current?.abort(), [])

  const read = async (file: File) => {
    reading.current?.abort()
    const current = new AbortController()
    reading.current = current
    setProblem('')
    setProgress({ page: 0, total: 0 })
    try {
      const pages = await readPdf(file, (page, total) => setProgress({ page, total }), current.signal)
      onRead(file.name.replace(/\.pdf$/i, '').replaceAll('_', ' ').trim() || 'My book', pages)
    } catch (cause) {
      if (current.signal.aborted) return
      if (!(cause instanceof PdfError)) throw cause
      setProblem(cause.message)
    } finally {
      if (reading.current === current) {
        reading.current = null
        setProgress(null)
      }
    }
  }

  return {
    input,
    progress,
    problem,
    choose: () => input.current?.click(),
    stop: () => {
      reading.current?.abort()
      setProgress(null)
    },
    onFile: ({ target }: { target: HTMLInputElement }) => {
      const [file] = target.files ?? []
      // Choosing the same file again must also count.
      target.value = ''
      if (file) void read(file)
    },
  }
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
