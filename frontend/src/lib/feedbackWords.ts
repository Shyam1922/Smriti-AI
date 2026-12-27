import type { IdeaStatus } from './evidence'

type FeedbackWords = {
  language: string
  complete: string
  uncertain: string
  partial: (remembered: number, all: number) => string
  status: Record<IdeaStatus, string>
  hint: string
}

const english: FeedbackWords = {
  language: 'en',
  complete: 'You remembered every idea',
  uncertain: 'Part of your answer isn’t clear yet',
  partial: (remembered, all) =>
    remembered === 0 ? 'No ideas remembered yet' : `You remembered ${remembered} of ${all} ideas`,
  status: {
    covered: 'Remembered',
    missing: 'Missing',
    contradicted: 'Doesn’t match the book',
    uncertain: 'Not clear yet',
  },
  hint: 'Hint',
}

const hindi: FeedbackWords = {
  language: 'hi',
  complete: 'आपको सारी बातें याद रहीं',
  uncertain: 'आपके जवाब का एक हिस्सा अभी साफ़ नहीं है',
  partial: (remembered, all) =>
    remembered === 0 ? 'अभी कोई बात याद नहीं आई' : `आपको ${all} में से ${remembered} ${remembered === 1 ? 'बात याद रही' : 'बातें याद रहीं'}`,
  status: {
    covered: 'याद रहा',
    missing: 'छूट गया',
    contradicted: 'किताब से मेल नहीं खाता',
    uncertain: 'अभी साफ़ नहीं',
  },
  hint: 'संकेत',
}

/** The page's own words around the feedback, in the language the server answered in where they exist. */
export const feedbackWords = (language: string) => (language === 'hi' ? hindi : english)
