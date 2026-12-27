/** Text copied or read from a PDF or Word can hold invisible characters that the server
 *  refuses. Page and column breaks become new lines, and the others are removed. */
export const cleanText = (text: string) =>
  text.replace(/[\f\v\x85]/g, '\n').replace(/[\p{Cc}\p{Cs}]/gu, (hidden) => (/[\t\n]/.test(hidden) ? hidden : ''))

export const cleanTitle = (title: string) => title.replace(/[\p{Cc}\u2028\u2029]/gu, ' ').replace(/\p{Cs}/gu, '')
