// v4 - Tokra Silent Luxury Deep Forest Ink Footer (#1E2420 bg, #F8F6F0 text, #2E7D32 WhatsApp & tagline, open social links)
import React from 'react';
import { Facebook, MessageCircle, Music2 } from 'lucide-react';
import type { BusinessSettings } from '../types';
import { buildWhatsAppContactUrl } from '../utils/calculations';
import { ScrollReveal } from './ui/ScrollReveal';

interface FooterProps {
  settings: BusinessSettings;
  hasFloatingCart?: boolean;
  hasFloatingDock?: boolean;
}

type SocialSettings = BusinessSettings & {
  facebookUrl?: string;
  tiktokUrl?: string;
  aboutTextEn?: string;
};

export const Footer: React.FC<FooterProps> = ({
  settings,
  hasFloatingCart = false,
  hasFloatingDock = false,
}) => {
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
      className={`mt-4 w-full bg-[#1E2420] text-[#F8F6F0] no-print ${
        hasFloatingCart ? 'pb-[136px]' : hasFloatingDock ? 'pb-[88px]' : ''
      }`}
    >
      <ScrollReveal once={false} className="w-full max-w-[1160px] mx-auto px-4 md:px-7 pt-10 pb-8 text-center space-y-5">
        <div className="flex flex-col items-center">
          <img
            src="/tokra-icon.png"
            alt={brand}
            width={72}
            height={72}
            className="w-16 h-16 sm:w-[72px] sm:h-[72px] object-contain mb-3 select-none"
          />
          <p className="text-3xl sm:text-4xl font-bold tracking-tight text-[#F8F6F0] leading-none">
            {brand}
          </p>
          <p className="mt-1.5 text-[11px] font-semibold tracking-[0.28em] text-[#2E7D32]">
            FRESH &amp; CLEAN
          </p>
        </div>

        <p className="text-sm text-[#F8F6F0]/75 leading-relaxed max-w-md mx-auto">{about}</p>

        {hasSocialOrWhatsApp && (
          <div className="pt-1 flex flex-wrap items-center justify-center gap-5">
            {whatsappUrl && (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-sm font-semibold transition-colors whitespace-nowrap"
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
                className="inline-flex items-center justify-center gap-2 min-h-[40px] px-1 text-[#F8F6F0]/85 hover:text-[#F8F6F0] text-sm font-medium transition-colors whitespace-nowrap underline-offset-4 hover:underline"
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
                className="inline-flex items-center justify-center gap-2 min-h-[40px] px-1 text-[#F8F6F0]/85 hover:text-[#F8F6F0] text-sm font-medium transition-colors whitespace-nowrap underline-offset-4 hover:underline"
              >
                <Music2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>TikTok</span>
              </a>
            )}
          </div>
        )}
      </ScrollReveal>

      <div className="border-t border-[#F8F6F0]/10">
        <div className="w-full max-w-[1160px] mx-auto px-4 md:px-7 py-5 text-center">
          <p className="text-xs text-[#9BA39D]">© 2026 {brand}. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
