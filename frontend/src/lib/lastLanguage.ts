const FEEDBACK = 'smriti-language'
const LISTENING = 'smriti-listening'

function keep(key: string, language: string) {
  try {
    localStorage.setItem(key, language)
  } catch {
    // Some browsers refuse to keep anything. The student is asked again then, or gets English.
  }
}

function last(key: string, offered: string[]): string | null {
  try {
    const kept = localStorage.getItem(key)
    return kept && offered.includes(kept) ? kept : null
  } catch {
    return null
  }
}

/** Keeps the language of the last feedback in this browser, so a later visit can use it too. */
export const keepLanguage = (language: string) => keep(FEEDBACK, language)
/** The language of the last feedback, or English where Smriti doesn't know or offer it. */
export const lastLanguage = (offered: string[]) => last(FEEDBACK, offered) ?? 'en'

/** The same for the language that questions are read aloud in. */
export const keepListening = (language: string) => keep(LISTENING, language)
/** The language the student chose to hear questions in, or null before they chose one. */
export const lastListening = (offered: string[]) => last(LISTENING, offered)

export function forgetLanguage() {
  try {
    localStorage.removeItem(FEEDBACK)
    localStorage.removeItem(LISTENING)
  } catch {
    // Nothing was kept.
  }
}
