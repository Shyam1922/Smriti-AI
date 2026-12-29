import { useId } from 'react'
import type { Book } from '../api/types'
import { ClothPattern, MOTIFS } from './Cloth'

/** Always the same print for the same book. */
function printOf(bookId: string) {
  let sum = 0
  for (const character of bookId) sum = (sum * 31 + (character.codePointAt(0) ?? 0)) % 9973
  return sum % MOTIFS
}

/** A printed cover, so a book can be recognised at a glance. */
export function Cover({ book, showTitle = false }: { book: Book; showTitle?: boolean }) {
  const id = useId()
  return (
    <span className="border-bottle relative block aspect-3/4 w-full overflow-hidden rounded-l-md rounded-r-2xl border-l-8">
      <svg aria-hidden="true" className="absolute inset-0 size-full">
        <defs>
          <ClothPattern id={id} motif={printOf(book.book_id)} scale={1.25} />
        </defs>
        <rect width="100%" height="100%" fill={`url(#${id})`} />
      </svg>
      {showTitle && (
        <span className="bg-leaf absolute right-0 bottom-4 left-2 px-3 py-2">
          <span lang={book.language} className="font-book line-clamp-4 text-lg leading-snug wrap-anywhere">
            {book.title}
          </span>
        </span>
      )}
    </span>
  )
}
