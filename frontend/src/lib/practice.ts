/** What the practice page says instead. Nothing is sent to Sarvam there, its data
 *  is deleted when the server stops, and voice can't work. App.tsx passes this on
 *  only for `npm run dev:practice`, so the built page doesn't contain it. */
export const PRACTICE = {
  notice:
    'Practice server: nothing is sent to Sarvam. It only compares words, so its questions are simple and it can judge your answer wrongly. Voice is switched off here.',
  deletion: 'Everything is deleted when the practice server stops.',
  permission: {
    chaptersTitle: 'Can Smriti ask about your books?',
    intro: 'This is practice, so nothing is sent to Sarvam. Smriti compares words on this computer.',
    chapters:
      'Asks general questions about the page you are reading. To have your answers checked, also tick the choice below.',
    answers: 'Compares your answer with words from the book.',
  },
}

export type Practice = typeof PRACTICE
