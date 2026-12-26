import { useEffect, useRef, useState, type RefObject } from 'react'
import * as api from '../api/client'
import { ApiError } from '../api/errors'
import type { Book, Consent, DueReview, Feedback as Result, Opening, Page } from '../api/types'
import { keepDraft, keptDraft } from '../lib/draft'
import { Feedback } from './Feedback'
import { Header } from './Header'
import { Permission } from './Permission'
import { Reader } from './Reader'
import { Recall } from './Recall'
import { Resume } from './Resume'
import { Status } from './Status'
import { ConfirmDelete, DataDeleted, YourData } from './YourData'

type Question = NonNullable<Opening['open_challenge']>

type Opened = {
  book: Book
  /** Null for a student who comes back. No book text is loaded before they choose. */
  page: Page | null
  savedPage: number | null
  review: DueReview | null
  nextReview: string | null
  question: Question | null
  consent: Consent | null
}

async function openBook(): Promise<Opened> {
  const { consent } = await api.startSession()
  const { book, bookmark, open_challenge, due_reviews, next_review_at } = await api.openReader()
  // The sample book has one question, so at most one review is due. The server sends the oldest first.
  const review = due_reviews[0] ?? null
  const isReturning = open_challenge || review || bookmark
  return {
    book,
    page: isReturning ? null : await api.readPage(book.book_id, 1, null),
    savedPage: bookmark?.page ?? null,
    review,
    // A review that is due has its own card, so only a later one needs a time.
    nextReview: review ? null : next_review_at,
    question: open_challenge,
    consent,
  }
}

/** Every failed request is an ApiError. Anything else is a bug, so it isn't hidden. */
function asApiError(cause: unknown) {
  if (cause instanceof ApiError) return cause
  throw cause
}

type ReadingFlowProps = {
  /** Shown at the top of every screen, for example to say that this is sample data. */
  notice?: string | undefined
}

/** Opens the book, then hands over to the session. A new session starts with
 *  nothing carried over from the old one. */
export function ReadingFlow({ notice }: ReadingFlowProps) {
  const top = useRef<HTMLDivElement>(null)
  const [opened, setOpened] = useState<Opened | null>(null)
  const [visit, setVisit] = useState(1)
  const [isDeleted, setIsDeleted] = useState(false)

  const openAgain = () => {
    setOpened(null)
    setIsDeleted(false)
    setVisit(visit + 1)
  }

  let content = (
    <>
      <Header notice={notice} />
      <OpeningBook key={visit} onOpen={setOpened} onTryAgain={openAgain} />
    </>
  )
  if (isDeleted) {
    content = (
      <>
        <Header notice={notice} />
        <DataDeleted onStartAgain={openAgain} />
      </>
    )
  } else if (opened) {
    content = (
      <Session
        opened={opened}
        notice={notice}
        top={top}
        // The page doesn't take the focus when it first loads, only after a press here.
        takeFocus={visit > 1}
        onNewSession={openAgain}
        onDeleted={() => setIsDeleted(true)}
      />
    )
  }

  return (
    <div ref={top} className="flex scroll-mt-4 flex-col gap-6">
      {content}
    </div>
  )
}

type OpeningBookProps = { onOpen: (opened: Opened) => void; onTryAgain: () => void }

function OpeningBook({ onOpen, onTryAgain }: OpeningBookProps) {
  const [problem, setProblem] = useState<ApiError | null>(null)

  useEffect(() => {
    let wanted = true
    const load = async () => {
      try {
        const opened = await openBook()
        if (wanted) onOpen(opened)
      } catch (cause) {
        if (wanted) setProblem(asApiError(cause))
      }
    }
    void load()
    return () => {
      wanted = false
    }
  }, [onOpen])

  return (
    <Status
      waiting={problem ? '' : 'Opening your book…'}
      problem={problem}
      action={problem && { label: 'Try again', onPress: onTryAgain }}
    />
  )
}

type Screen = 'resume' | 'reader' | 'recall' | 'permission' | 'feedback' | 'data' | 'delete'

const CHECKING = 'Checking your answer…'

