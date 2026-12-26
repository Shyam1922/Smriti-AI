type HeaderProps = {
  /** Shown under the name on every screen, for example to say that this is sample data. */
  notice?: string | undefined
  /** Left out where there is no data to show yet, or the student is already there. */
  onYourData?: (() => void) | undefined
}

export function Header({ notice, onYourData }: HeaderProps) {
  return (
    <header className="flex flex-col gap-4">
      <div className="border-edge flex min-h-16 items-center justify-between gap-4 border-b pb-2">
        <h1 className="font-book text-3xl leading-normal">
          <span lang="hi" aria-hidden="true">
            स्मृति
          </span>
          <span className="sr-only">Smriti</span>
        </h1>
        {onYourData && (
          <button type="button" onClick={onYourData} className="min-h-12 cursor-pointer underline">
            Your data
          </button>
        )}
      </div>
      {notice && <p className="text-soft">{notice}</p>}
    </header>
  )
}
