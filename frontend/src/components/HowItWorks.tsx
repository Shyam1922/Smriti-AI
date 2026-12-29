import type { ReactNode } from 'react'

const book = <path d="M50 30c-9-6-20-8-30-8v50c10 0 21 2 30 8 9-6 20-8 30-8V22c-10 0-21 2-30 8z" className="fill-white" />
const flowerAt = (x: number) => (
  <g transform={`translate(${x} 61)`} className="fill-petal">
    <ellipse cy="-10" rx="4.5" ry="7" />
    <ellipse cy="10" rx="4.5" ry="7" />
    <ellipse cx="-10" rx="7" ry="4.5" />
    <ellipse cx="10" rx="7" ry="4.5" />
    <circle r="4.5" className="fill-marigold" />
  </g>
)

const steps: { label: string; picture: ReactNode }[] = [
  {
    label: 'Read a page',
    picture: (
      <>
        {book}
        <path
          d="M50 30v50M28 36c5 0 10 1 14 3M28 47c5 0 10 1 14 3M28 58c5 0 10 1 14 3M72 36c-5 0-10 1-14 3M72 47c-5 0-10 1-14 3M72 58c-5 0-10 1-14 3"
          fill="none"
          strokeWidth="2.5"
          strokeLinecap="round"
          className="stroke-bottle"
        />
      </>
    ),
  },
  {
    label: 'Smriti hides it',
    picture: (
      <>
        {book}
        <rect x="14" y="36" width="72" height="50" rx="4" className="fill-bottle" />
        {flowerAt(32)}
        {flowerAt(68)}
      </>
    ),
  },
  {
    label: 'You say what you remember',
    picture: (
      <>
        <path
          d="M22 20h56a8 8 0 0 1 8 8v32a8 8 0 0 1-8 8H50L34 84V68H22a8 8 0 0 1-8-8V28a8 8 0 0 1 8-8z"
          className="fill-bottle"
        />
        <path d="M34 38v12M44 32v24M54 36v16M64 40v8" strokeWidth="5" strokeLinecap="round" className="stroke-marigold" />
      </>
    ),
  },
]

/** The whole idea in three pictures. */
export function HowItWorks() {
  return (
    <ol className="grid grid-cols-3 gap-2.5 sm:gap-5">
      {steps.map(({ label, picture }) => (
        <li key={label} className="flex flex-col gap-2 leading-tight font-medium">
          <svg aria-hidden="true" viewBox="0 0 100 100" className="w-full rounded-2xl">
            <rect width="100" height="100" className="fill-petal" />
            {picture}
          </svg>
          {label}
        </li>
      ))}
    </ol>
  )
}
