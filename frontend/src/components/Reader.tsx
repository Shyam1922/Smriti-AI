import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Cloth } from './Cloth'
import { HiddenPageNote } from './HiddenPageNote'
import { Bar, field, Icon, mainButton, More, otherButton, quietButton, Top } from './ui'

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
  /** True while the question about this page is on its way, so the cloth falls over it. */
  isHiding?: boolean
  onBooks: () => void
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

export function Reader({
  title,
  titleLanguage,
  page,
  savedPage,
  onTurnPage,
  onSavePlace,
  onAnswer,
  isHiding = false,
  onBooks,
  hiddenPages = [],
  onContinue,
  noQuestionNote,
  status,
}: ReaderProps) {
  const { page: number, total_pages, language, text, recall_available } = page
  const noteId = useId()
  const pageLine = useRef<HTMLParagraphElement>(null)
  const paper = useRef<HTMLDivElement>(null)
  /** How tall the page was when the student asked for its question. */
  const [height, setHeight] = useState(0)
  const shownPage = useRef(number)

  // After a page turn, start from the top of the new page. Without this, the
  // reader stays at the bottom and a screen reader does not notice the change.
  useEffect(() => {
    if (shownPage.current === number) return
    shownPage.current = number
    pageLine.current?.focus()
  }, [number])

  const isHidden = (target: number) => hiddenPages.includes(target)
  const hiddenNear = [number - 1, number + 1].filter(isHidden)
  /** A hidden page has a button of its own, which says what opening it changes. */
  const hasNext = number < total_pages && !isHidden(number + 1)
  const hasPrevious = number > 1 && !isHidden(number - 1)

  const turn = (target: number, icon: 'back' | 'next', label: string) => (
    <button type="button" onClick={() => onTurnPage(target)} className={`${otherButton} mb-1.5 w-16 shrink-0 px-0`}>
      <Icon name={icon} />
      <span className="sr-only">{label}</span>
    </button>
  )
  /** The one yellow button: answer, go on with an open question, read on or finish. */
  const showsContinue = !recall_available && hiddenNear.length > 0

  return (
    <div className="flex flex-1 flex-col gap-5">
      <Top
        line={
          <p ref={pageLine} tabIndex={-1} className="text-soft scroll-mt-24 text-[0.95rem] leading-tight outline-none">
            Page {number} of {total_pages}
          </p>
        }
        right={
          <button type="button" onClick={onSavePlace} className={`${quietButton} shrink-0`}>
            <Icon name={savedPage === number ? 'saved' : 'save'} />
            Save<span className="sr-only"> my place</span>
          </button>
        }
      >
        <h2 lang={titleLanguage} tabIndex={-1} className="font-book truncate text-lg leading-snug outline-none">
          {title}
        </h2>
      </Top>
      <div aria-hidden="true" className="bg-edge -mt-2 h-1.5 shrink-0 overflow-hidden rounded-full">
        <div className="bg-bottle h-full rounded-full" style={{ width: `${(100 * number) / total_pages}%` }} />
      </div>

      {isHiding && height > 0 ? (
        <Cloth height={height} label={`Page ${number} is hidden now`} motion="fall" />
      ) : (
        <div ref={paper} className="min-h-60 rounded-l-md rounded-r-3xl bg-white px-5 py-6">
          <p lang={language} className="font-book text-xl leading-loose wrap-anywhere whitespace-pre-line">
            {text}
          </p>
        </div>
      )}
      {/* The line keeps its height, so saving doesn't move the page. */}
      <output className="text-soft -mt-2 block min-h-6">
        {savedPage !== null && `Your place is saved on page ${savedPage}.`}
      </output>
      {!recall_available && noQuestionNote && <p className="text-soft">{noQuestionNote}</p>}

      {hiddenNear.map((near, index) => (
        <div key={near} className="flex flex-col gap-3 rounded-3xl bg-white p-4">
          <HiddenPageNote id={`${noteId}-${near}`} page={near} />
          <button
            type="button"
            onClick={() => onContinue?.(near)}
            className={showsContinue && index === 0 ? mainButton : otherButton}
          >
            {hiddenNear.length === 1 ? 'Continue the question' : `Continue the question on page ${near}`}
          </button>
          <button
            type="button"
            onClick={() => onTurnPage(near)}
            aria-describedby={`${noteId}-${near}`}
            className={otherButton}
          >
            Show page {near}
          </button>
        </div>
      ))}
      {total_pages >= JUMP_FROM && (
        <GoToPage
          total={total_pages}
          isHidden={isHidden}
          onGo={onTurnPage}
          onContinue={(target) => onContinue?.(target)}
        />
      )}

      <Bar>
        {status}
        <div className="flex gap-3">
          {hasPrevious && turn(number - 1, 'back', 'Previous page')}
          {recall_available ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setHeight(paper.current?.offsetHeight ?? 0)
                  onAnswer()
                }}
                className={`${mainButton} flex-1`}
              >
                Hide the page and ask me
              </button>
              {hasNext && turn(number + 1, 'next', 'Next page')}
            </>
          ) : hasNext ? (
            <button
              type="button"
              onClick={() => onTurnPage(number + 1)}
              className={`${showsContinue ? otherButton : mainButton} flex-1`}
            >
              Next page
              <Icon name="next" />
            </button>
          ) : (
            !showsContinue && (
              <button type="button" onClick={onBooks} className={`${mainButton} flex-1`}>
                Go to my books
              </button>
            )
          )}
        </div>
      </Bar>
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
    <More icon="books" label="Go to another page">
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
          <label htmlFor={id}>Page</label>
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
            className={`${field} min-h-14 max-w-28 min-w-0`}
          />
          <button type="submit" className={otherButton}>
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
    </More>
  )
}
