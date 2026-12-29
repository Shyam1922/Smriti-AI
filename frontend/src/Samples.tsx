import { useState } from 'react'
import type { Library, LibraryEntry, Missed as MissedIdeas, MissedItem, OpenChallenge, ShownAnswer } from './api/types'
import { AddBook } from './components/AddBook'
import { Answer } from './components/Answer'
import { ChoosePages, PasteText } from './components/BookDetails'
import { BookMenu, Books } from './components/Books'
import { Feedback, type FeedbackResult } from './components/Feedback'
import { Home } from './components/Home'
import { Missed } from './components/Missed'
import { Reader, type BookPage } from './components/Reader'
import { Recall } from './components/Recall'
import { ScanPages } from './components/ScanPages'
import { EMPTY_DRAFT, scanKey, type BookDraft, type Scan } from './lib/bookDraft'
import type { IdeaStatus } from './lib/evidence'
import type { Shelf } from './lib/shelf'

const swatches = [
  { name: 'Leaf paper', className: 'bg-leaf' },
  { name: 'Bottle green', className: 'bg-bottle' },
  { name: 'Soft green', className: 'bg-soft' },
  { name: 'Petal green', className: 'bg-petal' },
  { name: 'Marigold', className: 'bg-marigold' },
  { name: 'Border green', className: 'bg-edge' },
]

type HomeSample = { name: string; shelf: Shelf }
type MissedSample = { name: string; missed: MissedIdeas; language: string }
type BooksSample = { name: string; covers: Shelf }
type BookSample = { name: string; entry: LibraryEntry; hidden?: boolean }
type AddSample = { name: string; added: BookDraft; scanned?: { leftOut: number } }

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
  canReplace?: boolean
}

type AnswerSample = { name: string; question: string; language: string; shown: ShownAnswer['ideas']; isLast?: boolean }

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

const answerSamples: AnswerSample[] = [
  {
    name: 'Answer shown',
    question: 'Why does the monsoon bring rain to India? How do mountains change the amount of rain on their two sides?',
    language: 'en',
    shown: [
      {
        idea_id: 'i1',
        answer: 'Land heats up faster than the sea, so moist air from the sea moves in and brings rain.',
        evidence: { page: 1, start: 0, end: 52, excerpt: 'Moist air from the sea therefore moves towards the land, and it carries the rain that farmers have waited for.' },
      },
      {
        idea_id: 'i2',
        answer: 'Air cools as it climbs, so it rains on the side that faces the sea and the other side stays dry.',
        evidence: { page: 1, start: 53, end: 90, excerpt: 'The water vapour turns into clouds, and heavy rain falls on the side that faces the sea.' },
      },
    ],
  },
  {
    name: 'Last page, in Hindi',
    question: hindiQuestion,
    language: 'hi',
    isLast: true,
    shown: [
      {
        idea_id: 'i1',
        answer: 'ठंडे और सूखे में बीज ज़्यादा समय तक चलते हैं।',
        evidence: { page: 2, start: 0, end: 39, excerpt: 'बीज बैंक बीजों को ठंडा और सूखा रखता है।' },
      },
      { idea_id: 'i2', answer: 'जाँच से पता चलता है कि बीज अब भी उग सकते हैं।', evidence: null },
    ],
  },
]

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
  { ...firstRecall, name: 'Long answer', draft: `${partialAnswer} `.repeat(200).slice(0, 9_990) },
  { ...firstRecall, name: 'Hindi question', question: hindiQuestion, questionLanguage: 'hi' },
  { ...firstRecall, name: 'Own book', question: 'Why do monsoon winds blow from the sea?', canReplace: true },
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

