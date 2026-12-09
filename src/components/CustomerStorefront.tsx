// v3 - Tokra human storefront homepage
import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronRight,
  Minus,
  Plus,
  Search,
  ShoppingBasket,
  Sprout,
  Truck,
  Wallet,
} from 'lucide-react';
import { HERO_IMAGE_URL } from '../data/seedData';
import { useCart } from '../contexts/CartContext';
import { useLanguage } from '../contexts/LanguageContext';
import type { BusinessSettings, Colony, Product } from '../types';
import { calculateCartTotals, formatQtyLabel, formatRs } from '../utils/calculations';
import { getCategoryLabel, getUnitLabel } from '../utils/i18n';

interface CustomerStorefrontProps {
  products: Product[];
  selectedColony: Colony | null;
  lockedColonySlug?: string;
  onGoHome: () => void;
  settings: BusinessSettings;
  productsLoading: boolean;
  coloniesLoading: boolean;
  onOpenCart: () => void;
}

type ViewMode = 'home' | 'vegetables' | 'fruits';

function sortProducts(products: Product[]) {
  return [...products].sort((a, b) => {
    if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
    return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
  });
}

export const CustomerStorefront: React.FC<CustomerStorefrontProps> = ({
  products,
  selectedColony,
  lockedColonySlug,
  onGoHome,
  settings,
  productsLoading,
  coloniesLoading,
  onOpenCart,
}) => {
  const { lang, t } = useLanguage();
  const { items, addOrUpdateItem } = useCart();

  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('home');
  const [customInputOpen, setCustomInputOpen] = useState<Record<string, boolean>>({});
  const [customGrams, setCustomGrams] = useState<Record<string, string>>({});
  const [selectedPresetQty, setSelectedPresetQty] = useState<Record<string, number>>({});
  const [heroImgError, setHeroImgError] = useState(false);

  const sortedProducts = useMemo(() => sortProducts(products), [products]);
  const fruits = useMemo(() => sortedProducts.filter((p) => p.category === 'fruits'), [sortedProducts]);
  const vegetables = useMemo(() => sortedProducts.filter((p) => p.category !== 'fruits'), [sortedProducts]);

  const q = search.trim().toLowerCase();

  const searchedProducts = useMemo(() => {
    let base = sortedProducts;

    if (viewMode === 'fruits') base = fruits;
    if (viewMode === 'vegetables') base = vegetables;

    if (!q) return base;

    return base.filter((p) =>
      p.nameEn.toLowerCase().includes(q) ||
      p.nameUr.includes(q) ||
      p.category.toLowerCase().includes(q)
    );
  }, [sortedProducts, fruits, vegetables, q, viewMode]);

  const homeFruits = fruits.slice(0, 4);
  const homeVegetables = vegetables.slice(0, 8);

  const cartSummary = useMemo(
    () => calculateCartTotals(items, settings.deliveryFee, settings.freeDeliveryAbove),
    [items, settings.deliveryFee, settings.freeDeliveryAbove]
  );

  const getCartQty = (productId: string) =>
    items.find((i) => i.product.id === productId)?.qty ?? 0;

  const businessTitle = lang === 'ur'
    ? settings.businessNameUr || 'ٹوکرہ'
    : settings.businessNameEn || 'Tokra';

  const isLockedNotFound = Boolean(lockedColonySlug && !coloniesLoading && !selectedColony);

  const showFullList = viewMode !== 'home' || q.length > 0;

  const openView = (mode: ViewMode, sectionId: string) => {
    setViewMode(mode);
    window.setTimeout(() => {
      const el = document.getElementById(sectionId);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const ProductCard: React.FC<{ product: Product }> = ({ product }) => {
    const currentQty = getCartQty(product.id);
    const isKg = product.unit === 'kg';
    const defaultQty = isKg ? 0.5 : 1;
    const activePresetQty = currentQty > 0 ? currentQty : (selectedPresetQty[product.id] ?? defaultQty);
    const activePresetLabel = isKg
      ? activePresetQty < 1
        ? `${Math.round(activePresetQty * 1000)}${lang === 'ur' ? ' گرام' : 'g'}`
        : `${Number(activePresetQty.toFixed(2))}${lang === 'ur' ? ' کلو' : 'kg'}`
      : String(activePresetQty);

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
      <article className="bg-white rounded-[1.35rem] border border-stone-200/80 overflow-hidden shadow-sm flex flex-col justify-between min-w-0">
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

            <div className="absolute top-2 start-2">
              <span className={`text-[10px] font-extrabold px-2 py-1 rounded-full ${
                product.inStock
                  ? 'bg-emerald-600 text-white'
                  : 'bg-stone-900/90 text-white'
              }`}>
                {product.inStock ? t.inStock : t.outOfStock}
              </span>
            </div>
          </div>

          <div className="p-2.5 sm:p-4 space-y-1">
            <div className="text-[10px] sm:text-xs text-[#5C665F] truncate">
              {getCategoryLabel(product.category, lang)}
            </div>

            <h2 className="text-sm sm:text-base font-extrabold text-[#1A201C] leading-snug line-clamp-1">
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

        <div className="px-2.5 pb-2.5 pt-2 sm:px-4 sm:pb-4 border-t border-stone-100 space-y-2">
          {!product.inStock || isLockedNotFound ? (
            <button
              type="button"
              disabled
              className="w-full min-h-[40px] sm:min-h-[44px] rounded-xl bg-stone-100 text-stone-400 text-xs font-semibold cursor-not-allowed px-2"
            >
              {!product.inStock ? t.outOfStock : lang === 'ur' ? 'کالونی دستیاب نہیں' : 'Area unavailable'}
            </button>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {presets.map((preset) => {
                  const selected = Math.abs(activePresetQty - preset.qty) < 0.001;

                  return (
                    <button
                      key={preset.label}
                      type="button"
                      aria-label={`${product.nameEn} ${preset.label}`}
                      onClick={() => {
                        setSelectedPresetQty((prev) => ({ ...prev, [product.id]: preset.qty }));
                        if (currentQty > 0) addOrUpdateItem(product, preset.qty);
                      }}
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
                    placeholder={isKg ? (lang === 'ur' ? 'گرام 750' : 'Grams 750') : 'Qty'}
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
                    className="min-h-[38px] sm:min-h-[40px] px-3 rounded-xl bg-[#15803d] text-white text-xs font-semibold shrink-0"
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
                    <div className="text-[11px] sm:text-xs font-extrabold text-[#15803d] tabular-nums truncate">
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
                  onClick={() => addOrUpdateItem(product, activePresetQty)}
                  className="w-full min-h-[40px] sm:min-h-[44px] rounded-xl bg-[#15803d] text-white text-xs sm:text-sm font-extrabold hover:bg-[#166534] transition flex items-center justify-center gap-1.5 px-2"
                >
                  <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  <span className="truncate">
                    {t.add} ({activePresetLabel})
                  </span>
                </button>
              )}
            </>
          )}
        </div>
      </article>
    );
  };

  const ProductGrid: React.FC<{ list: Product[] }> = ({ list }) => {
    if (productsLoading) {
      return (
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
      );
    }

    if (list.length === 0) {
      return (
        <div className="bg-white rounded-3xl border border-stone-200 p-10 text-center space-y-2">
          <Sprout className="w-8 h-8 text-stone-400 mx-auto" />
          <p className="text-base font-extrabold text-[#1A201C]">
            {lang === 'ur' ? 'کوئی چیز نہیں ملی' : 'No item found'}
          </p>
          <p className="text-sm text-[#5C665F]">
            {lang === 'ur'
              ? 'تلاش تبدیل کر کے دوبارہ کوشش کریں۔'
              : 'Try changing your search.'}
          </p>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-5">
        {list.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
    );
  };

  const SectionHeader: React.FC<{
    title: string;
    subtitle: string;
    onViewAll?: () => void;
  }> = ({ title, subtitle, onViewAll }) => (
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#1A201C]">
          {title}
        </h2>
        <p className="text-xs sm:text-sm text-[#5C665F] mt-1">
          {subtitle}
        </p>
      </div>

      {onViewAll && (
        <button
          type="button"
          onClick={onViewAll}
          className="inline-flex items-center gap-1 text-xs sm:text-sm font-extrabold text-[#15803d] whitespace-nowrap"
        >
          {lang === 'ur' ? 'سب دیکھیں' : 'View All'}
          <ChevronRight className="w-4 h-4" />
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-8 pb-36 md:pb-24">
      <section className="bg-white rounded-[2rem] border border-stone-200/80 p-4 sm:p-7 shadow-sm overflow-hidden">
        <div className="grid lg:grid-cols-[0.95fr_1.05fr] gap-5 lg:gap-8 items-center">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 text-[#15803d] px-3 py-1.5 text-xs font-extrabold">
              <span>✓</span>
              <span>{lang === 'ur' ? 'Fresh & Clean' : 'Fresh & Clean'}</span>
            </div>

            <div>
              <div className="mb-3">
                <img
                  src="/assets/aistudio/IMG-20261207-WA0000_ff8500eb.jpg"
                  alt={businessTitle}
                  width={300}
                  height={120}
                  className="h-20 sm:h-24 w-auto object-contain mix-blend-multiply"
                />
              </div>

              <h1
                className={`text-2xl sm:text-4xl font-extrabold text-[#1A201C] tracking-tight text-balance ${
                  lang === 'ur' ? 'leading-[1.7]' : 'leading-tight'
                }`}
              >
                {lang === 'ur'
                  ? 'اریف والا میں تازہ سبزیاں اور پھل آپ کے دروازے پر'
                  : 'Fresh Mandi Vegetables & Fruits to Your Door in Arifwala'}
              </h1>

              <p className="text-sm sm:text-base text-[#5C665F] mt-3 leading-relaxed max-w-xl">
                {lang === 'ur'
                  ? 'ٹوکرہ سے روزانہ تازہ منڈی سبزیاں اور پھل گھر منگوائیں۔ کیش آن ڈیلیوری، کوئی سائن اپ ضروری نہیں، اور واٹس ایپ پر فوری مدد۔'
                  : 'Order fresh mandi vegetables and fruits from Tokra in Arifwala. Cash on Delivery, no signup needed, and quick WhatsApp assistance.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] sm:text-xs font-extrabold">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 text-[#15803d] px-3 py-1.5">
                ✓ {lang === 'ur' ? 'تازہ منڈی گارنٹی' : 'Fresh Mandi Guarantee'}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 border border-stone-200 text-[#1A201C] px-3 py-1.5">
                {lang === 'ur' ? 'کیش آن ڈیلیوری' : 'Cash on Delivery'}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 text-amber-900 px-3 py-1.5">
                📍 Arifwala
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => openView('vegetables', 'vegetables-section')}
                className="min-h-[46px] rounded-2xl bg-[#15803d] text-white px-5 py-3 text-sm font-extrabold hover:bg-[#166534] transition"
              >
                {lang === 'ur' ? 'سبزیاں دیکھیں' : 'Shop Vegetables'}
              </button>

              <button
                type="button"
                onClick={() => openView('fruits', 'fruits-section')}
                className="min-h-[46px] rounded-2xl bg-white border border-stone-300 text-[#1A201C] px-5 py-3 text-sm font-extrabold hover:bg-stone-50 transition"
              >
                {lang === 'ur' ? 'پھل دیکھیں' : 'Shop Fruits'}
              </button>
            </div>

            {isLockedNotFound && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <p className="text-xs font-semibold text-amber-900">
                  {lang === 'ur'
                    ? 'یہ علاقہ فی الحال فعال نہیں یا موجود نہیں ہے'
                    : 'This area link is unavailable or inactive.'}
                </p>
                <button
                  type="button"
                  onClick={onGoHome}
                  className="min-h-[36px] px-3.5 ro
