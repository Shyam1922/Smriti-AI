/** Shown before any button that opens the page of an open question, because
 *  opening it counts as help. Point the button's aria-describedby at `id`. */
export function HiddenPageNote({ id, page }: { id: string; page: number }) {
  return (
    <p id={id} className="text-soft">
      Page {page} is hidden until you finish its question. If you look at it, Smriti asks you again in 10 minutes, not
      tomorrow.
    </p>
  )
}
