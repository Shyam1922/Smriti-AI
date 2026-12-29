import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { expect, test, vi } from 'vitest'
import type { Evidence, IdeaStatus } from '../lib/evidence'
import { Feedback, type FeedbackResult } from './Feedback'

const pageText = 'Cool storage slows ageing. Staff test the seeds. New crops replace old ones.'
const firstEvidence: Evidence = { page: 1, start: 0, end: 26, excerpt: 'Cool storage slows ageing.' }
const secondEvidence: Evidence = { page: 1, start: 27, end: 48, excerpt: 'Staff test the seeds.' }

function sample(second: IdeaStatus, changes: Partial<FeedbackResult> = {}): FeedbackResult {
  return {
    language: 'en',
    result: second === 'covered' ? 'complete' : second === 'uncertain' ? 'uncertain' : 'partial',
    ideas: [
      { idea_id: 'i1', status: 'covered', message: 'You explained storage.', evidence: firstEvidence },
      { idea_id: 'i2', status: second, message: 'Message about the second idea.', evidence: secondEvidence },
    ],
    hint: second === 'covered' ? null : 'How do they know the seeds still work?',
    retry_allowed: second !== 'covered',
    next_review_at: null,
    ...changes,
  }
}

function show(feedback: FeedbackResult, more: Partial<ComponentProps<typeof Feedback>> = {}) {
  const onTryAgain = vi.fn<() => void>()
  const onShowInBook = vi.fn<() => void>()
  const onFix = vi.fn<() => void>()
  const onNext = vi.fn<() => void>()
  const onBooks = vi.fn<() => void>()
  const view = render(
    <Feedback
      title="The Science of Seeds"
      titleLanguage="en"
      question="Why do seed banks test seeds?"
      questionLanguage="en"
      answer="Cold keeps them fresh."
      page={1}
      pageText={pageText}
      pageLanguage="en"
      feedback={feedback}
      onTryAgain={onTryAgain}
      onFix={onFix}
      onNext={onNext}
      onShowInBook={onShowInBook}
      onBooks={onBooks}
      {...more}
    />,
  )
  return { ...view, onTryAgain, onFix, onNext, onShowInBook, onBooks }
}

const row = (words: string) => {
  const found = screen.getAllByRole('listitem').find((item) => item.textContent.includes(words))
  if (!found) throw new Error(`no idea with ${words}`)
  return found
}

test.each<[IdeaStatus, string, string]>([
  ['covered', 'Remembered', 'You remembered every idea'],
  ['missing', 'Missing', 'You remembered 1 of 2 ideas'],
  ['contradicted', 'Doesn’t match the book', 'You remembered 1 of 2 ideas'],
  ['uncertain', 'Not clear yet', 'Part of your answer isn’t clear yet'],
])('a %s idea is described in words', (status, label, heading) => {
  show(sample(status))

  expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
  expect(row('Message about the second idea.')).toHaveTextContent(`${label}Message about the second idea.`)
})

test('the hint appears without the missing words from the book', () => {
  const { container } = show(sample('missing'))

  expect(screen.getByText('How do they know the seeds still work?')).toBeInTheDocument()
  expect(container.innerHTML).not.toContain('Staff test')
  expect(container.innerHTML).not.toContain('New crops')
})

test('each button does its own job', async () => {
  const user = userEvent.setup()
  const { onTryAgain, onFix, onNext, onShowInBook } = show(sample('missing'))
  const presses = [
    ['Change my answer', onFix],
    ['Try again', onTryAgain],
    ['Next question', onNext],
    ['Look at the page', onShowInBook],
  ] as const

  for (const [index, [name, action]] of presses.entries()) {
    if (name === 'Look at the page') await user.click(screen.getByRole('button', { name: 'Help' }))
    await user.click(screen.getByRole('button', { name }))
    expect(action).toHaveBeenCalledOnce()
    expect(presses.filter(([, other]) => other.mock.calls.length > 0)).toHaveLength(index + 1)
  }
})

test('a spoken answer says what was heard, because a word can be wrong', () => {
  show(sample('missing'), { wasSpoken: true })
  expect(screen.getByText('What you said')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Fix the words' })).toBeInTheDocument()
  expect(screen.queryByText('Your answer')).not.toBeInTheDocument()
})

test('without another question, none is offered', () => {
  show(sample('missing'), { onNext: undefined })
  expect(screen.queryByRole('button', { name: 'Next question' })).not.toBeInTheDocument()
})

test('waiting and problems are shown between listening and the ideas, where the student looks', () => {
  show(sample('missing'), {
    listening: { sound: null, startAtOnce: false, onListen: () => undefined },
    status: <p>Getting the sound…</p>,
  })

  const inOrder = ['Listen', 'Getting the sound…', 'Missing', 'Try again', 'Help', 'Next question']
  const shown = screen.getAllByText((text) => inOrder.includes(text)).map((element) => element.textContent)
  expect(shown).toEqual(inOrder)
})

test('a complete answer has no hint and no retry, and leads back to the book', async () => {
  const { onShowInBook, onNext } = show(sample('covered'))

  expect(screen.queryByText('Hint')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Help' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Change my answer' })).not.toBeInTheDocument()
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Read the page again' }))
  expect(onShowInBook).toHaveBeenCalledOnce()
  await user.click(screen.getByRole('button', { name: 'Next question' }))
  expect(onNext).toHaveBeenCalledOnce()
})

test('at the end of a book, a complete answer leads to the books', async () => {
  const { onBooks } = show(sample('covered'), { onNext: undefined })
  await userEvent.setup().click(screen.getByRole('button', { name: 'Go to my books' }))
  expect(onBooks).toHaveBeenCalledOnce()
})

