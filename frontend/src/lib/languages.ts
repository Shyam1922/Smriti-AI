const names = new Intl.DisplayNames('en-IN', { type: 'language' })

/** The names as their readers write them. Not every phone knows them all. */
const own: Record<string, string> = {
  bn: 'বাংলা',
  en: 'English',
  gu: 'ગુજરાતી',
  hi: 'हिन्दी',
  kn: 'ಕನ್ನಡ',
  ml: 'മലയാളം',
  mr: 'मराठी',
  or: 'ଓଡ଼ିଆ',
  pa: 'ਪੰਜਾਬੀ',
  ta: 'தமிழ்',
  te: 'తెలుగు',
}

/** The name in English, such as Hindi for hi. */
export const languageName = (language: string) => names.of(language) ?? language
/** The name in the language itself, such as हिन्दी for hi. */
export const ownName = (language: string) => own[language] ?? languageName(language)
