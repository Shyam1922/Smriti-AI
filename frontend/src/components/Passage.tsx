import { revealPassage, type AssessedIdea } from '../lib/evidence'
import { Cloth } from './Cloth'

type PassageProps = {
  page: number
  text: string
  /** Language of the page text, for example en or hi, so screen readers pronounce it correctly. */
  language: string
  ideas: AssessedIdea[]
}

/** The book page after an answer is checked: remembered sentences are readable
 *  and everything else stays under the cloth. */
export function Passage({ page, text, language, ideas }: PassageProps) {
  const segments = revealPassage(page, text, ideas)
  const firstHidden = segments.findIndex((segment) => segment.kind === 'hidden')

  return (
    <div className="flex flex-col gap-4">
      {segments.map((segment, index) =>
        segment.kind === 'text' ? (
          <p key={segment.start} lang={language} className="font-book text-xl leading-loose whitespace-pre-line">
            {segment.text}
          </p>
        ) : (
          // Only the first cloth is announced, so a screen reader says it once.
          <div key={segment.start} aria-hidden={index === firstHidden ? undefined : true}>
            <Cloth height={segments.length === 1 ? 192 : 64} label="Rest of the page is hidden" />
          </div>
        ),
      )}
    </div>
  )
}
