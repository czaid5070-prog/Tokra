// v2
import React, { useMemo, useState } from 'react';
import { Check, MapPin, MessageCircle, Minus, Plus, Search, ShoppingBasket, Sprout } from 'lucide-react';
import { motion } from 'motion/react';
import { HERO_IMAGE_URL } from '../data/seedData';
import { useCart } from '../contexts/CartContext';
import { useLanguage } from '../contexts/LanguageContext';
import type { BusinessSettings, Colony, Product, ProductCategory } from '../types';
import { buildWhatsAppContactUrl, calculateCartTotals, formatQtyLabel, formatRs } from '../utils/calculations';
import { getCategoryLabel, getUnitLabel } from '../utils/i18n';
import { PWAInstallBanner } from './PWAInstallBanner';

interface CustomerStorefrontProps {
  products: Product[];
  colonies: Colony[];
  selectedColony: Colony | null;
  lockedColonySlug?: string;
  onSelectColony: (colony: Colony) => void;
  onGoHome: () => void;
  settings: BusinessSettings;
  productsLoading: boolean;
  coloniesLoading: boolean;
  onOpenCart: () => void;
}

const CATEGORIES: (ProductCategory | 'all' | 'vegetables' | 'fruits')[] = [
  'all',
  'vegetables',
  'fruits',
  'everyday',
  'leafy',
  'root',
  'herbs',
  'seasonal',
];

