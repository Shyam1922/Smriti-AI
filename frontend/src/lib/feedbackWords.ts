import type { IdeaStatus } from './evidence'

type FeedbackWords = {
  language: string
  complete: string
  uncertain: string
  partial: (remembered: number, all: number) => string
  status: Record<IdeaStatus, string>
  hint: string
}

const english: FeedbackWords = {
  language: 'en',
  complete: 'You remembered every idea',
  uncertain: 'Part of your answer isn’t clear yet',
  partial: (remembered, all) =>
    remembered === 0 ? 'No ideas remembered yet' : `You remembered ${remembered} of ${all} ideas`,
  status: {
    covered: 'Remembered',
    missing: 'Missing',
    contradicted: 'Doesn’t match the book',
    uncertain: 'Not clear yet',
  },
  hint: 'Hint',
}

const hindi: FeedbackWords = {
  language: 'hi',
  complete: 'आपको सारी बातें याद रहीं',
  uncertain: 'आपके जवाब का एक हिस्सा अभी साफ़ नहीं है',
  partial: (remembered, all) =>
    remembered === 0 ? 'अभी कोई बात याद नहीं आई' : `आपको ${all} में से ${remembered} ${remembered === 1 ? 'बात याद रही' : 'बातें याद रहीं'}`,
  status: {
    covered: 'याद रहा',
    missing: 'छूट गया',
    contradicted: 'किताब से मेल नहीं खाता',
    uncertain: 'अभी साफ़ नहीं',
  },
  hint: 'संकेत',
}

const bengali: FeedbackWords = {
  language: 'bn',
  complete: 'আপনার সব কথা মনে আছে',
  uncertain: 'আপনার উত্তরের একটি অংশ এখনও স্পষ্ট নয়',
  partial: (remembered, all) => (remembered === 0 ? 'এখনও কোনো কথা মনে পড়েনি' : `${all}টির মধ্যে ${remembered}টি কথা মনে আছে`),
  status: {
    covered: 'মনে আছে',
    missing: 'বাদ পড়েছে',
    contradicted: 'বইয়ের সঙ্গে মেলে না',
    uncertain: 'এখনও স্পষ্ট নয়',
  },
  hint: 'ইঙ্গিত',
}

const gujarati: FeedbackWords = {
  language: 'gu',
  complete: 'તમને બધી વાતો યાદ રહી',
  uncertain: 'તમારા જવાબનો એક ભાગ હજી સ્પષ્ટ નથી',
  partial: (remembered, all) => (remembered === 0 ? 'હજી કોઈ વાત યાદ આવી નથી' : `તમને ${all} માંથી ${remembered} વાત યાદ રહી`),
  status: {
    covered: 'યાદ રહ્યું',
    missing: 'રહી ગયું',
    contradicted: 'પુસ્તક સાથે મેળ ખાતું નથી',
    uncertain: 'હજી સ્પષ્ટ નથી',
  },
  hint: 'સંકેત',
}

const kannada: FeedbackWords = {
  language: 'kn',
  complete: 'ನಿಮಗೆ ಎಲ್ಲಾ ವಿಷಯಗಳು ನೆನಪಿವೆ',
  uncertain: 'ನಿಮ್ಮ ಉತ್ತರದ ಒಂದು ಭಾಗ ಇನ್ನೂ ಸ್ಪಷ್ಟವಾಗಿಲ್ಲ',
  partial: (remembered, all) => (remembered === 0 ? 'ಇನ್ನೂ ಯಾವ ವಿಷಯವೂ ನೆನಪಾಗಿಲ್ಲ' : `ನಿಮಗೆ ${all} ರಲ್ಲಿ ${remembered} ವಿಷಯ ನೆನಪಿದೆ`),
  status: {
    covered: 'ನೆನಪಿದೆ',
    missing: 'ಬಿಟ್ಟುಹೋಗಿದೆ',
    contradicted: 'ಪುಸ್ತಕಕ್ಕೆ ಹೊಂದಿಕೆಯಾಗುವುದಿಲ್ಲ',
    uncertain: 'ಇನ್ನೂ ಸ್ಪಷ್ಟವಾಗಿಲ್ಲ',
  },
  hint: 'ಸುಳಿವು',
}

const malayalam: FeedbackWords = {
  language: 'ml',
  complete: 'എല്ലാ കാര്യങ്ങളും നിങ്ങൾ ഓർത്തു',
  uncertain: 'നിങ്ങളുടെ ഉത്തരത്തിന്റെ ഒരു ഭാഗം ഇനിയും വ്യക്തമല്ല',
  partial: (remembered, all) => (remembered === 0 ? 'ഇതുവരെ ഒരു കാര്യവും ഓർമ്മ വന്നില്ല' : `${all} കാര്യങ്ങളിൽ ${remembered} എണ്ണം നിങ്ങൾ ഓർത്തു`),
  status: {
    covered: 'ഓർത്തു',
    missing: 'വിട്ടുപോയി',
    contradicted: 'പുസ്തകവുമായി ചേരുന്നില്ല',
    uncertain: 'ഇനിയും വ്യക്തമല്ല',
  },
  hint: 'സൂചന',
}

