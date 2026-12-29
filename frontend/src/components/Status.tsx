import { useEffect, useRef } from 'react'
import type { ApiError } from '../api/errors'
import { waitLabel } from '../lib/reviewTime'
import { mainButton } from './ui'

export function WarningIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth="2"
      strokeLinecap="round"
      className="stroke-bottle size-6 shrink-0"
    >
      <path d="M12 2.5 22.5 21h-21zM12 10v5m0 3v.1" strokeLinejoin="round" />
    </svg>
  )
}

type StatusProps = {
  /** What the app is doing now, or an empty string. */
  waiting: string
  problem: ApiError | null
  /** Offered with a problem that pressing the same button again can't fix. */
  action: { label: string; onPress: () => void } | null
}

/** Says what the app is waiting for, or what went wrong. Each screen places it
 *  next to its buttons, where the student is already looking. */
export function Status({ waiting, problem, action }: StatusProps) {
  const alert = useRef<HTMLParagraphElement>(null)

  // The button that was pressed can be far away, as in a long list of books.
  useEffect(() => {
    if (problem) alert.current?.scrollIntoView({ block: 'nearest' })
  }, [problem])

  return (
    <div className="flex flex-col gap-3">
      {/* Always on the page, because screen readers miss a status that arrives with its text. */}
      <output className={`text-soft block ${problem ? '' : 'min-h-6'}`}>
        <span key={waiting} className="animate-late">
          {waiting}
        </span>
      </output>
      {problem && (
        <p ref={alert} role="alert" className="flex scroll-my-6 gap-2 rounded-xl bg-white p-3 text-left font-medium">
          <WarningIcon />
          <span>
            {problem.message}
            {problem.retryAfter ? ` You can try again ${waitLabel(problem.retryAfter, problem.receivedAt)}.` : ''}
          </span>
        </p>
      )}
      {action && (
        <button
          type="button"
          onClick={action.onPress}
          className={mainButton}
        >
          {action.label}
        </button>
      )}
    </div>
  )
}