export const CustomerStorefront: React.FC<CustomerStorefrontProps> = ({
  products,
  colonies,
  selectedColony,
  lockedColonySlug,
  onSelectColony,
  onGoHome,
  settings,
  productsLoading,
  coloniesLoading,
  onOpenCart,
}) => {
  const { lang, t } = useLanguage();
  const { items, addOrUpdateItem } = useCart();
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<ProductCategory | 'all' | 'vegetables' | 'fruits'>('all');
  const [customInputOpen, setCustomInputOpen] = useState<Record<string, boolean>>({});
  const [customGrams, setCustomGrams] = useState<Record<string, string>>({});
  const [heroImgError, setHeroImgError] = useState(false);

  const activeColonies = useMemo(() => colonies.filter((c) => c.active), [colonies]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (activeCategory === 'vegetables' && p.category === 'fruits') return false;
      if (activeCategory === 'fruits' && p.category !== 'fruits') return false;
      if (
        activeCategory !== 'all' &&
        activeCategory !== 'vegetables' &&
        activeCategory !== 'fruits' &&
        p.category !== activeCategory
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.nameEn.toLowerCase().includes(q) ||
        p.nameUr.includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, search, activeCategory]);

  const cartSummary = useMemo(
    () => calculateCartTotals(items, settings.deliveryFee, settings.freeDeliveryAbove),
    [items, settings.deliveryFee, settings.freeDeliveryAbove]
  );

  const getCartQty = (productId: string) =>
    items.find((i) => i.product.id === productId)?.qty ?? 0;

  const businessTitle = lang === 'ur' ? settings.businessNameUr : settings.businessNameEn;
  const isLockedNotFound = Boolean(lockedColonySlug && !coloniesLoading && !selectedColony);
  const whatsappHelpUrl = useMemo(() => {
    const colLabel = selectedColony
      ? lang === 'ur'
        ? selectedColony.nameUr
        : selectedColony.nameEn
      : undefined;
    return buildWhatsAppContactUrl(settings.whatsappNumber, colLabel);
  }, [settings.whatsappNumber, selectedColony, lang]);

  return (
    <div className="space-y-6 pb-36 md:pb-24">
      <PWAInstallBanner />

      {/* Storefront Hero Section */}
      <section className="bg-white rounded-3xl border border-stone-200/80 overflow-hidden shadow-sm">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#15803d]">
                {businessTitle} · {t.codBadge}
              </p>
              <h1
                className={`text-2xl sm:text-4xl font-extrabold text-[#1A201C] tracking-tight text-balance ${
                  lang === 'ur' ? 'leading-[1.55]' : 'leading-tight'
                }`}
              >
                {t.tagline}
              </h1>
              <p className="text-sm sm:text-base text-[#5C665F] max-w-xl leading-relaxed">
                {lang === 'ur'
                  ? 'صبح منڈی سے تازہ خریداری اور سیدھا آپ کے گھر تک ڈیلیوری۔ کوئی سائن اپ نہیں، ادائیگی گھر پر۔'
                  : 'Hand-picked from morning mandi against your order and delivered straight to your doorstep. No signup needed.'}
              </p>
            </div>

            {/* Colony Status / Picker (strictly from Firestore, locked on /c/<slug>) */}
            {coloniesLoading ? (
              <div
                aria-label="Loading delivery colony"
                className="bg-[#FAF9F6] border border-stone-200 rounded-2xl p-3.5 animate-pulse flex items-center justify-between gap-3"
              >
                <div className="space-y-2 flex-1">
                  <div className="h-3 bg-stone-200 rounded w-24" />
                  <div className="h-4 bg-stone-200 rounded w-48" />
                </div>
                <div className="h-10 bg-stone-200 rounded-xl w-32 shrink-0" />
              </div>
            ) : lockedColonySlug ? (
              selectedColony ? (
                <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-3.5 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#15803d] text-white flex items-center justify-center shrink-0">
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs text-[#15803d] font-semibold block">{t.deliveringTo}</span>
                    <span className="text-base font-extrabold text-[#1A201C] block leading-snug">
                      {lang === 'ur' ? selectedColony.nameUr : selectedColony.nameEn} · {selectedColony.city}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-amber-900">
                      {lang === 'ur'
                        ? 'یہ کالونی فی الحال فعال نہیں یا موجود نہیں ہے'
                        : 'This colony link is unavailable or inactive'}
                    </p>
                    <p className="text-xs text-amber-800 mt-0.5">
                      {lang === 'ur'
                        ? 'دستیاب کالونیوں میں سے منتخب کرنے کے لیے نیچے کلک کریں۔'
                        : 'Browse available active colonies from the main shop page.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onGoHome}
                    className="min-h-[40px] px-4 rounded-xl bg-[#15803d] text-white text-xs font-bold shrink-0 hover:bg-[#166534]"
                  >
                    {lang === 'ur' ? 'کالونیاں دیکھیں' : 'View Colonies'}
                  </button>
                </div>
              )
            ) : activeColonies.length === 0 ? (
              <div className="bg-stone-50 border border-stone-200 rounded-2xl p-4 text-sm text-[#5C665F]">
                {lang === 'ur'
                  ? 'ابھی کوئی کالونی شامل نہیں کی گئی۔ براہِ کرم ایڈمن پینل سے کالونی شامل کریں۔'
                  : 'No active delivery colonies available yet. Please check back soon.'}
              </div>
            ) : (
              <div className="bg-[#FAF9F6] border border-stone-200 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <span className="text-xs text-[#5C665F] block">{t.deliveringTo}</span>
                  <span className="text-sm font-bold text-[#1A201C]">
                    {selectedColony
                      ? `${lang === 'ur' ? selectedColony.nameUr : selectedColony.nameEn} · ${selectedColony.city}`
                      : t.selectColony}
                  </span>
                </div>
                <div className="shrink-0">
                  <label htmlFor="colony-select" className="sr-only">
                    {t.selectColony}
                  </label>
                  <select
                    id="colony-select"
                    value={selectedColony?.slug ?? ''}
                    onChange={(e) => {
                      const found = activeColonies.find((c) => c.slug === e.target.value);
                      if (found) onSelectColony(found);
                    }}
                    className="w-full sm:w-auto min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                  >
                    {!selectedColony && (
                      <option value="" disabled>
                        {t.selectColony}
                      </option>
                    )}
                    {activeColonies.map((c) => (
                      <option key={c.id} value={c.slug}>
                        {lang === 'ur' ? c.nameUr : c.nameEn}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 relative min-h-[210px] lg:min-h-[290px] bg-stone-100">
            {!heroImgError ? (
              <img
                src={HERO_IMAGE_URL}
                alt={
                  lang === 'ur'
                    ? 'تازہ سبزیاں اور پھل - ٹماٹر، پیاز، آلو، سیب، کیلا اور مالٹا'
                    : 'Fresh organic vegetables and fruits assortment'
                }
                width={960}
                height={540}
                loading="eager"
                fetchPriority="high"
                referrerPolicy="no-referrer"
                decoding="async"
                onError={() => setHeroImgError(true)}
                className="w-full h-full object-cover lg:absolute lg:inset-0"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-emerald-50 to-stone-100 text-[#15803d] p-6 text-center gap-2 lg:absolute lg:inset-0">
                <Sprout className="w-10 h-10" />
                <span className="text-sm font-bold">{businessTitle}</span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Search & Category Controls */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1 max-w-xl">
            <Search className="w-4 h-4 text-stone-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.searchPlaceholder}
              aria-label={t.searchPlaceholder}
              className="w-full min-h-[46px] ps-10 pe-4 py-2.5 rounded-2xl border border-stone-200 bg-white text-sm text-[#1A201C] placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#15803d]"
            />
          </div>

          {items.length > 0 && (
            <button
              type="button"
              onClick={onOpenCart}
              className="hidden md:inline-flex items-center justify-center gap-2.5 rounded-2xl bg-[#15803d] px-5 py-3 text-sm font-semibold text-white hover:bg-[#166534] transition shadow-sm whitespace-nowrap shrink-0"
            >
              <ShoppingBasket className="w-4 h-4" />
              <span>{t.viewCart}</span>
              <span className="font-mono tabular-nums">({items.length}) · {formatRs(cartSummary.total)}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {CATEGORIES.map((cat) => {
            const active = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#15803d] text-white shadow-sm'
                    : 'bg-white border border-stone-200 text-[#5C665F] hover:text-[#1A201C]'
                }`}
              >
                {cat === 'all'
                  ? t.allCategories
                  : cat === 'vegetables'
                  ? t.vegetablesTab
                  : cat === 'fruits'
                  ? t.fruitsTab
                  : getCategoryLabel(cat, lang)}
              </button>
            );
          })}
        </div>
      </section>

      {/* Product Grid */}
      {productsLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-5">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="bg-white rounded-2xl border border-stone-200 overflow-hidden animate-pulse">
              <div className="aspect-[4/3] bg-stone-200" />
              <div className="p-2.5 sm:p-4 space-y-2.5">
                <div className="h-3.5 bg-stone-200 rounded w-2/3" />
                <div className="h-3 bg-stone-200 rounded w-1/2" />
                <div className="h-9 bg-stone-200 rounded-xl" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="bg-white rounded-3xl border border-stone-200 p-10 text-center space-y-2">
          <Sprout className="w-8 h-8 text-stone-400 mx-auto" />
          <p className="text-base font-bold text-[#1A201C]">
            {lang === 'ur' ? 'کوئی سبزی یا پھل نہیں ملا' : 'No vegetables or fruits found'}
          </p>
          <p className="text-sm text-[#5C665F]">
            {products.length === 0
              ? lang === 'ur'
                ? 'آج کی سبزی فہرست ابھی اپڈیٹ ہو رہی ہے۔'
                : 'Today’s fresh vegetable catalog is being updated.'
              : lang === 'ur'
              ? 'تلاش تبدیل کر کے دوبارہ کوشش کریں۔'
              : 'Try clearing your search or switching category.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-5">
          {filteredProducts.map((product) => {
            const currentQty = getCartQty(product.id);
            const isKg = product.unit === 'kg';
            const presets = isKg
              ? [
                  { label: lang === 'ur' ? '250 گرام' : '250g', qty: 0.25 },
                  { label: lang === 'ur' ? '500 گرام' : '500g', qty: 0.5 },
                  { label: lang === 'ur' ? '1 کلو' : '1kg', qty: 1 },
                ]
              : [
                  { label: '1', qty: 1 },
                  { label: '2', qty: 2 },
                  { label: '3', qty: 3 },
                ];

            return (
              <motion.article
                key={product.id}
                layout="position"
                transition={{ duration: 0.16 }}
                className="bg-white rounded-2xl border border-stone-200/80 overflow-hidden shadow-sm flex flex-col justify-between min-w-0"
              >
                <div>
                  <div className="relative aspect-[4/3] bg-stone-100 overflow-hidden">
                    {product.imageUrl ? (
                      <img
                        src={product.imageUrl}
                        alt={`${product.nameEn} ${product.nameUr}`}
                        loading="lazy"
                        decoding="async"
                        width={400}
                        height={300}
                        referrerPolicy="no-referrer"
                        className={`w-full h-full object-cover transition-transform duration-300 ${
                          product.inStock ? 'hover:scale-105' : 'opacity-60 grayscale'
                        }`}
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-emerald-50 text-[#15803d] p-3 text-center">
                        <Sprout className="w-7 h-7 mb-1" />
                        <span className="text-xs sm:text-sm font-bold line-clamp-1">{product.nameEn}</span>
                      </div>
                    )}
                    {!product.inStock && (
                      <div className="absolute top-2 start-2 bg-stone-900/90 text-white text-[10px] sm:text-xs font-semibold px-2 py-0.5 rounded-lg">
                        {t.outOfStock}
                      </div>
                    )}
                  </div>

                  <div className="p-2.5 sm:p-4 space-y-1">
                    <div className="text-[10px] sm:text-xs text-[#5C665F] truncate">
                      {getCategoryLabel(product.category, lang)} · {product.inStock ? t.inStock : t.outOfStock}
                    </div>
                    <h2 className="text-sm sm:text-base font-bold text-[#1A201C] leading-snug line-clamp-1">
                      {lang === 'ur' ? product.nameUr : product.nameEn}
                    </h2>
                    <p className="text-[11px] sm:text-xs text-[#5C665F] truncate">
                      {lang === 'ur' ? product.nameEn : product.nameUr}
                    </p>
                    <div className="pt-0.5 flex items-baseline gap-1.5 flex-wrap">
                      <span className="text-sm sm:text-base font-extrabold text-[#15803d] tabular-nums">
                        {formatRs(product.pricePerUnit)}
                      </span>
                      <span className="text-[10px] sm:text-xs font-medium text-[#5C665F]">
                        {getUnitLabel(product.unit, lang)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Quantity Selector & Add Action */}
                <div className="px-2.5 pb-2.5 pt-2 sm:px-4 sm:pb-4 border-t border-stone-100 space-y-2">
                  {!product.inStock || isLockedNotFound ? (
                    <button
                      type="button"
                      disabled
                      className="w-full min-h-[40px] sm:min-h-[44px] rounded-xl bg-stone-100 text-stone-400 text-xs font-semibold cursor-not-allowed px-2"
                    >
                      {!product.inStock ? t.outOfStock : lang === 'ur' ? 'کالونی دستیاب نہیں' : 'Colony Unavailable'}
                    </button>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {presets.map((preset) => {
                          const selected = Math.abs(currentQty - preset.qty) < 0.001;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              aria-label={`${product.nameEn} ${preset.label}`}
                              onClick={() => addOrUpdateItem(product, preset.qty)}
                              className={`min-h-[34px] sm:min-h-[38px] px-1 rounded-xl text-[11px] sm:text-xs font-semibold transition truncate ${
                                selected
                                  ? 'bg-[#15803d] text-white'
                                  : 'bg-[#FAF9F6] border border-stone-200 text-[#1A201C] hover:border-[#15803d]'
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() =>
                            setCustomInputOpen((prev) => ({
                              ...prev,
                              [product.id]: !prev[product.id],
                            }))
                          }
                          className={`min-h-[34px] sm:min-h-[38px] px-1 rounded-xl text-[11px] sm:text-xs font-semibold transition truncate ${
                            customInputOpen[product.id]
                              ? 'bg-emerald-50 border border-[#15803d] text-[#15803d]'
                              : 'bg-[#FAF9F6] border border-stone-200 text-[#5C665F] hover:text-[#1A201C]'
                          }`}
                        >
                          {t.customQty}
                        </button>
                      </div>

                      {customInputOpen[product.id] && (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={isKg ? 100 : 1}
                            step={isKg ? 50 : 1}
                            placeholder={isKg ? (lang === 'ur' ? 'گرام (750)' : 'Grams (750)') : 'Qty'}
                            value={customGrams[product.id] ?? ''}
                            onChange={(e) =>
                              setCustomGrams((prev) => ({ ...prev, [product.id]: e.target.value }))
                            }
                            className="flex-1 min-w-0 w-full min-h-[38px] sm:min-h-[40px] rounded-xl border border-stone-300 px-2.5 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const raw = Number(customGrams[product.id]);
                              if (raw > 0) {
                                const qtyVal = isKg ? (raw >= 50 ? raw / 1000 : raw) : raw;
                                addOrUpdateItem(product, Number(qtyVal.toFixed(3)));
                              }
                            }}
                            className="min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-[#15803d] text-white text-xs font-semibold shrink-0"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        </div>
                      )}

                      {currentQty > 0 ? (
                        <div className="flex items-center justify-between gap-1 bg-emerald-50 border border-emerald-200 rounded-xl px-1.5 py-1">
                          <button
                            type="button"
                            aria-label={`Decrease ${product.nameEn}`}
                            onClick={() => {
                              const step = isKg ? 0.25 : 1;
                              const next = Number((currentQty - step).toFixed(3));
                              addOrUpdateItem(product, next > 0 ? next : 0);
                            }}
                            className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-white border border-emerald-200 flex items-center justify-center text-[#15803d] hover:bg-emerald-100 shrink-0"
                          >
                            <Minus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                          </button>
                          <div className="text-center min-w-0">
                            <div className="text-[11px] sm:text-xs font-bold text-[#15803d] tabular-nums truncate">
                              {formatQtyLabel(currentQty, product.unit, lang)}
                            </div>
                            <div className="text-[10px] sm:text-[11px] text-emerald-800 tabular-nums truncate">
                              {formatRs(Math.round(currentQty * product.pricePerUnit))}
                            </div>
                          </div>
                          <button
                            type="button"
                            aria-label={`Increase ${product.nameEn}`}
                            onClick={() => {
                              const step = isKg ? 0.25 : 1;
                              addOrUpdateItem(product, Number((currentQty + step).toFixed(3)));
                            }}
                            className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#15803d] flex items-center justify-center text-white hover:bg-[#166534] shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => addOrUpdateItem(product, isKg ? 0.5 : 1)}
                          className="w-full min-h-[40px] sm:min-h-[44px] rounded-xl bg-[#15803d] text-white text-xs sm:text-sm font-semibold hover:bg-[#166534] transition flex items-center justify-center gap-1.5 px-2"
                        >
                          <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                          <span className="truncate">
                            {t.add} ({isKg ? (lang === 'ur' ? '500 گرام' : '500g') : '1'})
                          </span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </motion.article>
            );
          })}
        </div>
      )}

      {/* Quiet End-of-Catalog WhatsApp Help Strip (also ensures bottom cards stay clear of floating icon) */}
      {whatsappHelpUrl && (
        <section className="rounded-2xl bg-white border border-stone-200/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-[#1A201C]">
              {lang === 'ur' ? 'کسی خاص سبزی یا آرڈر میں مدد چاہیے؟' : 'Need help or custom mandi items?'}
            </p>
            <p className="text-xs text-[#5C665F]">
              {lang === 'ur'
                ? 'واٹس ایپ پر براہِ راست رابطہ کریں، ہم فوراً جواب دیں گے۔'
                : 'Message us directly on WhatsApp for quick assistance with your order.'}
            </p>
          </div>
          <a
            href={whatsappHelpUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[42px] px-4 rounded-xl bg-emerald-50 border border-emerald-200 text-[#15803d] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-emerald-100 shrink-0"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span>{t.contactWhatsApp}</span>
          </a>
        </section>
      )}
    </div>
  );
};
