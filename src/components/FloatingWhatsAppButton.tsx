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
      className="fixed bottom-20 md:bottom-6 end-4 z-30 no-print inline-flex items-center gap-2 rounded-full bg-[#15803d] hover:bg-[#166534] text-white px-4 py-3 shadow-lg shadow-emerald-950/20 border border-emerald-400/30 transition active:scale-95"
    >
      <MessageCircle className="w-5 h-5 shrink-0" />
      <span className="text-xs sm:text-sm font-bold whitespace-nowrap">{t.contactWhatsApp}</span>
    </a>
  );
};
