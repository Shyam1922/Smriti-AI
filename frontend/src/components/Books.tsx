import { useId, type ReactNode } from 'react'
import type { Book, LibraryEntry } from '../api/types'
import { isFull, MOST_BOOKS, type Shelf } from '../lib/shelf'
import { Cover } from './Cover'
import { HiddenPageNote } from './HiddenPageNote'
import { MissedButton } from './Missed'
import { between, heading, Icon, mainButton, otherButton, quietButton, Row, Top } from './ui'

const pagesOf = ({ total_pages }: Book) => (total_pages === 1 ? '1 page' : `${total_pages} pages`)

type BooksProps = {
  shelf: Shelf
  onOpen: (book: Book) => void
  onAdd: () => void
  status?: ReactNode
}

/** Every book as its cover. */
export function Books({ shelf, onOpen, onAdd, status }: BooksProps) {
  return (
    <div className="flex flex-col gap-6">
      <h2 tabIndex={-1} className={heading}>
        My books
      </h2>
      {isFull(shelf) && <p>You have {MOST_BOOKS} books of your own. Delete one to add another.</p>}
      <div className={between}>{status}</div>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3">
        {shelf.library.books.map(({ book, kind }) => (
          <li key={book.book_id}>
            <button type="button" onClick={() => onOpen(book)} className="flex w-full cursor-pointer flex-col gap-2 text-left">
              <Cover book={book} showTitle />
              <span className="text-soft">
                {kind === 'sample' && 'Sample, '}
                {pagesOf(book)}
              </span>
            </button>
          </li>
        ))}
        {!isFull(shelf) && (
          <li>
            <button
              type="button"
              onClick={onAdd}
              className="border-soft hover:bg-mist flex aspect-3/4 w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-l-md rounded-r-2xl border-2 border-dashed font-semibold"
            >
              <Icon name="add" />
              Add a book
            </button>
          </li>
        )}
      </ul>
    </div>
  )
}

type BookMenuProps = {
  entry: LibraryEntry
  /** Whether opening this page would count as help for its open question. */
  isHidden: (page: number) => boolean
  onRead: (page: number) => void
  /** Continues the open question about this page. */
  onAnswer: (page: number) => void
  /** Asks about the first page from here on that can have a question. */
  onAsk: (page: number) => void
  onMissed: () => void
  onDelete: () => void
  status?: ReactNode
}

/** Everything the student can do with one book. */
export function BookMenu({ entry, isHidden, onRead, onAnswer, onAsk, onMissed, onDelete, status }: BookMenuProps) {
  const id = useId()
  const { book, kind, bookmark, open_challenges, missed = 0 } = entry
  const page = bookmark?.page ?? 1
  const hidden = isHidden(page)

  return (
    <div className="flex flex-1 flex-col gap-6 pb-6">
      <Top>
        <p className="text-lg">My books</p>
      </Top>
      <div className="flex items-end gap-5">
        <span className="w-32 shrink-0">
          <Cover book={book} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 lang={book.language} tabIndex={-1} className="font-book text-3xl leading-tight wrap-anywhere outline-none">
            {book.title}
          </h2>
          <p className="text-soft mt-1">
            {kind === 'sample' && 'Sample, '}
            {pagesOf(book)}
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        {hidden ? (
          <>
            <button type="button" onClick={() => onAnswer(page)} className={mainButton}>
              Continue the question
            </button>
            <HiddenPageNote id={id} page={page} />
            <button type="button" onClick={() => onRead(page)} aria-describedby={id} className={otherButton}>
              Show page {page}
            </button>
          </>
        ) : (
          <button type="button" onClick={() => onRead(page)} className={mainButton}>
            <Icon name="read" />
            {bookmark ? `Read from page ${page}` : 'Read'}
          </button>
        )}
        {status}
      </div>
      <ul className="divide-edge -mt-6 flex flex-col divide-y">
        {!hidden && (
          <li>
            <Row icon="help" label="Ask me a question" onPress={() => onAsk(page)} />
          </li>
        )}
        {missed > 0 && (
          <li>
            <MissedButton
              count={missed}
              countsAsHelp={open_challenges.some(({ source_viewed }) => !source_viewed)}
              onPress={onMissed}
            />
          </li>
        )}
      </ul>
      {kind === 'private' && (
        <button type="button" onClick={onDelete} className={`${quietButton} self-start`}>
          <Icon name="delete" />
          Delete this book
        </button>
      )}
    </div>
  )
}
