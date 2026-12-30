// v6 - Tokra Phase 1B 60% Light Footer (#F3EFE6 base, #E5DFD3 top border, #1E2420 ink, Arifwala location & delivery slots, uniform white bordered WhatsApp/TikTok/Facebook buttons)
import React from 'react';
import { Clock, Facebook, MapPin, Music2 } from 'lucide-react';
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
};

export const Footer: React.FC<FooterProps> = ({
  settings,
  hasFloatingCart = false,
  hasFloatingDock = false,
  className = 'mt-8',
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

  const bottomPaddingClass = hasFloatingCart
    ? 'pb-[calc(5.75rem+env(safe-area-inset-bottom))] md:pb-2'
    : hasFloatingDock
    ? 'pb-[calc(3.75rem+env(safe-area-inset-bottom))] md:pb-2'
    : 'pb-[env(safe-area-inset-bottom)] md:pb-2';

  const footerActionBtnClass =
    'inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-white border border-[#DDD5C7] text-[#1E2420] text-sm font-medium hover:border-[#2E7D32] hover:text-[#2E7D32] active:bg-[#F8F6F0] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F3EFE6]';

  return (
    <footer
      data-testid="tokra-footer"
      className={`${className} w-full bg-[#F3EFE6] border-t border-[#E5DFD3] text-[#1E2420] no-print ${bottomPaddingClass}`}
    >
      <ScrollReveal
        once={false}
        className="w-full max-w-[1160px] mx-auto px-4 md:px-7 pt-9 pb-7 text-center space-y-4"
      >
        <div className="flex flex-col items-center">
          <img
            src="/tokra-icon.png"
            alt={brand}
            width={56}
            height={56}
            className="w-13 h-13 sm:w-14 sm:h-14 object-contain mb-2 select-none"
          />
          <p className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1E2420] leading-none">
            {brand}
          </p>
          <p className="mt-1.5 inline-flex items-center gap-1 text-xs sm:text-sm font-medium text-[#4A554E]">
            <MapPin className="w-3.5 h-3.5 text-[#2E7D32] shrink-0" aria-hidden="true" />
            <span>Arifwala, Punjab, Pakistan</span>
          </p>
        </div>

        <div className="inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2.5 text-xs sm:text-sm text-[#4A554E] leading-relaxed">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#1E2420]">
            <Clock className="w-3.5 h-3.5 text-[#2E7D32] shrink-0" aria-hidden="true" />
            <span>Delivery slots: 10 AM – 1 PM &amp; 3 PM – 5 PM</span>
          </span>
          <span className="hidden sm:inline text-[#C9C1B2]" aria-hidden="true">
            •
          </span>
          <span className="font-semibold text-[#2E7D32]">Urgent delivery available</span>
        </div>

        {hasSocialOrWhatsApp && (
          <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
            {whatsappUrl && (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="footer-whatsapp-help-link"
                className={footerActionBtnClass}
              >
                <WhatsAppLogoIcon className="w-[17px] h-[17px] shrink-0 text-[#2E7D32]" />
                <span>WhatsApp</span>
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
                <Music2 className="w-4 h-4 shrink-0 text-[#1E2420]" aria-hidden="true" />
                <span>TikTok</span>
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
                <Facebook className="w-4 h-4 shrink-0 text-[#1E2420]" aria-hidden="true" />
                <span>Facebook</span>
              </a>
            )}
          </div>
        )}
      </ScrollReveal>

      <div className="border-t border-[#E5DFD3]">
        <div className="w-full max-w-[1160px] mx-auto px-4 md:px-7 py-4 text-center">
          <p className="text-xs text-[#5B635D]">
            © {copyrightYear} {brand}. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
