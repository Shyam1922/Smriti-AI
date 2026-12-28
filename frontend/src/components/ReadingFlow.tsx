import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import * as api from '../api/client'
import { ApiError, partWording, type ErrorCode } from '../api/errors'
import type { Book, Challenge, Consent, Feedback as Result, Missed as MissedIdeas, OpenChallenge, Page } from '../api/types'
import { chooseScans, EMPTY_DRAFT, scanKey, SCAN_LIMIT, TITLE_LIMIT, type Scan } from '../lib/bookDraft'
import { answerLanguage } from '../lib/answerLanguage'
import { ANSWER_LIMIT, countCharacters } from '../lib/characters'
import { cleanTitle } from '../lib/cleanText'
import { forgetDrafts, keepDraft, keptDraft } from '../lib/draft'
import { forgetLanguage, keepLanguage, lastLanguage } from '../lib/lastLanguage'
import { joinPages } from '../lib/pdfText'
import type { Practice } from '../lib/practice'
import { findEntry, findQuestion, isFirstVisit, mustStayHidden, type Shelf } from '../lib/shelf'
import { useScans } from '../lib/useScans'
import { useTrail } from '../lib/useTrail'
import { AddBook } from './AddBook'
import { ChoosePages, PasteText, type FirstStep } from './BookDetails'
import { Feedback } from './Feedback'
import { Header } from './Header'
import { HiddenPage } from './HiddenPage'
import { Home } from './Home'
import { Missed } from './Missed'
import { Permission, type Choices } from './Permission'
import { Reader } from './Reader'
import { Recall } from './Recall'
import { ScanPages } from './ScanPages'
import { Status } from './Status'
import { ConfirmDelete, ConfirmDeleteBook, DataDeleted, YourData } from './YourData'

type Opened = { shelf: Shelf; consent: Consent | null; feedbackLanguages: string[]; scans: boolean }

async function readShelf(): Promise<Shelf> {
  const [{ due_reviews, next_review_at }, library] = await Promise.all([api.openReader(), api.listBooks()])
  return { library, reviews: due_reviews, nextReview: next_review_at }
}

