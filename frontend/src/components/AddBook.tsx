import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react'
import { PdfError, readPdf } from '../lib/pdf'
import { WarningIcon } from './Status'
import { heading, Icon, mainButton, otherButton, Top, type IconName } from './ui'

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
      <Top>
        <p className="text-lg">Add a book</p>
      </Top>
      <h2 tabIndex={-1} className={heading}>
        Where is your book?
      </h2>
      {chosen && !reader.progress && (
        <button type="button" onClick={chosen.onContinue} className={mainButton}>
          Go on with {chosen.name}
        </button>
      )}
      {reader.progress ? (
        <button type="button" onClick={reader.stop} className={otherButton}>
          Stop
        </button>
      ) : (
        <Pick
          ref={chooseButton}
          icon="file"
          label={chosen ? 'Another PDF file' : 'A PDF file'}
          note={onScan ? 'On this phone or computer. Scanned pages work too.' : 'On this phone or computer.'}
          onPress={reader.choose}
        />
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
        <p role="alert" className="flex gap-2 rounded-xl bg-white p-3 font-medium">
          <WarningIcon />
          {reader.problem}
        </p>
      )}
      <Pick icon="paste" label="Text I copied" note="Paste it from a website, a message or your notes." onPress={onPaste} />
      <p className="text-soft">
        Only you can see your books.{' '}
        {onScan
          ? 'Smriti reads your PDF here in your browser. If its pages are pictures, it asks you before it sends any of them.'
          : 'Smriti reads your PDF here in your browser. The file itself isn’t sent anywhere.'}
      </p>
      {status}
    </div>
  )
}

type PickProps = { ref?: Ref<HTMLButtonElement>; icon: IconName; label: string; note: string; onPress: () => void }

/** One of the ways to add a book. */
function Pick({ ref, icon, label, note, onPress }: PickProps) {
  const id = useId()
  return (
    <button
      ref={ref}
      type="button"
      onClick={onPress}
      aria-labelledby={`${id}-label`}
      aria-describedby={`${id}-note`}
      className="hover:bg-mist flex cursor-pointer items-center gap-4 rounded-3xl bg-white p-5 text-left"
    >
      <span className="bg-petal grid size-15 shrink-0 place-items-center rounded-2xl">
        <Icon name={icon} />
      </span>
      <span>
        <span id={`${id}-label`} className="block text-lg font-semibold">
          {label}
        </span>
        <span id={`${id}-note`} className="text-soft block leading-snug">
          {note}
        </span>
      </span>
    </button>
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
