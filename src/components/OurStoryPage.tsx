// Warm editorial Our Story page in Tokra's Silent Luxury palette (#F8F6F0 cream, #FFFFFF cards, #2E7D32 forest green)
import React from 'react';
import {
  ArrowLeft,
  HelpCircle,
  MessageCircle,
  Scale,
  Sprout,
  Truck,
} from 'lucide-react';
import type { BusinessSettings } from '../types';
import { buildWhatsAppContactUrl } from '../utils/calculations';

interface OurStoryPageProps {
  settings: BusinessSettings;
  onBackToShop: () => void;
}

const PROMISE_POINTS = [
  {
    icon: Sprout,
    title: 'Handpicked at Dawn',
    desc: 'Every morning at Arifwala mandi, we personally pick crisp, firm produce—never bruised leftovers from yesterday.',
  },
  {
    icon: Scale,
    title: 'Honest Weights & Fair Rates',
    desc: 'Exact digital weights and transparent daily mandi-aligned rates—no haggling, no hidden markups.',
  },
  {
    icon: Truck,
    title: 'Clean Doorstep Delivery',
    desc: 'Sorted, cleaned, and packed with care for our 10 AM – 1 PM, 3 PM – 5 PM, and Urgent Arifwala slots.',
  },
] as const;

export const OurStoryPage: React.FC<OurStoryPageProps> = ({ settings, onBackToShop }) => {
  const brandName = settings.businessNameEn || 'Tokra';
  const chatUrl = buildWhatsAppContactUrl(
    settings.whatsappNumber,
    `Assalam-o-Alaikum ${brandName}! I read your story and would like to chat with you.`
  );
  const helpUrl = buildWhatsAppContactUrl(
    settings.whatsappNumber,
    `Assalam-o-Alaikum ${brandName}! I need shopping help with an order in Arifwala.`
  );

  return (
    <article
      data-testid="our-story-page"
      className="max-w-3xl mx-auto py-3 sm:py-5 pb-16 space-y-6 sm:space-y-8"
    >
      <button
        type="button"
        onClick={onBackToShop}
        className="inline-flex items-center gap-2 text-xs font-semibold text-[#5B635D] hover:text-[#1E2420] min-h-[36px] transition-colors"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        <span>Back to Shop</span>
      </button>

      {/* Editorial Hero Header */}
      <header className="space-y-2.5 text-center max-w-xl mx-auto">
        <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#2E7D32]">
          Our Story · Arifwala
        </p>
        <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[#1E2420] leading-[1.15]">
          Two Brothers, One Simple Promise
        </h1>
        <p className="text-sm sm:text-base text-[#5B635D] leading-relaxed">
          Fresh, handpicked mandi produce with honest weights—delivered clean to every doorstep in Arifwala.
        </p>
      </header>

      {/* Chapter 1: Mandi Dawn Beginnings */}
      <section className="rounded-2xl bg-[#FFFFFF] border border-[#EAE4D8] overflow-hidden">
        <div className="aspect-[4/3] w-full bg-[#F1EDE4] overflow-hidden">
          <img
            src="/assets/storefront/story-mandi.webp"
            alt="Two brothers carefully sorting fresh handpicked vegetables at an early morning stall in Arifwala"
            width={1000}
            height={750}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="p-5 sm:p-7 space-y-3">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#2E7D32]">
            Where It Started
          </p>
          <h2 className="text-lg sm:text-xl font-bold text-[#1E2420] leading-snug">
            Born from an Early-Morning Question in Arifwala
          </h2>
          <p className="text-sm text-[#4A554E] leading-relaxed">
            {brandName} began with two brothers in Arifwala and one simple question: why should families here have to
            settle for bruised, mixed-grade leftovers or spend their mornings rushing and haggling at the mandi just
            to get good sabzi and fruit?
          </p>
          <p className="text-sm text-[#4A554E] leading-relaxed">
            We grew up watching how carefully our own home checked every tomato, every bunch of coriander, and every
            kilogram on the scale. We knew our neighbors deserved that exact same care—without the daily hassle.
          </p>
        </div>
      </section>

      {/* Editorial Highlight Quote Box */}
      <blockquote className="rounded-2xl bg-[#FFFFFF] border border-[#EAE4D8] border-s-4 border-s-[#2E7D32] px-5 sm:px-7 py-5 sm:py-6">
        <p className="text-base sm:text-lg font-semibold text-[#1E2420] leading-relaxed">
          &ldquo;If we wouldn&apos;t place it proudly on our own mother&apos;s kitchen table, it never goes into a{' '}
          {brandName} basket.&rdquo;
        </p>
        <footer className="mt-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-[#2E7D32]">
          — The Founders, {brandName} Arifwala
        </footer>
      </blockquote>

      {/* Chapter 2: From Mandi to Your Kitchen Table */}
      <section className="rounded-2xl bg-[#FFFFFF] border border-[#EAE4D8] overflow-hidden">
        <div className="aspect-[4/3] w-full bg-[#F1EDE4] overflow-hidden">
          <img
            src="/assets/storefront/story-home.webp"
            alt="A clean woven basket of freshly picked tomatoes, leafy greens, and seasonal fruits on a sunlit kitchen table"
            width={1000}
            height={750}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="p-5 sm:p-7 space-y-3">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#2E7D32]">
            Fresh &amp; Clean, Every Day
          </p>
          <h2 className="text-lg sm:text-xl font-bold text-[#1E2420] leading-snug">
            Handpicked, Honestly Weighed, Delivered Home
          </h2>
          <p className="text-sm text-[#4A554E] leading-relaxed">
            Every dawn, we select crisp vegetables and sweet seasonal fruits straight from the morning arrivals, sort
            out anything subpar, weigh every pack accurately, and deliver directly to homes across Arifwala—on time
            during our <strong className="font-semibold text-[#1E2420]">10 AM – 1 PM</strong> and{' '}
            <strong className="font-semibold text-[#1E2420]">3 PM – 5 PM</strong> slots, or via Urgent delivery when
            your kitchen needs something right away.
          </p>
        </div>
      </section>

      {/* 3-Point Freshness Promise */}
      <section aria-label="Our freshness promise" className="space-y-3.5">
        <h2 className="text-lg sm:text-xl font-bold text-[#1E2420] tracking-tight">
          Our 3-Point Freshness Promise
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {PROMISE_POINTS.map((point) => {
            const Icon = point.icon;
            return (
              <div
                key={point.title}
                className="rounded-2xl bg-[#FFFFFF] border border-[#EAE4D8] p-5 space-y-2.5"
              >
                <div className="w-10 h-10 rounded-xl bg-[#EBF2EC] text-[#2E7D32] flex items-center justify-center">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </div>
                <h3 className="text-sm font-bold text-[#1E2420]">{point.title}</h3>
                <p className="text-xs text-[#5B635D] leading-relaxed">{point.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Bottom Action Buttons: Strictly ONLY "Chat with us" and "Shopping help" */}
      <section
        data-testid="our-story-actions"
        aria-label="Contact and shopping help"
        className="rounded-2xl bg-[#FFFFFF] border border-[#EAE4D8] p-5 sm:p-6 text-center space-y-4"
      >
        <div className="space-y-1">
          <h2 className="text-base sm:text-lg font-bold text-[#1E2420]">
            Have a question or need help picking your basket?
          </h2>
          <p className="text-xs sm:text-sm text-[#5B635D]">
            Message our Arifwala team directly—we&apos;re always happy to help.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md mx-auto">
          {chatUrl ? (
            <a
              href={chatUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="story-chat-btn"
              className="min-h-[46px] px-5 rounded-xl bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Chat with us</span>
            </a>
          ) : (
            <button
              type="button"
              disabled
              data-testid="story-chat-btn"
              className="min-h-[46px] px-5 rounded-xl bg-[#2E7D32]/60 text-[#F8F6F0] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-not-allowed"
            >
              <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Chat with us</span>
            </button>
          )}

          {helpUrl ? (
            <a
              href={helpUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="story-help-btn"
              className="min-h-[46px] px-5 rounded-xl bg-[#FFFFFF] hover:bg-[#F8F6F0] border border-[#2E7D32] text-[#2E7D32] text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <HelpCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Shopping help</span>
            </a>
          ) : (
            <button
              type="button"
              disabled
              data-testid="story-help-btn"
              className="min-h-[46px] px-5 rounded-xl bg-[#FFFFFF] border border-[#CFC8B8] text-[#5B635D] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-not-allowed"
            >
              <HelpCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Shopping help</span>
            </button>
          )}
        </div>
      </section>
    </article>
  );
};

export default OurStoryPage;
