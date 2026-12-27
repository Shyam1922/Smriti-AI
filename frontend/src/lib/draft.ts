const KEY = 'smriti-drafts'

function read(): Record<string, string> {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '{}')
    return kept && typeof kept === 'object' ? (kept as Record<string, string>) : {}
  } catch {
    return {}
  }
}

function write(drafts: Record<string, string>) {
  try {
    if (Object.keys(drafts).length > 0) sessionStorage.setItem(KEY, JSON.stringify(drafts))
    else sessionStorage.removeItem(KEY)
  } catch {
    // Some browsers refuse to keep anything. The answer is still on the screen.
  }
}

/** Keeps the answer to a question in this browser tab, so that a reload or another
 *  question doesn't lose it. An empty answer removes what was kept. */
export function keepDraft(question: string, answer: string) {
  const { [question]: _, ...others } = read()
  write(answer ? { ...others, [question]: answer } : others)
}

/** The answer that was kept for this question, or an empty one. */
export function keptDraft(question: string): string {
  const drafts = read()
  const kept = Object.hasOwn(drafts, question) ? drafts[question] : ''
  return typeof kept === 'string' ? kept : ''
}

/** Removes every draft, except those of the questions given. */
export function forgetDrafts(except: string[] = []) {
  write(Object.fromEntries(Object.entries(read()).filter(([question]) => except.includes(question))))
}
