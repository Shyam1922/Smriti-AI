import { useId, type ReactNode } from 'react'

const corners = (
  <>
    <circle cx="0" cy="0" r="2" />
    <circle cx="32" cy="0" r="2" />
    <circle cx="0" cy="32" r="2" />
    <circle cx="32" cy="32" r="2" />
  </>
)
/** The printed shapes. The first one is the cloth that hides a page. */
const motifs: ReactNode[] = [
  <g key="flower">
    <ellipse cx="16" cy="9" rx="3" ry="5" />
    <ellipse cx="16" cy="23" rx="3" ry="5" />
    <ellipse cx="9" cy="16" rx="5" ry="3" />
    <ellipse cx="23" cy="16" rx="5" ry="3" />
    {corners}
  </g>,
  <g key="leaf">
    <path d="M16 3c5 5 7 9 7 13s-3 7-7 7-7-3-7-7 2-8 7-13zM15 23h2v6h-2z" />
    {corners}
  </g>,
  <path key="diamond" d="M16 6 26 16 16 26 6 16zM0 0h5L0 5zM32 0v5l-5-5zM0 32v-5l5 5zM32 32h-5l5-5z" />,
]
export const MOTIFS = motifs.length

/** Block-printed cloth, for filling a shape with `url(#id)`. */
export function ClothPattern({ id, motif = 0, scale = 1 }: { id: string; motif?: number; scale?: number }) {
  return (
    <pattern id={id} width="32" height="32" patternUnits="userSpaceOnUse" patternTransform={`scale(${scale})`}>
      <rect width="32" height="32" className="fill-bottle" />
      <g className="fill-petal">{motifs[motif]}</g>
      <circle cx="16" cy="16" r="3" className="fill-marigold" />
    </pattern>
  )
}

type ClothProps = {
  /** Height in pixels. Multiples of 48 keep the motif whole. */
  height: number
  /** What a screen reader says in place of the covered text. */
  label: string
  /** How it arrives: folded up from a whole page, or falling over one. */
  motion?: 'fold' | 'fall'
}

/** The block-printed cloth that stands in for hidden book text.
 *  Render it instead of the text, never on top of it. */
export function Cloth({ height, label, motion }: ClothProps) {
  const patternId = useId()

  return (
    <svg
      role="img"
      aria-label={label}
      width="100%"
      height={height}
      className={`block shrink-0 rounded-2xl ${motion === 'fold' ? 'animate-fold' : motion === 'fall' ? 'animate-fall' : ''}`}
    >
      <defs>
        <ClothPattern id={patternId} scale={1.5} />
      </defs>
      {/* Starting the pattern at the centre keeps both side edges the same at any width. */}
      <svg x="50%" className="overflow-visible">
        <rect x="-1584" width="3168" height="100%" fill={`url(#${patternId})`} />
      </svg>
    </svg>
  )
}
