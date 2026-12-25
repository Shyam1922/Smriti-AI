import { useEffect, useRef, useState } from 'react'
import { Feedback, type FeedbackResult } from './Feedback'
import { Reader, type BookPage } from './Reader'
import { Recall } from './Recall'

type ReadingFlowProps = {
  title: string
  titleLanguage: string
  pages: [BookPage, ...BookPage[]]
  question: string
  questionLanguage: string
  /** Stands in for the server. `previous` is the last result for this question. */
  checkAnswer: (answer: string, previous: FeedbackResult | null) => FeedbackResult
  /** Shown above every screen, for example to say that this is sample data. */
  notice: string
}

/** Read a page, hide it, answer from memory, see feedback, then try again. */
export function ReadingFlow({
  title,
  titleLanguage,
  pages,
  question,
  questionLanguage,
  checkAnswer,
  notice,
}: ReadingFlowProps) {
  const [screen, setScreen] = useState<'reader' | 'recall' | 'feedback'>('reader')
  const [number, setNumber] = useState(1)
  const [savedPage, setSavedPage] = useState<number | null>(null)
  // These three belong to the open question and stay until it is answered in full.
  const [answer, setAnswer] = useState('')
  const [sourceViewed, setSourceViewed] = useState(false)
  const [result, setResult] = useState<FeedbackResult | null>(null)

  const container = useRef<HTMLDivElement>(null)
  const shownScreen = useRef(screen)

  // Each new screen starts at its top, with its heading read out first.
  useEffect(() => {
    if (shownScreen.current === screen) return
    shownScreen.current = screen
    container.current?.scrollIntoView()
    container.current?.querySelector('h2')?.focus({ preventScroll: true })
  }, [screen])

  const page = pages[number - 1] ?? pages[0]

  const startRecall = () => {
    // A finished question is closed, so the next one starts with nothing carried over.
    if (result && !result.retry_allowed) {
      setAnswer('')
      setSourceViewed(false)
      setResult(null)
    }
    setScreen('recall')
  }

  const showInBook = () => {
    setSourceViewed(true)
    setScreen('reader')
  }

  return (
    <div ref={container} className="flex flex-col gap-6">
      <p className="text-soft">{notice}</p>

      {screen === 'reader' && (
        <Reader
          title={title}
          titleLanguage={titleLanguage}
          page={page}
          savedPage={savedPage}
          onTurnPage={setNumber}
          onSavePlace={() => setSavedPage(number)}
          onAnswer={startRecall}
        />
      )}

      {screen === 'recall' && (
        <Recall
          question={question}
          questionLanguage={questionLanguage}
          hint={result?.hint ? { text: result.hint, language: result.language } : null}
          answer={answer}
          onAnswerChange={setAnswer}
          sourceViewed={sourceViewed}
          onCheck={() => {
            setResult(checkAnswer(answer, result))
            setScreen('feedback')
          }}
          onShowInBook={showInBook}
        />
      )}

      {screen === 'feedback' && result && (
        <Feedback
          question={question}
          questionLanguage={questionLanguage}
          answer={answer}
          page={number}
          pageText={page.text}
          pageLanguage={page.language}
          feedback={result}
          onTryAgain={() => setScreen('recall')}
          onShowInBook={showInBook}
        />
      )}
    </div>
  )
}
