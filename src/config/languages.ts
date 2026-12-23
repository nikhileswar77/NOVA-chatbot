import type { LiveLanguageCode } from '../types/nova';

export interface VoiceLanguageOption {
  code: LiveLanguageCode;
  bcp47: string;
  englishName: string;
  nativeName: string;
  group: 'indian' | 'global';
  codeSwitchHint?: string;
}

export const SUPPORTED_VOICE_LANGUAGES: VoiceLanguageOption[] = [
  {
    code: 'en',
    bcp47: 'en-IN',
    englishName: 'English',
    nativeName: 'English',
    group: 'indian',
    codeSwitchHint: 'Indian & international English accents, idioms, and technical terms',
  },
  {
    code: 'te',
    bcp47: 'te-IN',
    englishName: 'Telugu',
    nativeName: 'తెలుగు',
    group: 'indian',
    codeSwitchHint: 'Telugu and natural Telugu-English (Tanglish) code-switching',
  },
  {
    code: 'hi',
    bcp47: 'hi-IN',
    englishName: 'Hindi',
    nativeName: 'हिन्दी',
    group: 'indian',
    codeSwitchHint: 'Hindi and natural Hindi-English (Hinglish) code-switching',
  },
  {
    code: 'ta',
    bcp47: 'ta-IN',
    englishName: 'Tamil',
    nativeName: 'தமிழ்',
    group: 'indian',
    codeSwitchHint: 'Tamil and natural Tamil-English (Tanglish) code-switching',
  },
  {
    code: 'kn',
    bcp47: 'kn-IN',
    englishName: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    group: 'indian',
    codeSwitchHint: 'Kannada and natural Kannada-English (Kanglish) code-switching',
  },
  {
    code: 'ml',
    bcp47: 'ml-IN',
    englishName: 'Malayalam',
    nativeName: 'മലയാളം',
    group: 'indian',
    codeSwitchHint: 'Malayalam and natural Malayalam-English (Manglish) code-switching',
  },
  {
    code: 'bn',
    bcp47: 'bn-IN',
    englishName: 'Bengali',
    nativeName: 'বাংলা',
    group: 'indian',
  },
  {
    code: 'mr',
    bcp47: 'mr-IN',
    englishName: 'Marathi',
    nativeName: 'मराठी',
    group: 'indian',
  },
  {
    code: 'gu',
    bcp47: 'gu-IN',
    englishName: 'Gujarati',
    nativeName: 'ગુજરાતી',
    group: 'indian',
  },
  {
    code: 'es',
    bcp47: 'es-ES',
    englishName: 'Spanish',
    nativeName: 'Español',
    group: 'global',
  },
  {
    code: 'fr',
    bcp47: 'fr-FR',
    englishName: 'French',
    nativeName: 'Français',
    group: 'global',
  },
  {
    code: 'de',
    bcp47: 'de-DE',
    englishName: 'German',
    nativeName: 'Deutsch',
    group: 'global',
  },
  {
    code: 'ja',
    bcp47: 'ja-JP',
    englishName: 'Japanese',
    nativeName: '日本語',
    group: 'global',
  },
  {
    code: 'ko',
    bcp47: 'ko-KR',
    englishName: 'Korean',
    nativeName: '한국어',
    group: 'global',
  },
];

export const VALID_LANGUAGE_CODES = new Set<string>(
  SUPPORTED_VOICE_LANGUAGES.map((l) => l.code)
);

export const ALL_TRANSCRIPTION_BCP47_HINTS = [
  'en-IN',
  'te-IN',
  'hi-IN',
  'ta-IN',
  'kn-IN',
  'ml-IN',
  'bn-IN',
  'mr-IN',
  'gu-IN',
  'es-ES',
  'fr-FR',
  'de-DE',
  'ja-JP',
  'ko-KR',
];

export function getLanguageOption(code: LiveLanguageCode): VoiceLanguageOption {
  return (
    SUPPORTED_VOICE_LANGUAGES.find((l) => l.code === code) ??
    SUPPORTED_VOICE_LANGUAGES[0]
  );
}

export function buildTranscriptionLanguageHints(
  autoDetect: boolean,
  preferredLanguage: LiveLanguageCode,
  multilingualMode: boolean
): string[] {
  const preferred = getLanguageOption(preferredLanguage).bcp47;
  if (!autoDetect) {
    return multilingualMode ? Array.from(new Set([preferred, 'en-IN'])) : [preferred];
  }
  // Prioritize preferred language, en-IN, te-IN, hi-IN first, then all remaining supported languages
  return Array.from(
    new Set([preferred, 'en-IN', 'te-IN', 'hi-IN', ...ALL_TRANSCRIPTION_BCP47_HINTS])
  );
}
