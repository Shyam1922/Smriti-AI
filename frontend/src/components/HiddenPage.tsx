import type { ReactNode } from 'react'
import type { Book } from '../api/types'
import { Cloth } from './Cloth'
import { HiddenPageNote } from './HiddenPageNote'
import { mainButton, otherButton, Top } from './ui'

type HiddenPageProps = {
  book: Book
  page: number
  onContinue: () => void
  /** Opens the page, which counts as help. */
  onShow: () => void
  status?: ReactNode
}

/** Where Back leads from a question that was started on its own page. */
export function HiddenPage({ book, page, onContinue, onShow, status }: HiddenPageProps) {
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Top
        line={
          <p className="text-soft text-[0.95rem] leading-tight">
            Page {page} of {book.total_pages}
          </p>
        }
      >
        <h2 lang={book.language} tabIndex={-1} className="font-book truncate text-lg leading-snug outline-none">
          {book.title}
        </h2>
      </Top>
      <Cloth height={240} label={`Page ${page} is hidden`} />
      <div className="flex flex-col gap-3">
        <button type="button" onClick={onContinue} className={mainButton}>
          Continue the question
        </button>
        <HiddenPageNote id="hidden-page" page={page} />
        <button type="button" onClick={onShow} aria-describedby="hidden-page" className={otherButton}>
          Show page {page}
        </button>
        {status}
      </div>
    </div>
  )
}
