import { useEffect, useId, useRef, type ReactNode } from 'react'
import { HiddenPageNote } from './HiddenPageNote'

/** One page of a book, as the server sends it. */
export type BookPage = {
  page: number
  total_pages: number
  /** Language of the page text, for example en or hi. */
  language: string
  text: string
  /** True when there is a question about this page. */
  recall_available: boolean
}

type ReaderProps = {
  title: string
  titleLanguage: string
  page: BookPage
  savedPage: number | null
  onTurnPage: (page: number) => void
  onSavePlace: () => void
  onAnswer: () => void
  /** The page of an open question, when opening it would count as help. */
  hiddenPage?: number | null
  /** Goes back to that open question. */
  onContinue?: () => void
  /** What the app is waiting for, or what went wrong. */
  status?: ReactNode
}

const button = 'min-h-12 cursor-pointer rounded-full px-4'
const mainButton = `${button} bg-bottle text-white`
const otherButton = `${button} border-bottle border-2`

export function Reader({
  title,
  titleLanguage,
  page,
  savedPage,
  onTurnPage,
  onSavePlace,
  onAnswer,
  hiddenPage = null,
  onContinue,
  status,
}: ReaderProps) {
  const { page: number, total_pages, language, text, recall_available } = page
  const noteId = useId()
  const pageLine = useRef<HTMLParagraphElement>(null)
  const shownPage = useRef(number)

  // After a page turn, start from the top of the new page. Without this, the
  // reader stays at the bottom and a screen reader does not notice the change.
  useEffect(() => {
    if (shownPage.current === number) return
    shownPage.current = number
    pageLine.current?.focus()
  }, [number])

  const nextToHidden = hiddenPage === number - 1 || hiddenPage === number + 1
  const turnButton = (target: number, label: string, className: string) => (
    <button
      type="button"
      onClick={() => onTurnPage(target)}
      aria-describedby={target === hiddenPage ? noteId : undefined}
      className={`${className} flex-1`}
    >
      {target === hiddenPage ? `Show page ${target}` : label}
    </button>
  )

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 lang={titleLanguage} tabIndex={-1} className="font-book text-2xl leading-snug outline-none">
          {title}
        </h2>
        <p ref={pageLine} tabIndex={-1} className="text-soft mt-1 scroll-mt-6 outline-none">
          Page {number} of {total_pages}
        </p>
      </div>

      <p lang={language} className="font-book text-xl leading-loose wrap-anywhere whitespace-pre-line">
        {text}
      </p>

      <div className="flex flex-col gap-3">
        {recall_available && (
          <button type="button" onClick={onAnswer} className={mainButton}>
            Hide the page and answer
          </button>
        )}
        {nextToHidden && (
          <>
            <button type="button" onClick={onContinue} className={recall_available ? otherButton : mainButton}>
              Continue the question
            </button>
            <HiddenPageNote id={noteId} page={hiddenPage} />
          </>
        )}
        {total_pages > 1 && (
          <nav aria-label="Pages" className="flex gap-3">
            {number > 1 && turnButton(number - 1, 'Previous page', otherButton)}
            {number < total_pages &&
              turnButton(number + 1, 'Next page', recall_available || nextToHidden ? otherButton : mainButton)}
          </nav>
        )}
        <button type="button" onClick={onSavePlace} className={otherButton}>
          Save my place
        </button>
        <output className="text-soft min-h-6">
          {savedPage !== null && `Your place is saved on page ${savedPage}.`}
        </output>
        {status}
      </div>
    </div>
  )
}
