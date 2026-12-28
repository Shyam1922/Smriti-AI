const KEY = 'smriti-language'

/** Keeps the language of the last feedback in this browser, so a later visit can use it too. */
export function keepLanguage(language: string) {
  try {
    localStorage.setItem(KEY, language)
  } catch {
    // Some browsers refuse to keep anything. English is used then.
  }
}

/** The language of the last feedback, or English where Smriti doesn't know or offer it. */
export function lastLanguage(offered: string[]): string {
  try {
    const kept = localStorage.getItem(KEY)
    return kept && offered.includes(kept) ? kept : 'en'
  } catch {
    return 'en'
  }
}

export function forgetLanguage() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Nothing was kept.
  }
}
