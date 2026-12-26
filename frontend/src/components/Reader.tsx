import { useEffect, useRef, type ReactNode } from 'react'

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
  status,
}: ReaderProps) {
  const { page: number, total_pages, language, text, recall_available } = page
  const pageLine = useRef<HTMLParagraphElement>(null)
  const shownPage = useRef(number)

  // After a page turn, start from the top of the new page. Without this, the
  // reader stays at the bottom and a screen reader does not notice the change.
  useEffect(() => {
    if (shownPage.current === number) return
    shownPage.current = number
    pageLine.current?.focus()
  }, [number])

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
        {total_pages > 1 && (
          <nav aria-label="Pages" className="flex gap-3">
            {number > 1 && (
              <button type="button" onClick={() => onTurnPage(number - 1)} className={`${otherButton} flex-1`}>
                Previous page
              </button>
            )}
            {number < total_pages && (
              <button
                type="button"
                onClick={() => onTurnPage(number + 1)}
                className={`${recall_available ? otherButton : mainButton} flex-1`}
              >
                Next page
              </button>
            )}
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
