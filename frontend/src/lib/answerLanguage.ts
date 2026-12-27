const WORD = /[\p{L}\p{M}]+/gu
const DEVANAGARI = /\p{Script=Devanagari}/u
/** Common Hindi words written in Latin letters. None of them is an everyday English word. */
const HINGLISH = new Set(
  (
    'agar aur bahut bhi gaya hai hain hoga hota hote hoti isliye iska jab jata jati jaata jaati ka karna karne ' +
    'karta karte karti ke ki ko kuch kyonki kyunki lekin liye mein nahi nahin phir raha rahe rahi se taaki taki tha thi ' +
    'toh uska wala woh yeh'
  ).split(' '),
)

/** The language for the feedback: the one the student answered in, or English where Smriti doesn't offer it.
 *  The same words always give the same language, so sending an answer again never changes it. */
export function answerLanguage(answer: string, offered: string[]): string {
  if (!offered.includes('hi')) return 'en'
  const words = answer.toLowerCase().match(WORD) ?? []
  const devanagari = words.filter((word) => DEVANAGARI.test(word)).length
  const hinglish = words.filter((word) => HINGLISH.has(word)).length
  // Hindi answers often hold English terms, and an English answer may quote one Hindi word.
  const isHindi = (devanagari > 0 || hinglish > 1) && (devanagari + hinglish) / words.length >= 0.15
  return isHindi ? 'hi' : 'en'
}
