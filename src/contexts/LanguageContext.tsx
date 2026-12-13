// v3 - Global English UI context (Product Urdu names remain intact on cards, cart, receipts, and admin forms)
import React, { createContext, useContext, useEffect } from 'react';
import type { Language } from '../types';
import { translations } from '../utils/i18n';

export type { Language };

interface LanguageContextValue {
  lang: Language;
  isRtl: boolean;
  setLang: (l: Language) => void;
  toggleLang: () => void;
  t: (typeof translations)[Language];
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

const LANG_STORAGE_KEY = 'tokra_ui_lang';

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = React.useState<Language>(() => {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      return saved === 'ur' ? 'ur' : 'en';
    } catch {
      return 'en';
    }
  });

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = 'ltr';
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // ignore storage errors
    }
  }, [lang]);

  const setLang = React.useCallback((next: Language) => {
    setLangState(next === 'ur' ? 'ur' : 'en');
  }, []);

  const toggleLang = React.useCallback(() => {
    setLangState((prev) => (prev === 'en' ? 'ur' : 'en'));
  }, []);

  return (
    <LanguageContext.Provider
      value={{
        lang,
        isRtl: lang === 'ur',
        setLang,
        toggleLang,
        t: translations[lang] || translations.en,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
};

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage must be used inside LanguageProvider');
  return ctx;
}
