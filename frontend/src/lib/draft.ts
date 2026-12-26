const KEY = 'smriti-draft'

/** Keeps the answer to one question in this browser tab, so a reload doesn't lose it.
 *  An empty answer, or no question, removes what was kept. */
export function keepDraft(question: string | null, answer: string) {
  try {
    if (question && answer) sessionStorage.setItem(KEY, JSON.stringify({ question, answer }))
    else sessionStorage.removeItem(KEY)
  } catch {
    // Some browsers refuse to keep anything. The answer is still on the screen.
  }
}

/** The answer that was kept for this question, or an empty one. */
export function keptDraft(question: string): string {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null')
    return kept?.question === question && typeof kept.answer === 'string' ? kept.answer : ''
  } catch {
    return ''
  }
}
