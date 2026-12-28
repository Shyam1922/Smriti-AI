import { useRef, useState } from 'react'
import { newActivityId, readScan } from '../api/client'
import { ApiError, type ErrorCode } from '../api/errors'
import type { ScannedPage } from '../api/types'
import { scanKey, type Scan } from './bookDraft'
import { cleanText } from './cleanText'
import { openPictures } from './pagePictures'
import { PdfError } from './pdf'

/** Pages that are drawn and sent at the same time. More could be too much for a phone. */
const AT_ONCE = 2
/** After these the other pages can still be read. Any other problem would stop them too. */
const ONE_PAGE_ONLY: ErrorCode[] = ['scan_timeout', 'no_picture', 'image_too_large', 'invalid_input']

/** The picture of a page is made here in the browser, so its problems don't come from the server. */
function asApiError(cause: unknown) {
  if (cause instanceof ApiError) return cause
  return new ApiError(cause instanceof PdfError ? 'no_connection' : 'no_picture', false)
}

/** Turns scanned pages into text, a few at a time. */
export function useScans() {
  /** Null while nothing is being read. */
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const stopping = useRef<AbortController | null>(null)

  /** Gives every page of this PDF that was read by now. Each new one is also passed on at once, so
   *  it isn't lost when a later one fails. The first problem is thrown after the pages that can still be read. */
  const read = async (scan: Scan, numbers: number[], onPage: (name: string, page: ScannedPage) => void) => {
    const current = new AbortController()
    stopping.current = current
    setProgress({ done: 0, total: numbers.length })
    const found = { ...scan.read }
    const problems: ApiError[] = []
    let pictures: Awaited<ReturnType<typeof openPictures>> | null = null

    const worst = () => problems.find(({ code }) => !ONE_PAGE_ONLY.includes(code))
    /** After Stop, or a problem that would hit every page, nothing more is sent. */
    const isOver = () => current.signal.aborted || worst() !== undefined

    const add = async (number: number, draw: (number: number) => Promise<Blob>) => {
      try {
        // Made only now, so the picture of no other page leaves the browser.
        const picture = await draw(number)
        // Drawing takes a moment, and Stop can be pressed meanwhile.
        if (isOver()) return
        // The server keeps no text to send again, so every try has a new ID and counts as a request.
        const { text, left_out } = await readScan(picture, scan.language, newActivityId())
        const page = { text: cleanText(text), left_out }
        const name = scanKey(scan.language, number)
        found[name] = page
        onPage(name, page)
        setProgress((now) => now && { ...now, done: now.done + 1 })
      } catch (cause) {
        problems.push(asApiError(cause))
      }
    }

    try {
      pictures = await openPictures(scan.file)
      const { draw } = pictures
      for (let first = 0; first < numbers.length; first += AT_ONCE) {
        if (isOver()) break
        // oxlint-disable-next-line no-await-in-loop
        await Promise.all(numbers.slice(first, first + AT_ONCE).map((number) => add(number, draw)))
      }
    } catch (cause) {
      throw asApiError(cause)
    } finally {
      pictures?.close()
      setProgress(null)
    }
    const problem = worst() ?? problems[0]
    if (problem) throw problem
    return found
  }

  /** The pages that were already sent are still read, because they are paid for. */
  return { progress, read, stop: () => stopping.current?.abort() }
}
