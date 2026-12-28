import type { ReactNode } from 'react'
import type { IdeaStatus } from '../lib/evidence'

/** Each status has its own shape, so meaning never depends on colour. */
const shapes: Record<IdeaStatus, ReactNode> = {
  covered: (
    <>
      <circle cx="12" cy="12" r="11" className="fill-bottle" stroke="none" />
      <path d="m7 12.5 3.5 3.5 6.5-7" className="stroke-white" />
    </>
  ),
  missing: <circle cx="12" cy="12" r="10" strokeDasharray="4 3.85" />,
  contradicted: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m8.5 8.5 7 7m0-7-7 7" />
    </>
  ),
  uncertain: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.3 9.4a2.8 2.8 0 1 1 4 2.6c-.9.4-1.3 1-1.3 1.9m0 3.1v.1" />
    </>
  ),
}

export function StatusIcon({ status }: { status: IdeaStatus }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="stroke-bottle size-6 shrink-0"
    >
      {shapes[status]}
    </svg>
  )
}
