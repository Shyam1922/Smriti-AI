import { useId } from 'react'

type ClothProps = {
  /** Height in pixels. Multiples of 32 keep the motif whole. */
  height: number
  /** What a screen reader says in place of the covered text. */
  label: string
}

/** The block-printed cloth that stands in for hidden book text.
 *  Render it instead of the text, never on top of it. */
export function Cloth({ height, label }: ClothProps) {
  const patternId = useId()

  return (
    <svg role="img" aria-label={label} width="100%" height={height} className="block">
      <defs>
        <pattern id={patternId} width="32" height="32" patternUnits="userSpaceOnUse">
          <rect width="32" height="32" className="fill-bottle" />
          <g className="fill-petal">
            <ellipse cx="16" cy="9" rx="3" ry="5" />
            <ellipse cx="16" cy="23" rx="3" ry="5" />
            <ellipse cx="9" cy="16" rx="5" ry="3" />
            <ellipse cx="23" cy="16" rx="5" ry="3" />
            <circle cx="0" cy="0" r="2" />
            <circle cx="32" cy="0" r="2" />
            <circle cx="0" cy="32" r="2" />
            <circle cx="32" cy="32" r="2" />
          </g>
          <circle cx="16" cy="16" r="3" className="fill-marigold" />
        </pattern>
      </defs>
      {/* Starting the pattern at the centre keeps both side edges the same at any width. */}
      <svg x="50%" className="overflow-visible">
        <rect x="-1600" width="3200" height={height} fill={`url(#${patternId})`} />
      </svg>
    </svg>
  )
}
