// v3 - Global English UI context (Product Urdu names remain intact on cards, cart, receipts, and admin forms)
import React, { createContext, useContext, useEffect } from 'react';
import type { Language } from '../types';
import { translations } from '../utils/i18n';

interface LanguageContextValue {
  lang: Language;
  isRtl: boolean;
  setLang: (l: Language) => void;
  toggleLang: () => void;
  t: (typeof translations)['en'];
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  useEffect(() => {
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
  }, []);

  const noop = () => {
    // Global UI language is locked to English
  };

  return (
    <LanguageContext.Provider
      value={{
        lang: 'en',
        isRtl: false,
        setLang: noop,
        toggleLang: noop,
        t: translations.en,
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