const marathi: FeedbackWords = {
  language: 'mr',
  complete: 'तुम्हाला सर्व गोष्टी आठवल्या',
  uncertain: 'तुमच्या उत्तराचा एक भाग अजून स्पष्ट नाही',
  partial: (remembered, all) => (remembered === 0 ? 'अजून एकही गोष्ट आठवली नाही' : `तुम्हाला ${all} पैकी ${remembered} गोष्ट आठवली`),
  status: {
    covered: 'आठवले',
    missing: 'राहून गेले',
    contradicted: 'पुस्तकाशी जुळत नाही',
    uncertain: 'अजून स्पष्ट नाही',
  },
  hint: 'सूचना',
}

const odia: FeedbackWords = {
  language: 'or',
  complete: 'ଆପଣଙ୍କର ସବୁ କଥା ମନେ ଅଛି',
  uncertain: 'ଆପଣଙ୍କ ଉତ୍ତରର ଗୋଟିଏ ଅଂଶ ଏବେ ବି ସ୍ପଷ୍ଟ ନୁହେଁ',
  partial: (remembered, all) => (remembered === 0 ? 'ଏପର୍ଯ୍ୟନ୍ତ କୌଣସି କଥା ମନେ ପଡ଼ିନାହିଁ' : `${all}ଟିରୁ ${remembered}ଟି କଥା ମନେ ଅଛି`),
  status: {
    covered: 'ମନେ ଅଛି',
    missing: 'ଛାଡ଼ିଯାଇଛି',
    contradicted: 'ବହି ସହ ମେଳ ଖାଉନାହିଁ',
    uncertain: 'ଏବେ ବି ସ୍ପଷ୍ଟ ନୁହେଁ',
  },
  hint: 'ସୂଚନା',
}

const punjabi: FeedbackWords = {
  language: 'pa',
  complete: 'ਤੁਹਾਨੂੰ ਸਾਰੀਆਂ ਗੱਲਾਂ ਯਾਦ ਰਹੀਆਂ',
  uncertain: 'ਤੁਹਾਡੇ ਜਵਾਬ ਦਾ ਇੱਕ ਹਿੱਸਾ ਅਜੇ ਸਾਫ਼ ਨਹੀਂ ਹੈ',
  partial: (remembered, all) => (remembered === 0 ? 'ਅਜੇ ਕੋਈ ਗੱਲ ਯਾਦ ਨਹੀਂ ਆਈ' : `ਤੁਹਾਨੂੰ ${all} ਵਿੱਚੋਂ ${remembered} ਗੱਲ ਯਾਦ ਰਹੀ`),
  status: {
    covered: 'ਯਾਦ ਰਿਹਾ',
    missing: 'ਰਹਿ ਗਿਆ',
    contradicted: 'ਕਿਤਾਬ ਨਾਲ ਮੇਲ ਨਹੀਂ ਖਾਂਦਾ',
    uncertain: 'ਅਜੇ ਸਾਫ਼ ਨਹੀਂ',
  },
  hint: 'ਇਸ਼ਾਰਾ',
}

const tamil: FeedbackWords = {
  language: 'ta',
  complete: 'எல்லாக் கருத்துகளும் உங்களுக்கு நினைவில் உள்ளன',
  uncertain: 'உங்கள் பதிலின் ஒரு பகுதி இன்னும் தெளிவாக இல்லை',
  partial: (remembered, all) => (remembered === 0 ? 'இன்னும் எந்தக் கருத்தும் நினைவுக்கு வரவில்லை' : `${all} கருத்துகளில் ${remembered} நினைவில் உள்ளது`),
  status: {
    covered: 'நினைவில் உள்ளது',
    missing: 'விடுபட்டது',
    contradicted: 'புத்தகத்துடன் பொருந்தவில்லை',
    uncertain: 'இன்னும் தெளிவாக இல்லை',
  },
  hint: 'குறிப்பு',
}

const telugu: FeedbackWords = {
  language: 'te',
  complete: 'మీకు అన్ని విషయాలు గుర్తున్నాయి',
  uncertain: 'మీ జవాబులో ఒక భాగం ఇంకా స్పష్టంగా లేదు',
  partial: (remembered, all) => (remembered === 0 ? 'ఇంకా ఏ విషయం గుర్తుకు రాలేదు' : `మీకు ${all}లో ${remembered} విషయం గుర్తుంది`),
  status: {
    covered: 'గుర్తుంది',
    missing: 'వదిలేశారు',
    contradicted: 'పుస్తకంతో సరిపోలడం లేదు',
    uncertain: 'ఇంకా స్పష్టంగా లేదు',
  },
  hint: 'సూచన',
}

const byLanguage = new Map([hindi, bengali, gujarati, kannada, malayalam, marathi, odia, punjabi, tamil, telugu].map((words) => [words.language, words]))

/** The page's own words around the feedback, in the language the server answered in where they exist. */
export const feedbackWords = (language: string) => byLanguage.get(language) ?? english
