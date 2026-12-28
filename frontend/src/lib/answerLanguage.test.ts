import { expect, test } from 'vitest'
import { answerLanguage } from './answerLanguage'

const BOTH = ['en', 'hi']
const ALL = ['en', 'hi', 'bn', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te']

test.each([
  'बीज बैंक बीजों को ठंडा और सूखा रखता है, ताकि वे जल्दी पुराने न हों।',
  'भाप',
  'Cool और dry रखने से ageing slow होती है।',
  'Seeds ko thandi aur sukhi jagah rakhte hain, taaki woh jaldi kharab na hon.',
  'Cool aur dry rakhne se ageing slow hoti hai, aur test se pata chalta hai ki seeds abhi bhi ug sakte hain.',
  'Staff check karte hain ki beej abhi bhi ankurit ho sakte hain ya nahi.',
  'Garam jagah mein rakhne se seeds zyada din chalte hain.',
  'Mujhe yaad nahi hai.',
  // What Sarvam wrote down for a Hinglish recording, which it called English.
  'Suraj ki garmi se, water evaporates into water vapor. Jab water vapor thanda hota hai, it condenses into tiny water droplets that form clouds.',
])('feedback on "%s" is in Hindi', (answer) => {
  expect(answerLanguage(answer, BOTH)).toBe('hi')
  expect(answerLanguage(answer, ALL)).toBe('hi')
})

test.each([
  'Cold storage keeps them fresh for longer, and they sprout a few to see if they are still alive.',
  'The Hindi word for steam is भाप, and steam rises from hot water into the air.',
  'It is not the cold per se.',
  '42',
])('feedback on "%s" is in English', (answer) => {
  expect(answerLanguage(answer, BOTH)).toBe('en')
  expect(answerLanguage(answer, ALL)).toBe('en')
})

test('the feedback stays in English while the server offers only English', () => {
  expect(answerLanguage('भाप ठंडी होकर पानी बनती है।', ['en'])).toBe('en')
})

const NATIVE: [string, string][] = [
  ['bn', 'মাটি সমুদ্রের চেয়ে তাড়াতাড়ি গরম হয়, তাই বৃষ্টি আসে।'],
  ['gu', 'જમીન દરિયા કરતાં જલદી ગરમ થાય છે.'],
  ['kn', 'ಭೂಮಿ ಸಮುದ್ರಕ್ಕಿಂತ ಬೇಗ ಬಿಸಿಯಾಗುತ್ತದೆ.'],
  ['ml', 'കര കടലിനേക്കാൾ വേഗം ചൂടാകുന്നു.'],
  ['mr', 'जमीन समुद्रापेक्षा लवकर गरम होते आणि वारा पाऊस आणतो.'],
  ['mr', 'पावसामुळे हवा थंड होते.'],
  ['mr', 'मला आठवत नाही.'],
  ['or', 'ସ୍ଥଳଭାଗ ସମୁଦ୍ର ଅପେକ୍ଷା ଶୀଘ୍ର ଗରମ ହୁଏ।'],
  ['pa', 'ਜ਼ਮੀਨ ਸਮੁੰਦਰ ਨਾਲੋਂ ਛੇਤੀ ਗਰਮ ਹੁੰਦੀ ਹੈ।'],
  ['ta', 'நிலம் கடலை விட வேகமாகச் சூடாகிறது.'],
  ['ta', 'Land கடலை விட fast ஆக heat ஆகும்.'],
  ['te', 'భూమి సముద్రం కంటే త్వరగా వేడెక్కుతుంది.'],
]

test.each(NATIVE)('feedback is in "%s" for "%s"', (language, answer) => {
  expect(answerLanguage(answer, ALL)).toBe(language)
})

test.each(NATIVE)('feedback stays in English while the server does not offer "%s" for "%s"', (_, answer) => {
  expect(answerLanguage(answer, BOTH)).toBe('en')
})

test.each([
  'धरती जल्दी गर्म होती है और हवा बारिश लाती है।',
  'ज़मीन। बारिश।',
  'गर्मी के कारण पानी भाप बनता है, पर ठंड में बूँदें बनती हैं।',
])('"%s" is Hindi, not Marathi', (answer) => {
  expect(answerLanguage(answer, ALL)).toBe('hi')
})

test('the language used most decides', () => {
  expect(answerLanguage('நிலம் சூடாகிறது, மழை வருகிறது, जमीन.', ALL)).toBe('ta')
  expect(answerLanguage('In Tamil the word for rain is மழை, and rain falls in June every year.', ALL)).toBe('en')
})
