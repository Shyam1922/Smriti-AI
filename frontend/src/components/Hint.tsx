import { feedbackWords } from '../lib/feedbackWords'

type HintProps = {
  text: string
  language: string
}

/** The only marigold panel in the app, so a hint always looks the same. */
export function Hint({ text, language }: HintProps) {
  const words = feedbackWords(language)
  return (
    <div className="bg-marigold rounded-lg px-4 py-3">
      <p lang={words.language} className="font-medium">
        {words.hint}
      </p>
      <p lang={language}>{text}</p>
    </div>
  )
}
