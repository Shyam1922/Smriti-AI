import { useState } from 'react'
import { Cloth } from './components/Cloth'
import { Feedback, type FeedbackResult } from './components/Feedback'
import type { IdeaStatus } from './lib/evidence'

const swatches = [
  { name: 'Leaf paper', className: 'bg-leaf' },
  { name: 'Bottle green', className: 'bg-bottle' },
  { name: 'Soft green', className: 'bg-soft' },
  { name: 'Petal green', className: 'bg-petal' },
  { name: 'Marigold', className: 'bg-marigold' },
  { name: 'Border green', className: 'bg-edge' },
]

type Sample = {
  name: string
  question: string
  questionLanguage: string
  answer: string
  pageText: string
  pageLanguage: string
  feedback: FeedbackResult
}

const messages: Record<IdeaStatus, string> = {
  covered: 'You explained the sprouting test.',
  missing: 'Explain why staff also test the stored seeds.',
  contradicted: 'Your second claim conflicts with the passage.',
  uncertain: 'Please clarify what staff check.',
}

function seedSample(name: string, answer: string, first: IdeaStatus, second: IdeaStatus, secondEnd = 108): Sample {
  const complete = first === 'covered' && second === 'covered'
  const uncertain = first === 'uncertain' || second === 'uncertain'
  return {
    name,
    question: 'Why do seed banks control storage conditions and also test seeds?',
    questionLanguage: 'en',
    answer,
    pageText:
      'A seed bank keeps seeds cool and dry to slow ageing. Staff periodically test whether the seeds still sprout. If too few sprout, staff grow a fresh crop to replace the stored seeds.',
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
    },
  }
}

const partialAnswer = 'Thandi aur dry jagah mein seeds zyada time tak chalenge.'
const firstSample = seedSample('One remembered', partialAnswer, 'covered', 'missing')
const samples: Sample[] = [
  firstSample,
  seedSample(
    'All remembered',
    'Cool aur dry rakhne se ageing slow hoti hai, aur sprout test se pata chalta hai ki seeds abhi bhi ug sakte hain.',
    'covered',
    'covered',
  ),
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
    name: 'Hindi',
    question: 'बीज बैंक बीजों को ठंडा क्यों रखते हैं और उनकी जाँच क्यों करते हैं?',
    questionLanguage: 'hi',
    answer: 'ठंडी और सूखी जगह में बीज ज़्यादा समय तक चलते हैं।',
    pageText: 'बीज बैंक बीजों को ठंडा और सूखा रखता है। कर्मचारी जाँचते हैं कि बीज अब भी उग सकते हैं।',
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
    },
  },
]

/** Temporary style check. The reader screens replace this page. */
export function App() {
  const [covered, setCovered] = useState(false)
  const [selected, setSelected] = useState(firstSample)
  const [pressed, setPressed] = useState('')

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-10 px-6 py-10">
      <header>
        <p lang="hi" className="font-book text-3xl leading-normal">
          स्मृति
        </p>
        <h1 className="mt-2 text-xl font-medium">Block print style check</h1>
        <p className="text-soft">A temporary page with sample data. Nothing here checks a real answer.</p>
        <fieldset className="mt-4">
          <legend className="font-medium">Choose a sample result</legend>
          <div className="mt-1 grid grid-cols-2 gap-x-3">
            {samples.map((sample) => (
              <label key={sample.name} className="flex min-h-11 cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="sample"
                  checked={sample === selected}
                  onChange={() => {
                    setSelected(sample)
                    setPressed('')
                  }}
                  className="accent-bottle size-5 shrink-0"
                />
                {sample.name}
              </label>
            ))}
          </div>
        </fieldset>
      </header>

      <section aria-label="Feedback screen">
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
        <p aria-live="polite" className="text-soft mt-3 min-h-6">
          {pressed && `“${pressed}” works. The screen it opens isn’t built yet.`}
        </p>
      </section>

      <section aria-labelledby="recall-cover" className="border-edge flex flex-col gap-4 border-t pt-8">
        <h2 id="recall-cover" className="font-medium">
          Page cover during recall
        </h2>
        {covered ? (
          <Cloth height={192} label="Rest of the page is hidden" />
        ) : (
          <div className="font-book flex flex-col gap-4 text-xl leading-loose">
            <p>Seeds stay dry in sealed jars.</p>
            <p lang="hi">बीज सूखे डिब्बों में रखे जाते हैं।</p>
          </div>
        )}
        <button
          type="button"
          onClick={() => setCovered(!covered)}
          className="bg-bottle min-h-12 cursor-pointer rounded-full px-6 text-white"
        >
          {covered ? 'Uncover the text' : 'Cover the text'}
        </button>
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
