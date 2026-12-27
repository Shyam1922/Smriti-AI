import { useEffect, useRef, useState, type RefObject } from 'react'
import * as api from '../api/client'
import { ApiError, type ErrorCode } from '../api/errors'
import type { Book, Challenge, Consent, Feedback as Result, OpenChallenge, Page } from '../api/types'
import { forgetDrafts, keepDraft, keptDraft } from '../lib/draft'
import type { Practice } from '../lib/practice'
import { findEntry, findQuestion, mustStayHidden, type Shelf } from '../lib/shelf'
import { AddBook, EMPTY_DRAFT } from './AddBook'
import { Feedback } from './Feedback'
import { Header } from './Header'
import { Home } from './Home'
import { Permission, type Choices } from './Permission'
import { Reader } from './Reader'
import { Recall } from './Recall'
import { Status } from './Status'
import { ConfirmDelete, ConfirmDeleteBook, DataDeleted, YourData } from './YourData'

type Opened = {
  shelf: Shelf
  /** Null for a student who comes back. No book text is loaded before they choose. */
  page: Page | null
  consent: Consent | null
}

async function readShelf(): Promise<Shelf> {
  const [{ due_reviews, next_review_at }, library] = await Promise.all([api.openReader(), api.listBooks()])
  return { library, reviews: due_reviews, nextReview: next_review_at }
}

async function openBook(): Promise<Opened> {
  const { consent } = await api.startSession()
  const shelf = await readShelf()
  const { books } = shelf.library
  const open = books.flatMap(({ open_challenges }) => open_challenges)
  forgetDrafts(open.map(({ challenge_id }) => challenge_id))

  const [first] = books
  const isNew = books.length === 1 && open.length === 0 && shelf.reviews.length === 0 && !first?.bookmark
  return { shelf, consent, page: first && isNew ? await api.readPage(first.book.book_id, 1, null) : null }
}

/** Every failed request is an ApiError. Anything else is a bug, so it isn't hidden. */
function asApiError(cause: unknown) {
  if (cause instanceof ApiError) return cause
  throw cause
}

type ReadingFlowProps = {
  /** Shown at the top of every screen, for example to say that this is sample data. */
  notice?: string | undefined
  /** Set on the practice server only. It has other words, and voice is never offered. */
  practice?: Practice | undefined
}

/** Opens the book, then hands over to the session. A new session starts with
 *  nothing carried over from the old one. */
