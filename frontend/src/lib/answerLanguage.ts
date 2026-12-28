const WORD = /[\p{L}\p{M}]+/gu
/** Each of these scripts belongs to one language that Smriti can offer. Devanagari is shared by Hindi and Marathi. */
const SCRIPTS: [string, RegExp][] = [
  ['hi', /\p{Script=Devanagari}/u],
  ['bn', /\p{Script=Bengali}/u],
  ['gu', /\p{Script=Gujarati}/u],
  ['kn', /\p{Script=Kannada}/u],
  ['ml', /\p{Script=Malayalam}/u],
  ['or', /\p{Script=Oriya}/u],
  ['pa', /\p{Script=Gurmukhi}/u],
  ['ta', /\p{Script=Tamil}/u],
  ['te', /\p{Script=Telugu}/u],
]
/** Short everyday words, and parts of words, that only one of the two languages uses. */
const MARATHI = /^(आहे|आहेत|आणि|नाही|नाहीत|म्हणून|असते|असतो|असतात|झाले|झाली|झाला|मला|ते|ती|हे|जे|पण|खूप)$|ळ|च्या|मुळे|मध्ये/u
const HINDI = /^(है|हैं|और|नहीं|में|से|का|की|के|को|ने|पर|यह|वह|क्योंकि|होता|होती|था|थी|थे|बहुत|मुझे)$/u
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
  const words = answer.toLowerCase().normalize('NFC').match(WORD) ?? []
  const count = (pattern: RegExp) => words.filter((word) => pattern.test(word)).length
  const hinglish = words.filter((word) => HINGLISH.has(word)).length

  let best = 'en'
  let most = 0
  for (const [language, script] of SCRIPTS) {
    const native = count(script)
    // One Hindi-looking word in Latin letters proves nothing, but it adds to words in Devanagari.
    const found = language === 'hi' && (native > 0 || hinglish > 1) ? native + hinglish : native
    if (found > most) [best, most] = [language, found]
  }
  // Answers often hold English terms, and an English answer may quote one Indian word.
  if (most === 0 || most / words.length < 0.15) return 'en'
  if (best === 'hi' && count(MARATHI) > count(HINDI)) best = 'mr'
  return offered.includes(best) ? best : 'en'
}
