import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react'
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
  /** The pages of open questions, when opening them would count as help. */
  hiddenPages?: number[]
  /** Goes back to the open question about that page. */
  onContinue?: (page: number) => void
  /** Shown where this page can't have a question. */
  noQuestionNote?: string | undefined
  /** What the app is waiting for, or what went wrong. */
  status?: ReactNode
}

/** With fewer pages, the other two buttons are enough. */
const JUMP_FROM = 4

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
  hiddenPages = [],
  onContinue,
  noQuestionNote,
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

  const hiddenNear = hiddenPages.filter((near) => near === number - 1 || near === number + 1)
  const turnButton = (target: number, label: string, className: string) => (
    <button
      type="button"
      onClick={() => onTurnPage(target)}
      aria-describedby={hiddenPages.includes(target) ? `${noteId}-${target}` : undefined}
      className={`${className} flex-1`}
    >
      {hiddenPages.includes(target) ? `Show page ${target}` : label}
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
        {!recall_available && noQuestionNote && <p className="text-soft">{noQuestionNote}</p>}
        {hiddenNear.map((near) => (
          <Fragment key={near}>
            <button
              type="button"
              onClick={() => onContinue?.(near)}
              className={recall_available ? otherButton : mainButton}
            >
              {hiddenNear.length === 1 ? 'Continue the question' : `Continue the question on page ${near}`}
            </button>
            <HiddenPageNote id={`${noteId}-${near}`} page={near} />
          </Fragment>
        ))}
        {total_pages > 1 && (
          <nav aria-label="Pages" className="flex gap-3">
            {number > 1 && turnButton(number - 1, 'Previous page', otherButton)}
            {number < total_pages &&
              turnButton(number + 1, 'Next page', recall_available || hiddenNear.length > 0 ? otherButton : mainButton)}
          </nav>
        )}
        {total_pages >= JUMP_FROM && (
          <GoToPage
            total={total_pages}
            isHidden={(target) => hiddenPages.includes(target)}
            onGo={onTurnPage}
            onContinue={(target) => onContinue?.(target)}
          />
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

type GoToPageProps = {
  total: number
  isHidden: (page: number) => boolean
  onGo: (page: number) => void
  onContinue: (page: number) => void
}

/** Opens any page of a long book. A page with an open question asks first. */
function GoToPage({ total, isHidden, onGo, onContinue }: GoToPageProps) {
  const id = useId()
  const box = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState('')
  const [showProblem, setShowProblem] = useState(false)
  const target = /^\d{1,6}$/.test(typed.trim()) ? Number(typed) : 0
  const isPage = target >= 1 && target <= total
  /** The hidden page that the student wants to open, or 0. */
  const [asked, setAsked] = useState(0)
  const isAsked = asked > 0 && isHidden(asked)

  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        setShowProblem(!isPage)
        setAsked(isPage && isHidden(target) ? target : 0)
        if (!isPage) return box.current?.focus()
        if (isHidden(target)) return
        setTyped('')
        onGo(target)
      }}
    >
      <div className="flex items-center gap-3">
        <label htmlFor={id}>Go to page</label>
        <input
          ref={box}
          id={id}
          inputMode="numeric"
          autoComplete="off"
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value)
            setShowProblem(false)
          }}
          aria-invalid={showProblem}
          aria-describedby={`${id}-problem`}
          className="border-bottle min-h-12 w-24 min-w-0 rounded-lg border-2 px-4"
        />
        <button type="submit" className={`${otherButton} px-6`}>
          Go
        </button>
      </div>
      <p id={`${id}-problem`} role="alert" className="font-medium empty:hidden">
        {showProblem && `Choose a page from 1 to ${total}.`}
        {isAsked && `Page ${asked} has an open question.`}
      </p>
      {isAsked && (
        <div className="flex flex-col gap-3">
          <HiddenPageNote id={`${id}-note`} page={asked} />
          <button type="button" onClick={() => onContinue(asked)} className={otherButton}>
            Continue its question
          </button>
          <button
            type="button"
            onClick={() => {
              setAsked(0)
              setTyped('')
              onGo(asked)
            }}
            aria-describedby={`${id}-note`}
            className={otherButton}
          >
            Open page {asked}
          </button>
        </div>
      )}
    </form>
  )
}
