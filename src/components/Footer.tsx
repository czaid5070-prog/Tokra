// v1 - Tokra footer
import React from 'react';
import { Facebook, Leaf, MessageCircle, Music2 } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import type { BusinessSettings } from '../types';
import { buildWhatsAppContactUrl } from '../utils/calculations';

interface FooterProps {
  settings: BusinessSettings;
  onGoVegetables: () => void;
  onGoFruits: () => void;
  onGoOrders: () => void;
}

type SocialSettings = BusinessSettings & {
  facebookUrl?: string;
  tiktokUrl?: string;
  aboutTextEn?: string;
  aboutTextUr?: string;
};

export const Footer: React.FC<FooterProps> = ({
  settings,
  onGoVegetables,
  onGoFruits,
  onGoOrders,
}) => {
  const { lang } = useLanguage();
  const social = settings as SocialSettings;
  const brand = lang === 'ur'
    ? settings.businessNameUr || 'ٹوکرہ'
    : settings.businessNameEn || 'Tokra';

  const whatsappUrl = buildWhatsAppContactUrl(settings.whatsappNumber);
  const facebookUrl = social.facebookUrl?.trim();
  const tiktokUrl = social.tiktokUrl?.trim();
  const year = new Date().getFullYear();

  const about = lang === 'ur'
    ? social.aboutTextUr?.trim() ||
      'ٹوکرہ اریف والا میں منڈی کی تازہ سبزیاں اور پھل آپ کے دروازے تک پہنچاتا ہے۔ کیش آن ڈیلیوری، آسان آرڈر، اور واٹس ایپ پر فوری مدد۔'
    : social.aboutTextEn?.trim() ||
      'Tokra brings fresh mandi vegetables and fruits to your door in Arifwala with Cash on Delivery, quick WhatsApp help, and no signup needed.';

  return (
    <footer className="mt-12 bg-[#123f26] text-emerald-50 no-print">
      <div className="max-w-7xl mx-auto px-5 sm:px-6 py-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-400/30">
              <Leaf className="w-5 h-5 text-emerald-300" />
            </span>
            <div>
              <p className="text-2xl font-extrabold tracking-tight">{brand}</p>
              <p className="text-xs font-semibold text-emerald-200">Fresh &amp; Clean</p>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-emerald-100/90 max-w-lg">
            {about}
          </p>

          <div className="flex flex-wrap gap-2 text-xs font-bold">
            <span className="inline-flex items-center rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3 py-1.5">
              {lang === 'ur' ? '✓ تازہ منڈی گارنٹی' : '✓ Fresh Mandi Guarantee'}
            </span>
            <span className="inline-flex items-center rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3 py-1.5">
              {lang === 'ur' ? 'کیش آن ڈیلیوری' : 'Cash on Delivery'}
            </span>
            <span className="inline-flex items-center rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3 py-1.5">
              Arifwala
            </span>
          </div>
        </div>

        <div className="space-y-3">
          <h4 className="text-sm font-bold uppercase tracking-wide text-emerald-300">
            {lang === 'ur' ? 'کیٹیگریز' : 'Categories'}
          </h4>

          <div className="space-y-2 text-sm text-emerald-100/90">
            <button type="button" onClick={onGoVegetables} className="block hover:text-white transition">
              {lang === 'ur' ? 'سبزیاں' : 'Vegetables'}
            </button>
            <button type="button" onClick={onGoFruits} className="block hover:text-white transition">
              {lang === 'ur' ? 'پھل' : 'Fruits'}
            </button>
            <button type="button" onClick={onGoOrders} className="block hover:text-white transition">
              {lang === 'ur' ? 'میرے آرڈرز' : 'My Orders'}
            </button>
          </div>
        </div>

        <div className="space-y-3">
          <h4 className="text-sm font-bold uppercase tracking-wide text-emerald-300">
            {lang === 'ur' ? 'مدد' : 'Help'}
          </h4>

          <div className="flex flex-col gap-3">
            {whatsappUrl && (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-white text-sm font-bold px-4 py-3 w-fit transition"
              >
                <MessageCircle className="w-4 h-4" />
                {lang === 'ur' ? 'واٹس ایپ پر مدد' : 'Help on WhatsApp'}
              </a>
            )}

            <div className="flex items-center gap-2">
              {facebookUrl && (
                <a
                  href={facebookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Facebook"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 hover:bg-emerald-500/30 transition"
                >
                  <Facebook className="w-5 h-5" />
                </a>
              )}

              {tiktokUrl && (
                <a
                  href={tiktokUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="TikTok"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 hover:bg-emerald-500/30 transition"
                >
                  <Music2 className="w-5 h-5" />
                </a>
              )}
            </div>

            {!facebookUrl && !tiktokUrl && (
              <p className="text-xs text-emerald-200/75">
                {lang === 'ur'
                  ? 'فیس بک اور ٹک ٹاک لنکس بعد میں ایڈمن سیٹنگز سے شامل ہوں گے۔'
                  : 'Facebook and TikTok links will be added from Admin Settings.'}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="border-t border-emerald-900/70">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-4 text-center sm:text-start">
          <p className="text-xs text-emerald-200/80">
            © {year} {brand}. {lang === 'ur' ? 'جملہ حقوق محفوظ ہیں۔' : 'All rights reserved.'}
          </p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
