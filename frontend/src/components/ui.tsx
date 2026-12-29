import { createContext, use, useId, type ReactNode } from 'react'

const button =
  'flex min-h-14 cursor-pointer items-center justify-center gap-2.5 rounded-2xl px-5 py-2 text-center text-lg leading-snug wrap-anywhere aria-disabled:cursor-default aria-disabled:opacity-60'

/** The yellow button is always the next step, so no screen shows two of them at once. */
export const mainButton = `${button} bg-marigold mb-1.5 font-semibold shadow-[0_5px_0_var(--color-bottle)] active:translate-y-1 active:shadow-[0_1px_0_var(--color-bottle)]`
export const otherButton = `${button} border-bottle border-2 bg-white font-medium`
export const quietButton =
  'hover:bg-mist flex min-h-12 cursor-pointer items-center gap-2 rounded-xl px-2 font-medium aria-disabled:cursor-default aria-disabled:opacity-60'
export const heading = 'text-[1.75rem] leading-tight font-semibold text-balance outline-none sm:text-3xl'
/** Around a status between two parts of a screen. Its empty line takes no extra room, and a problem gets its own. */
export const between = '-my-5 has-[[role=alert]]:my-0'
export const field = 'border-bottle block w-full rounded-xl border-2 bg-white px-4 wrap-anywhere'

const paths = {
  home: <path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />,
  books: <path d="M5 4h5v16H5zM10 6h5v14h-5zM15.5 8.2l3.9-1 3 11.6-3.9 1z" />,
  settings: (
    <>
      <path d="M4 7h9M19 7h1M4 17h1M11 17h9" />
      <circle cx="16" cy="7" r="3" />
      <circle cx="8" cy="17" r="3" />
    </>
  ),
  back: <path d="m15 5-7 7 7 7" />,
  next: <path d="m9 5 7 7-7 7" />,
  down: <path d="m6 9 6 6 6-6" />,
  mic: <path d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3Zm-7 8a7 7 0 0 0 14 0m-7 7v3" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />,
  write: <path d="m4 20 1-4L16 5l3 3L8 19zM14 7l3 3" />,
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.6 2.6 0 1 1 3.7 2.4c-.8.4-1.2.9-1.2 1.7m0 2.9v.1" />
    </>
  ),
  listen: <path d="M4 10v4h3l5 4V6l-5 4zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />,
  add: <path d="M12 5v14M5 12h14" />,
  file: <path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6" />,
  paste: <path d="M8 5H6v16h12V5h-2M9 3h6v4H9zM9 12h6M9 16h4" />,
  save: <path d="M7 4h10v16l-5-4-5 4z" />,
  saved: <path d="M7 4h10v16l-5-4-5 4z" fill="currentColor" />,
  read: <path d="M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zm0 0v14" />,
  again: <path d="M5 12a7 7 0 1 0 2-5L4.5 9.5M4.5 5v4.5H9" />,
  delete: <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" />,
  hint: <path d="M9 17c0-2-3-3.5-3-7a6 6 0 0 1 12 0c0 3.5-3 5-3 7zM10 21h4" />,
  time: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
}
export type IconName = keyof typeof paths

/** Drawn next to words, never in place of them. */
export function Icon({ name, className = 'size-6' }: { name: IconName; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      {paths[name]}
    </svg>
  )
}

/** Goes to the screen before this one. Not set on the three main screens. */
export const BackContext = createContext<(() => void) | undefined>(undefined)

type TopProps = { children: ReactNode; line?: ReactNode; right?: ReactNode }

/** The line at the top of every screen that isn't a tab: the way back, and where the student is. */
export function Top({ children, line, right }: TopProps) {
  const onBack = use(BackContext)
  return (
    <div className="-mx-2 flex min-h-16 items-center gap-1">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="hover:bg-mist grid size-12 shrink-0 cursor-pointer place-items-center rounded-xl"
        >
          <Icon name="back" />
          <span className="sr-only">Back</span>
        </button>
      )}
      <div className="min-w-0 flex-1 first:pl-2">
        {children}
        {line}
      </div>
      {right}
    </div>
  )
}

/** The name of a book in the line at the top. */
export function TopTitle({ title, language }: { title: string; language: string }) {
  return (
    <p lang={language} className="font-book truncate text-lg leading-snug">
      {title}
    </p>
  )
}

/** The next steps. They stay at the bottom of the screen, where a thumb reaches them.
 *  With `comesLast`, a short screen shows them only after everything above them, so that
 *  nobody agrees to something they haven't seen. */
export function Bar({ comesLast = false, children }: { comesLast?: boolean; children: ReactNode }) {
  const place = comesLast ? 'tall:sticky tall:before:block before:hidden' : 'sticky'
  return (
    <div
      className={`${place} bg-leaf before:from-leaf bottom-0 z-10 -mx-5 mt-auto flex flex-col gap-3 px-5 pt-1 [&_output]:min-h-0 pb-[max(1rem,env(safe-area-inset-bottom))] before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-5 before:bg-linear-to-t before:to-transparent`}
    >
      {children}
    </div>
  )
}

type RowProps = {
  icon: IconName
  label: string
  note?: ReactNode
  onPress: () => void
}

/** One line of a list that leads somewhere. */
export function Row({ icon, label, note, onPress }: RowProps) {
  const id = useId()
  return (
    <button
      type="button"
      onClick={onPress}
      aria-labelledby={`${id}-label`}
      aria-describedby={note ? `${id}-note` : undefined}
      className="hover:bg-mist flex min-h-16 w-full cursor-pointer items-center gap-3.5 rounded-xl px-1.5 py-2.5 text-left"
    >
      <Icon name={icon} />
      <span className="min-w-0 flex-1 wrap-anywhere">
        <span id={`${id}-label`} className="block font-medium">
          {label}
        </span>
        {note && (
          <span id={`${id}-note`} className="text-soft block text-[0.95rem] leading-snug">
            {note}
          </span>
        )}
      </span>
      <Icon name="next" className="size-5" />
    </button>
  )
}

/** Something the student doesn't need at once. */
export function More({ icon, label, children }: { icon: IconName; label: string; children: ReactNode }) {
  return (
    <details className="border-edge group border-y">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 font-medium [&::-webkit-details-marker]:hidden">
        <Icon name={icon} />
        <span className="flex-1">{label}</span>
        <Icon name="down" className="size-5 transition-transform group-open:rotate-180" />
      </summary>
      <div className="flex flex-col gap-2 pb-4">{children}</div>
    </details>
  )
}
