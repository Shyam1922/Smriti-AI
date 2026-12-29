import type { AssessedIdea, Evidence } from '../lib/evidence'

/* The records in contracts/data-contract.md, v0.3 and v0.4. Names match the server.
   Times are text such as 2026-12-25T10:10:00+05:30. */

export type Consent = { text_assessment: boolean; speech: boolean }

export type SessionInfo = {
  expires_at: string
  /** Null until the student has answered the question about consent. */
  consent: Consent | null
  /** English is always first. */
  feedback_languages: string[]
  /** Whether pictures of pages can be turned into text. Older servers leave it out. */
  scans?: boolean
}

export type Book = { book_id: string; title: string; language: string; total_pages: number }

export type Page = {
  book_id: string
  page: number
  total_pages: number
  language: string
  text: string
  recall_available: boolean
}

export type Bookmark = { book_id: string; page: number }

export type DueReview = { challenge_id: string; book_id: string; page: number; due_at: string }

export type ReviewSummary = { due_reviews: DueReview[]; next_review_at: string | null }

export type ChallengeInput = {
  book_id: string
  page: number
  /** The challenge_id of a due review, or null to continue or practise. */
  review_of: string | null
}

export type Challenge = { challenge_id: string; question: string; language: string; source_viewed: boolean }

export type OpenChallenge = Challenge & { book_id: string; page: number }

/** A question as it is read aloud. The sound is a WAV file, written as base64. */
export type SpokenQuestion = { challenge_id: string; language: string; question: string; audio: string }

/** What a good answer says, for a student who doesn't know it. */
export type ShownAnswer = {
  challenge_id: string
  ideas: { idea_id: string; answer: string; evidence: Evidence | null }[]
}

export type Opening = ReviewSummary & {
  book: Book
  bookmark: Bookmark | null
  open_challenge: OpenChallenge | null
}

export type LibraryEntry = {
  book: Book
  /** Private is a book that this student added. */
  kind: 'sample' | 'private'
  bookmark: Bookmark | null
  open_challenges: OpenChallenge[]
  /** How many ideas the student's last answers missed. Older servers leave it out. */
  missed?: number
}

export type Library = {
  /** The book used last comes first. */
  books: LibraryEntry[]
  /** Whether pages of their own books may go to Sarvam. Null until the student has answered. */
  chapter_processing: boolean | null
  /** Open questions that can still be swapped for another one. */
  replaceable_ids: string[]
}

export type MissedItem = { page: number; question: string; question_language: string; ideas: AssessedIdea[] }

export type Missed = {
  book_id: string
  items: MissedItem[]
  /** Both are null when it can't be written right now. */
  summary: string | null
  summary_language: string | null
}

export type BookInput = { client_request_id: string; title: string; text: string }

/** `left_out` counts what isn't plain text, such as tables, pictures and page numbers. */
export type ScannedPage = { text: string; left_out: number }

export type Transcript = { text: string; language: string }

export type AttemptInput = {
  challenge_id: string
  /** Use a new ID for each deliberate answer. To retry after a lost connection,
   *  send the same object again, so the server can recognise it. */
  client_request_id: string
  answer: string
  source_viewed: boolean
  feedback_language: string
}

export type Feedback = {
  attempt_id: string
  challenge_id: string
  /** Language of the messages and hint. */
  language: string
  result: 'complete' | 'partial' | 'uncertain'
  ideas: (AssessedIdea & { message: string })[]
  hint: string | null
  retry_allowed: boolean
  assessed_at: string
  /** The next review of this question. It may already be in the past. */
  next_review_at: string | null
}