type Recorded = { sound: Blob; number: number }

type SessionProps = {
  opened: Opened
  notice: string | undefined
  top: RefObject<HTMLDivElement | null>
  takeFocus: boolean
  onNewSession: () => void
  /** Called once the server has deleted everything about this student. */
  onDeleted: () => void
}

/** Read a page, hide it, answer from memory, see feedback, then try again.
 *  Every step goes through the API, and a screen changes only when the server agrees. */
function Session({ opened, notice, top, takeFocus, onNewSession, onDeleted }: SessionProps) {
  const { book } = opened
  const [view, setView] = useState<{ screen: Screen; focus: boolean }>({
    screen: opened.page ? 'reader' : 'resume',
    focus: takeFocus,
  })
  /** Where "Your data" was opened from. */
  const [cameFrom, setCameFrom] = useState(view.screen)
  const [consent, setConsent] = useState(opened.consent)
  const [page, setPage] = useState(opened.page)
  const [savedPage, setSavedPage] = useState(opened.savedPage)
  /** The review that is due, until it is answered. */
  const [review, setReview] = useState(opened.review)
  const [question, setQuestion] = useState(opened.question)
  // These two belong to the question and are cleared only when a new one arrives.
  const [answer, setAnswer] = useState(() => (opened.question ? keptDraft(opened.question.challenge_id) : ''))
  const [result, setResult] = useState<Result | null>(null)
  /** What the student pressed before permission was asked for. It goes on by itself once allowed. */
  const [askedFor, setAskedFor] = useState<'check' | 'listen' | null>(null)
  /** A recording that didn't reach the server, so it can be sent again. */
  const [unsent, setUnsent] = useState<Recorded | null>(null)
  const recordings = useRef(0)
  /** True when spoken words were just added to the answer. */
  const [wordsAdded, setWordsAdded] = useState(false)
  /** The feedback read aloud. It is kept, so listening again costs nothing. */
  const [sound, setSound] = useState<Blob | null>(null)
  const [isNewSound, setIsNewSound] = useState(false)

  const [waiting, setWaiting] = useState('')
  const [problem, setProblem] = useState<ApiError | null>(null)
  const busy = useRef(false)
  const unfinished = useRef(new Map<string, string>())

  // Each new screen starts at its top, with its heading read out first.
  useEffect(() => {
    if (!view.focus) return
    top.current?.scrollIntoView()
    top.current?.querySelector('h2')?.focus({ preventScroll: true })
  }, [view, top])

  const go = (screen: Screen) => {
    setProblem(null)
    setUnsent(null)
    setWordsAdded(false)
    setIsNewSound(false)
    setView({ screen, focus: true })
  }

  /** For buttons that only change the screen. Like every other press, they wait their turn. */
  const press = (screen: Screen) => {
    if (!busy.current) go(screen)
  }

  /** Runs one action and says whether it worked. Another press is ignored until
   *  it ends. After a passing problem, the same action (the same `name`) is sent
   *  with the same ID, so the server can tell it from a new one. */
  const act = async (name: string, message: string, action: (id: string) => Promise<void>) => {
    if (busy.current) return false
    busy.current = true
    setWaiting(message)
    setProblem(null)
    const id = unfinished.current.get(name) ?? api.newActivityId()
    unfinished.current.delete(name)
    try {
      await action(id)
      return true
    } catch (cause) {
      const error = asApiError(cause)
      if (error.retryable) unfinished.current.set(name, id)
      setProblem(error)
      return false
    } finally {
      busy.current = false
      setWaiting('')
    }
  }

  const isFinished = result !== null && !result.retry_allowed
  const unfinishedQuestion = isFinished ? null : (question?.challenge_id ?? null)
  useEffect(() => keepDraft(unfinishedQuestion, answer), [unfinishedQuestion, answer])

  /** The page that may only be opened after saving that the student looked. */
  const hiddenPage = question && !question.source_viewed && !isFinished ? question.page : null

  const openPage = (number: number) => {
    if (question && number === hiddenPage) return showInBook(question)
    return act(`page ${number}`, `Opening page ${number}…`, async (id) => {
      setPage(await api.readPage(book.book_id, number, id))
      if (view.screen !== 'reader') go('reader')
    })
  }

  const savePlace = (number: number) =>
    act(`save ${number}`, 'Saving your place…', async (id) => {
      const bookmark = await api.saveBookmark(book.book_id, number, id)
      setSavedPage(bookmark.page)
    })

  const startRecall = (number: number) => {
    const review_of = review?.page === number ? review.challenge_id : null
    return act(`question ${number} ${review_of}`, 'Getting your question…', async (id) => {
      const next = await api.createChallenge({ book_id: book.book_id, page: number, review_of }, id).catch((cause) => {
        // Already answered elsewhere, such as in another tab. Practising is still possible.
        if (asApiError(cause).code === 'review_not_due') setReview(null)
        throw cause
      })
      // The server returns the open question again, or a new one once that is finished.
      if (next.challenge_id !== question?.challenge_id) {
        setAnswer('')
        setResult(null)
      }
      setQuestion({ ...next, book_id: book.book_id, page: number })
      go('recall')
    })
  }

  const showInBook = (current: Question) =>
    act(`book ${current.challenge_id}`, 'Opening the book…', async (id) => {
      let closedElsewhere = false
      if (current.page === hiddenPage) {
        // Saved before the page appears. If this fails, the page stays hidden.
        try {
          await api.markSourceViewed(current.challenge_id, id)
          setQuestion({ ...current, source_viewed: true })
        } catch (cause) {
          // A question finished elsewhere, such as in another tab, no longer hides its page.
          if (asApiError(cause).code !== 'challenge_closed') throw cause
          closedElsewhere = true
        }
      }
      if (page?.page !== current.page) setPage(await api.readPage(book.book_id, current.page, id))
      if (closedElsewhere) setQuestion(null)
      go('reader')
    })

  const ask = (reason: typeof askedFor) => {
    if (busy.current) return
    setAskedFor(reason)
    go('permission')
  }

  const sendRecording = async (recorded: Recorded) => {
    // Something else is still running, so the recording waits for a press.
    if (busy.current) return setUnsent(recorded)
    setUnsent(null)
    setWordsAdded(false)
    const name = `voice ${recorded.number}`
    await act(name, 'Writing down what you said…', async (id) => {
      const text = (await api.transcribe(recorded.sound, id)).text.trim()
      setAnswer((before) => (before.trim() ? `${before.trimEnd()} ${text}` : text))
      setWordsAdded(true)
    })
    if (unfinished.current.has(name)) setUnsent(recorded)
  }

  const listen = (attemptId: string, allowed: boolean) => {
    if (!allowed) return ask('listen')
    void act(`listen ${attemptId}`, 'Getting the sound…', async (id) => {
      setSound(await api.synthesize(attemptId, id))
      setIsNewSound(true)
    })
  }

  const check = (current: Question, allowed: boolean) => {
    if (!allowed) return ask('check')
    const { challenge_id, source_viewed } = current
    // The name holds everything that is sent, so only an unchanged answer reuses its ID.
    void act(`check ${JSON.stringify([challenge_id, source_viewed, answer])}`, CHECKING, async (id) => {
      const feedback = await api.submitAttempt({
        challenge_id,
        client_request_id: id,
        answer,
        source_viewed,
        feedback_language: 'en',
      })
      // The passage may not be here yet, as after a reload. Without it, everything stays under the cloth.
      if (page?.page !== current.page) {
        setPage(await api.readPage(book.book_id, current.page, null).catch(() => null))
      }
      setResult(feedback)
      setSound(null)
      setReview(null)
      go('feedback')
    })
  }

  const savePermission = async (current: Question, choices: Consent) => {
    const saved = await act(`permission ${JSON.stringify(choices)}`, 'Saving your choices…', async (id) => {
      setConsent(await api.setConsent(choices, id))
      go(askedFor === 'listen' ? 'feedback' : 'recall')
    })
    if (!saved) return
    if (askedFor === 'check' && choices.text_assessment) check(current, true)
    if (askedFor === 'listen' && choices.speech && result) listen(result.attempt_id, true)
  }

  const showData = () => {
    if (busy.current) return
    setCameFrom(view.screen)
    go('data')
  }

  const deleteData = () =>
    act('delete', 'Deleting your data…', async () => {
      await api.deleteSession()
      keepDraft(null, '')
      onDeleted()
    })

  const status = (
    <Status
      waiting={waiting}
      problem={problem}
      action={problem?.code === 'session_expired' ? { label: 'Start a new session', onPress: onNewSession } : null}
    />
  )

  const showScreen = () => {
    if (view.screen === 'data') {
      return <YourData onDelete={() => press('delete')} onBack={() => press(cameFrom)} />
    }
    if (view.screen === 'delete') {
      return <ConfirmDelete onDelete={() => void deleteData()} onKeep={() => press(cameFrom)} status={status} />
    }
    if (view.screen === 'resume') {
      return (
        <Resume
          title={book.title}
          titleLanguage={book.language}
          reviewPage={review?.page ?? null}
          question={question && { text: question.question, language: question.language }}
          savedPage={savedPage}
          hiddenPage={hiddenPage}
          nextReview={opened.nextReview}
          onReview={() => review && void startRecall(review.page)}
          onContinue={() => question && void startRecall(question.page)}
          onOpenPage={(number) => void openPage(number)}
          status={status}
        />
      )
    }
    if (view.screen === 'reader' && page) {
      return (
        <>
          {/* Only on the first page of a first visit. Not a heading, because the book's title leads this screen. */}
          {opened.page && !question && page.page === 1 && (
            <div>
              <p className="text-xl font-medium">Remember what you read</p>
              <p className="text-soft">Read a page, hide it, then explain it in your own words.</p>
            </div>
          )}
          <Reader
            title={book.title}
            titleLanguage={book.language}
            page={page}
            savedPage={savedPage}
            onTurnPage={(number) => void openPage(number)}
            onSavePlace={() => void savePlace(page.page)}
            onAnswer={() => void startRecall(page.page)}
            hiddenPage={hiddenPage}
            onContinue={() => question && void startRecall(question.page)}
            status={status}
          />
        </>
      )
    }
    if (!question) return status

    if (view.screen === 'permission') {
      return <Permission saved={consent} onSave={(choices) => void savePermission(question, choices)} status={status} />
    }
    if (view.screen === 'feedback' && result) {
      return (
        <Feedback
          question={question.question}
          questionLanguage={question.language}
          answer={answer}
          page={question.page}
          pageText={page?.text ?? ''}
          pageLanguage={page?.language ?? book.language}
          feedback={result}
          onTryAgain={() => press('recall')}
          onShowInBook={() => void showInBook(question)}
          listening={{
            sound,
            startAtOnce: isNewSound,
            onListen: () => listen(result.attempt_id, consent?.speech ?? false),
          }}
          status={status}
        />
      )
    }
    return (
      <Recall
        question={question.question}
        questionLanguage={question.language}
        hint={result?.hint ? { text: result.hint, language: result.language } : null}
        answer={answer}
        onAnswerChange={setAnswer}
        sourceViewed={question.source_viewed}
        checking={waiting === CHECKING}
        onCheck={() => check(question, consent?.text_assessment ?? false)}
        onShowInBook={() => void showInBook(question)}
        status={status}
        permission={consent && { allowed: consent.text_assessment, onChange: () => ask(null) }}
        voice={{
          allowed: consent?.speech ?? false,
          onAsk: () => ask(null),
          onRecorded: (recorded) => {
            recordings.current += 1
            void sendRecording({ sound: recorded, number: recordings.current })
          },
          onSendAgain: unsent && (() => void sendRecording(unsent)),
          waiting: waiting !== '',
          added: wordsAdded,
        }}
      />
    )
  }

  const isDataScreen = view.screen === 'data' || view.screen === 'delete'
  return (
    <div data-busy={waiting ? true : undefined} className="contents">
      <Header notice={notice} onYourData={isDataScreen ? undefined : showData} />
      {showScreen()}
    </div>
  )
}
