import { ReadingFlow } from './components/ReadingFlow'
import { PRACTICE } from './lib/practice'

const SAMPLE_NOTICE =
  'Sample data: nothing reads your answer, and nothing is sent to Sarvam. The first check always shows 1 of 2 ideas, and the second shows every idea. Your voice always becomes the same sentence, listening plays a short tune, and questions about your own books are always the same.'

/** The app opens straight into the book. */
export function App() {
  return (
    <main className="mx-auto max-w-xl px-6 pt-4 pb-10">
      <ReadingFlow
        notice={import.meta.env.VITE_SAMPLE_DATA ? SAMPLE_NOTICE : undefined}
        practice={import.meta.env.VITE_PRACTICE ? PRACTICE : undefined}
      />
    </main>
  )
}
