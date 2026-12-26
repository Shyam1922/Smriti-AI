import { useState, type ComponentProps } from 'react'
import { Feedback, type FeedbackResult } from './components/Feedback'
import { Reader, type BookPage } from './components/Reader'
import { ReadingFlow } from './components/ReadingFlow'
import { Recall } from './components/Recall'
import { Resume } from './components/Resume'
import type { IdeaStatus } from './lib/evidence'

const swatches = [
  { name: 'Leaf paper', className: 'bg-leaf' },
  { name: 'Bottle green', className: 'bg-bottle' },
  { name: 'Soft green', className: 'bg-soft' },
  { name: 'Petal green', className: 'bg-petal' },
  { name: 'Marigold', className: 'bg-marigold' },
  { name: 'Border green', className: 'bg-edge' },
]

type FlowSample = {
  name: string
  flow: true
}

type ResumeSample = {
  name: string
} & Pick<ComponentProps<typeof Resume>, 'reviewPage' | 'question' | 'savedPage' | 'hiddenPage' | 'nextReview'>

type ReaderSample = {
  name: string
  title: string
  pages: [BookPage, ...BookPage[]]
  startPage: number
  savedPage: number | null
}

type RecallSample = {
  name: string
  question: string
  questionLanguage: string
  sourceViewed: boolean
  draft: string
}

type FeedbackSample = {
  name: string
  question: string
  questionLanguage: string
  answer: string
  pageText: string
  pageLanguage: string
  feedback: FeedbackResult
}

const seedQuestion = 'Why do seed banks control storage conditions and also test seeds?'
const hindiQuestion = 'बीज बैंक बीजों को ठंडा क्यों रखते हैं और उनकी जाँच क्यों करते हैं?'

const seedPageOne = 'Seed banks preserve different varieties of plants by storing their seeds for future use.'
const seedPageTwo =
  'A seed bank keeps seeds cool and dry to slow ageing. Staff periodically test whether the seeds still sprout. If too few sprout, staff grow a fresh crop to replace the stored seeds.'
const hindiPageTwo = 'बीज बैंक बीजों को ठंडा और सूखा रखता है। कर्मचारी जाँचते हैं कि बीज अब भी उग सकते हैं।'

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()

const bookPage = (page: number, total_pages: number, language: string, text: string): BookPage => ({
  page,
  total_pages,
  language,
  text,
  recall_available: page === 2,
})

const firstReader: ReaderSample = {
  name: 'New reader',
  title: 'The Science of Seeds',
  pages: [bookPage(1, 2, 'en', seedPageOne), bookPage(2, 2, 'en', seedPageTwo)],
  startPage: 1,
  savedPage: null,
}
const readerSamples: ReaderSample[] = [
  firstReader,
  { ...firstReader, name: 'Saved place', startPage: 2, savedPage: 2 },
  {
    ...firstReader,
    name: 'Long page',
    pages: [
      bookPage(1, 2, 'en', Array.from({ length: 6 }, () => `${seedPageOne} ${seedPageTwo}`).join('\n\n')),
      bookPage(2, 2, 'en', seedPageTwo),
    ],
  },
  {
    name: 'Hindi book',
    title: 'बीजों का विज्ञान',
    pages: [
      bookPage(1, 3, 'hi', 'बीज बैंक तरह-तरह के पौधों के बीज भविष्य के लिए संभालकर रखते हैं।'),
      bookPage(2, 3, 'hi', hindiPageTwo),
      bookPage(3, 3, 'hi', 'ज़रूरत पड़ने पर इन्हीं बीजों से नए पौधे उगाए जाते हैं।'),
    ],
    startPage: 2,
    savedPage: 1,
  },
]

const messages: Record<IdeaStatus, string> = {
  covered: 'You explained the sprouting test.',
  missing: 'Explain why staff also test the stored seeds.',
  contradicted: 'Your second claim conflicts with the passage.',
  uncertain: 'Please clarify what staff check.',
}