const question = (book_id: string, page: number, text: string, language = 'en'): OpenChallenge => ({
  challenge_id: `${book_id}-${page}`,
  question: text,
  language,
  source_viewed: false,
  book_id,
  page,
})
const seedBook: LibraryEntry = {
  book: { book_id: 'seed', title: firstReader.title, language: 'en', total_pages: 2 },
  kind: 'sample',
  bookmark: null,
  open_challenges: [],
}
const ownBook = (book_id: string, title: string, total_pages: number): LibraryEntry => ({
  book: { book_id, title, language: 'und', total_pages },
  kind: 'private',
  bookmark: null,
  open_challenges: [],
})
const monsoon = ownBook('b1', 'Monsoon winds', 3)
const savedOn = (entry: LibraryEntry, page: number): LibraryEntry => ({
  ...entry,
  bookmark: { book_id: entry.book.book_id, page },
})
const library = (...books: LibraryEntry[]): Library => ({ books, chapter_processing: true, replaceable_ids: [] })
const due = (book_id: string, page: number) => ({ challenge_id: book_id, book_id, page, due_at: inMinutes(-5) })

const seedOpen: LibraryEntry = { ...seedBook, open_challenges: [question('seed', 2, seedQuestion)] }
const firstHome: HomeSample = {
  name: 'First visit',
  shelf: { library: library(seedBook), reviews: [], nextReview: null },
}
const homeSamples: HomeSample[] = [
  firstHome,
  {
    name: 'Question left open',
    shelf: { library: library(seedOpen), reviews: [], nextReview: inMinutes(10) },
  },
  {
    name: 'Two reviews due',
    shelf: {
      library: library(savedOn(monsoon, 1), savedOn(seedBook, 2)),
      reviews: [due('b1', 1), due('seed', 2)],
      nextReview: inMinutes(-5),
    },
  },
  {
    name: 'Ideas missed',
    shelf: { library: library({ ...seedOpen, missed: 1 }, { ...monsoon, missed: 3 }), reviews: [], nextReview: inMinutes(10) },
  },
  { name: 'Saved page is hidden', shelf: { library: library(savedOn(seedOpen, 2)), reviews: [], nextReview: null } },
  {
    name: 'Five books',
    shelf: {
      library: library(
        monsoon,
        ownBook('b2', 'Chapter 4: The Making of a Global World and its Economy before the First World War', 5),
        ownBook('b3', 'मानसूनी हवाएँ', 2),
        ownBook('b4', 'Photosynthesis', 1),
        ownBook('b5', 'Human eye', 4),
        seedBook,
      ),
      reviews: [],
      nextReview: inMinutes(24 * 60),
    },
  },
]
const bookSamples: (BooksSample | BookSample)[] = [
  { name: 'Few books', covers: { library: library(savedOn(monsoon, 1), seedBook), reviews: [], nextReview: null } },
  { name: 'No more books', covers: homeSamples.at(-1)?.shelf ?? firstHome.shelf },
  { name: 'Own book', entry: { ...savedOn(monsoon, 2), missed: 3 } },
  { name: 'Hidden page', entry: savedOn(seedOpen, 2), hidden: true },
]
const monsoonText =
  'In summer, land heats up faster than the sea. The warm air over the land rises and leaves low pressure behind. Moist air from the sea flows in to fill it and brings rain.'
const chosenPdf = (pages: string[]): BookDraft => ({
  title: 'Monsoon winds',
  text: '',
  pdf: { name: 'Class 10 Geography, the climate of India', pages },
  scan: null,
  from: '1',
  to: String(pages.length),
})
const scannedPdf = (read: Scan['read'] = {}): BookDraft => ({
  ...EMPTY_DRAFT,
  title: 'Monsoon winds',
  scan: {
    name: 'Class 10 Geography, old print',
    // The samples never open it.
    file: new File([], 'scan.pdf'),
    total: 24,
    language: Object.keys(read).length > 0 ? 'en' : '',
    read,
    original: '',
    text: '',
  },
  from: '3',
  to: '8',
})
const addSamples: AddSample[] = [
  { name: 'Empty', added: EMPTY_DRAFT },
  { name: 'Pasted text', added: { ...EMPTY_DRAFT, title: 'Monsoon winds', text: monsoonText } },
  { name: 'PDF chosen', added: chosenPdf([`${monsoonText}\n\n${monsoonText}`, monsoonText]) },
  { name: 'Too many pages', added: chosenPdf(Array.from({ length: 400 }, () => monsoonText.repeat(10))) },
  { name: 'Scanned PDF', added: scannedPdf() },
  {
    name: 'Some scans read',
    added: scannedPdf(Object.fromEntries([3, 4, 6].map((page) => [scanKey('en', page), { text: monsoonText, left_out: 1 }]))),
  },
  {
    name: 'Text of a scan',
    added: { ...EMPTY_DRAFT, title: 'Monsoon winds', text: monsoonText },
    scanned: { leftOut: 3 },
  },
]

