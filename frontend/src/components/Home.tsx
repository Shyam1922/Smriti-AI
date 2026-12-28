import { useId, type ReactNode } from 'react'
import type { Book, LibraryEntry } from '../api/types'
import { reviewLabel } from '../lib/reviewTime'
import { isFirstVisit, listTasks, mustStayHidden, type Shelf, type Task } from '../lib/shelf'
import { HiddenPageNote } from './HiddenPageNote'
import { MissedButton } from './Missed'

/** The same limit as on the server. */
const MOST_BOOKS = 5

type HomeProps = {
  shelf: Shelf
  /** True when the student has just come back to the app. */
  greeting: boolean
  /** Starts the review of a page, or continues its open question. */
  onAnswer: (bookId: string, page: number) => void
  onRead: (bookId: string, page: number) => void
  /** Asks about the first page of the book that can have a question. */
  onTry: (book: Book) => void
  onDelete: (book: Book) => void
  onMissed: (book: Book) => void
  onAdd: () => void
  status?: ReactNode
}

const button = 'min-h-12 cursor-pointer rounded-full px-6'
const mainButton = `${button} bg-bottle text-white`
const otherButton = `${button} border-bottle border-2`

/** The first thing a new student sees. A returning one gets what to go on with, then every
 *  book. It never shows any text from a book. */
export function Home({ onTry, ...props }: HomeProps) {
  const { shelf, onAdd, status } = props
  if (!isFirstVisit(shelf)) return <Shelves {...props} />
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <h2 tabIndex={-1} className="text-2xl leading-snug font-medium outline-none">
          Remember what you read
        </h2>
        <p>Add a book. Smriti asks you about it, and you answer in your own words.</p>
        <button type="button" onClick={onAdd} className={mainButton}>
          Add a book
        </button>
      </div>
      <div className="flex flex-col gap-3">
        <h3 className="font-medium">Or try a sample</h3>
        {shelf.library.books.map(({ book }) => (
          <div key={book.book_id} className="border-edge flex flex-col gap-3 rounded-lg border p-4">
            <BookTitle book={book} kind="sample" />
            <button type="button" onClick={() => onTry(book)} className={otherButton}>
              Try it
            </button>
          </div>
        ))}
        {status}
      </div>
    </div>
  )
}

function Shelves({ shelf, greeting, onAnswer, onRead, onDelete, onMissed, onAdd, status }: Omit<HomeProps, 'onTry'>) {
  const tasks = listTasks(shelf)
  const { books } = shelf.library
  const isFull = books.filter(({ kind }) => kind === 'private').length >= MOST_BOOKS

  return (
    <div className="flex flex-col gap-6">
      <h2 tabIndex={-1} className="text-2xl leading-snug font-medium outline-none">
        {greeting ? 'Welcome back' : 'Your books'}
      </h2>

      {tasks.map((task, index) => (
        <TaskCard
          key={`${task.book.book_id} ${task.page}`}
          task={task}
          isFirst={index === 0}
          onAnswer={() => onAnswer(task.book.book_id, task.page)}
        />
      ))}
      {shelf.reviews.length === 0 && shelf.nextReview !== null && (
        <p className="text-soft">{reviewLabel(shelf.nextReview)}</p>
      )}
      <div className="-my-3">{status}</div>

      <div className="flex flex-col gap-3">
        {greeting && <h3 className="text-xl font-medium">Your books</h3>}
        <ul className="flex flex-col gap-3">
          {books.map((entry, index) => (
            <BookCard
              key={entry.book.book_id}
              entry={entry}
              isMain={tasks.length === 0 && index === 0}
              isHidden={(page) => mustStayHidden(shelf.library, entry.book.book_id, page)}
              onRead={(page) => onRead(entry.book.book_id, page)}
              onDelete={() => onDelete(entry.book)}
              onMissed={() => onMissed(entry.book)}
            />
          ))}
        </ul>
        {isFull ? (
          <p className="text-soft">You have {MOST_BOOKS} books of your own. Delete one to add another.</p>
        ) : (
          <button type="button" onClick={onAdd} className={otherButton}>
            Add a book
          </button>
        )}
      </div>
    </div>
  )
}

type TaskCardProps = { task: Task; isFirst: boolean; onAnswer: () => void }

function TaskCard({ task: { kind, question, book, page }, isFirst, onAnswer }: TaskCardProps) {
  const id = useId()
  const title = (
    <span lang={book.language} className="font-book">
      {book.title}
    </span>
  )
  return (
    <div className="border-edge flex flex-col gap-4 rounded-lg border p-4 wrap-anywhere">
      <p className="font-medium">{kind === 'review' ? 'Your review is due now' : 'You left a question open'}</p>
      {/* Tells several cards apart for a student who hears only the buttons. */}
      <div id={id} className="flex flex-col gap-1">
        {question ? (
          <>
            <p lang={question.language}>{question.question}</p>
            <p className="text-soft">
              {title}, page {page}
            </p>
          </>
        ) : (
          <p>
            Answer a question about {title}, page {page}, from memory.
          </p>
        )}
      </div>
      <button type="button" onClick={onAnswer} aria-describedby={id} className={isFirst ? mainButton : otherButton}>
        {kind === 'review' ? 'Start the review' : 'Continue the question'}
      </button>
    </div>
  )
}

function BookTitle({ id, book, kind }: { id?: string; book: Book; kind: LibraryEntry['kind'] }) {
  return (
    <>
      <p id={id} lang={book.language} className="font-book text-xl wrap-anywhere">
        {book.title}
      </p>
      <p className="text-soft">
        {kind === 'sample' ? 'Sample' : 'Added by you'} · {book.total_pages === 1 ? '1 page' : `${book.total_pages} pages`}
      </p>
    </>
  )
}

type BookCardProps = {
  entry: LibraryEntry
  isMain: boolean
  /** Whether opening this page would count as help for its open question. */
  isHidden: (page: number) => boolean
  onRead: (page: number) => void
  onDelete: () => void
  onMissed: () => void
}

function BookCard({ entry, isMain, isHidden, onRead, onDelete, onMissed }: BookCardProps) {
  const { book, kind, bookmark, open_challenges, missed = 0 } = entry
  const id = useId()
  const page = bookmark?.page ?? 1
  const hidden = isHidden(page)

  return (
    <li className="border-edge flex flex-col gap-3 rounded-lg border p-4">
      <div>
        <BookTitle id={`${id}-title`} book={book} kind={kind} />
        {bookmark && <p className="text-soft">Your place is saved on page {bookmark.page}.</p>}
      </div>
      {hidden && <HiddenPageNote id={`${id}-note`} page={page} />}
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => onRead(page)}
          aria-describedby={hidden ? `${id}-title ${id}-note` : `${id}-title`}
          className={`${isMain ? mainButton : otherButton} flex-1`}
        >
          {hidden ? `Show page ${page}` : bookmark ? `Read from page ${page}` : 'Read'}
        </button>
        {kind === 'private' && (
          <button
            type="button"
            onClick={onDelete}
            aria-describedby={`${id}-title`}
            className="min-h-12 cursor-pointer px-2 underline"
          >
            Delete
          </button>
        )}
      </div>
      {missed > 0 && (
        <MissedButton
          count={missed}
          countsAsHelp={open_challenges.some(({ source_viewed }) => !source_viewed)}
          onPress={onMissed}
        />
      )}
    </li>
  )
}
