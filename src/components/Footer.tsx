// v3 - Tokra English-only Dark Blue Footer
import React from 'react';
import { Facebook, MessageCircle, Music2 } from 'lucide-react';
import type { BusinessSettings } from '../types';
import { buildWhatsAppContactUrl } from '../utils/calculations';
import { ScrollReveal } from './ui/ScrollReveal';

interface FooterProps {
  settings: BusinessSettings;
  hasFloatingCart?: boolean;
}

type SocialSettings = BusinessSettings & {
  facebookUrl?: string;
  tiktokUrl?: string;
  aboutTextEn?: string;
};

export const Footer: React.FC<FooterProps> = ({ settings, hasFloatingCart = false }) => {
  const social = settings as SocialSettings;
  const brand = settings.businessNameEn || 'Tokra';

  const whatsappUrl = buildWhatsAppContactUrl(settings.whatsappNumber);
  const rawFacebookUrl = social.facebookUrl?.trim() || '';
  const rawTiktokUrl = social.tiktokUrl?.trim() || '';
  const facebookUrl = /^https?:\/\//i.test(rawFacebookUrl) ? rawFacebookUrl : '';
  const tiktokUrl = /^https?:\/\//i.test(rawTiktokUrl) ? rawTiktokUrl : '';
  const hasSocialOrWhatsApp = Boolean(whatsappUrl || facebookUrl || tiktokUrl);

  const about =
    social.aboutTextEn?.trim() ||
    'Fresh, handpicked vegetables and fruits delivered daily to your doorstep in Arifwala.';

  return (
    <footer
      data-testid="tokra-footer"
      className={`mt-6 w-full bg-[#062C1E] text-white no-print ${
        hasFloatingCart ? 'pb-[92px]' : ''
      }`}
    >
      <ScrollReveal className="w-full max-w-[1160px] mx-auto px-4 md:px-7 pt-11 pb-9 text-center space-y-5">
        <div className="flex flex-col items-center">
          <img
            src="/tokra-icon.png"
            alt={brand}
            width={72}
            height={72}
            className="w-16 h-16 sm:w-[72px] sm:h-[72px] object-contain mb-3 select-none"
          />
          <p className="text-3xl sm:text-4xl font-bold tracking-tight text-white leading-none">
            {brand}
          </p>
          <p className="mt-1.5 text-[11px] font-semibold tracking-[0.28em] text-[#7ed957]">
            FRESH &amp; CLEAN
          </p>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed max-w-md mx-auto">{about}</p>

        {hasSocialOrWhatsApp && (
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            {whatsappUrl && (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#15803d] hover:bg-[#16a34a] text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Help on WhatsApp</span>
              </a>
            )}

            {facebookUrl && (
              <a
                href={facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Facebook"
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium transition-colors whitespace-nowrap"
              >
                <Facebook className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Facebook</span>
              </a>
            )}

            {tiktokUrl && (
              <a
                href={tiktokUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="TikTok"
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium transition-colors whitespace-nowrap"
              >
                <Music2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>TikTok</span>
              </a>
            )}
          </div>
        )}
      </ScrollReveal>

      <div className="border-t border-white/10">
        <div className="w-full max-w-[1160px] mx-auto px-4 md:px-7 py-5 text-center">
          <p className="text-xs text-slate-400">© 2026 {brand}. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
