import { getLocales } from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';

export const SUPPORTED_LANGUAGES = ['en'] as const;
const FALLBACK_LANGUAGE = 'en';

// Follow the device language when it is supported (app-platform spec: App language).
const deviceLanguage = getLocales()[0]?.languageCode ?? FALLBACK_LANGUAGE;
const initialLanguage = (SUPPORTED_LANGUAGES as readonly string[]).includes(deviceLanguage)
  ? deviceLanguage
  : FALLBACK_LANGUAGE;

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en } },
  lng: initialLanguage,
  fallbackLng: FALLBACK_LANGUAGE,
  interpolation: { escapeValue: false },
});

export default i18n;
