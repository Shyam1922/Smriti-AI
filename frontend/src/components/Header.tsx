type HeaderProps = {
  /** Shown under the name on every screen, for example to say that this is sample data. */
  notice?: string | undefined
  /** Left out on the screen with the books, and before they are loaded. */
  onYourBooks?: (() => void) | undefined
  /** Left out where there is no data to show yet, or the student is already there. */
  onYourData?: (() => void) | undefined
}

const link = 'min-h-12 cursor-pointer underline'

export function Header({ notice, onYourBooks, onYourData }: HeaderProps) {
  return (
    <header className="flex flex-col gap-4">
      <div className="border-edge flex min-h-16 flex-wrap items-center justify-between gap-x-4 border-b pb-2">
        <h1 className="font-book text-3xl leading-normal">
          <span lang="hi" aria-hidden="true">
            स्मृति
          </span>
          <span className="sr-only">Smriti</span>
        </h1>
        <div className="flex gap-4">
          {onYourBooks && (
            <button type="button" onClick={onYourBooks} className={link}>
              Your books
            </button>
          )}
          {onYourData && (
            <button type="button" onClick={onYourData} className={link}>
              Your data
            </button>
          )}
        </div>
      </div>
      {notice && <p className="text-soft">{notice}</p>}
    </header>
  )
}