const missedIdea = (idea_id: string, page: number, excerpt: string, status: IdeaStatus = 'missing') => ({
  idea_id,
  status,
  evidence: { page, start: 0, end: Array.from(excerpt).length, excerpt },
})
const missedItems: MissedItem[] = [
  {
    page: 1,
    question: 'What heats up faster than the sea in summer? What does the moist air bring?',
    question_language: 'en',
    ideas: [missedIdea('i1', 1, 'In summer, land heats up faster than the sea.')],
  },
  {
    page: 3,
    question: 'What forces the air to climb? Why is Pune drier than Mumbai?',
    question_language: 'en',
    ideas: [
      missedIdea('i2', 3, 'The mountains force the air to climb.', 'contradicted'),
      missedIdea('i3', 3, 'Places east of the Ghats lie in a rain shadow.'),
    ],
  },
]
const threeMissed: MissedSample = {
  name: 'Three ideas',
  language: 'en',
  missed: {
    book_id: 'b1',
    summary_language: 'en',
    items: missedItems,
    summary:
      'Land warms faster than the sea, so moist sea air moves in. The mountains push this air up, and it drops its rain on their western side. The eastern side stays drier.',
  },
}
const missedSamples: MissedSample[] = [
  threeMissed,
  {
    name: 'Summary in Hindi',
    language: 'hi',
    missed: {
      ...threeMissed.missed,
      summary_language: 'hi',
      summary: 'गर्मियों में ज़मीन समुद्र से जल्दी गर्म होती है। पहाड़ हवा को ऊपर धकेलते हैं, इसलिए उनके पूर्व में कम बारिश होती है।',
    },
  },
  { ...threeMissed, name: 'Summary fails', missed: { ...threeMissed.missed, summary: null, summary_language: null } },
  {
    ...threeMissed,
    name: 'All remembered now',
    missed: { ...threeMissed.missed, items: [], summary: null, summary_language: null },
  },
]

const sampleGroups = [
  { title: 'Home', samples: homeSamples },
  { title: 'My books', samples: bookSamples },
  { title: 'Add a book', samples: addSamples },
  { title: 'Reading screen', samples: readerSamples },
  { title: 'Recall screen', samples: recallSamples },
  { title: 'Answer screen', samples: answerSamples },
  { title: 'Feedback screen', samples: feedbackSamples },
  { title: 'What you missed', samples: missedSamples },
]

type Sample =
  | HomeSample
  | BooksSample
  | BookSample
  | AddSample
  | ReaderSample
  | RecallSample
  | AnswerSample
  | FeedbackSample
  | MissedSample

function SampleAdd({ sample, onAdd }: { sample: AddSample; onAdd: () => void }) {
  const [draft, setDraft] = useState(sample.added)
  const details = { draft, onChange: setDraft, onAdd }
  if (draft.pdf) return <ChoosePages {...details} onRemove={() => setDraft({ ...draft, pdf: null })} />
  if (draft.text) return <PasteText {...details} {...(sample.scanned && { scanned: sample.scanned })} />
  if (draft.scan)
    return (
      <ScanPages
        draft={{ ...draft, scan: draft.scan }}
        onChange={setDraft}
        languages={['en', 'hi', 'bn', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te']}
        onRead={onAdd}
        onContinue={onAdd}
        onRemove={() => setDraft(EMPTY_DRAFT)}
        reading={null}
      />
    )
  return (
    <AddBook
      chosen={null}
      onRead={(name, pages) =>
        setDraft({ ...draft, title: name, pdf: { name, pages }, from: '1', to: String(pages.length) })
      }
      onPaste={() => setDraft({ ...draft, text: monsoonText })}
    />
  )
}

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
      onAnswer={() => onPress('Hide the page and ask me')}
      onBooks={() => onPress('Go to my books')}
    />
  )
}

