import { expect, test } from 'vitest'
import { answerLanguage } from './answerLanguage'

const BOTH = ['en', 'hi']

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
})

test.each([
  'Cold storage keeps them fresh for longer, and they sprout a few to see if they are still alive.',
  'The Hindi word for steam is भाप, and steam rises from hot water into the air.',
  'It is not the cold per se.',
  '42',
])('feedback on "%s" is in English', (answer) => {
  expect(answerLanguage(answer, BOTH)).toBe('en')
})

test('the feedback stays in English while the server offers only English', () => {
  expect(answerLanguage('भाप ठंडी होकर पानी बनती है।', ['en'])).toBe('en')
})
