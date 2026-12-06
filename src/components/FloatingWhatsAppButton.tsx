// v2
import React from 'react';
import { MessageCircle } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import type { BusinessSettings, Colony } from '../types';
import { buildWhatsAppContactUrl } from '../utils/calculations';

interface FloatingWhatsAppButtonProps {
  settings: BusinessSettings;
  selectedColony: Colony | null;
}

export const FloatingWhatsAppButton: React.FC<FloatingWhatsAppButtonProps> = ({
  settings,
  selectedColony,
}) => {
  const { lang, t } = useLanguage();
  const colonyName = selectedColony
    ? lang === 'ur'
      ? selectedColony.nameUr
      : selectedColony.nameEn
    : undefined;

  const waUrl = buildWhatsAppContactUrl(settings.whatsappNumber, colonyName);
  if (!waUrl) return null;

  return (
    <a
      href={waUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t.contactWhatsApp}
      title={t.contactWhatsApp}
      className="fixed bottom-[4.75rem] sm:bottom-5 end-3 sm:end-5 z-30 no-print inline-flex items-center justify-center w-11 h-11 sm:w-auto sm:h-11 sm:px-3.5 sm:gap-2 rounded-full bg-[#15803d] hover:bg-[#166534] text-white shadow-lg shadow-emerald-950/20 border border-emerald-400/30 transition active:scale-95"
    >
      <MessageCircle className="w-5 h-5 shrink-0" />
      <span className="hidden sm:inline text-xs font-bold whitespace-nowrap">{t.contactWhatsApp}</span>
    </a>
  );
};