/** Every screen with sample data, including the rare ones. Only for development:
 *  it opens at /samples.html and is not part of the built app. */
export function Samples() {
  const [selected, setSelected] = useState<Sample>(firstHome)
  const [draft, setDraft] = useState('')
  const [isWriting, setIsWriting] = useState(true)
  const [pressed, setPressed] = useState('')

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-10 px-6 py-10">
      <header>
        <p lang="hi" className="font-book text-3xl leading-normal">
          स्मृति
        </p>
        <h1 className="mt-2 text-xl font-medium">Block print style check</h1>
        <p className="text-soft">A development page with sample data. Nothing here checks a real answer.</p>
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
        {'shelf' in selected ? (
          <Home
            shelf={selected.shelf}
            onAnswer={(_, page) => setPressed(`Answer about page ${page}`)}
            onRead={(_, page) => setPressed(`Read page ${page}`)}
            onAdd={() => setPressed('Add a book')}
          />
        ) : 'covers' in selected ? (
          <Books
            shelf={selected.covers}
            onOpen={({ title }) => setPressed(title)}
            onAdd={() => setPressed('Add a book')}
          />
        ) : 'entry' in selected ? (
          <BookMenu
            entry={selected.entry}
            isHidden={() => selected.hidden ?? false}
            onRead={(page) => setPressed(`Read page ${page}`)}
            onAnswer={(page) => setPressed(`Answer about page ${page}`)}
            onAsk={() => setPressed('Ask me a question')}
            onMissed={() => setPressed('Practise what I missed')}
            onDelete={() => setPressed('Delete this book')}
          />
        ) : 'missed' in selected ? (
          <Missed
            book={monsoon.book}
            missed={selected.missed}
            language={selected.language}
            onAsk={(page) => setPressed(`Ask me again about page ${page}`)}
          />
        ) : 'added' in selected ? (
          <SampleAdd key={selected.name} sample={selected} onAdd={() => setPressed('Ask me questions')} />
        ) : 'pages' in selected ? (
          <SampleReader key={selected.name} sample={selected} onPress={setPressed} />
        ) : 'shown' in selected ? (
          <Answer
            title={firstReader.title}
            titleLanguage="en"
            page={2}
            question={selected.question}
            questionLanguage={selected.language}
            ideas={selected.shown}
            onNext={selected.isLast ? undefined : () => setPressed('Next question')}
            onBooks={() => setPressed('Go to my books')}
            onTry={() => setPressed('Hide it and let me try')}
          />
        ) : 'feedback' in selected ? (
          <Feedback
            title={firstReader.title}
            titleLanguage="en"
            question={selected.question}
            questionLanguage={selected.questionLanguage}
            answer={selected.answer}
            page={2}
            pageText={selected.pageText}
            pageLanguage={selected.pageLanguage}
            feedback={selected.feedback}
            onTryAgain={() => setPressed('Try again')}
            onFix={() => setPressed('Change my answer')}
            onNext={() => setPressed('Next question')}
            onShowInBook={() => setPressed('Look at the page')}
            onBooks={() => setPressed('Go to my books')}
          />
        ) : (
          <Recall
            key={selected.name}
            title={firstReader.title}
            titleLanguage="en"
            isWriting={isWriting}
            onWritingChange={setIsWriting}
            page={2}
            question={selected.question}
            questionLanguage={selected.questionLanguage}
            hint={null}
            answer={draft}
            onAnswerChange={(answer) => {
              setDraft(answer)
              setPressed('')
            }}
            sourceViewed={selected.sourceViewed}
            onCheck={() => setPressed('Check my answer')}
            onShowInBook={() => setPressed('Look at the page')}
            onShowAnswer={() => setPressed('I don’t know')}
            onReplace={selected.canReplace ? () => setPressed('Ask me something else') : undefined}
          />
        )}
        <p aria-live="polite" className="text-soft mt-3 min-h-6">
          {pressed && `“${pressed}” works. The home page shows what comes next.`}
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