function seedSample(name: string, answer: string, first: IdeaStatus, second: IdeaStatus, secondEnd = 108): FeedbackSample {
  const complete = first === 'covered' && second === 'covered'
  const uncertain = first === 'uncertain' || second === 'uncertain'
  return {
    name,
    question: seedQuestion,
    questionLanguage: 'en',
    answer,
    pageText: seedPageTwo,
    pageLanguage: 'en',
    feedback: {
      language: 'en',
      result: complete ? 'complete' : uncertain ? 'uncertain' : 'partial',
      ideas: [
        {
          idea_id: 'i1',
          status: first,
          message:
            first === 'covered'
              ? 'You explained how storage slows ageing.'
              : 'Explain the purpose of the storage conditions.',
          evidence: { page: 2, start: 0, end: 52, excerpt: 'A seed bank keeps seeds cool and dry to slow ageing.' },
        },
        {
          idea_id: 'i2',
          status: second,
          message: messages[second],
          evidence: {
            page: 2,
            start: 53,
            end: secondEnd,
            excerpt: 'Staff periodically test whether the seeds still sprout.',
          },
        },
      ],
      hint: complete
        ? null
        : uncertain
          ? 'What did you mean by ‘something’?'
          : 'How do staff know the stored seeds are still usable?',
      retry_allowed: !complete,
      next_review_at: uncertain ? null : inMinutes(complete ? 24 * 60 : 10),
    },
  }
}

const partialAnswer = 'Thandi aur dry jagah mein seeds zyada time tak chalenge.'
const firstRecall: RecallSample = {
  name: 'New question',
  question: seedQuestion,
  questionLanguage: 'en',
  sourceViewed: false,
  draft: '',
}
const recallSamples: RecallSample[] = [
  firstRecall,
  { ...firstRecall, name: 'After a reload', sourceViewed: true },
  { ...firstRecall, name: 'Long answer', draft: `${partialAnswer} `.repeat(40).slice(0, 1990) },
  { ...firstRecall, name: 'Hindi question', question: hindiQuestion, questionLanguage: 'hi' },
]
const oneRemembered = seedSample('One remembered', partialAnswer, 'covered', 'missing')
const allRemembered = seedSample(
  'All remembered',
  'Cool aur dry rakhne se ageing slow hoti hai, aur sprout test se pata chalta hai ki seeds abhi bhi ug sakte hain.',
  'covered',
  'covered',
)
const feedbackSamples: FeedbackSample[] = [
  oneRemembered,
  allRemembered,
  seedSample('None remembered', 'Seeds are small.', 'missing', 'missing'),
  seedSample('Wrong claim', 'Cold, dry storage slows ageing. Seeds never need testing.', 'covered', 'contradicted'),
  seedSample(
    'Unclear answer',
    'Cold and dry slows ageing. Then they check something, I think.',
    'covered',
    'uncertain',
  ),
  seedSample('Bad position', partialAnswer, 'covered', 'missing', 109),
  {
    name: 'Hindi feedback',
    question: hindiQuestion,
    questionLanguage: 'hi',
    answer: 'ठंडी और सूखी जगह में बीज ज़्यादा समय तक चलते हैं।',
    pageText: hindiPageTwo,
    pageLanguage: 'hi',
    feedback: {
      language: 'hi',
      result: 'partial',
      ideas: [
        {
          idea_id: 'i1',
          status: 'covered',
          message: 'आपने ठंडे और सूखे भंडारण के बारे में बताया।',
          evidence: { page: 2, start: 0, end: 39, excerpt: 'बीज बैंक बीजों को ठंडा और सूखा रखता है।' },
        },
        {
          idea_id: 'i2',
          status: 'missing',
          message: 'यह भी बताइए कि कर्मचारी बीजों की जाँच क्यों करते हैं।',
          evidence: { page: 2, start: 40, end: 85, excerpt: 'कर्मचारी जाँचते हैं कि बीज अब भी उग सकते हैं।' },
        },
      ],
      hint: 'कर्मचारियों को कैसे पता चलता है कि बीज अब भी काम के हैं?',
      retry_allowed: true,
      next_review_at: inMinutes(10),
    },
  },
]

const openQuestion: ResumeSample = {
  name: 'Question left open',
  reviewPage: null,
  question: { text: seedQuestion, language: 'en' },
  savedPage: null,
  hiddenPage: 2,
  nextReview: inMinutes(10),
}
const resumeSamples: ResumeSample[] = [
  openQuestion,
  { ...openQuestion, name: 'Review due', reviewPage: 2, savedPage: 1, nextReview: null },
  { ...openQuestion, name: 'Only a saved place', question: null, savedPage: 2, hiddenPage: null, nextReview: inMinutes(24 * 60) },
  { ...openQuestion, name: 'Saved page is hidden', savedPage: 2 },
]

const flowSample: FlowSample = { name: 'Read to feedback', flow: true }

