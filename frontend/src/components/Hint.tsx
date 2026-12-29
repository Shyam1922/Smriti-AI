import { feedbackWords } from '../lib/feedbackWords'
import { Icon } from './ui'

type HintProps = {
  text: string
  language: string
}

export function Hint({ text, language }: HintProps) {
  const words = feedbackWords(language)
  return (
    <div className="bg-mist flex gap-2.5 rounded-xl px-3 py-2.5">
      <Icon name="hint" />
      <div className="min-w-0 wrap-anywhere">
        <p lang={words.language} className="font-medium">
          {words.hint}
        </p>
        <p lang={language}>{text}</p>
      </div>
    </div>
  )
}
