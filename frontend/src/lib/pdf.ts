import { findProblem, readPageLines, readPages, type Line } from './pdfText'

const MOST_BYTES = 100 * 1024 * 1024

const messages = {
  too_large: 'That file is over 100 MB. Choose a smaller PDF, or paste the text.',
  not_pdf: 'We couldn’t open that file. Choose a PDF, or paste the text.',
  locked: 'That PDF is locked with a password. Choose one without a password, or paste the text.',
  no_text:
    'That PDF holds pictures of its pages, not text, so Smriti can’t read it yet. Choose another PDF, or paste the text.',
  unreadable: 'We couldn’t read the letters in that PDF. Choose another PDF, or paste the text.',
  no_reader: 'We couldn’t load the PDF reader. Check your internet, then try again.',
}

export class PdfError extends Error {
  readonly code: keyof typeof messages
  /** How many pages the PDF has, once that is known. */
  readonly pages: number

  constructor(code: keyof typeof messages, pages = 0) {
    super(messages[code])
    this.name = 'PdfError'
    this.code = code
    this.pages = pages
  }
}

/** Loaded only when a student chooses a PDF. The older build also works on older phones. */
export async function loadReader() {
  try {
    const [reader, worker] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.mjs?worker&url'),
    ])
    reader.GlobalWorkerOptions.workerSrc = worker.default
    return reader
  } catch {
    throw new PdfError('no_reader')
  }
}

const isLocked = (cause: unknown) => cause instanceof Error && cause.name === 'PasswordException'

/** Reads the text of each page here in the browser. The file is never sent anywhere. */
export async function readPdf(file: File, onProgress: (page: number, total: number) => void, signal: AbortSignal) {
  if (file.size > MOST_BYTES) throw new PdfError('too_large')
  const reader = await loadReader()
  const data = new Uint8Array(await file.arrayBuffer())
  signal.throwIfAborted()

  const opening = reader.getDocument({ data, verbosity: 0 })
  const stop = () => void opening.destroy()
  signal.addEventListener('abort', stop)
  try {
    const pdf = await opening.promise
    const found: Line[][] = []
    for (let number = 1; number <= pdf.numPages; number += 1) {
      onProgress(number, pdf.numPages)
      // One page at a time, so that a phone never holds the whole file open.
      // oxlint-disable-next-line no-await-in-loop
      const page = await pdf.getPage(number)
      // oxlint-disable-next-line no-await-in-loop
      const { items } = await page.getTextContent({ includeMarkedContent: true })
      signal.throwIfAborted()
      found.push(readPageLines(items))
      page.cleanup()
    }

    const pages = readPages(found)
    const problem = findProblem(pages)
    if (problem) throw new PdfError(problem, pages.length)
    return pages
  } catch (cause) {
    signal.throwIfAborted()
    if (cause instanceof PdfError) throw cause
    throw new PdfError(isLocked(cause) ? 'locked' : 'not_pdf')
  } finally {
    signal.removeEventListener('abort', stop)
    void opening.destroy()
  }
}
