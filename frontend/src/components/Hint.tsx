type HintProps = {
  text: string
  language: string
}

/** The only marigold panel in the app, so a hint always looks the same. */
export function Hint({ text, language }: HintProps) {
  return (
    <div className="bg-marigold rounded-lg px-4 py-3">
      <p className="font-medium">Hint</p>
      <p lang={language}>{text}</p>
    </div>
  )
}
