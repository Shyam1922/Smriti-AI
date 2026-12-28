import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { chooseScans, SCAN_LIMIT, scanKey, type BookDraft, type Scan } from '../lib/bookDraft'
import { ChosenFile, PageRange, Problem } from './BookDetails'

type ScanPagesProps = {
  /** Its PDF can only be read as pictures. The parent keeps it, so it survives a look at another screen. */
  draft: BookDraft & { scan: Scan }
  onChange: (draft: BookDraft) => void
  /** The languages Smriti offers, such as en and hi. */
  languages: string[]
  /** Sends pictures of these pages to be read. Nothing is sent before this. */
  onRead: (pages: number[]) => void
  /** Goes on with the pages that were read. */
  onContinue: (pages: number[]) => void
  onRemove: () => void
  /** Set while pages are being read. */
  reading: { done: number; total: number; onStop: () => void } | null
  status?: ReactNode
}

const button = 'min-h-12 cursor-pointer rounded-full px-6'
const names = new Intl.DisplayNames('en-IN', { type: 'language' })
const list = new Intl.ListFormat('en-IN')

const pagesOf = (count: number, before = '') => (count === 1 ? `${before} page` : `${before} ${count} pages`).trim()

/** Asks before pictures of pages go to Sarvam, and says what that means. */
export function ScanPages({ draft, onChange, languages, onRead, onContinue, onRemove, reading, status }: ScanPagesProps) {
  const id = useId()
  const { scan } = draft
  const box = useRef<HTMLInputElement>(null)
  const languageBox = useRef<HTMLSelectElement>(null)
  const readButton = useRef<HTMLButtonElement>(null)
  const wasReading = useRef(false)
  const [showProblems, setShowProblems] = useState(false)

  const isReading = reading !== null
  // The Stop button goes away, so the focus moves to what the student can press next.
  useEffect(() => {
    if (wasReading.current && !isReading && !document.activeElement?.closest('button')) readButton.current?.focus()
    wasReading.current = isReading
  }, [isReading])

  const chosen = chooseScans(draft)
  const tooMany = chosen !== null && chosen.length > SCAN_LIMIT
  let problem = ''
  if (!chosen) problem = `Choose pages from 1 to ${scan.total}.`
  else if (tooMany) problem = `Smriti can read ${SCAN_LIMIT} scanned pages for one book. Choose fewer.`

  const pages = !chosen || tooMany ? [] : chosen
  const read = pages.filter((page) => scan.read[scanKey(scan.language, page)])
  const missing = pages.filter((page) => !read.includes(page))
  const hasWords = read.some((page) => scan.read[scanKey(scan.language, page)]?.text.trim())
  // While pages are being read, the words on the screen stay as they were when it began.
  const left = reading ? reading.total : missing.length
  const isPartly = left > 0 && left < pages.length

  const press = () => {
    if (reading) return
    if (!problem && scan.language) return missing.length > 0 ? onRead(missing) : onContinue(read)
    // Draw the messages first, so a screen reader reads them with their box.
    flushSync(() => setShowProblems(true))
    if (problem) box.current?.focus()
    else languageBox.current?.focus()
  }

  let label = pagesOf(left, left === 1 ? 'Read this' : 'Read these')
  if (pages.length === 0) label = 'Read the pages'
  else if (isPartly) label = pagesOf(left, 'Read the other')
  else if (left === 0) label = 'Go on'

  return (
    <form
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault()
        press()
      }}
    >
      <h2 tabIndex={-1} className="text-2xl leading-snug font-medium outline-none">
        These pages are pictures
      </h2>
      <p>Smriti can’t read the words in this PDF by itself. Sarvam AI can read pictures of its pages for you.</p>
      {/* While pages are being read, the choice stays as it was. */}
      <fieldset disabled={isReading} className="contents">
        <ChosenFile name={scan.name} pages={scan.total} onRemove={onRemove} />
        <PageRange ref={box} draft={draft} onChange={onChange} problem={(showProblems || tooMany) && problem}>
          <p className="text-soft mt-2">Up to {SCAN_LIMIT} pages for one book.</p>
        </PageRange>
        <div>
          <label htmlFor={`${id}-language`} className="font-medium">
            Language of the book
          </label>
          <select
            ref={languageBox}
            id={`${id}-language`}
            value={scan.language}
            onChange={(event) => onChange({ ...draft, scan: { ...scan, language: event.target.value } })}
            aria-invalid={showProblems && !scan.language}
            aria-describedby={`${id}-problem`}
            className="border-bottle mt-2 block min-h-12 w-full rounded-lg border-2 px-4"
          >
            <option value="" disabled>
              Choose a language
            </option>
            {languages.map((language) => (
              <option key={language} value={language}>
                {names.of(language)}
              </option>
            ))}
          </select>
          <Problem id={`${id}-problem`}>{showProblems && !scan.language && 'Choose the language of the book.'}</Problem>
        </div>
      </fieldset>

      <div className="flex flex-col gap-3">
        {isPartly && !isReading && (
          <p className="font-medium">
            Smriti has read {read.length} of {pages.length} pages. Still missing: {missing.length === 1 ? 'page' : 'pages'}{' '}
            {list.format(missing.map(String))}.
          </p>
        )}
        {read.length > 0 && left === 0 && !hasWords && (
          <p className="font-medium">Sarvam AI found no words on {read.length === 1 ? 'this page' : 'these pages'}. Choose others.</p>
        )}
        {left > 0 && (
          <p>
            Smriti sends {left === 1 ? 'a picture of 1 page' : `pictures of ${left} pages`} to Sarvam AI. This uses {left} of
            today’s requests. Sarvam AI may keep the pictures for up to 45 days. Smriti doesn’t keep them.
          </p>
        )}
        {(left > 0 || hasWords || pages.length === 0) && (
          <button ref={readButton} type="submit" aria-disabled={isReading} className={`${button} bg-bottle text-white`}>
            {label}
          </button>
        )}
        {reading ? (
          // With its own key it can't turn into the next button under the student's finger.
          <button key="stop" type="button" data-works onClick={reading.onStop} className={`${button} border-bottle border-2`}>
            Stop
          </button>
        ) : (
          isPartly &&
          hasWords && (
            <button type="button" onClick={() => onContinue(read)} className={`${button} border-bottle border-2`}>
              Go on with {read.length === 1 ? 'the page' : `the ${read.length} pages`} already read
            </button>
          )
        )}
        {/* Not announced. The numbers would talk over the student. */}
        {reading && (
          <p aria-hidden="true">
            {reading.done} of {reading.total} done
          </p>
        )}
        {status}
      </div>
    </form>
  )
}
