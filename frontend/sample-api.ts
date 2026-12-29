import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import assistedRetry from '../contracts/fixtures/v0.3/assisted-retry.json' with { type: 'json' }
import challenge from '../contracts/fixtures/v0.3/challenge.json' with { type: 'json' }
import errors from '../contracts/fixtures/v0.3/errors.json' with { type: 'json' }
import openingNew from '../contracts/fixtures/v0.3/opening-new.json' with { type: 'json' }
import partialAnswer from '../contracts/fixtures/v0.3/partial-answer.json' with { type: 'json' }
import pageOne from '../contracts/fixtures/v0.3/sample-page-one.json' with { type: 'json' }
import pageTwo from '../contracts/fixtures/v0.3/sample-page.json' with { type: 'json' }
import sessionCreated from '../contracts/fixtures/v0.3/session-created.json' with { type: 'json' }
import successfulRetry from '../contracts/fixtures/v0.3/successful-retry.json' with { type: 'json' }
import transcript from '../contracts/fixtures/v0.3/transcript.json' with { type: 'json' }
import scenarios from '../contracts/fixtures/v0.4/scenarios.json' with { type: 'json' }
import type {
  Book,
  Bookmark,
  Challenge,
  MissedItem,
  ScannedPage,
  ShownAnswer,
  SpokenQuestion,
} from './src/api/types.ts'
import { SAMPLE_RATE, wavBytes } from './src/lib/wav.ts'

/* Stands in for the backend, so the app can be tried without one. The sample
   book gives the approved examples. Questions and feedback about a student's own
   chapter are always the same: nothing reads the chapter or the answer, nothing
   is sent anywhere, and everything is forgotten when it stops. A review is due as
   long after the answer as in the examples, counted from now. */

type Reply = { status: number; body?: unknown; sound?: Uint8Array<ArrayBuffer> }
type Input = Partial<{
  text_assessment: boolean
  speech: boolean
  chapter_processing: boolean
  title: string
  text: string
  book_id: string
  page: number
  review_of: string | null
  challenge_id: string
  client_request_id: string
  attempt_id: string
  source_viewed: boolean
  language: string
}>

type StoredBook = { book: Book; pages: string[][]; bookmark: Bookmark | null }
type Question = Challenge & {
  book_id: string
  page: number
  isReview: boolean
  answered: boolean
  closed: boolean
}
type Review = { challenge_id: string; book_id: string; page: number; due: number }

const OWN_QUESTIONS = [
  'What are the two main points on this page?',
  'How would you explain this page to a friend?',
]
const OWN_HINT = 'What else does this page tell you?'
/** The question of the sample book in two languages. In the others, only the code of the language is added. */
const TRANSLATED: Record<string, string> = {
  hi: 'बीज बैंक भंडारण की स्थिति को नियंत्रित क्यों करते हैं और बीजों की जाँच भी क्यों करते हैं?',
  ta: 'விதை வங்கிகள் சேமிப்பு நிலைகளை ஏன் கட்டுப்படுத்துகின்றன, விதைகளை ஏன் சோதிக்கின்றன?',
}
const OWN_ANSWERS = ['The first point of this page, in simple words.', 'The second point of this page, in simple words.']
const SAMPLE_ANSWERS = ['Storage slows ageing or keeps seeds usable longer.', 'Tests check whether seeds can still grow.']
const PAGE_LIMIT = 1200
const SAMPLE_SUMMARY = 'Staff test stored seeds to see if they still sprout. If too few do, they grow a fresh crop.'
const OWN_SUMMARY = 'Here Smriti explains the ideas you missed in a few short sentences.'

/** The stand-in can't read, so every scanned page has the same text. */
const SCANNED: ScannedPage = {
  text: 'Roots take in water from the soil.\n\nThe stem carries the water up to the leaves.',
  left_out: 1,
}

const ok = (body: unknown): Reply => ({ status: 200, body })
const length = (text: string) => Array.from(text).length

/** The approved example of an error, with its HTTP status. */
export function approvedError(code: string): { status: number; body: unknown } {
  for (const { status, response } of [...errors.cases, ...scenarios.cases]) {
    if ('error' in response && response.error?.code === code) return { status, body: response }
  }
  throw new Error(`no approved example for ${code}`)
}
const refuse = approvedError