const sampleGroups = [
  { title: 'Whole flow', samples: [flowSample] },
  { title: 'Coming back', samples: resumeSamples },
  { title: 'Reading screen', samples: readerSamples },
  { title: 'Recall screen', samples: recallSamples },
  { title: 'Feedback screen', samples: feedbackSamples },
]

function SampleReader({ sample, onPress }: { sample: ReaderSample; onPress: (button: string) => void }) {
  const [number, setNumber] = useState(sample.startPage)
  const [savedPage, setSavedPage] = useState(sample.savedPage)

  return (
    <Reader
      title={sample.title}
      titleLanguage={sample.pages[0].language}
      page={sample.pages[number - 1] ?? sample.pages[0]}
      savedPage={savedPage}
      onTurnPage={(next) => {
        setNumber(next)
        onPress('')
      }}
      onSavePlace={() => setSavedPage(number)}
      onAnswer={() => onPress('Hide the page and answer')}
    />
  )
}

/** Temporary style check. The real app replaces this page. */
export function App() {
  const [selected, setSelected] = useState<
    FlowSample | ResumeSample | ReaderSample | RecallSample | FeedbackSample
  >(flowSample)
  const [draft, setDraft] = useState('')
  const [pressed, setPressed] = useState('')

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-10 px-6 py-10">
      <header>
        <p lang="hi" className="font-book text-3xl leading-normal">
          स्मृति
        </p>
        <h1 className="mt-2 text-xl font-medium">Block print style check</h1>
        <p className="text-soft">A temporary page with sample data. Nothing here checks a real answer.</p>
        {sampleGroups.map(({ title, samples }) => (
          <fieldset key={title} className="mt-4">
            <legend className="font-medium">{title}</legend>
            <div className="mt-1 grid grid-cols-2 gap-x-3">
              {samples.map((sample) => (
                <label key={sample.name} className="flex min-h-11 cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="sample"
                    checked={sample === selected}
                    onChange={() => {
                      setSelected(sample)
                      setDraft('draft' in sample ? sample.draft : '')
                      setPressed('')
                    }}
                    className="accent-bottle size-5 shrink-0"
                  />
                  {sample.name}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </header>

      <section aria-label="Sample screen">
        {'flow' in selected ? (
          <ReadingFlow
            notice={
              import.meta.env.VITE_SAMPLE_DATA
                ? 'Sample data: nothing reads your answer, and nothing is sent to Sarvam. The first check always shows 1 of 2 ideas, and the second shows every idea.'
                : undefined
            }
          />
        ) : 'reviewPage' in selected ? (
          <Resume
            title={firstReader.title}
            titleLanguage="en"
            reviewPage={selected.reviewPage}
            question={selected.question}
            savedPage={selected.savedPage}
            hiddenPage={selected.hiddenPage}
            nextReview={selected.nextReview}
            onReview={() => setPressed('Start the review')}
            onContinue={() => setPressed('Continue the question')}
            onOpenPage={(page) => setPressed(`Open page ${page}`)}
          />
        ) : 'pages' in selected ? (
          <SampleReader key={selected.name} sample={selected} onPress={setPressed} />
        ) : 'feedback' in selected ? (
          <Feedback
            question={selected.question}
            questionLanguage={selected.questionLanguage}
            answer={selected.answer}
            page={2}
            pageText={selected.pageText}
            pageLanguage={selected.pageLanguage}
            feedback={selected.feedback}
            onTryAgain={() => setPressed('Try again')}
            onShowInBook={() => setPressed('Show in book')}
          />
        ) : (
          <Recall
            key={selected.name}
            question={selected.question}
            questionLanguage={selected.questionLanguage}
            hint={null}
            answer={draft}
            onAnswerChange={(answer) => {
              setDraft(answer)
              setPressed('')
            }}
            sourceViewed={selected.sourceViewed}
            onCheck={() => setPressed('Check answer')}
            onShowInBook={() => setPressed('Show in book')}
          />
        )}
        <p aria-live="polite" className="text-soft mt-3 min-h-6">
          {pressed && `“${pressed}” works. To see what comes next, choose “${flowSample.name}”.`}
        </p>
      </section>

      <section aria-labelledby="colours">
        <h2 id="colours" className="font-medium">
          Colours
        </h2>
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {swatches.map(({ name, className }) => (
            <li key={name} className="flex items-center gap-3">
              <span className={`border-edge size-8 rounded-full border ${className}`} />
              {name}
            </li>
          ))}
        </ul>
      </section>
    </main>
  )
}