export function ReadingFlow({ practice, notice = practice?.notice }: ReadingFlowProps) {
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
        practice={practice}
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

type Screen = 'home' | 'add' | 'deleteBook' | 'reader' | 'recall' | 'permission' | 'feedback' | 'data' | 'delete'

const CHECKING = 'Checking your answer…'
const WRITING = 'Writing a question for you. This can take up to 20 seconds…'

const NO_QUESTION = 'Smriti can’t ask about this page. It needs at least two short sentences.'

/** After these the student's books or questions may have changed, for example in another tab. */
const OUT_OF_DATE: ErrorCode[] = [
  'not_found',
  'consent_required',
  'challenge_closed',
  'review_not_due',
  'replacement_unavailable',
  'book_limit',
  'request_conflict',
]

/** What the student pressed before permission was asked for. It goes on by itself once allowed. */
type AskedFor = { action: 'check' | 'listen' | 'replace' } | { action: 'question'; bookId: string; page: number }

type Recorded = { sound: Blob; number: number }

type SessionProps = {
  opened: Opened
  notice: string | undefined
  practice: Practice | undefined
  top: RefObject<HTMLDivElement | null>
  takeFocus: boolean
  onNewSession: () => void
  /** Called once the server has deleted everything about this student. */
  onDeleted: () => void
}

/** Read a page, hide it, answer from memory, see feedback, then try again.
 *  Every step goes through the API, and a screen changes only when the server agrees. */
function Session({ opened, notice, practice, top, takeFocus, onNewSession, onDeleted }: SessionProps) {
  const [view, setView] = useState<{ screen: Screen; focus: boolean }>({
    screen: opened.page ? 'reader' : 'home',
    focus: takeFocus,
  })
  /** Where "Your data" was opened from. */
  const [cameFrom, setCameFrom] = useState(view.screen)
  /** Where the permission question was opened from. */
  const [askedFrom, setAskedFrom] = useState(view.screen)
  const [consent, setConsent] = useState(opened.consent)
  const [shelf, setShelf] = useState(opened.shelf)
  /** The page that was loaded last. It isn't always on the screen. */
  const [page, setPage] = useState(opened.page)
  const [greeting, setGreeting] = useState(!opened.page)
  /** The book the student is about to add. */
  const [draft, setDraft] = useState(EMPTY_DRAFT)
  const [bookToDelete, setBookToDelete] = useState<Book | null>(null)

  /** The question the student is answering, or answered last. */
  const [question, setQuestion] = useState<OpenChallenge | null>(null)
  // These two belong to the question and are cleared only when a new one arrives.
  const [answer, setAnswer] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [askedFor, setAskedFor] = useState<AskedFor | null>(null)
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
  /** Counts what may change the shelf, so that an older reply never replaces a newer one. */
  const changes = useRef(0)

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

  const goHome = () => {
    setGreeting(false)
    go('home')
  }

  /** For buttons that only change the screen. Like every other press, they wait their turn. */
  const press = (screen: Screen) => {
    if (!busy.current) go(screen)
  }

  /** Asks the server again for the books, open questions and reviews. */
  const refresh = async () => {
    changes.current += 1
    const turn = changes.current
    const next = await readShelf()
    if (turn !== changes.current) return null
    setShelf(next)
    return next
  }
  /** For when the screen can do without it. The next action finds any problem again. */
  const refreshQuietly = () => refresh().catch(() => null)

  /** Runs one action and says whether it worked. Another press is ignored until it ends. */
  const act = async (message: string, action: () => Promise<void>) => {
    if (busy.current) return false
    busy.current = true
    changes.current += 1
    setWaiting(message)
    setProblem(null)
    try {
      await action()
      return true
    } catch (cause) {
      const error = asApiError(cause)
      setProblem(error)
      if (error.code === 'session_expired') forgetDrafts()
      if (OUT_OF_DATE.includes(error.code)) void refreshQuietly()
      return false
    } finally {
      busy.current = false
      setWaiting('')
    }
  }

  /** Sends one change with an ID of its own. If the student tries the same change
   *  (the same `name`) again after a passing problem, it keeps that ID, so the
   *  server can tell it from a new one. With `once`, only a change that may still
   *  have worked keeps it, because the server has ended any other for good. */
  const send = async <T,>(name: string, request: (id: string) => Promise<T>, { once = false } = {}) => {
    const id = unfinished.current.get(name) ?? api.newActivityId()
    unfinished.current.delete(name)
    try {
      return await request(id)
    } catch (cause) {
      const error = asApiError(cause)
      if (once ? !error.isFinal : error.retryable) unfinished.current.set(name, id)
      throw cause
    }
  }

  const { library } = shelf
  const isOwn = (bookId: string) => findEntry(library, bookId)?.kind === 'private'
  /** A student's own book needs one more permission than the sample. */
  const mayUse = (bookId: string) => !isOwn(bookId) || library.chapter_processing === true

  const isFinished = result !== null && !result.retry_allowed
  const answering = question?.challenge_id
  useEffect(() => {
    if (answering) keepDraft(answering, isFinished ? '' : answer)
  }, [answering, isFinished, answer])

  // A question may have been started in another tab, or a review may have come due.
  useEffect(() => {
    const checkAgain = async () => {
      if (document.visibilityState !== 'visible' || busy.current) return
      const next = await refreshQuietly()
      if (!next || view.screen !== 'reader' || !page) return
      if (!mustStayHidden(next.library, page.book_id, page.page)) return
      goHome()
      setProblem(new ApiError('page_hidden', false))
    }
    const onChange = () => void checkAgain()
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  })

  /** Returns once the page may be shown. The page of an open question needs the
   *  student's own choice, and the server must have saved it first. */
  const unlock = async (bookId: string, number: number, chosen: boolean) => {
    for (let tries = 0; tries < 3; tries += 1) {
      const next = await api.listBooks()
      setShelf((before) => ({ ...before, library: next }))
      const open = findQuestion(next, bookId, number)
      if (!open || open.source_viewed) return
      if (!chosen) throw new ApiError('page_hidden', false)
      const { challenge_id } = open
      try {
        await send(`look ${challenge_id}`, (id) => api.markSourceViewed(challenge_id, id))
        setQuestion((now) => (now?.challenge_id === challenge_id ? { ...now, source_viewed: true } : now))
      } catch (cause) {
        // Finished or replaced somewhere else, such as in another tab, so look again.
        if (asApiError(cause).code !== 'challenge_closed') throw cause
      }
    }
    throw new ApiError('bad_response', false)
  }

  const isLoaded = (bookId: string, number: number) => page?.book_id === bookId && page.page === number

  const showPage = async (bookId: string, number: number, chosen: boolean) => {
    const unlocked = unlock(bookId, number, chosen)
    // A page the student chose to look at isn't even loaded before that is saved.
    if (chosen) await unlocked
    const [next] = await Promise.all([
      page && isLoaded(bookId, number)
        ? page
        : send(`page ${bookId} ${number}`, (id) => api.readPage(bookId, number, id)),
      unlocked,
    ])
    setPage(next)
    if (view.screen !== 'reader') go('reader')
  }

  const openPage = (bookId: string, number: number) => {
    const chosen = mustStayHidden(library, bookId, number)
    return act(chosen ? 'Opening the book…' : `Opening page ${number}…`, () => showPage(bookId, number, chosen))
  }

  const showInBook = ({ book_id, page: number }: OpenChallenge) =>
    act('Opening the book…', () => showPage(book_id, number, true))

  const showBooks = () =>
    act('Opening your books…', async () => {
      await refresh()
      goHome()
    })

  const savePlace = (bookId: string, number: number) =>
    act('Saving your place…', async () => {
      const bookmark = await send(`save ${bookId} ${number}`, (id) => api.saveBookmark(bookId, number, id))
      setShelf((before) => ({
        ...before,
        library: {
          ...before.library,
          books: before.library.books.map((entry) => (entry.book.book_id === bookId ? { ...entry, bookmark } : entry)),
        },
      }))
    })

  const addBook = (added: { title: string; text: string }) =>
    act('Adding your book…', async () => {
      const name = `add ${JSON.stringify(added)}`
      const book = await send(name, (id) => api.addBook({ client_request_id: id, ...added }), { once: true })
      setDraft(EMPTY_DRAFT)
      try {
        await showPage(book.book_id, 1, false)
      } catch (cause) {
        // The book is saved, so it isn't offered to be added again.
        await refreshQuietly()
        goHome()
        throw cause
      }
    })

  const deleteBook = ({ book_id }: Book) =>
    act('Deleting the book…', async () => {
      try {
        await send(`delete ${book_id}`, (id) => api.deleteBook(book_id, id), { once: true })
      } catch (cause) {
        // Already deleted, such as in another tab, which is what the student wanted.
        if (asApiError(cause).code !== 'not_found') throw cause
      }
      const open = library.books.flatMap(({ book, open_challenges }) => (book.book_id === book_id ? [] : open_challenges))
      forgetDrafts(open.map(({ challenge_id }) => challenge_id))
      if (page?.book_id === book_id) setPage(null)
      if (question?.book_id === book_id) showQuestion(null)
      setBookToDelete(null)
      setShelf((before) => ({
        ...before,
        library: { ...before.library, books: before.library.books.filter(({ book }) => book.book_id !== book_id) },
        reviews: before.reviews.filter((review) => review.book_id !== book_id),
      }))
      await refreshQuietly()
      goHome()
    })

  /** Puts another question on the answer screen. The same question keeps its answer and hint. */
  const showQuestion = (next: OpenChallenge | null) => {
    if (next?.challenge_id !== question?.challenge_id) {
      setAnswer(next ? keptDraft(next.challenge_id) : '')
      setResult(null)
      setSound(null)
    }
    setQuestion(next)
  }

  const showNewQuestion = (next: Challenge, bookId: string, number: number) => {
    showQuestion({ ...next, book_id: bookId, page: number })
    go('recall')
    // Only the server knows whether this question can still be replaced.
    void refreshQuietly()
  }

  const startRecall = (bookId: string, number: number) => {
    const review = shelf.reviews.find((due) => due.book_id === bookId && due.page === number)
    const review_of = review?.challenge_id ?? null
    const mayBeWritten = isOwn(bookId) && !review && !findQuestion(library, bookId, number)
    return act(mayBeWritten ? WRITING : 'Getting your question…', async () => {
      try {
        const next = await send(
          `question ${bookId} ${number} ${review_of}`,
          (id) => api.createChallenge({ book_id: bookId, page: number, review_of }, id),
          { once: isOwn(bookId) },
        )
        showNewQuestion(next, bookId, number)
      } catch (cause) {
        // Only the server knows whether this page already has a question, which needs no permission.
        if (asApiError(cause).code !== 'consent_required') throw cause
        askPermission({ action: 'question', bookId, page: number })
      }
    })
  }

  const replaceQuestion = (current: OpenChallenge, allowed: boolean) => {
    if (!allowed) return ask({ action: 'replace' })
    const { challenge_id, book_id, page: number } = current
    void act(WRITING, async () => {
      const next = await send(`replace ${challenge_id}`, (id) => api.replaceChallenge(challenge_id, id), { once: true })
      keepDraft(challenge_id, '')
      showNewQuestion(next, book_id, number)
    })
  }

  const askPermission = (reason: AskedFor | null) => {
    setAskedFor(reason)
    if (view.screen !== 'permission') setAskedFrom(view.screen)
    go('permission')
  }
  const ask = (reason: AskedFor | null) => {
    if (!busy.current) askPermission(reason)
  }

  const sendRecording = async (recorded: Recorded) => {
    // Something else is still running, so the recording waits for a press.
    if (busy.current) return setUnsent(recorded)
    setUnsent(null)
    setWordsAdded(false)
    const name = `voice ${recorded.number}`
    await act('Writing down what you said…', async () => {
      const { text } = await send(name, (id) => api.transcribe(recorded.sound, id))
      const words = text.trim()
      setAnswer((before) => (before.trim() ? `${before.trimEnd()} ${words}` : words))
      setWordsAdded(true)
    })
    if (unfinished.current.has(name)) setUnsent(recorded)
  }

  const listen = (attemptId: string, allowed: boolean) => {
    if (!allowed) return ask({ action: 'listen' })
    void act('Getting the sound…', async () => {
      setSound(await send(`listen ${attemptId}`, (id) => api.synthesize(attemptId, id)))
      setIsNewSound(true)
    })
  }

  const check = (current: OpenChallenge, allowed: boolean) => {
    if (!allowed) return ask({ action: 'check' })
    const { challenge_id, source_viewed, book_id, page: number } = current
    void act(CHECKING, async () => {
      // The name holds everything that is sent, so only an unchanged answer reuses its ID.
      const feedback = await send(`check ${JSON.stringify([challenge_id, source_viewed, answer])}`, (id) =>
        api.submitAttempt({ challenge_id, client_request_id: id, answer, source_viewed, feedback_language: 'en' }),
      )
      // The passage may not be here yet, as after a reload. Without it, everything stays under the cloth.
      const [passage] = await Promise.all([
        isLoaded(book_id, number) ? page : api.readPage(book_id, number, null).catch(() => null),
        refreshQuietly(),
      ])
      setPage(passage)
      setResult(feedback)
      setSound(null)
      go('feedback')
    })
  }

  const savePermission = async ({ chapters, ...choices }: Choices) => {
    const saved = await act('Saving your choices…', async () => {
      if (chapters !== null) {
        const name = `chapters ${chapters}`
        const { chapter_processing } = await send(name, (id) => api.setChapterConsent(chapters, id), { once: true })
        setShelf((before) => ({ ...before, library: { ...before.library, chapter_processing } }))
      }
      setConsent(await send(`permission ${JSON.stringify(choices)}`, (id) => api.setConsent(choices, id)))
      go(askedFrom)
    })
    if (!saved || !askedFor) return
    if (askedFor.action === 'question') {
      if (chapters) void startRecall(askedFor.bookId, askedFor.page)
      return
    }
    if (!question || (isOwn(question.book_id) && !chapters)) return
    if (askedFor.action === 'check' && choices.text_assessment) check(question, true)
    if (askedFor.action === 'replace') replaceQuestion(question, true)
    if (askedFor.action === 'listen' && choices.speech && result) listen(result.attempt_id, true)
  }

  const showData = () => {
    if (busy.current) return
    setCameFrom(view.screen)
    go('data')
  }

  const deleteData = () =>
    act('Deleting your data…', async () => {
      await api.deleteSession()
      forgetDrafts()
      onDeleted()
    })

  const hasEnded = problem?.code === 'session_expired'
  const status = (
    <Status
      waiting={waiting}
      problem={problem}
      action={hasEnded ? { label: 'Start a new session', onPress: onNewSession } : null}
    />
  )

  const showHome = () => (
    <Home
      shelf={shelf}
      greeting={greeting}
      onAnswer={(bookId, number) => void startRecall(bookId, number)}
      onRead={(bookId, number) => void openPage(bookId, number)}
      onDelete={(book) => {
        if (busy.current) return
        setBookToDelete(book)
        go('deleteBook')
      }}
      onAdd={() => press('add')}
      status={status}
    />
  )

  const wasAsked = consent !== null || library.chapter_processing !== null
  const showScreen = () => {
    switch (view.screen) {
      case 'data':
        return (
          <YourData
            practice={practice}
            // Not when it was opened from the permission question itself.
            onPermission={wasAsked && cameFrom !== 'permission' ? () => ask(null) : undefined}
            onDelete={() => press('delete')}
            onBack={() => press(cameFrom)}
          />
        )
      case 'delete':
        return (
          <ConfirmDelete
            practice={practice}
            onDelete={() => void deleteData()}
            onKeep={() => press(cameFrom)}
            status={status}
          />
        )
      case 'deleteBook':
        if (!bookToDelete) return showHome()
        return (
          <ConfirmDeleteBook
            book={bookToDelete}
            practice={practice}
            onDelete={() => void deleteBook(bookToDelete)}
            onKeep={() => press('home')}
            status={status}
          />
        )
      case 'add':
        return (
          <AddBook
            draft={draft}
            onChange={setDraft}
            onAdd={(added) => void addBook(added)}
            practice={practice}
            status={status}
          />
        )
      case 'permission':
        return (
          <Permission
            saved={consent}
            savedChapters={library.chapter_processing}
            asksAboutChapters={library.chapter_processing !== null || library.books.some(({ kind }) => kind === 'private')}
            practice={practice}
            onSave={(choices) => void savePermission(choices)}
            status={status}
          />
        )
      case 'reader': {
        const entry = findEntry(library, page?.book_id)
        // The book was deleted in another tab, or its page now belongs to an open question.
        if (!page || !entry || mustStayHidden(library, page.book_id, page.page)) return showHome()
        const { book, bookmark, open_challenges } = entry
        return (
          <>
            {/* Only on the first page of a first visit. Not a heading, because the book's title leads this screen. */}
            {opened.page?.book_id === page.book_id && page.page === 1 && !question && (
              <div>
                <p className="text-xl font-medium">Remember what you read</p>
                <p className="text-soft">Read a page, hide it, then explain it in your own words.</p>
                <button type="button" onClick={() => press('add')} className="min-h-12 cursor-pointer underline">
                  Use a book of your own
                </button>
              </div>
            )}
            <Reader
              title={book.title}
              titleLanguage={book.language}
              page={page}
              savedPage={bookmark?.page ?? null}
              onTurnPage={(number) => void openPage(book.book_id, number)}
              onSavePlace={() => void savePlace(book.book_id, page.page)}
              onAnswer={() => void startRecall(book.book_id, page.page)}
              hiddenPages={open_challenges.filter((open) => !open.source_viewed).map((open) => open.page)}
              onContinue={(number) => void startRecall(book.book_id, number)}
              noQuestionNote={entry.kind === 'private' ? NO_QUESTION : undefined}
              status={status}
            />
          </>
        )
      }
      case 'feedback':
        if (!question || !result || !findEntry(library, question.book_id)) return showHome()
        return (
          <Feedback
            question={question.question}
            questionLanguage={question.language}
            answer={answer}
            page={question.page}
            pageText={page?.text ?? ''}
            pageLanguage={page?.language ?? question.language}
            feedback={result}
            onTryAgain={() => press('recall')}
            onShowInBook={() => void showInBook(question)}
            listening={
              !practice
                ? {
                    sound,
                    startAtOnce: isNewSound,
                    onListen: () => listen(result.attempt_id, (consent?.speech ?? false) && mayUse(question.book_id)),
                  }
                : undefined
            }
            status={status}
          />
        )
      case 'recall': {
        if (!question || !findEntry(library, question.book_id)) return showHome()
        const mayCheck = (consent?.text_assessment ?? false) && mayUse(question.book_id)
        const canReplace = library.replaceable_ids.includes(question.challenge_id)
        return (
          <Recall
            question={question.question}
            questionLanguage={question.language}
            hint={result?.hint ? { text: result.hint, language: result.language } : null}
            answer={answer}
            onAnswerChange={setAnswer}
            sourceViewed={question.source_viewed}
            checking={waiting === CHECKING || waiting === WRITING}
            onCheck={() => check(question, mayCheck)}
            onShowInBook={() => void showInBook(question)}
            onReplace={canReplace ? () => replaceQuestion(question, mayUse(question.book_id)) : undefined}
            status={status}
            permission={consent && { allowed: mayCheck, onChange: () => ask(null) }}
            voice={
              !practice
                ? {
                    allowed: consent?.speech ?? false,
                    onAsk: () => ask(null),
                    onRecorded: (recorded) => {
                      recordings.current += 1
                      void sendRecording({ sound: recorded, number: recordings.current })
                    },
                    onSendAgain: unsent && (() => void sendRecording(unsent)),
                    waiting: waiting !== '',
                    added: wordsAdded,
                  }
                : undefined
            }
          />
        )
      }
      case 'home':
        return showHome()
    }
  }

  const isDataScreen = view.screen === 'data' || view.screen === 'delete'
  return (
    <div data-busy={waiting ? true : undefined} className="contents">
      <Header
        notice={notice}
        onYourBooks={hasEnded || isDataScreen || view.screen === 'home' ? undefined : () => void showBooks()}
        onYourData={hasEnded || isDataScreen ? undefined : showData}
      />
      {/* Nothing of the old session stays on the screen, because the server has deleted it. */}
      {hasEnded ? status : showScreen()}
    </div>
  )
}