/** Three soft notes, because the stand-in can't speak. */
function tune() {
  const samples = Float32Array.from({ length: SAMPLE_RATE * 1.5 }, (_, index) => {
    const time = index / SAMPLE_RATE
    const note = [392, 494, 587][Math.floor(time * 2)] ?? 0
    return 0.2 * Math.sin(2 * Math.PI * note * time) * (1 - ((time * 2) % 1))
  })
  return wavBytes(samples)
}

/** A shorter version of the real rules in backend/app/documents. */
function splitPages(text: string) {
  const pages: string[][] = []
  let size = PAGE_LIMIT
  const ends = /(?<=[.!?।॥]["'”’)]*\s+|\n[ \t]*\n\s*)(?=\S)|(?<=\n[ \t]*)(?=(?:[-*•]|\d+[.)])[ \t])/
  for (const segment of text.split(ends)) {
    if (size + length(segment) > PAGE_LIMIT) {
      pages.push([])
      size = 0
    }
    pages.at(-1)?.push(segment)
    size += length(segment)
  }
  return pages
}

const emptySession = () => ({
  consent: null as { text_assessment?: boolean; speech?: boolean } | null,
  chapters: null as boolean | null,
  /** The stored pages of the sample are never split. */
  books: new Map<string, StoredBook>([['seed', { book: openingNew.response.book, pages: [], bookmark: null }]]),
  /** Book IDs, the last used one first. */
  recent: [] as string[],
  questions: [] as Question[],
  /** At most one for each page, named by the question that was graded last. */
  reviews: [] as Review[],
  results: new Map<string | undefined, Reply>(),
  /** The last feedback about each page, by book and page. */
  graded: new Map<string, MissedItem & { book_id: string }>(),
  attempts: new Map<string | undefined, string>(),
  /** What each activity ID made: a book or a question. */
  made: new Map<string, string>(),
  added: 0,
  asked: 0,
})
type Session = ReturnType<typeof emptySession>

const wire = ({ challenge_id, question, language, source_viewed }: Question): Challenge => ({
  challenge_id,
  question,
  language,
  source_viewed,
})
const located = (question: Question) => ({ ...wire(question), book_id: question.book_id, page: question.page })

const canReplace = ({ book_id, answered, isReview, closed }: Question) =>
  book_id !== 'seed' && !answered && !isReview && !closed

function use(session: Session, bookId: string, id: string | null) {
  if (id) session.recent = [bookId, ...session.recent.filter((other) => other !== bookId)]
}

/** What the last answers about this book missed, in page order. */
const listMissed = ({ graded }: Session, bookId: string): MissedItem[] =>
  [...graded.values()]
    .filter(({ book_id }) => book_id === bookId)
    .map(({ page, question, question_language, ideas }) => ({
      page,
      question,
      question_language,
      ideas: ideas.filter(({ status }) => status === 'missing' || status === 'contradicted'),
    }))
    .filter(({ ideas }) => ideas.length > 0)
    .toSorted((a, b) => a.page - b.page)

function listBooks(session: Session) {
  const { books, recent, questions, chapters } = session
  const place = (id: string) => (recent.includes(id) ? recent.indexOf(id) : recent.length)
  const ids = [...books.keys()].toSorted((a, b) => place(a) - place(b) || (a < b ? -1 : 1))
  const open = questions.filter(({ closed }) => !closed)
  return {
    books: ids.map((id) => ({
      book: books.get(id)?.book,
      kind: id === 'seed' ? 'sample' : 'private',
      bookmark: books.get(id)?.bookmark,
      open_challenges: open
        .filter(({ book_id }) => book_id === id)
        .toSorted((a, b) => a.page - b.page)
        .map(located),
      missed: listMissed(session, id).reduce((sum, { ideas }) => sum + ideas.length, 0),
    })),
    chapter_processing: chapters,
    replaceable_ids: open.filter(canReplace).map(({ challenge_id }) => challenge_id).toSorted(),
  }
}

/** The first two parts of the page. The first answer always has only the first one. */
function ownFeedback(question: Question, parts: string[], isComplete: boolean) {
  let start = 0
  const ideas = parts.slice(0, 2).map((part, index) => {
    const from = start + length(part) - length(part.trimStart())
    const excerpt = part.trim()
    start += length(part)
    const covered = isComplete || index === 0
    return {
      idea_id: `idea-${index + 1}`,
      status: covered ? 'covered' : 'missing',
      message: covered ? `You explained the ${index ? 'second' : 'first'} point.` : 'This idea is missing.',
      evidence: { page: question.page, start: from, end: from + length(excerpt), excerpt },
    }
  })
  return { language: 'en', result: isComplete ? 'complete' : 'partial', ideas, hint: isComplete ? null : OWN_HINT, retry_allowed: !isComplete }
}

/** `now` gives the time in milliseconds. Tests pass their own clock. */
export function createSampleApi(now = Date.now) {
  let session: Session | null = null

  const ask = (current: Session, bookId: string, page: number, more: Partial<Question>): Question => {
    current.asked += 1
    const question = {
      ...challenge.response,
      challenge_id: `q${current.asked}`,
      source_viewed: false,
      book_id: bookId,
      page,
      isReview: false,
      answered: false,
      closed: false,
      ...more,
    }
    current.questions.push(question)
    return question
  }

  /** `path` comes after /api/v1, and `id` is the activity ID. */
  return (method: string, path: string, input: Input = {}, id: string | null = null): Reply => {
    const route = `${method} ${path.split('?')[0]}`
    if (route === 'POST /sessions') {
      const status = session ? 200 : 201
      session ??= emptySession()
      return { status, body: { ...sessionCreated.response, consent: session.consent, scans: true } }
    }
    if (route === 'DELETE /sessions/current') {
      session = null
      return { status: 204 }
    }
    if (!session) return refuse('session_expired')

    const { books, questions, reviews, made } = session
    const [, area, target = '', action, last] = path.split('/')
    const stored = books.get(target)

    /** What this ID made before, or undefined if it is new. */
    const replay = (): Reply | undefined => {
      const earlier = questions.find(({ challenge_id }) => challenge_id === made.get(id ?? ''))
      return earlier && (earlier.closed ? refuse('challenge_closed') : ok(wire(earlier)))
    }

    switch (route) {
      case 'PUT /sessions/current/consent':
        session.consent = { text_assessment: input.text_assessment, speech: input.speech }
        return ok(session.consent)

      case 'PUT /sessions/current/chapter-consent':
        if (!id) return refuse('invalid_input')
        session.chapters = input.chapter_processing ?? false
        return ok({ chapter_processing: session.chapters })

      case 'GET /books':
        return ok(listBooks(session))

      case 'POST /books': {
        const { client_request_id, title = '', text = '' } = input
        if (!id || id !== client_request_id || !title.trim() || !text.trim()) return refuse('invalid_input')
        if (length(title) > 80 || length(text) > 600_000) return refuse('invalid_input')
        const earlier = made.get(id)
        if (earlier) {
          const same = books.get(earlier)
          return same ? ok(same.book) : refuse('request_conflict')
        }
        if (books.size > 5) return refuse('book_limit')
        session.added += 1
        const book_id = `b${session.added}`
        const pages = splitPages(text)
        const book = { book_id, title, language: 'und', total_pages: pages.length }
        books.set(book_id, { book, pages, bookmark: null })
        made.set(id, book_id)
        use(session, book_id, id)
        return { status: 201, body: book }
      }

      case 'GET /reader/open': {
        const [first] = listBooks(session).books
        const open = questions.findLast(({ closed }) => !closed)
        const due_at = reviews.length ? new Date(Math.min(...reviews.map(({ due }) => due))).toISOString() : null
        return ok({
          book: first?.book,
          bookmark: first?.bookmark,
          due_reviews: reviews
            .filter(({ due }) => due <= now())
            .toSorted((a, b) => a.due - b.due)
            .map(({ due, ...review }) => ({ ...review, due_at: new Date(due).toISOString() })),
          next_review_at: due_at,
          open_challenge: open ? located(open) : null,
        })
      }

      case 'POST /challenges': {
        const { book_id = '', page = 0, review_of } = input
        const book = books.get(book_id)
        if (!book) return refuse('not_found')
        const isOwn = book_id !== 'seed'
        if (isOwn && !id) return refuse('invalid_input')
        if (isOwn ? (book.pages[page - 1]?.length ?? 0) < 2 : page !== 2) return refuse('not_found')
        const earlier = isOwn && replay()
        if (earlier) return earlier

        const onPage = questions.filter((question) => question.book_id === book_id && question.page === page)
        const open = onPage.find(({ closed }) => !closed)
        if (review_of) {
          const isDue = reviews.some(({ challenge_id, due }) => challenge_id === review_of && due <= now())
          if (!isDue) return refuse('review_not_due')
        }
        use(session, book_id, id)
        if (open && open.challenge_id !== review_of) return ok(wire(open))

        // Starting a review closes the question it repeats, even a half answered one.
        const written = onPage.at(-1)
        if (isOwn && !written && !session.chapters) return refuse('consent_required')
        if (open) open.closed = true
        const own = { question: written?.question ?? OWN_QUESTIONS[0] }
        const next = ask(session, book_id, page, { ...(isOwn && own), isReview: written !== undefined })
        if (isOwn && id) made.set(id, next.challenge_id)
        return { status: 201, body: wire(next) }
      }

      case 'POST /attempts': {
        const question = questions.find(({ challenge_id }) => challenge_id === input.challenge_id)
        if (!question) return refuse('not_found')
        const earlier = session.results.get(input.client_request_id)
        if (earlier) return earlier
        const isOwn = question.book_id !== 'seed'
        if (!session.consent?.text_assessment || (isOwn && !session.chapters)) return refuse('consent_required')
        if (question.closed) return refuse('challenge_closed')

        // The first answer is always partly right, and the second is always complete.
        const assisted = question.source_viewed || input.source_viewed
        const example = !question.answered ? partialAnswer : assisted ? assistedRetry : successfulRetry
        const isComplete = question.answered
        question.closed = isComplete
        question.answered = true
        const { assessed_at, next_review_at } = example.response
        const due = now() + Date.parse(next_review_at) - Date.parse(assessed_at)
        const { challenge_id, book_id, page } = question
        session.reviews = [
          ...reviews.filter((review) => review.book_id !== book_id || review.page !== page),
          { challenge_id, book_id, page, due },
        ]
        const parts = books.get(book_id)?.pages[page - 1] ?? []
        const attempt_id = isOwn ? `own-${session.attempts.size + 1}` : example.response.attempt_id
        const feedback = isOwn ? ownFeedback(question, parts, isComplete) : example.response
        session.graded.set(`${book_id} ${page}`, {
          book_id,
          page,
          question: question.question,
          question_language: question.language,
          ideas: feedback.ideas as MissedItem['ideas'],
        })
        const result = ok({
          ...feedback,
          attempt_id,
          challenge_id,
          assessed_at: new Date(now()).toISOString(),
          next_review_at: new Date(due).toISOString(),
        })
        session.results.set(input.client_request_id, result)
        session.attempts.set(attempt_id, book_id)
        return result
      }

      case 'POST /scans/pages':
        return id ? ok(SCANNED) : refuse('invalid_input')

      case 'POST /speech/transcribe':
        return session.consent?.speech ? ok(transcript.response) : refuse('consent_required')

      case 'POST /speech/synthesize': {
        const bookId = session.attempts.get(input.attempt_id)
        if (!bookId || !books.has(bookId)) return refuse('not_found')
        const allowed = session.consent?.speech && (bookId === 'seed' || session.chapters)
        return allowed ? { status: 200, sound: tune() } : refuse('consent_required')
      }
    }

    if (area === 'books' && action === 'pages' && method === 'GET') {
      const page = Number(last)
      const sample = [pageOne, pageTwo][page - 1]
      const parts = stored?.pages[page - 1]
      if (target === 'seed' ? !sample : !parts) return refuse('not_found')
      use(session, target, id)
      if (!parts) return ok(sample?.response)
      const { total_pages, language } = stored?.book ?? {}
      return ok({ book_id: target, page, total_pages, language, text: parts.join(''), recall_available: parts.length > 1 })
    }

    if (area === 'books' && action === 'missed' && method === 'POST') {
      if (!id || !input.language) return refuse('invalid_input')
      if (!stored) return refuse('not_found')
      const items = listMissed(session, target)
      for (const question of questions) {
        const isListed = question.book_id === target && items.some(({ page }) => page === question.page)
        if (isListed && !question.closed) question.source_viewed = true
      }
      const allowed = session.consent?.text_assessment && (target === 'seed' || session.chapters)
      const text = target === 'seed' ? SAMPLE_SUMMARY : OWN_SUMMARY
      // The stand-in writes only English, whatever was asked for.
      const summary = allowed && items.length > 0 ? text : null
      use(session, target, id)
      return ok({ book_id: target, items, summary, summary_language: summary && 'en' })
    }

    if (area === 'books' && !action && method === 'DELETE') {
      if (!id) return refuse('invalid_input')
      if (target === 'seed' || !stored) return refuse('not_found')
      books.delete(target)
      session.recent = session.recent.filter((other) => other !== target)
      session.questions = questions.filter(({ book_id }) => book_id !== target)
      session.reviews = reviews.filter(({ book_id }) => book_id !== target)
      session.graded = new Map([...session.graded].filter(([, { book_id }]) => book_id !== target))
      return { status: 204 }
    }

    if (area === 'bookmarks' && method === 'PUT') {
      if (!stored || !input.page) return refuse('not_found')
      stored.bookmark = { book_id: target, page: input.page }
      use(session, target, id)
      return ok(stored.bookmark)
    }

    const question = area === 'challenges' ? questions.find(({ challenge_id }) => challenge_id === target) : undefined
    if (question && action === 'source-view' && method === 'PUT') {
      if (question.closed && !question.source_viewed) return refuse('challenge_closed')
      question.source_viewed = true
      return ok({ source_viewed: true })
    }
    if (question && action === 'answer' && method === 'POST') {
      if (!id) return refuse('invalid_input')
      const isOwn = question.book_id !== 'seed'
      const parts = books.get(question.book_id)?.pages[question.page - 1] ?? []
      const { ideas } = isOwn ? ownFeedback(question, parts, true) : partialAnswer.response
      if (!question.closed) question.source_viewed = true
      use(session, question.book_id, id)
      const shown: ShownAnswer = {
        challenge_id: target,
        ideas: ideas.map(({ idea_id, evidence }, index) => ({
          idea_id,
          answer: (isOwn ? OWN_ANSWERS : SAMPLE_ANSWERS)[index] ?? '',
          evidence,
        })),
      }
      return ok(shown)
    }
    if (question && action === 'listen' && method === 'POST') {
      if (!id || !input.language) return refuse('invalid_input')
      const isOwn = question.book_id !== 'seed'
      if (!session.consent?.speech || (isOwn && !session.chapters)) return refuse('consent_required')
      use(session, question.book_id, id)
      const translated = (!isOwn && TRANSLATED[input.language]) || `${question.question} (${input.language})`
      const spoken: SpokenQuestion = {
        challenge_id: target,
        language: input.language,
        question: input.language === question.language ? question.question : translated,
        audio: Buffer.from(tune()).toString('base64'),
      }
      return ok(spoken)
    }
    if (question && action === 'replace' && method === 'POST') {
      if (!id) return refuse('invalid_input')
      const earlier = replay()
      if (earlier) return earlier
      if (question.closed) return refuse('challenge_closed')
      if (!canReplace(question)) return refuse('replacement_unavailable')
      if (!session.chapters) return refuse('consent_required')
      question.closed = true
      const { book_id, page, source_viewed } = question
      const text = OWN_QUESTIONS.find((other) => other !== question.question)
      const next = ask(session, book_id, page, { ...(text && { question: text }), source_viewed })
      made.set(id, next.challenge_id)
      use(session, book_id, id)
      return { status: 201, body: wire(next) }
    }
    return refuse('not_found')
  }
}

/** Answers /api/v1 while `npm run dev` runs. It is never part of a build. */
export function sampleApi(): Plugin {
  return {
    name: 'smriti-sample-api',
    apply: 'serve',
    config: () => ({ define: { 'import.meta.env.VITE_SAMPLE_DATA': 'true' } }),
    configureServer({ middlewares }) {
      const answer = createSampleApi()
      const handle = async (request: IncomingMessage, response: ServerResponse) => {
        const isJson = request.headers['content-type'] === 'application/json'
        const id = request.headers['x-activity-id']
        let text = ''
        // A recording is received and dropped. Nothing listens to it.
        for await (const chunk of request) if (isJson) text += chunk
        const input: Input = text ? JSON.parse(text) : {}
        const url = request.url ?? ''
        const { status, body, sound } = answer(request.method ?? '', url, input, typeof id === 'string' ? id : null)
        // Sarvam takes a few seconds, so the waiting messages can be seen here too.
        const isWritten = status === 201 && (url.endsWith('/replace') || input.book_id?.startsWith('b'))
        if (isWritten || /^.(attempts|speech|scans)|.missed$/.test(url)) await new Promise((done) => setTimeout(done, 1500))
        response.writeHead(status, {
          'Content-Type': sound ? 'audio/wav' : 'application/json',
          'Cache-Control': 'no-store',
        })
        response.end(sound ?? (body === undefined ? undefined : JSON.stringify(body)))
      }
      middlewares.use('/api/v1', (request, response, next) => {
        handle(request, response).catch(next)
      })
    },
  }
}
