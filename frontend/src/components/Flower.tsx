import type { ReactNode } from 'react'
import type { IdeaStatus } from '../lib/evidence'

const petals = (
  <>
    <ellipse cx="24" cy="13" rx="5" ry="8" />
    <ellipse cx="35" cy="24" rx="8" ry="5" />
    <ellipse cx="24" cy="35" rx="5" ry="8" />
    <ellipse cx="13" cy="24" rx="8" ry="5" />
  </>
)
const bloom = (
  <>
    <rect width="48" height="48" rx="12" className="fill-bottle" />
    <g className="fill-petal">{petals}</g>
    <circle cx="24" cy="24" r="5" className="fill-marigold" />
  </>
)
const outline = (inside: ReactNode) => (
  <g fill="none" strokeWidth="2" strokeLinecap="round" className="stroke-bottle">
    <rect x="1" y="1" width="46" height="46" rx="11" strokeDasharray="5 4" />
    {inside}
  </g>
)

/** Each status has its own shape, so meaning never depends on colour. */
const shapes: Record<IdeaStatus, ReactNode> = {
  covered: bloom,
  missing: outline(petals),
  contradicted: outline(<path d="m15 15 18 18m0-18L15 33" strokeWidth="3" />),
  uncertain: outline(<path d="M18 19a6 6 0 1 1 8.6 5.4c-1.9.9-2.6 2.1-2.6 4m0 6v.1" strokeWidth="3" />),
}

/** One idea from the page: in bloom once the student remembers it. */
export function Flower({ status, className = 'size-10' }: { status: IdeaStatus; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" className={`shrink-0 ${className}`}>
      {shapes[status]}
    </svg>
  )
}

/** Shown while Smriti is working. */
export function ThinkingFlower({ className }: { className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" className={`petals shrink-0 ${className}`}>
      {bloom}
    </svg>
  )
}
