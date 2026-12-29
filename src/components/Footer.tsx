// v5 - Tokra Silent Luxury Deep Forest Ink Footer (#1E2420 bg, #F8F6F0 text, official WhatsApp SVG logo, compact balanced bottom padding, dynamic 2027+ year)
import React from 'react';
import { Facebook, Music2 } from 'lucide-react';
import type { BusinessSettings } from '../types';
import { buildWhatsAppContactUrl } from '../utils/calculations';
import { ScrollReveal } from './ui/ScrollReveal';
import { WhatsAppLogoIcon } from './ui/WhatsAppLogoIcon';

interface FooterProps {
  settings: BusinessSettings;
  hasFloatingCart?: boolean;
  hasFloatingDock?: boolean;
  className?: string;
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
  className = 'mt-4',
}) => {
  const social = settings as SocialSettings;
  const brand = settings.businessNameEn || 'Tokra';
  const copyrightYear = Math.max(2027, new Date().getFullYear());

  const whatsappUrl = buildWhatsAppContactUrl(settings.whatsappNumber);
  const rawFacebookUrl = social.facebookUrl?.trim() || '';
  const rawTiktokUrl = social.tiktokUrl?.trim() || '';
  const facebookUrl = /^https?:\/\//i.test(rawFacebookUrl) ? rawFacebookUrl : '';
  const tiktokUrl = /^https?:\/\//i.test(rawTiktokUrl) ? rawTiktokUrl : '';
  const hasSocialOrWhatsApp = Boolean(whatsappUrl || facebookUrl || tiktokUrl);

  const about =
    social.aboutTextEn?.trim() ||
    'Fresh, handpicked vegetables and fruits delivered daily to your doorstep in Arifwala.';

  // Tight, proportional bottom clearance: desktop needs only modest bottom room since floating dock sits off to right edge;
  // mobile gives © 2027 comfortable clearance above the compact floating VIEW CART pill without leaving an oversized dark band.
  const bottomPaddingClass = hasFloatingCart
    ? 'pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-2'
    : hasFloatingDock
    ? 'pb-[calc(3.75rem+env(safe-area-inset-bottom))] md:pb-2'
    : 'pb-[env(safe-area-inset-bottom)] md:pb-2';

  const footerActionBtnClass =
    'inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-lg bg-white/5 border border-white/20 text-[#F0EDE6] text-sm font-medium hover:bg-white/10 hover:border-white/40 active:bg-white/15 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F0EDE6]/60 focus-visible:ring-offset-2 focus-visible:ring-offset-[#1E2420]';

  return (
    <footer
      data-testid="tokra-footer"
      className={`${className} w-full bg-[#1E2420] text-[#F8F6F0] no-print ${bottomPaddingClass}`}
    >
      <ScrollReveal once={false} className="w-full max-w-[1160px] mx-auto px-4 md:px-7 pt-9 pb-7 text-center space-y-4">
        <div className="flex flex-col items-center">
          <img
            src="/tokra-icon.png"
            alt={brand}
            width={68}
            height={68}
            className="w-15 h-15 sm:w-[68px] sm:h-[68px] object-contain mb-2.5 select-none"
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
          <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
            {whatsappUrl && (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="footer-whatsapp-help-link"
                className={footerActionBtnClass}
              >
                <WhatsAppLogoIcon className="w-[18px] h-[18px] shrink-0 text-[#F0EDE6]" />
                <span>Help on WhatsApp</span>
              </a>
            )}

            {facebookUrl && (
              <a
                href={facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Facebook"
                data-testid="footer-facebook-link"
                className={footerActionBtnClass}
              >
                <Facebook className="w-4 h-4 shrink-0 text-[#F0EDE6]" aria-hidden="true" />
                <span>Facebook</span>
              </a>
            )}

            {tiktokUrl && (
              <a
                href={tiktokUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="TikTok"
                data-testid="footer-tiktok-link"
                className={footerActionBtnClass}
              >
                <Music2 className="w-4 h-4 shrink-0 text-[#F0EDE6]" aria-hidden="true" />
                <span>TikTok</span>
              </a>
            )}
          </div>
        )}
      </ScrollReveal>

      <div className="border-t border-[#F8F6F0]/10">
        <div className="w-full max-w-[1160px] mx-auto px-4 md:px-7 py-4 md:py-5 text-center">
          <p className="text-xs text-[#9BA39D]">
            © {copyrightYear} {brand}. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