/** Loads what the student has, but no text from a book before they choose one. */
async function openSmriti(): Promise<Opened> {
  const { consent, feedback_languages, scans = false } = await api.startSession()
  const shelf = await readShelf()
  const open = shelf.library.books.flatMap(({ open_challenges }) => open_challenges)
  forgetDrafts(open.map(({ challenge_id }) => challenge_id))
  return { shelf, consent, feedbackLanguages: feedback_languages, scans }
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

/** Loads the student's books, then hands over to the session. A new session starts with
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
      <Opening key={visit} onOpen={setOpened} onTryAgain={openAgain} />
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

type OpeningProps = { onOpen: (opened: Opened) => void; onTryAgain: () => void }

function Opening({ onOpen, onTryAgain }: OpeningProps) {
  const [problem, setProblem] = useState<ApiError | null>(null)

  useEffect(() => {
    let wanted = true
    const load = async () => {
      try {
        const opened = await openSmriti()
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
      waiting={problem ? '' : 'Opening Smriti…'}
      problem={problem}
      action={problem && { label: 'Try again', onPress: onTryAgain }}
    />
  )
}

type Screen =
  | 'home'
  | 'add'
  | 'paste'
  | 'pages'
  | 'scan'
  | 'scanned'
  | 'deleteBook'
  | 'reader'
  | 'recall'
  | 'permission'
  | 'feedback'
  | 'missed'
  | 'data'
  | 'delete'

/** Back never leads to these once the book is added. */
const ADDING: Screen[] = ['add', 'paste', 'pages', 'scan', 'scanned']

const HEARING = 'Writing down what you said…'
const CHECKING = 'Checking your answer…'
const SUMMARISING = 'Collecting what you missed. This can take up to 20 seconds…'
const READING_PAGES = 'Reading your pages…'
const STOPPING = 'Stopping. The pages that were already sent are still read…'
const WRITING = 'Writing a question for you. This can take up to 20 seconds…'

/** Parts of one recording that are sent at the same time. */
const AT_ONCE = 3
/** Nearly every page can have a question, so a longer search would be in vain. */
const PAGES_TO_TRY = 10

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

/** One recording, cut into parts, with the words of each part once they are known. */
type Recorded = { number: number; pieces: Blob[]; words: (string | undefined)[] }

/** The words that are known so far, with … where some are missing. */
const knownWords = ({ pieces, words }: Recorded) =>
  words.some(Boolean)
    ? pieces
        .map((_, index) => words[index] ?? '…')
        .filter((text, index, all) => text && !(text === '…' && all[index - 1] === '…'))
        .join(' ')
    : ''

const titleOf = (name: string) => cleanTitle(Array.from(name).slice(0, TITLE_LIMIT).join(''))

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

/** Add a book, answer a question about it from memory, see feedback, then try again.
 *  Every step goes through the API, and a screen changes only when the server agrees. */
function Session({ opened, notice, practice, top, takeFocus, onNewSession, onDeleted }: SessionProps) {
  const [consent, setConsent] = useState(opened.consent)
  const [shelf, setShelf] = useState(opened.shelf)
  /** The page that was loaded last. It isn't always on the screen. */
  const [page, setPage] = useState<Page | null>(null)
  const [greeting, setGreeting] = useState(!isFirstVisit(opened.shelf))
  /** The book the student is about to add. */
  const [draft, setDraft] = useState(EMPTY_DRAFT)
  const scans = useScans()
  const [bookToDelete, setBookToDelete] = useState<Book | null>(null)

  /** The question the student is answering, or answered last. */
  const [question, setQuestion] = useState<OpenChallenge | null>(null)
  // These two belong to the question and are cleared only when a new one arrives.
  const [answer, setAnswer] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  /** The next page that can have a question, or null. */
  const [nextPage, setNextPage] = useState<number | null>(null)
  /** What the student missed in one book, as last opened. */
  const [missed, setMissed] = useState<{ found: MissedIdeas; language: string } | null>(null)
  const [askedFor, setAskedFor] = useState<AskedFor | null>(null)
  /** A recording that didn't reach the server, so it can be sent again. */
  const [unsent, setUnsent] = useState<Recorded | null>(null)
  const recordings = useRef(0)
  /** True while the answer holds spoken words that the student hasn't changed. */
  const [wasSpoken, setWasSpoken] = useState(false)
  /** The feedback read aloud. It is kept, so listening again costs nothing. */
  const [sound, setSound] = useState<Blob | null>(null)
  const [isNewSound, setIsNewSound] = useState(false)

  const [waiting, setWaiting] = useState('')
  const [problem, setProblem] = useState<ApiError | null>(null)
  /** True when these two belong to a recording, so they are shown at its button. */
  const [byVoice, setByVoice] = useState(false)
  const busy = useRef(false)
  const unfinished = useRef(new Map<string, string>())
  /** Counts what may change the shelf, so that an older reply never replaces a newer one. */
  const changes = useRef(0)

  /** What gets the focus on a new screen. The very first one leaves it alone. */
  const [start, setStart] = useState<{ at: 'h2' | 'textarea' | null }>({ at: takeFocus ? 'h2' : null })

  const { screen, previous, go, back, ...moves } = useTrail<Screen>(
    'home',
    () => busy.current,
    () => {
      setStart({ at: 'h2' })
      setProblem(null)
      setUnsent(null)
      setIsNewSound(false)
    },
  )

  // Each new screen starts at its top, with its heading read out first. This happens in the
  // same step as drawing it, so nothing the student types or taps can fall in between.
  useLayoutEffect(() => {
    if (!start.at) return
    top.current?.scrollIntoView()
    top.current?.querySelector<HTMLElement>(start.at)?.focus({ preventScroll: start.at === 'h2' })
  }, [start, top])

  const goHome = () => {
    setGreeting(false)
    moves.goHome()
  }

  /** For buttons that only change the screen. Like every other press, they wait their turn. */
  const press = (next: Screen) => {
    if (!busy.current) go(next)
  }
  const pressBack = (past?: Screen[]) => {
    if (!busy.current) back(past)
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
  const act = async (message: string, action: () => Promise<void>, isVoice = false) => {
    if (busy.current) return false
    busy.current = true
    changes.current += 1
    setByVoice(isVoice)
    setWaiting(message)
    setProblem(null)
    try {
      await action()
      return true
    } catch (cause) {
      const error = asApiError(cause)
      setProblem(error)
      if (error.code === 'session_expired') {
        forgetDrafts()
        forgetLanguage()
      }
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
      const wasHidden = page && mustStayHidden(library, page.book_id, page.page)
      const next = await refreshQuietly()
      if (!next || screen !== 'reader' || !page || wasHidden) return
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
    if (screen !== 'reader') go('reader', ADDING)
  }

  /** The first page from here on that can have a question, or null. */
  const findPage = async ({ book_id, total_pages }: Book, from: number) => {
    const last = Math.min(total_pages, from + PAGES_TO_TRY - 1)
    for (let number = from; number <= last; number += 1) {
      const found = page && isLoaded(book_id, number) ? page : await api.readPage(book_id, number, null)
      if (found.recall_available) return found
    }
    return null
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

  const addBook = (added: { title: string; text: string }, first: FirstStep) =>
    act('Adding your book…', async () => {
      const name = `add ${JSON.stringify(added)}`
      const book = await send(name, (id) => api.addBook({ client_request_id: id, ...added }), { once: true })
      // From here on the book is saved, so a problem never leads back to adding it again.
      let isPageReady = false
      try {
        const found = first === 'ask' ? await findPage(book, 1) : null
        if (found) {
          await refresh()
          setPage(found)
          isPageReady = true
          setWaiting(WRITING)
          await openQuestion(book.book_id, found.page, true)
        } else await showPage(book.book_id, 1, false)
      } catch (cause) {
        if (isPageReady) go('reader', ADDING)
        else {
          await refreshQuietly()
          goHome()
        }
        throw cause
      } finally {
        setDraft(EMPTY_DRAFT)
      }
    })

  const startScan = (name: string, file: File, total: number) => {
    if (busy.current) return
    const scan = { name, file, total, language: '', read: {}, original: '', text: '' }
    setDraft({ ...draft, title: titleOf(name), pdf: null, scan, from: '1', to: String(Math.min(total, SCAN_LIMIT)) })
    go('scan')
  }

  /** Reads these scanned pages, then shows their text. Pages that were read are kept, whatever happens to the others. */
  const readScans = (scan: Scan, numbers: number[]) =>
    act(READING_PAGES, async () => {
      const read = await scans.read(scan, numbers, (name, found) =>
        setDraft((now) => (now.scan ? { ...now, scan: { ...now.scan, read: { ...now.scan.read, [name]: found } } } : now)),
      )
      const chosen = chooseScans(draft) ?? []
      // After Stop, some can be missing.
      if (chosen.every((number) => read[scanKey(scan.language, number)])) showScanned({ ...scan, read }, chosen)
    })

  /** Puts the text of these pages together, for the student to check. */
  const showScanned = (scan: Scan, numbers: number[]) => {
    const original = joinPages(numbers.map((number) => scan.read[scanKey(scan.language, number)]?.text.trim() ?? ''))
    // The screen with the pages says that they have no words.
    if (!original) return
    setDraft((now) => ({ ...now, scan: { ...scan, original, text: original === scan.original ? scan.text : original } }))
    go('scanned')
  }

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
      setWasSpoken(false)
      setResult(null)
      setNextPage(null)
      setSound(null)
    }
    setQuestion(next)
  }

  const showNewQuestion = (next: Challenge, bookId: string, number: number) => {
    const isOther = next.challenge_id !== question?.challenge_id
    showQuestion({ ...next, book_id: bookId, page: number })
    // Back doesn't lead from a question to its answers.
    go('recall', [...ADDING, 'permission', 'missed', ...(isOther ? (['feedback'] as const) : [])])
    // Only the server knows whether this question can still be replaced.
    void refreshQuietly()
  }

  /** Gets the question about a page and shows it, or asks for permission first. It runs inside `act`. */
  const openQuestion = async (bookId: string, number: number, isOwnBook = isOwn(bookId)) => {
    const review = shelf.reviews.find((due) => due.book_id === bookId && due.page === number)
    const review_of = review?.challenge_id ?? null
    try {
      const next = await send(
        `question ${bookId} ${number} ${review_of}`,
        (id) => api.createChallenge({ book_id: bookId, page: number, review_of }, id),
        { once: isOwnBook },
      )
      showNewQuestion(next, bookId, number)
    } catch (cause) {
      // Only the server knows whether this page already has a question, which needs no permission.
      if (asApiError(cause).code !== 'consent_required') throw cause
      askPermission({ action: 'question', bookId, page: number }, ADDING)
    }
  }

  const startRecall = (bookId: string, number: number) => {
    const isKnown =
      findQuestion(library, bookId, number) ||
      shelf.reviews.some((due) => due.book_id === bookId && due.page === number)
    return act(isOwn(bookId) && !isKnown ? WRITING : 'Getting your question…', () => openQuestion(bookId, number))
  }

  const trySample = (book: Book) =>
    act('Getting your question…', async () => {
      const found = await findPage(book, 1)
      if (!found) return showPage(book.book_id, 1, false)
      setPage(found)
      await openQuestion(book.book_id, found.page)
    })

  const replaceQuestion = (current: OpenChallenge, allowed: boolean) => {
    if (!allowed) return ask({ action: 'replace' })
    const { challenge_id, book_id, page: number } = current
    void act(WRITING, async () => {
      const next = await send(`replace ${challenge_id}`, (id) => api.replaceChallenge(challenge_id, id), { once: true })
      keepDraft(challenge_id, '')
      showNewQuestion(next, book_id, number)
    })
  }

  const askPermission = (reason: AskedFor | null, without?: Screen[]) => {
    setAskedFor(reason)
    go('permission', without)
  }
  const ask = (reason: AskedFor | null) => {
    if (!busy.current) askPermission(reason)
  }

  /** Turns every part of a recording into words. Words that arrived are kept, so another try sends only the rest. */
  const hear = async (recorded: Recorded) => {
    const { number, pieces, words } = recorded
    const hearPiece = async (piece: Blob, index: number) => {
      if (words[index] !== undefined) return
      try {
        const { text } = await send(`voice ${number} ${index}`, (id) => api.transcribe(piece, id))
        words[index] = text.trim()
      } catch (cause) {
        // A long pause in the middle of an answer isn't a problem.
        if (asApiError(cause).code !== 'silence') throw cause
        words[index] = ''
      }
    }
    for (let first = 0; first < pieces.length; first += AT_ONCE) {
      const sent = await Promise.allSettled(
        pieces.slice(first, first + AT_ONCE).map((piece, offset) => hearPiece(piece, first + offset)),
      )
      const failed = sent.find((one) => one.status === 'rejected')
      if (failed) throw failed.reason
    }
    const text = knownWords(recorded)
    if (!text) throw new ApiError('silence', false)
    return text
  }

  const withAnswer = (words: string) => (answer.trim() ? `${answer.trimEnd()} ${words}` : words)

  /** Writes down what the student said, then checks it at once. */
  const sendRecording = async (current: OpenChallenge, allowed: boolean, recorded: Recorded) => {
    // Something else is still running, so the recording waits for a press.
    if (busy.current) return setUnsent(recorded)
    setUnsent(null)
    let spoken = ''
    const isHeard = await act(
      HEARING,
      async () => {
        try {
          spoken = withAnswer(await hear(recorded))
        } catch (cause) {
          const { retryable, code } = asApiError(cause)
          const words = knownWords(recorded)
          // The rest can't be sent soon, so the words that arrived aren't left waiting for it.
          if (words && (code === 'rate_limited' || code === 'unavailable')) {
            setAnswer(withAnswer(words))
            setWasSpoken(true)
            throw new ApiError(code, false, null, partWording)
          }
          // When voice is switched off, sending it again can't help.
          if (retryable && code !== 'unavailable') setUnsent(recorded)
          throw cause
        }
        setAnswer(spoken)
        setWasSpoken(true)
      },
      true,
    )
    // An answer that is too long stays in the box, which says how much to cut.
    if (isHeard && countCharacters(spoken) <= ANSWER_LIMIT) check(current, allowed, spoken, true)
  }

  const listen = (attemptId: string, allowed: boolean) => {
    if (!allowed) return ask({ action: 'listen' })
    void act('Getting the sound…', async () => {
      setSound(await send(`listen ${attemptId}`, (id) => api.synthesize(attemptId, id)))
      setIsNewSound(true)
    })
  }

  const check = (current: OpenChallenge, allowed: boolean, text = answer, isVoice = false) => {
    if (!allowed) return ask({ action: 'check' })
    const { challenge_id, source_viewed, book_id, page: number } = current
    const book = findEntry(library, book_id)?.book
    const feedback_language = answerLanguage(text, opened.feedbackLanguages)
    const checkIt = async () => {
      // The name holds everything that is sent, so only an unchanged answer reuses its ID.
      const feedback = await send(`check ${JSON.stringify([challenge_id, source_viewed, text, feedback_language])}`, (id) =>
        api.submitAttempt({ challenge_id, client_request_id: id, answer: text, source_viewed, feedback_language }),
      )
      // The passage may not be here yet, as after a reload. Without it, everything stays under the cloth.
      const [passage, next] = await Promise.all([
        isLoaded(book_id, number) ? page : api.readPage(book_id, number, null).catch(() => null),
        book ? findPage(book, number + 1).catch(() => null) : null,
        refreshQuietly(),
      ])
      setPage(passage)
      setResult(feedback)
      keepLanguage(feedback.language)
      setNextPage(next?.page ?? null)
      setSound(null)
      // Back doesn't lead to a question that is finished.
      go('feedback', feedback.retry_allowed ? [] : ['recall'])
    }
    void act(CHECKING, checkIt, isVoice)
  }

  const savePermission = async ({ chapters, ...choices }: Choices) => {
    const saved = await act('Saving your choices…', async () => {
      if (chapters !== null) {
        const name = `chapters ${chapters}`
        const { chapter_processing } = await send(name, (id) => api.setChapterConsent(chapters, id), { once: true })
        setShelf((before) => ({ ...before, library: { ...before.library, chapter_processing } }))
      }
      setConsent(await send(`permission ${JSON.stringify(choices)}`, (id) => api.setConsent(choices, id)))
      if (askedFor?.action !== 'question' || !chapters) return back()
      // The student waits here for the question, where they pressed the button.
      setWaiting(WRITING)
      try {
        await openQuestion(askedFor.bookId, askedFor.page)
      } catch (cause) {
        // On the page itself, the student can read or ask again.
        if (isLoaded(askedFor.bookId, askedFor.page)) go('reader', ['permission'])
        else back()
        throw cause
      }
    })
    if (!saved || !askedFor || !question || (isOwn(question.book_id) && !chapters)) return
    if (askedFor.action === 'check' && choices.text_assessment) check(question, true)
    if (askedFor.action === 'replace') replaceQuestion(question, true)
    if (askedFor.action === 'listen' && choices.speech && result) listen(result.attempt_id, true)
  }

  const openMissed = ({ book_id }: Book) =>
    act(SUMMARISING, async () => {
      const language = lastLanguage(opened.feedbackLanguages)
      const found = await send(`missed ${book_id} ${language}`, (id) => api.openMissed(book_id, language, id))
      const isListed = ({ book_id: other, page: number }: OpenChallenge) =>
        other === book_id && found.items.some((item) => item.page === number)
      setMissed({ found, language })
      setQuestion((now) => (now && isListed(now) ? { ...now, source_viewed: true } : now))
      await refreshQuietly()
      go('missed')
    })

  const deleteData = () =>
    act('Deleting your data…', async () => {
      await api.deleteSession()
      forgetDrafts()
      forgetLanguage()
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
      onTry={(book) => void trySample(book)}
      onAnswer={(bookId, number) => void startRecall(bookId, number)}
      onRead={(bookId, number) => void openPage(bookId, number)}
      onDelete={(book) => {
        if (busy.current) return
        setBookToDelete(book)
        go('deleteBook')
      }}
      onMissed={(book) => void openMissed(book)}
      onAdd={() => press('add')}
      status={status}
    />
  )

  /** The PDF that was chosen before, so going back doesn't lose it. */
  const chosen = draft.pdf ?? draft.scan
  const details = {
    draft,
    onChange: setDraft,
    onAdd: (added: { title: string; text: string }, first: FirstStep) => void addBook(added, first),
    practice,
    status,
  }

  const wasAsked = consent !== null || library.chapter_processing !== null
  const showScreen = () => {
    switch (screen) {
      case 'data':
        return (
          <YourData
            practice={practice}
            // Not when it was opened from the permission question itself.
            onPermission={wasAsked && previous !== 'permission' ? () => ask(null) : undefined}
            onDelete={() => press('delete')}
          />
        )
      case 'delete':
        return (
          <ConfirmDelete
            practice={practice}
            onDelete={() => void deleteData()}
            onKeep={() => pressBack(['data'])}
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
            onKeep={() => pressBack()}
            status={status}
          />
        )
      case 'pages':
        if (draft.pdf) {
          return (
            <ChoosePages
              {...details}
              onRemove={() => {
                if (busy.current) return
                setDraft({ ...draft, pdf: null })
                back()
              }}
            />
          )
        }
      // Without a PDF, the student chooses one first.
      // falls through
      case 'scan':
        if (draft.scan) {
          const { scan } = draft
          return (
            <ScanPages
              draft={{ ...draft, scan }}
              onChange={setDraft}
              languages={opened.feedbackLanguages}
              onRead={(numbers) => void readScans(scan, numbers)}
              onContinue={(numbers) => {
                if (!busy.current) showScanned(scan, numbers)
              }}
              onRemove={() => {
                if (busy.current) return
                setDraft({ ...draft, scan: null })
                back()
              }}
              reading={
                scans.progress && {
                  ...scans.progress,
                  onStop: () => {
                    scans.stop()
                    setWaiting(STOPPING)
                  },
                }
              }
              status={status}
            />
          )
        }
      // falls through
      case 'add':
        return (
          <AddBook
            chosen={chosen && { name: chosen.name, onContinue: () => press(draft.pdf ? 'pages' : 'scan') }}
            onRead={(name, pages) => {
              if (busy.current) return
              setDraft({ ...draft, title: titleOf(name), pdf: { name, pages }, scan: null, from: '1', to: String(pages.length) })
              go('pages')
            }}
            onScan={opened.scans ? startScan : undefined}
            onPaste={() => press('paste')}
            status={status}
          />
        )
      case 'paste':
        return <PasteText {...details} />
      case 'scanned': {
        const { scan } = draft
        if (!scan) return showHome()
        const read = (chooseScans(draft) ?? []).map((number) => scan.read[scanKey(scan.language, number)]?.left_out ?? 0)
        return (
          <PasteText
            {...details}
            // Pasted text that was left on the other screen stays there.
            draft={{ ...draft, text: scan.text }}
            onChange={({ text, ...next }) => setDraft({ ...next, text: draft.text, scan: { ...scan, text } })}
            scanned={{ leftOut: read.reduce((sum, count) => sum + count, 0) }}
          />
        )
      }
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
        // The book was deleted in another tab.
        if (!page || !entry) return showHome()
        const { book, bookmark, open_challenges } = entry
        // Back leads here from a question about this page, and looking at it would count as help.
        if (mustStayHidden(library, page.book_id, page.page)) {
          return (
            <HiddenPage
              book={book}
              page={page.page}
              onContinue={() => void startRecall(book.book_id, page.page)}
              onShow={() => void openPage(book.book_id, page.page)}
              status={status}
            />
          )
        }
        return (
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
        )
      }
      case 'missed': {
        const book = findEntry(library, missed?.found.book_id)?.book
        if (!missed || !book) return showHome()
        return (
          <Missed
            book={book}
            missed={missed.found}
            language={missed.language}
            onAsk={(number) => void startRecall(book.book_id, number)}
            status={status}
          />
        )
      }
      case 'feedback': {
        const entry = findEntry(library, question?.book_id)
        if (!question || !result || !entry) return showHome()
        return (
          <Feedback
            question={question.question}
            questionLanguage={question.language}
            answer={answer}
            wasSpoken={wasSpoken}
            page={question.page}
            pageText={page?.text ?? ''}
            pageLanguage={page?.language ?? question.language}
            feedback={result}
            onTryAgain={() => press('recall')}
            onFix={() => {
              if (busy.current) return
              go('recall')
              setStart({ at: 'textarea' })
            }}
            onNext={nextPage === null ? undefined : () => void startRecall(question.book_id, nextPage)}
            onShowInBook={() => void showInBook(question)}
            missed={
              nextPage === null && entry.missed
                ? {
                    count: entry.missed,
                    countsAsHelp: entry.open_challenges.some(({ source_viewed }) => !source_viewed),
                    onPress: () => void openMissed(entry.book),
                  }
                : undefined
            }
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
      }
      case 'recall': {
        if (!question || !findEntry(library, question.book_id)) return showHome()
        const mayCheck = (consent?.text_assessment ?? false) && mayUse(question.book_id)
        const canReplace = library.replaceable_ids.includes(question.challenge_id)
        return (
          <Recall
            page={question.page}
            question={question.question}
            questionLanguage={question.language}
            hint={result?.hint ? { text: result.hint, language: result.language } : null}
            answer={answer}
            onAnswerChange={(text) => {
              setAnswer(text)
              setWasSpoken(false)
            }}
            sourceViewed={question.source_viewed}
            checking={[HEARING, CHECKING, WRITING].includes(waiting)}
            onCheck={() => check(question, mayCheck)}
            onShowInBook={() => void showInBook(question)}
            onReplace={canReplace ? () => replaceQuestion(question, mayUse(question.book_id)) : undefined}
            status={byVoice ? <Status waiting="" problem={null} action={null} /> : status}
            permission={consent && { allowed: mayCheck, onChange: () => ask(null) }}
            voice={
              !practice
                ? {
                    allowed: consent?.speech ?? false,
                    onAsk: () => ask(null),
                    onStart: () => {
                      setProblem(null)
                      setUnsent(null)
                    },
                    onRecorded: (pieces) => {
                      recordings.current += 1
                      void sendRecording(question, mayCheck, { number: recordings.current, pieces, words: [] })
                    },
                    onSendAgain: unsent && (() => void sendRecording(question, mayCheck, unsent)),
                    waiting: waiting !== '',
                    status: byVoice && status,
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

  const isDataScreen = screen === 'data' || screen === 'delete'
  return (
    <div data-busy={waiting ? true : undefined} className="contents">
      <Header
        notice={notice}
        onYourBooks={hasEnded || isDataScreen || screen === 'home' ? undefined : () => void showBooks()}
        onYourData={hasEnded || isDataScreen ? undefined : () => press('data')}
        onBack={hasEnded || screen === 'home' ? undefined : () => pressBack()}
      />
      {/* Nothing of the old session stays on the screen, because the server has deleted it. */}
      {hasEnded ? status : showScreen()}
    </div>
  )
}
