/** Shown before any button that opens the page of an open question, because
 *  opening it counts as help. Point the button's aria-describedby at `id`. */
export function HiddenPageNote({ id, page }: { id: string; page: number }) {
  return (
    <p id={id} className="text-soft">
      Page {page} is hidden while its question is open. If you open it, a correct answer may be reviewed in 10 minutes
      instead of 24 hours.
    </p>
  )
}
