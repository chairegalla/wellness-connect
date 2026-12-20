import { getLocales } from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';
import { deviceLanguage, FALLBACK_LANGUAGE } from './language';

// To add a language, see docs/languages.md.
const TEXTS = { en };

const languages = Object.keys(TEXTS);
void i18n.use(initReactI18next).init({
  resources: Object.fromEntries(
    Object.entries(TEXTS).map(([code, translation]) => [code, { translation }]),
  ),
  lng: deviceLanguage(languages, getLocales()),
  fallbackLng: FALLBACK_LANGUAGE,
  interpolation: { escapeValue: false },
});

export default i18n;
