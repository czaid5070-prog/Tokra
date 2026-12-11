// v5 - Tokra Storefront: full-bleed edge-to-edge EN/UR hero banners, compact circular categories, Vegetables & Fruits show_on_home sections
import React, { useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Minus, Plus, Sprout, X } from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import { useLanguage } from '../contexts/LanguageContext';
import type { BusinessSettings, Product } from '../types';
import { formatQtyLabel, formatRs } from '../utils/calculations';
import { getUnitLabel } from '../utils/i18n';

export type StorefrontViewMode = 'home' | 'vegetables' | 'fruits';

interface CustomerStorefrontProps {
  products: Product[];
  settings: BusinessSettings;
  productsLoading: boolean;
  viewMode: StorefrontViewMode;
  onChangeViewMode: (mode: StorefrontViewMode) => void;
  searchQuery: string;
  onClearSearch: () => void;
}

function sortProducts(products: Product[]) {
  return [...products].sort((a, b) => {
    if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
    return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
  });
}

export const CustomerStorefront: React.FC<CustomerStorefrontProps> = ({
  products,
  settings,
  productsLoading,
  viewMode,
  onChangeViewMode,
  searchQuery,
  onClearSearch,
}) => {
  const { lang, t } = useLanguage();
  const { items, addOrUpdateItem } = useCart();

  const [customInputOpen, setCustomInputOpen] = useState<Record<string, boolean>>({});
  const [customGrams, setCustomGrams] = useState<Record<string, string>>({});
  const [selectedPresetQty, setSelectedPresetQty] = useState<Record<string, number>>({});
  const [heroImgError, setHeroImgError] = useState(false);
  const [fruitsCatError, setFruitsCatError] = useState(false);
  const [vegCatError, setVegCatError] = useState(false);

  const sortedProducts = useMemo(() => sortProducts(products), [products]);
  const fruits = useMemo(() => sortedProducts.filter((p) => p.category === 'fruits'), [sortedProducts]);
  const vegetables = useMemo(() => sortedProducts.filter((p) => p.category !== 'fruits'), [sortedProducts]);

  const homeVegetables = useMemo(
    () => vegetables.filter((p) => p.showOnHome !== false),
    [vegetables]
  );
  const homeFruits = useMemo(
    () => fruits.filter((p) => p.showOnHome !== false),
    [fruits]
  );

  const q = searchQuery.trim().toLowerCase();

  const filteredProducts = useMemo(() => {
    let base = sortedProducts;
    if (viewMode === 'fruits') base = fruits;
    if (viewMode === 'vegetables') base = vegetables;

    if (!q) return base;

    return base.filter(
      (p) =>
        p.nameEn.toLowerCase().includes(q) ||
        p.nameUr.includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [sortedProducts, fruits, vegetables, q, viewMode]);

  const getCartQty = (productId: string) =>
    items.find((i) => i.product.id === productId)?.qty ?? 0;

  const businessTitle =
    lang === 'ur' ? settings.businessNameUr || 'ٹوکرہ' : settings.businessNameEn || 'Tokra';

  const openFullCategory = (mode: StorefrontViewMode) => {
    onChangeViewMode(mode);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const showFullListing = viewMode !== 'home' || q.length > 0;

  const ProductCard: React.FC<{ product: Product }> = ({ product }) => {
    const currentQty = getCartQty(product.id);
    const isKg = product.unit === 'kg';
    const defaultQty = isKg ? 0.5 : 1;
    const activePresetQty = currentQty > 0 ? currentQty : (selectedPresetQty[product.id] ?? defaultQty);
    const activePresetLabel = isKg
      ? activePresetQty < 1
        ? `${Math.round(activePresetQty * 1000)}${lang === 'ur' ? ' گرام' : 'g'}`
        : `${Number(activePresetQty.toFixed(2))} ${lang === 'ur' ? 'کلو' : 'kg'}`
      : String(activePresetQty);

    const presets = isKg
      ? [
          { label: lang === 'ur' ? '250 گرام' : '250g', qty: 0.25 },
          { label: lang === 'ur' ? '500 گرام' : '500g', qty: 0.5 },
          { label: lang === 'ur' ? '750 گرام' : '750g', qty: 0.75 },
          { label: lang === 'ur' ? '1 کلو' : '1 kg', qty: 1 },
        ]
      : [
          { label: '1', qty: 1 },
          { label: '2', qty: 2 },
          { label: '3', qty: 3 },
        ];

    return (
      <article className="bg-white rounded-2xl border border-gray-100 hover:border-gray-200 hover:shadow-md transition-all duration-150 flex flex-col justify-between min-w-0 overflow-hidden">
        <div>
          <div className="relative aspect-[4/3] bg-[#F8FAFC] overflow-hidden">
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
                  product.inStock ? 'hover:scale-105' : 'opacity-55 grayscale'
                }`}
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center bg-emerald-50/70 text-[#15803d] p-3 text-center">
                <Sprout className="w-7 h-7 mb-1" aria-hidden="true" />
                <span className="text-xs font-semibold line-clamp-1">{product.nameEn}</span>
              </div>
            )}

            {!product.inStock && (
              <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                <span className="px-3 py-1 rounded-md bg-black/75 text-white text-xs font-semibold">
                  {t.outOfStock}
                </span>
              </div>
            )}
          </div>

          <div className="p-3 sm:p-4 space-y-1">
            <h3 className="text-sm sm:text-[15px] font-semibold text-[#111827] leading-snug line-clamp-2">
              {lang === 'ur' ? product.nameUr : product.nameEn}
            </h3>

            <p className="text-xs text-gray-500 truncate">
              {lang === 'ur' ? product.nameEn : product.nameUr}
            </p>

            <div className="pt-1 flex items-baseline gap-1.5 flex-wrap">
              <span className="text-sm sm:text-base font-bold text-[#111827] tabular-nums">
                {formatRs(product.pricePerUnit)}
              </span>
              <span className="text-[11px] sm:text-xs text-gray-500">
                / {getUnitLabel(product.unit, lang)}
              </span>
            </div>
          </div>
        </div>

        <div className="px-3 pb-3 pt-1 sm:px-4 sm:pb-4 space-y-2">
          {!product.inStock ? (
            <button
              type="button"
              disabled
              className="w-full min-h-[40px] rounded-lg bg-gray-100 text-gray-400 text-xs font-semibold cursor-not-allowed px-2"
            >
              {t.outOfStock}
            </button>
          ) : (
            <>
              <div className="flex flex-wrap gap-1">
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
                      className={`min-h-[30px] px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                        selected
                          ? 'bg-[#15803d] text-white'
                          : 'bg-gray-100 text-gray-700 hover:bg-emerald-50 hover:text-[#15803d]'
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
                  className={`min-h-[30px] px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                    customInputOpen[product.id]
                      ? 'bg-emerald-50 text-[#15803d] ring-1 ring-[#15803d]'
                      : 'bg-gray-100 text-gray-600 hover:text-[#111827]'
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
                    placeholder={isKg ? (lang === 'ur' ? 'گرام 750' : 'Grams (e.g. 750)') : 'Qty'}
                    value={customGrams[product.id] ?? ''}
                    onChange={(e) =>
                      setCustomGrams((prev) => ({ ...prev, [product.id]: e.target.value }))
                    }
                    className="flex-1 min-w-0 w-full min-h-[36px] rounded-lg border border-gray-300 px-2.5 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                  />

                  <button
                    type="button"
                    aria-label={lang === 'ur' ? 'مقدار شامل کریں' : 'Apply custom weight'}
                    onClick={() => {
                      const raw = Number(customGrams[product.id]);
                      if (raw > 0) {
                        const qtyVal = isKg ? (raw >= 50 ? raw / 1000 : raw) : raw;
                        addOrUpdateItem(product, Number(qtyVal.toFixed(3)));
                        setSelectedPresetQty((prev) => ({
                          ...prev,
                          [product.id]: Number(qtyVal.toFixed(3)),
                        }));
                      }
                    }}
                    className="min-h-[36px] px-2.5 rounded-lg bg-[#15803d] text-white text-xs font-semibold shrink-0 hover:bg-[#166534]"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                </div>
              )}

              {currentQty > 0 ? (
                <div className="flex items-center justify-between gap-1 bg-emerald-50 border border-emerald-200 rounded-lg px-1.5 py-1">
                  <button
                    type="button"
                    aria-label={`Decrease ${product.nameEn}`}
                    onClick={() => {
                      const step = isKg ? 0.25 : 1;
                      const next = Number((currentQty - step).toFixed(3));
                      addOrUpdateItem(product, next > 0 ? next : 0);
                    }}
                    className="w-8 h-8 rounded-md bg-white border border-emerald-200 flex items-center justify-center text-[#15803d] hover:bg-emerald-100 shrink-0"
                  >
                    <Minus className="w-3.5 h-3.5" />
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
                    className="w-8 h-8 rounded-md bg-[#15803d] flex items-center justify-center text-white hover:bg-[#166534] shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => addOrUpdateItem(product, activePresetQty)}
                  className="w-full min-h-[40px] rounded-lg bg-[#15803d] hover:bg-[#166534] text-white text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-1.5 px-3"
                >
                  <span className="truncate">
                    {t.addToCart} · {activePresetLabel}
                  </span>
                </button>
              )}
            </>
          )}
        </div>
      </article>
    );
  };

  const ProductGrid: React.FC<{ list: Product[]; emptyTitle?: string; emptySubtitle?: string }> = ({
    list,
    emptyTitle,
    emptySubtitle,
  }) => {
    if (productsLoading) {
      return (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-6">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="bg-white rounded-2xl border border-gray-100 overflow-hidden animate-pulse">
              <div className="aspect-[4/3] bg-gray-100" />
              <div className="p-3 sm:p-4 space-y-2.5">
                <div className="h-4 bg-gray-100 rounded w-3/4" />
                <div className="h-3 bg-gray-100 rounded w-1/2" />
                <div className="h-9 bg-gray-100 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (list.length === 0) {
      return (
        <div className="rounded-2xl border border-gray-200/80 bg-gray-50/60 p-8 text-center space-y-1.5">
          <Sprout className="w-7 h-7 text-gray-400 mx-auto" aria-hidden="true" />
          <p className="text-sm sm:text-base font-semibold text-[#111827]">
            {emptyTitle || (lang === 'ur' ? 'کوئی آئٹم دستیاب نہیں' : 'No items available right now')}
          </p>
          <p className="text-xs sm:text-sm text-gray-500">
            {emptySubtitle ||
              (lang === 'ur'
                ? 'جلد تازہ اسٹاک شامل کیا جائے گا۔'
                : 'Fresh produce will appear here as soon as items are added.')}
          </p>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-6">
        {list.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
    );
  };

  const heroBannerSrc = lang === 'ur' ? '/banner-ur.png' : '/banner-en.png';

  return (
    <div className="pb-24">
      {/* Full Category Listing or Active Search Results View */}
      {showFullListing ? (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6">
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-4">
              <div className="space-y-1">
                {viewMode !== 'home' && (
                  <button
                    type="button"
                    onClick={() => openFullCategory('home')}
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#15803d] hover:text-[#166534] mb-1"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    <span>{t.backToHome}</span>
                  </button>
                )}
                <h1 className="text-2xl sm:text-3xl font-bold text-[#111827] tracking-tight">
                  {q
                    ? lang === 'ur'
                      ? 'تلاش کے نتائج'
                      : 'Search Results'
                    : viewMode === 'fruits'
                    ? t.fruitsTab
                    : t.vegetablesTab}
                </h1>
                <p className="text-xs sm:text-sm text-gray-500 tabular-nums">
                  {lang === 'ur'
                    ? `${filteredProducts.length} اشیاء دستیاب`
                    : `${filteredProducts.length} items`}
                </p>
              </div>

              {q && (
                <button
                  type="button"
                  onClick={onClearSearch}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{lang === 'ur' ? 'تلاش ختم کریں' : 'Clear search'}</span>
                </button>
              )}
            </div>

            <ProductGrid
              list={filteredProducts}
              emptyTitle={lang === 'ur' ? 'کوئی چیز نہیں ملی' : 'No matching items found'}
              emptySubtitle={
                q
                  ? lang === 'ur'
                    ? 'دوسرا نام لکھ کر تلاش کریں۔'
                    : 'Try searching with a different vegetable or fruit name.'
                  : undefined
              }
            />
          </section>
        </div>
      ) : (
        <>
          {/* Full-Width Edge-to-Edge Hero Banner (Zero horizontal gaps, EN / UR image switch) */}
          <section className="w-full overflow-hidden bg-[#168148]">
            {!heroImgError ? (
              <img
                key={heroBannerSrc}
                src={heroBannerSrc}
                alt={
                  lang === 'ur'
                    ? 'اب عارف والا میں تازہ سبزیاں اور پھل اب آپ کے دروازے پر'
                    : 'Ab Arifwala Mai Fresh Vegetables aur Fruits Ab Aap Ke Darwaze Par'
                }
                width={1600}
                height={900}
                loading="eager"
                fetchPriority="high"
                referrerPolicy="no-referrer"
                decoding="async"
                onError={() => setHeroImgError(true)}
                className="block w-full h-auto lg:max-h-[580px] object-cover object-center select-none"
              />
            ) : (
              <div className="w-full min-h-[200px] sm:min-h-[320px] flex flex-col items-center justify-center bg-[#15803d] text-white p-6 text-center gap-2">
                <Sprout className="w-9 h-9" />
                <span className="text-lg font-bold">{businessTitle}</span>
              </div>
            )}
          </section>

          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-7 sm:pt-9 space-y-10">
            {/* Shop By Category: Compact Circular Realistic Basket Icons (ONLY Fresh Fruits & Fresh Vegetables) */}
            <section className="space-y-4 sm:space-y-5">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#111827]">
                {t.shopByCategory}
              </h2>

              <div className="flex flex-wrap items-start gap-7 sm:gap-10">
                <button
                  type="button"
                  onClick={() => openFullCategory('fruits')}
                  className="group flex flex-col items-center w-24 sm:w-28 focus-visible:outline-none"
                >
                  <span className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-[#F3F4F6] group-hover:ring-2 group-hover:ring-[#15803d]/40 group-focus-visible:ring-2 group-focus-visible:ring-[#15803d] transition-all flex items-center justify-center overflow-hidden shadow-xs">
                    {!fruitsCatError ? (
                      <img
                        src="/category-fruits.png"
                        alt={t.freshFruits}
                        width={160}
                        height={160}
                        referrerPolicy="no-referrer"
                        onError={() => setFruitsCatError(true)}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    ) : (
                      <Sprout className="w-8 h-8 text-[#15803d]" />
                    )}
                  </span>
                  <span className="mt-2.5 text-xs sm:text-sm font-medium text-[#111827] group-hover:text-[#15803d] transition-colors text-center leading-snug">
                    {t.freshFruits}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => openFullCategory('vegetables')}
                  className="group flex flex-col items-center w-24 sm:w-28 focus-visible:outline-none"
                >
                  <span className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-[#F3F4F6] group-hover:ring-2 group-hover:ring-[#15803d]/40 group-focus-visible:ring-2 group-focus-visible:ring-[#15803d] transition-all flex items-center justify-center overflow-hidden shadow-xs">
                    {!vegCatError ? (
                      <img
                        src="/category-vegetables.png"
                        alt={t.freshVegetables}
                        width={160}
                        height={160}
                        referrerPolicy="no-referrer"
                        onError={() => setVegCatError(true)}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    ) : (
                      <Sprout className="w-8 h-8 text-[#15803d]" />
                    )}
                  </span>
                  <span className="mt-2.5 text-xs sm:text-sm font-medium text-[#111827] group-hover:text-[#15803d] transition-colors text-center leading-snug">
                    {t.freshVegetables}
                  </span>
                </button>
              </div>
            </section>

            {/* Vegetables Section (show_on_home items + View all underneath) */}
            <section id="vegetables-section" className="space-y-5 scroll-mt-24">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#111827]">
                {t.vegetablesTab}
              </h2>

              <ProductGrid list={homeVegetables} />

              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  onClick={() => openFullCategory('vegetables')}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-6 py-2 rounded-xl border border-[#15803d] text-[#15803d] hover:bg-[#15803d] hover:text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <span>{t.viewAll}</span>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </section>

            {/* Fruits Section (show_on_home items + View all underneath) */}
            <section id="fruits-section" className="space-y-5 scroll-mt-24">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#111827]">
                {t.fruitsTab}
              </h2>

              <ProductGrid list={homeFruits} />

              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  onClick={() => openFullCategory('fruits')}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-6 py-2 rounded-xl border border-[#15803d] text-[#15803d] hover:bg-[#15803d] hover:text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <span>{t.viewAll}</span>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
};

export default CustomerStorefront;
