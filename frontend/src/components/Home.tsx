import { useId, type ReactNode } from 'react'
import type { Book } from '../api/types'
import { reviewLabel } from '../lib/reviewTime'
import { isFirstVisit, isFull, listTasks, type Shelf, type Task } from '../lib/shelf'
import { Cover } from './Cover'
import { HowItWorks } from './HowItWorks'
import { between, heading, Icon, mainButton, otherButton, Row } from './ui'

type HomeProps = {
  shelf: Shelf
  /** Starts the review of a page, or continues its open question. */
  onAnswer: (bookId: string, page: number) => void
  onRead: (bookId: string, page: number) => void
  onAdd: () => void
  status?: ReactNode
}

/** The first thing a new student sees. A returning one gets the one thing to do next, then
 *  what comes after it. It never shows any text from a book. */
export function Home(props: HomeProps) {
  return isFirstVisit(props.shelf) ? <Welcome {...props} /> : <Today {...props} />
}

function Welcome({ shelf, onRead, onAdd, status }: HomeProps) {
  const sample = shelf.library.books[0]?.book
  return (
    <div className="flex flex-col gap-6">
      <h2 tabIndex={-1} className={heading}>
        Read it. Then say it in your own words.
      </h2>
      <HowItWorks />
      <div className="flex flex-col gap-3">
        {/* The sample opens at its first page, because nobody can answer about a page they haven't read. */}
        {sample && (
          <button type="button" onClick={() => onRead(sample.book_id, 1)} className={mainButton}>
            Try it with a sample page
          </button>
        )}
        <button type="button" onClick={onAdd} className={otherButton}>
          <Icon name="add" />
          Use my own book
        </button>
        {status}
      </div>
      <p className="text-soft">
        The sample is {sample?.total_pages === 1 ? 'one short page' : `${sample?.total_pages} short pages`}. You can answer
        in English, Hindi, Hinglish and more.
      </p>
    </div>
  )
}

function Today({ shelf, onAnswer, onRead, onAdd, status }: HomeProps) {
  const [now, ...later] = listTasks(shelf)
  const { books } = shelf.library
  /** The book used last comes first. One with a task is already on this screen. */
  const reading = books.find(({ book, bookmark }) => (bookmark || !now) && !(now && now.book.book_id === book.book_id))
  const place = reading?.bookmark?.page ?? 1

  return (
    <div className="flex flex-col gap-6">
      <h2 tabIndex={-1} className={heading}>
        {now ? 'Do this now' : 'Keep reading'}
      </h2>
      {now ? (
        <TaskCard task={now} onAnswer={() => onAnswer(now.book.book_id, now.page)} />
      ) : (
        reading && (
          <Card book={reading.book} line={`Page ${place} of ${reading.book.total_pages}`}>
            {(id) => (
              <button type="button" onClick={() => onRead(reading.book.book_id, place)} aria-describedby={id} className={mainButton}>
                <Icon name="read" />
                Read
              </button>
            )}
          </Card>
        )
      )}
      <div className={between}>{status}</div>

      {shelf.reviews.length === 0 && shelf.nextReview !== null && (
        <p className="flex gap-2">
          <Icon name="time" />
          {reviewLabel(shelf.nextReview)}.
        </p>
      )}

      {now && (later.length > 0 || reading) && (
        <section aria-labelledby="then">
          <h3 id="then" className="text-xl font-semibold">
            Then
          </h3>
          <ul className="divide-edge flex flex-col divide-y">
            {later.map(({ kind, book, page }) => (
              <li key={`${book.book_id} ${page}`}>
                <Row
                  icon={kind === 'review' ? 'again' : 'help'}
                  label={kind === 'review' ? REVIEW : OPEN}
                  note={<Place book={book} page={page} />}
                  onPress={() => onAnswer(book.book_id, page)}
                />
              </li>
            ))}
            {reading && (
              <li>
                <Row
                  icon="read"
                  label="Keep reading"
                  note={<Place book={reading.book} page={place} />}
                  onPress={() => onRead(reading.book.book_id, place)}
                />
              </li>
            )}
          </ul>
        </section>
      )}

      {!isFull(shelf) && (
        <button type="button" onClick={onAdd} className={otherButton}>
          <Icon name="add" />
          Add a book
        </button>
      )}
    </div>
  )
}

const Place = ({ book, page }: { book: Book; page: number }) => (
  <>
    <span lang={book.language}>{book.title}</span>, page {page}
  </>
)

const REVIEW = 'Check what you still remember'
const OPEN = 'Finish your question'

function TaskCard({ task: { kind, question, book, page }, onAnswer }: { task: Task; onAnswer: () => void }) {
  return (
    <Card book={book} line={`Page ${page}`} title={kind === 'review' ? REVIEW : OPEN} question={question}>
      {(id) => (
        <button type="button" onClick={onAnswer} aria-describedby={id} className={mainButton}>
          {kind === 'review' ? 'Start' : 'Continue the question'}
        </button>
      )}
    </Card>
  )
}

type CardProps = {
  book: Book
  line: string
  title?: string
  question?: Task['question']
  /** Gets the ID of the words that say what its button is for. */
  children: (id: string) => ReactNode
}

function Card({ book, line, title, question, children }: CardProps) {
  const id = useId()
  return (
    <div className="flex flex-col gap-4 rounded-3xl bg-white p-4">
      <div className="flex items-center gap-4">
        <span className="w-20 shrink-0">
          <Cover book={book} />
        </span>
        <div id={id} className="flex min-w-0 flex-col gap-1 wrap-anywhere">
          {title && <p className="text-xl leading-snug font-semibold">{title}</p>}
          {question && <p lang={question.language}>{question.question}</p>}
          <p lang={book.language} className={title ? 'text-soft font-book' : 'font-book text-xl leading-snug'}>
            {book.title}
          </p>
          <p className="text-soft">{line}</p>
        </div>
      </div>
      {children(id)}
    </div>
  )
}
