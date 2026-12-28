import { useEffect, useRef, useState, type ReactNode } from 'react'
import { PdfError, readPdf } from '../lib/pdf'
import { WarningIcon } from './Status'

type AddBookProps = {
  /** Gets the words of each page, once the whole PDF has been read. */
  onRead: (name: string, pages: string[]) => void
  /** Offers to read pictures of the pages instead, where Smriti can do that. */
  onScan?: ((name: string, file: File, pages: number) => void) | undefined
  /** The PDF that was read before, so going back doesn't lose it. */
  chosen: { name: string; onContinue: () => void } | null
  onPaste: () => void
  status?: ReactNode
}

const button = 'min-h-12 cursor-pointer rounded-full px-6 wrap-anywhere'
const otherButton = `${button} border-bottle border-2`

/** The student chooses a PDF, which is read here in the browser, or pastes text on the next screen. */
export function AddBook({ onRead, onScan, chosen, onPaste, status }: AddBookProps) {
  const reader = usePdfReader(onRead, onScan)
  const chooseButton = useRef<HTMLButtonElement>(null)
  const wasReading = useRef(false)
  const isReading = reader.progress !== null

  // The Stop button goes away after a press, so the focus moves to what takes its place.
  useEffect(() => {
    if (wasReading.current && !isReading) chooseButton.current?.focus()
    wasReading.current = isReading
  }, [isReading])

  return (
    <div className="flex flex-col gap-4">
      <h2 tabIndex={-1} className="text-2xl leading-snug font-medium outline-none">
        Add a book
      </h2>
      {chosen && !reader.progress && (
        <button type="button" onClick={chosen.onContinue} className={`${button} bg-bottle text-white`}>
          Go on with {chosen.name}
        </button>
      )}
      {reader.progress ? (
        <button type="button" onClick={reader.stop} className={otherButton}>
          Stop
        </button>
      ) : (
        <button
          ref={chooseButton}
          type="button"
          onClick={reader.choose}
          aria-describedby="file-help"
          className={otherButton}
        >
          {chosen ? 'Choose another PDF' : 'Choose a PDF'}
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
      {reader.problem && (
        <p role="alert" className="flex gap-2 font-medium">
          <WarningIcon />
          {reader.problem}
        </p>
      )}
      <p id="file-help" className="text-soft">
        {onScan
          ? 'Smriti reads the words here in your browser. If the pages are pictures, it asks you before it sends any of them.'
          : 'Smriti reads the words here in your browser. The file itself isn’t sent anywhere.'}
      </p>
      <button type="button" onClick={onPaste} className="min-h-12 cursor-pointer self-start underline">
        Paste the text instead
      </button>
      {status}
    </div>
  )
}

/** Reads one chosen file at a time, and stops when the student leaves this screen. */
function usePdfReader(onRead: AddBookProps['onRead'], onScan: AddBookProps['onScan']) {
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
    const name = file.name.replace(/\.pdf$/i, '').replaceAll('_', ' ').trim() || 'My book'
    try {
      const pages = await readPdf(file, (page, total) => setProgress({ page, total }), current.signal)
      onRead(name, pages)
    } catch (cause) {
      if (current.signal.aborted) return
      if (!(cause instanceof PdfError)) throw cause
      // A picture of a page also shows words that its file holds only in a strange way.
      if (onScan && (cause.code === 'no_text' || cause.code === 'unreadable')) onScan(name, file, cause.pages)
      else setProblem(cause.message)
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
