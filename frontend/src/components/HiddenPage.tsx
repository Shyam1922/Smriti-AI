import type { ReactNode } from 'react'
import type { Book } from '../api/types'
import { Cloth } from './Cloth'
import { HiddenPageNote } from './HiddenPageNote'

type HiddenPageProps = {
  book: Book
  page: number
  onContinue: () => void
  /** Opens the page, which counts as help. */
  onShow: () => void
  status?: ReactNode
}

const button = 'min-h-12 cursor-pointer rounded-full px-6'

/** Where Back leads from a question that was started on its own page. */
export function HiddenPage({ book, page, onContinue, onShow, status }: HiddenPageProps) {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 lang={book.language} tabIndex={-1} className="font-book text-2xl leading-snug wrap-anywhere outline-none">
          {book.title}
        </h2>
        <p className="text-soft mt-1">
          Page {page} of {book.total_pages}
        </p>
      </div>
      <Cloth height={128} label={`Page ${page} is hidden`} />
      <div className="flex flex-col gap-3">
        <button type="button" onClick={onContinue} className={`${button} bg-bottle text-white`}>
          Continue the question
        </button>
        <HiddenPageNote id="hidden-page" page={page} />
        <button
          type="button"
          onClick={onShow}
          aria-describedby="hidden-page"
          className={`${button} border-bottle border-2`}
        >
          Show page {page}
        </button>
        {status}
      </div>
    </div>
  )
}
