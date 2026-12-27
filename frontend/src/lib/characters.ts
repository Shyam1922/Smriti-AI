/** The longest answer the server takes. */
export const ANSWER_LIMIT = 10_000

/** Counts the way the server counts, so an emoji is one character, not two. */
export const countCharacters = (text: string) => Array.from(text).length

export const characters = (count: number) => `${Math.abs(count).toLocaleString('en-IN')} ${count === 1 ? 'character' : 'characters'}`