test('what is missing comes first, with the hint, and only remembered ideas show the book', () => {
  show(sample('missing'))
  const [first, second] = screen.getAllByRole('listitem')
  expect(first).toHaveTextContent(/^MissingMessage about the second idea\.HintHow do they know the seeds still work\?$/)
  expect(second).toHaveTextContent(/^RememberedYou explained storage\.Cool storage slows ageing\.$/)
})

test('a bad position shows nothing from the book but keeps all the written feedback', () => {
  const feedback = sample('missing')
  feedback.ideas[1]!.evidence = null
  const { container } = show(feedback)

  expect(container.innerHTML).not.toContain('Cool storage')
  expect(screen.getByText('You explained storage.')).toBeInTheDocument()
  expect(screen.getByText('How do they know the seeds still work?')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
})

test('nothing remembered is said plainly', () => {
  const feedback = sample('missing')
  feedback.ideas[0]!.status = 'missing'
  show(feedback)

  expect(screen.getByRole('heading', { name: 'No ideas remembered yet' })).toBeInTheDocument()
})

test('question, messages and hint carry their own language', () => {
  show(sample('missing', { language: 'hi' }), { questionLanguage: 'bn' })

  expect(screen.getByText('Why do seed banks test seeds?')).toHaveAttribute('lang', 'bn')
  expect(screen.getByText('You explained storage.')).toHaveAttribute('lang', 'hi')
  expect(screen.getByText('How do they know the seeds still work?')).toHaveAttribute('lang', 'hi')
})

test.each<[IdeaStatus, string, string]>([
  ['covered', 'याद रहा', 'आपको सारी बातें याद रहीं'],
  ['missing', 'छूट गया', 'आपको 2 में से 1 बात याद रही'],
  ['contradicted', 'किताब से मेल नहीं खाता', 'आपको 2 में से 1 बात याद रही'],
  ['uncertain', 'अभी साफ़ नहीं', 'आपके जवाब का एक हिस्सा अभी साफ़ नहीं है'],
])('Hindi feedback names a %s idea in Hindi', (status, label, heading) => {
  show(sample(status, { language: 'hi' }))

  expect(screen.getByRole('heading', { name: heading })).toHaveAttribute('lang', 'hi')
  const second = row('Message about the second idea.')
  expect(second).toHaveTextContent(`${label}Message about the second idea.`)
  expect(within(second).getByText(label)).toHaveAttribute('lang', 'hi')
  if (status !== 'covered') expect(screen.getByText('संकेत')).toHaveAttribute('lang', 'hi')
})

test('nothing remembered is said plainly in Hindi too', () => {
  const feedback = sample('missing', { language: 'hi' })
  feedback.ideas[0]!.status = 'missing'
  show(feedback)

  expect(screen.getByRole('heading', { name: 'अभी कोई बात याद नहीं आई' })).toBeInTheDocument()
})

test.each([
  ['bn', 'বাদ পড়েছে', '2টির মধ্যে 1টি কথা মনে আছে', 'ইঙ্গিত'],
  ['gu', 'રહી ગયું', 'તમને 2 માંથી 1 વાત યાદ રહી', 'સંકેત'],
  ['kn', 'ಬಿಟ್ಟುಹೋಗಿದೆ', 'ನಿಮಗೆ 2 ರಲ್ಲಿ 1 ವಿಷಯ ನೆನಪಿದೆ', 'ಸುಳಿವು'],
  ['ml', 'വിട്ടുപോയി', '2 കാര്യങ്ങളിൽ 1 എണ്ണം നിങ്ങൾ ഓർത്തു', 'സൂചന'],
  ['mr', 'राहून गेले', 'तुम्हाला 2 पैकी 1 गोष्ट आठवली', 'सूचना'],
  ['or', 'ଛାଡ଼ିଯାଇଛି', '2ଟିରୁ 1ଟି କଥା ମନେ ଅଛି', 'ସୂଚନା'],
  ['pa', 'ਰਹਿ ਗਿਆ', 'ਤੁਹਾਨੂੰ 2 ਵਿੱਚੋਂ 1 ਗੱਲ ਯਾਦ ਰਹੀ', 'ਇਸ਼ਾਰਾ'],
  ['ta', 'விடுபட்டது', '2 கருத்துகளில் 1 நினைவில் உள்ளது', 'குறிப்பு'],
  ['te', 'వదిలేశారు', 'మీకు 2లో 1 విషయం గుర్తుంది', 'సూచన'],
])('feedback in "%s" has its own label, heading and hint', (language, label, heading, hint) => {
  show(sample('missing', { language }))

  expect(screen.getByRole('heading', { name: heading })).toHaveAttribute('lang', language)
  expect(screen.getByText(label)).toHaveAttribute('lang', language)
  expect(screen.getByText(hint)).toHaveAttribute('lang', language)
})

test('a language without its own words here keeps English labels, marked as English', () => {
  show(sample('missing', { language: 'ur' }))

  expect(screen.getByText('Missing')).toHaveAttribute('lang', 'en')
  expect(screen.getByText('You explained storage.')).toHaveAttribute('lang', 'ur')
})

test('the next review is shown when one is planned', () => {
  show(sample('covered', { next_review_at: '2020-01-01T10:00:00+05:30' }))
  expect(screen.getByText('Smriti can ask you again now.')).toBeInTheDocument()
})

test('nothing is said about a review when none is planned', () => {
  show(sample('uncertain'))
  expect(screen.queryByText(/ask(s)? you again/)).not.toBeInTheDocument()
})
