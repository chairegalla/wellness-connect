import { useLocales, type Locale } from 'expo-localization';
import i18n from 'i18next';
import { useEffect } from 'react';
import { z } from 'zod';
import { create } from 'zustand';
import { readSecure, writeSecure } from '@/lib/secureStorage';

export const FALLBACK_LANGUAGE = 'en';
const KEY = 'language';
const savedSchema = z.object({ language: z.string() });

/** The languages the app has texts for, each with its name in that language. */
export function appLanguages(): { code: string; name: string }[] {
  return Object.keys(i18n.store.data).map((code) => ({
    code,
    name: i18n.getFixedT(code)('language.name'),
  }));
}

/** The first of the phone's languages that the app has, in the order the patient prefers them. */
export function deviceLanguage(
  available: string[],
  locales: Pick<Locale, 'languageCode'>[],
): string {
  const found = locales.find(
    ({ languageCode }) => languageCode && available.includes(languageCode),
  );
  return found?.languageCode ?? FALLBACK_LANGUAGE;
}

type LanguageStore = {
  /** Null to follow the phone. */
  choice: string | null;
  restore: () => Promise<void>;
  choose: (choice: string | null) => Promise<void>;
};

/** Belongs to the phone and not to the account, so it is kept after signing out. */
export const useLanguageStore = create<LanguageStore>()((set) => ({
  choice: null,

  restore: async () => {
    const saved = await readSecure(KEY, savedSchema).catch(() => null);
    if (saved) set({ choice: saved.language });
  },

  choose: async (choice) => {
    set({ choice });
    await writeSecure(KEY, choice ? { language: choice } : null).catch(() => undefined);
  },
}));

/** Keeps the app in the chosen language, or in the phone's, also when that changes. */
export function useAppLanguage(): void {
  const locales = useLocales();
  const choice = useLanguageStore((state) => state.choice);
  useEffect(() => {
    void useLanguageStore.getState().restore();
  }, []);
  useEffect(() => {
    const available = appLanguages().map(({ code }) => code);
    const language =
      choice && available.includes(choice) ? choice : deviceLanguage(available, locales);
    if (language !== i18n.language) void i18n.changeLanguage(language);
  }, [choice, locales]);
}
