// v9 - Tokra Storefront: continuous 4000ms hero auto-rotation (no stuck pause, no dots, convex curved bottom edge), slim single-line trust badges, pure white 2-col product grid with multi-pack cart support
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Clock,
  MapPin,
  ShieldCheck,
  Sprout,
  X,
} from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import {
  STOREFRONT_CATEGORIES,
  STOREFRONT_HERO_SLIDES,
  normalizeCategoryAvailability,
  resolveStorefrontCategory,
} from '../data/seedData';
import { sendSessionTelemetryBeacon } from '../lib/apiService';
import type { BusinessSettings, Product, StorefrontCategoryKey } from '../types';
import { makeCartLineKey } from '../utils/packSizes';
import { ProductCard } from './ProductCard';
import { ScrollReveal } from './ui/ScrollReveal';

export type StorefrontViewMode = 'home' | 'all' | StorefrontCategoryKey;

interface CustomerStorefrontProps {
  products: Product[];
  settings: BusinessSettings;
  productsLoading: boolean;
  entranceReady?: boolean;
  viewMode: StorefrontViewMode;
  onChangeViewMode: (mode: StorefrontViewMode) => void;
  searchQuery: string;
  onClearSearch: () => void;
}

interface ProductGridProps {
  list: Product[];
  productsLoading: boolean;
  entranceReady: boolean;
  getPackCartCount: (productId: string, packMultiplier: number) => number;
  onSetPackCount: (product: Product, packMultiplier: number, packCount: number) => void;
  emptyTitle?: string;
  emptySubtitle?: string;
}

const HERO_SLIDE_BG_CLASS: Record<StorefrontCategoryKey, string> = {
  vegetables: 'bg-[#EAECE0]',
  fruits: 'bg-[#F2E3CF]',
  meat: 'bg-[#E9DDD5]',
  dairy_eggs: 'bg-[#EEE8D4]',
};

const HERO_SLIDE_FADE_CLASS: Record<StorefrontCategoryKey, string> = {
  vegetables: 'from-[#EAECE0]',
  fruits: 'from-[#F2E3CF]',
  meat: 'from-[#E9DDD5]',
  dairy_eggs: 'from-[#EEE8D4]',
};

const CATEGORY_CARD_BG_CLASS: Record<StorefrontCategoryKey, string> = {
  vegetables: 'bg-[#E3F0D4]',
  fruits: 'bg-[#FBE6C9]',
  meat: 'bg-[#F9DFDC]',
  dairy_eggs: 'bg-[#1E5238]',
};

const HERO_AUTOPLAY_MS = 4000;

function sortProducts(products: Product[]) {
  return [...products].sort((a, b) => {
    if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
    return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
  });
}

// Hoisted to module scope so cart updates NEVER unmount/remount ProductCards (eliminates ghost-flash)
const ProductGrid: React.FC<ProductGridProps> = ({
  list,
  productsLoading,
  entranceReady,
  getPackCartCount,
  onSetPackCount,
  emptyTitle,
  emptySubtitle,
}) => {
  if (productsLoading) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white border border-[#EAE4D8] rounded-2xl p-2.5 sm:p-3.5 space-y-2.5"
          >
            <div className="aspect-[4/3] rounded-xl tokra-shimmer" />
            <div className="h-4 tokra-shimmer rounded w-3/4" />
            <div className="h-8 tokra-shimmer rounded-xl" />
            <div className="h-4 tokra-shimmer rounded w-1/2" />
            <div className="h-10 tokra-shimmer rounded-xl" />
          </div>
        ))}
      </div>
    );
  }

  if (list.length === 0) {
    return (
      <div className="border-y border-[#E4DFD3] py-10 text-center space-y-1.5">
        <Sprout className="w-7 h-7 text-[#5B635D] mx-auto" aria-hidden="true" />
        <p className="text-sm sm:text-base font-semibold text-[#1E2420]">
          {emptyTitle || 'No items available right now'}
        </p>
        <p className="text-xs sm:text-sm text-[#5B635D]">
          {emptySubtitle || 'Fresh produce will appear here as soon as items are added.'}
        </p>
      </div>
    );
  }

  return (
    <div
      data-testid="product-grid"
      className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5"
    >
      {list.map((product) => (
        <ScrollReveal
          key={product.id}
          once={false}
          ready={entranceReady}
          className="flex flex-col min-w-0"
        >
          <ProductCard
            product={product}
            getPackCartCount={getPackCartCount}
            onSetPackCount={onSetPackCount}
          />
        </ScrollReveal>
      ))}
    </div>
  );
};

export const CustomerStorefront: React.FC<CustomerStorefrontProps> = ({
  products,
  settings,
  productsLoading,
  entranceReady = true,
  viewMode,
  onChangeViewMode,
  searchQuery,
  onClearSearch,
}) => {
  const { items, setPackItemCount } = useCart();

  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [swipeResetNonce, setSwipeResetNonce] = useState(0);
  const [failedHeroSlides, setFailedHeroSlides] = useState<Record<string, boolean>>({});
  const [failedCatImages, setFailedCatImages] = useState<Record<string, boolean>>({});
  const isTouchDraggingRef = useRef(false);
  const touchStartXRef = useRef<number | null>(null);
  const interactedProductIdsRef = useRef<Set<string>>(new Set());

  const handleTrackAndSetPackCount = useCallback(
    (product: Product, packMultiplier: number, packCount: number) => {
      if (product?.id) {
        interactedProductIdsRef.current.add(product.id);
      }
      setPackItemCount(product, packMultiplier, packCount);
    },
    [setPackItemCount]
  );

  const categoryAvailability = useMemo(
    () => normalizeCategoryAvailability(settings.categoryAvailability),
    [settings.categoryAvailability]
  );

  const sortedProducts = useMemo(() => sortProducts(products), [products]);

  const productsByCategory = useMemo(() => {
    const grouped: Record<StorefrontCategoryKey, Product[]> = {
      vegetables: [],
      fruits: [],
      meat: [],
      dairy_eggs: [],
    };
    for (const p of sortedProducts) {
      grouped[resolveStorefrontCategory(p.category)].push(p);
    }
    return grouped;
  }, [sortedProducts]);

  // Only products belonging to currently Available categories appear on Home, All, and Search
  const availableProducts = useMemo(
    () =>
      sortedProducts.filter(
        (p) => categoryAvailability[resolveStorefrontCategory(p.category)] === 'available'
      ),
    [sortedProducts, categoryAvailability]
  );

  const availableHomeSections = useMemo(
    () =>
      STOREFRONT_CATEGORIES.filter((cat) => categoryAvailability[cat.key] === 'available')
        .map((cat) => ({
          meta: cat,
          items: productsByCategory[cat.key].filter((p) => p.showOnHome !== false),
        }))
        .filter((section) => section.items.length > 0),
    [categoryAvailability, productsByCategory]
  );

  const q = searchQuery
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 80)
    .toLowerCase();

  const selectedCategoryMeta = useMemo(
    () =>
      viewMode !== 'home' && viewMode !== 'all'
        ? STOREFRONT_CATEGORIES.find((c) => c.key === viewMode) ?? null
        : null,
    [viewMode]
  );

  const isSelectedCategoryUpcoming = Boolean(
    selectedCategoryMeta && categoryAvailability[selectedCategoryMeta.key] === 'upcoming'
  );

  const filteredProducts = useMemo(() => {
    if (isSelectedCategoryUpcoming && !q) {
      return [];
    }

    let base = availableProducts;
    if (selectedCategoryMeta && !isSelectedCategoryUpcoming) {
      base = productsByCategory[selectedCategoryMeta.key];
    }

    if (!q) return base;

    return base.filter(
      (p) =>
        p.nameEn.toLowerCase().includes(q) ||
        p.nameUr.includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [
    availableProducts,
    productsByCategory,
    selectedCategoryMeta,
    isSelectedCategoryUpcoming,
    q,
  ]);

  // Continuous, un-stuck 4000ms infinite loop across all 4 slides (0 -> 1 -> 2 -> 3 -> 0)
  // Pauses ONLY during an active touch drag and immediately resumes after touchend/touchcancel
  useEffect(() => {
    if (viewMode !== 'home' || q.length > 0) return;
    const timer = window.setInterval(() => {
      if (isTouchDraggingRef.current) return;
      setActiveSlideIdx((prev) => (prev + 1) % STOREFRONT_HERO_SLIDES.length);
    }, HERO_AUTOPLAY_MS);
    return () => window.clearInterval(timer);
  }, [viewMode, q, swipeResetNonce]);

  useEffect(() => {
    if (productsLoading || availableProducts.length === 0) return;

    const flushBeacon = () => {
      const visibleIds = (
        viewMode === 'home' && !q
          ? availableHomeSections.flatMap((s) => s.items.slice(0, 5))
          : filteredProducts.slice(0, 10)
      ).map((p) => p.id);
      const mergedIds = [...Array.from(interactedProductIdsRef.current), ...visibleIds].slice(
        0,
        15
      );
      sendSessionTelemetryBeacon(mergedIds);
    };

    const timer = window.setTimeout(flushBeacon, 2500);
    const onHidden = () => {
      if (document.visibilityState === 'hidden') {
        flushBeacon();
      }
    };
    document.addEventListener('visibilitychange', onHidden);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onHidden);
    };
  }, [
    productsLoading,
    availableProducts.length,
    viewMode,
    q,
    availableHomeSections,
    filteredProducts,
  ]);

  const packCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      const mult = item.packMultiplier ?? item.qty;
      const key = item.lineKey || makeCartLineKey(item.product.id, mult);
      const count = item.packCount ?? 1;
      map.set(key, (map.get(key) ?? 0) + count);
    }
    return map;
  }, [items]);

  const getPackCartCount = useCallback(
    (productId: string, packMultiplier: number) =>
      packCountMap.get(makeCartLineKey(productId, packMultiplier)) ?? 0,
    [packCountMap]
  );

  const openFullCategory = (mode: StorefrontViewMode) => {
    onChangeViewMode(mode);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleShopFreshNow = () => {
    const essentialsEl = document.getElementById('daily-essentials-section');
    if (essentialsEl) {
      essentialsEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      openFullCategory('all');
    }
  };

  const handleHeroTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
    isTouchDraggingRef.current = true;
  };

  const handleHeroTouchEnd = (e: React.TouchEvent) => {
    const startX = touchStartXRef.current;
    touchStartXRef.current = null;
    isTouchDraggingRef.current = false;
    if (startX === null) return;
    const endX = e.changedTouches[0]?.clientX ?? startX;
    const delta = endX - startX;
    if (Math.abs(delta) >= 36) {
      setActiveSlideIdx((prev) =>
        delta < 0
          ? (prev + 1) % STOREFRONT_HERO_SLIDES.length
          : (prev - 1 + STOREFRONT_HERO_SLIDES.length) % STOREFRONT_HERO_SLIDES.length
      );
      setSwipeResetNonce((n) => n + 1);
    }
  };

  const handleHeroTouchCancel = () => {
    touchStartXRef.current = null;
    isTouchDraggingRef.current = false;
  };

  const showFullListing = viewMode !== 'home' || q.length > 0;
  const activeSlide = STOREFRONT_HERO_SLIDES[activeSlideIdx] ?? STOREFRONT_HERO_SLIDES[0];

  const categorySwitcherTabs: { key: StorefrontViewMode; label: string; isUpcoming: boolean }[] =
    useMemo(
      () => [
        { key: 'all', label: 'All', isUpcoming: false },
        ...STOREFRONT_CATEGORIES.map((cat) => ({
          key: cat.key as StorefrontViewMode,
          label: cat.label,
          isUpcoming: categoryAvailability[cat.key] === 'upcoming',
        })),
      ],
      [categoryAvailability]
    );

  return (
    <div className="pb-2">
      {showFullListing ? (
        <div className="w-full max-w-[1160px] mx-auto px-4 md:px-7 pt-4 pb-6">
          <section className="space-y-5">
            {/* Back + Horizontal Category Switcher (All + 4 Categories ONLY) */}
            <div className="space-y-3 border-b border-[#E4DFD3] pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (q) onClearSearch();
                    openFullCategory('home');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#2E7D32] hover:text-[#256628]"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  <span>Back to Store</span>
                </button>

                {q && (
                  <button
                    type="button"
                    onClick={onClearSearch}
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-xl bg-[#F1EDE4] text-xs font-semibold text-[#1E2420] hover:bg-[#E4DFD3]/70"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Clear search</span>
                  </button>
                )}
              </div>

              <div
                role="tablist"
                aria-label="Category switcher"
                data-testid="category-switcher-strip"
                className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
              >
                {categorySwitcherTabs.map((tab) => {
                  const isActive = !q && viewMode === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => {
                        if (q) onClearSearch();
                        openFullCategory(tab.key);
                      }}
                      className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors shrink-0 ${
                        isActive
                          ? 'bg-[#1E2420] text-[#F8F6F0]'
                          : 'bg-[#F3EFE6] text-[#1E2420] border border-[#E4DFD3] hover:border-[#2E7D32]/60 hover:text-[#2E7D32]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {tab.isUpcoming && (
                        <span
                          className={`text-[10px] font-medium px-1.5 py-0.5 rounded-md ${
                            isActive
                              ? 'bg-white/15 text-[#F8F6F0]'
                              : 'bg-[#E4DFD3]/80 text-[#5B635D]'
                          }`}
                        >
                          Soon
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="pt-1">
                <h1 className="text-2xl sm:text-3xl font-bold text-[#1E2420] tracking-tight">
                  {q
                    ? `Search: "${q}"`
                    : viewMode === 'all'
                    ? 'All Fresh Produce'
                    : selectedCategoryMeta?.label || 'Fresh Produce'}
                </h1>
                {!isSelectedCategoryUpcoming || q ? (
                  <p className="text-xs sm:text-sm text-[#5B635D] tabular-nums mt-0.5">
                    {filteredProducts.length} {filteredProducts.length === 1 ? 'item' : 'items'}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Upcoming / Coming Soon Category Page */}
            {isSelectedCategoryUpcoming && selectedCategoryMeta && !q ? (
              <div
                data-testid="upcoming-category-view"
                className="max-w-xl mx-auto py-4 sm:py-8 text-center space-y-5"
              >
                <div
                  className={`relative aspect-[16/9] w-full max-w-md mx-auto rounded-2xl overflow-hidden border border-[#E4DFD3] ${
                    CATEGORY_CARD_BG_CLASS[selectedCategoryMeta.key]
                  }`}
                >
                  {!failedCatImages[selectedCategoryMeta.key] ? (
                    <img
                      src={selectedCategoryMeta.imageUrl}
                      alt={selectedCategoryMeta.alt}
                      width={640}
                      height={360}
                      loading="eager"
                      decoding="async"
                      onError={() =>
                        setFailedCatImages((prev) => ({
                          ...prev,
                          [selectedCategoryMeta.key]: true,
                        }))
                      }
                      className="w-full h-full object-cover object-right-bottom select-none"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Sprout className="w-10 h-10 text-[#2E7D32]" aria-hidden="true" />
                    </div>
                  )}
                  <div className="absolute inset-0 flex flex-col justify-between items-start p-4 sm:p-5 text-start max-w-[55%]">
                    <span
                      className={`text-lg sm:text-xl font-bold tracking-tight ${
                        selectedCategoryMeta.darkSurface ? 'text-white' : 'text-[#1E2420]'
                      }`}
                    >
                      {selectedCategoryMeta.label}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full ${
                        selectedCategoryMeta.darkSurface
                          ? 'bg-white/15 text-white border border-white/25'
                          : 'bg-[#1E2420]/10 text-[#1E2420]'
                      }`}
                    >
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      <span>Upcoming</span>
                    </span>
                  </div>
                </div>

                <div className="space-y-2 px-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#2E7D32]">
                    Launching Soon in Arifwala
                  </p>
                  <h2 className="text-xl sm:text-2xl font-bold text-[#1E2420] tracking-tight">
                    {selectedCategoryMeta.label} is Coming Soon
                  </h2>
                  <p className="text-sm text-[#5B635D] leading-relaxed max-w-md mx-auto">
                    {selectedCategoryMeta.upcomingDescription}
                  </p>
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => openFullCategory('home')}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-xl bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-sm font-semibold transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    <span>Back to Store</span>
                  </button>
                </div>
              </div>
            ) : (
              <ProductGrid
                list={filteredProducts}
                productsLoading={productsLoading}
                entranceReady={entranceReady}
                getPackCartCount={getPackCartCount}
                onSetPackCount={handleTrackAndSetPackCount}
                emptyTitle="No matching items found"
                emptySubtitle={
                  q
                    ? 'Try searching with a different product name.'
                    : 'Fresh produce will appear here as soon as items are added.'
                }
              />
            )}
          </section>
        </div>
      ) : (
        <div className="w-full max-w-[1160px] mx-auto px-4 md:px-7 pt-2 sm:pt-3 space-y-6 sm:space-y-8">
          {/* 4-Slide Auto-Rotating Hero Banner (4000ms continuous loop, zero dots, smooth convex curved bottom edge) */}
          <section
            data-testid="storefront-hero-banner"
            data-active-slide={activeSlide.key}
            data-active-slide-index={activeSlideIdx}
            aria-roledescription="carousel"
            aria-label="Featured fresh categories"
            onTouchStart={handleHeroTouchStart}
            onTouchEnd={handleHeroTouchEnd}
            onTouchCancel={handleHeroTouchCancel}
            className={`relative rounded-t-3xl rounded-bl-[50%_24px] rounded-br-[50%_24px] sm:rounded-bl-[50%_28px] sm:rounded-br-[50%_28px] overflow-hidden border border-[#E4DFD3] transition-colors duration-500 ${
              HERO_SLIDE_BG_CLASS[activeSlide.key]
            }`}
          >
            {/* Mobile Portrait Hero (< md): 3:4 full-bleed studio with concise text + single CTA strictly inside top clear zone */}
            <div className="md:hidden relative aspect-[3/4] w-full max-h-[540px] overflow-hidden">
              {STOREFRONT_HERO_SLIDES.map((slide, idx) => {
                const isActive = idx === activeSlideIdx;
                if (failedHeroSlides[slide.key]) return null;
                return (
                  <img
                    key={slide.key}
                    src={slide.imageUrl}
                    alt={slide.alt}
                    width={864}
                    height={1152}
                    loading={idx === 0 ? 'eager' : 'lazy'}
                    fetchPriority={idx === 0 ? 'high' : 'auto'}
                    decoding="async"
                    onError={() =>
                      setFailedHeroSlides((prev) => ({ ...prev, [slide.key]: true }))
                    }
                    className={`absolute inset-0 w-full h-full object-cover object-bottom pb-2 select-none transition-opacity duration-500 ${
                      isActive ? 'opacity-100' : 'opacity-0 pointer-events-none'
                    }`}
                  />
                );
              })}

              {/* Concise Top Studio Overlay — strictly within top clear studio space, never overlaps produce */}
              <div className="relative z-10 px-5 pt-5 pb-3 max-w-[330px] mx-auto text-center flex flex-col items-center">
                <h1 className="text-[22px] leading-[1.16] font-bold tracking-tight text-[#1E2420]">
                  {activeSlide.headline}
                </h1>
                <p className="mt-1.5 text-[12px] font-semibold text-[#2E7D32] leading-snug">
                  Urgent delivery available
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-[#4A554E] leading-snug">
                  Two delivery slots: 10 AM – 1 PM &amp; 3 PM – 5 PM
                </p>
                <button
                  type="button"
                  onClick={handleShopFreshNow}
                  className="mt-3 inline-flex items-center justify-center gap-1.5 min-h-[40px] px-5 py-2 rounded-xl bg-[#2E7D32] hover:bg-[#256628] active:bg-[#1F5A22] text-[#F8F6F0] text-xs font-semibold transition-colors"
                >
                  <span>Shop Fresh Now</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Desktop Studio Hero (md+): Clean 2-column studio composition with seamless backdrop */}
            <div className="hidden md:grid md:grid-cols-[1.08fr_0.92fr] items-stretch min-h-[410px] lg:min-h-[440px]">
              <div className="flex flex-col justify-center items-start px-9 lg:px-12 py-10 space-y-4">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#2E7D32]">
                  Arifwala Fresh Delivery · {activeSlide.title}
                </p>
                <h1 className="text-3xl lg:text-[42px] font-bold tracking-tight text-[#1E2420] leading-[1.1] max-w-md">
                  {activeSlide.headline}
                </h1>
                <div className="space-y-1 text-sm text-[#4A554E]">
                  <p className="font-semibold text-[#1E2420]">Urgent delivery available</p>
                  <p>Two delivery slots: 10 AM – 1 PM &amp; 3 PM – 5 PM</p>
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleShopFreshNow}
                    className="inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 rounded-xl bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-sm font-semibold transition-colors"
                  >
                    <span>Shop Fresh Now</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="relative overflow-hidden min-h-[410px] lg:min-h-[440px]">
                {STOREFRONT_HERO_SLIDES.map((slide, idx) => {
                  const isActive = idx === activeSlideIdx;
                  if (failedHeroSlides[slide.key]) return null;
                  return (
                    <img
                      key={slide.key}
                      src={slide.imageUrl}
                      alt={slide.alt}
                      width={864}
                      height={1152}
                      loading={idx === 0 ? 'eager' : 'lazy'}
                      fetchPriority={idx === 0 ? 'high' : 'auto'}
                      decoding="async"
                      onError={() =>
                        setFailedHeroSlides((prev) => ({ ...prev, [slide.key]: true }))
                      }
                      className={`absolute inset-0 w-full h-full object-cover object-bottom pb-2 select-none transition-opacity duration-500 ${
                        isActive ? 'opacity-100' : 'opacity-0 pointer-events-none'
                      }`}
                    />
                  );
                })}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r ${
                    HERO_SLIDE_FADE_CLASS[activeSlide.key]
                  } to-transparent`}
                />
              </div>
            </div>
          </section>

          {/* 2 Slim, Compact Single-Line Trust Badges (Icon + Single-Line Label ONLY, Zero Subtitles) */}
          <section
            data-testid="storefront-trust-boxes"
            aria-label="Tokra service highlights"
            className="grid grid-cols-2 gap-2.5 sm:gap-4"
          >
            <div className="flex items-center justify-center sm:justify-start gap-2 rounded-xl bg-[#F3EFE6]/80 border border-[#E4DFD3] px-3 py-2.5 min-h-[44px]">
              <ShieldCheck
                className="w-4 h-4 text-[#2E7D32] shrink-0"
                aria-hidden="true"
              />
              <span className="text-[12.5px] sm:text-[13px] font-medium text-[#1E2420] whitespace-nowrap leading-none">
                Freshness Checked
              </span>
            </div>

            <div className="flex items-center justify-center sm:justify-start gap-2 rounded-xl bg-[#F3EFE6]/80 border border-[#E4DFD3] px-3 py-2.5 min-h-[44px]">
              <MapPin
                className="w-4 h-4 text-[#2E7D32] shrink-0"
                aria-hidden="true"
              />
              <span className="text-[12.5px] sm:text-[13px] font-medium text-[#1E2420] whitespace-nowrap leading-none">
                Arifwala City Only
              </span>
            </div>
          </section>

          {/* Shop by Category — 4 Full-Bleed 16:9 Curved Category Cards */}
          <section data-testid="shop-by-category-section" className="space-y-4 opacity-100">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1E2420]">
              Shop by Category
            </h2>

            <div className="grid grid-cols-2 gap-3 sm:gap-5">
              {STOREFRONT_CATEGORIES.map((cat) => {
                const isUpcoming = categoryAvailability[cat.key] === 'upcoming';
                const isDark = cat.darkSurface;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    data-testid={`category-card-${cat.key}`}
                    onClick={() => openFullCategory(cat.key)}
                    className={`group relative aspect-[16/9] w-full rounded-2xl overflow-hidden border border-[#E4DFD3]/90 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32] ${
                      CATEGORY_CARD_BG_CLASS[cat.key]
                    }`}
                  >
                    {!failedCatImages[cat.key] && (
                      <img
                        src={cat.imageUrl}
                        alt={cat.alt}
                        width={640}
                        height={360}
                        loading="lazy"
                        decoding="async"
                        onError={() =>
                          setFailedCatImages((prev) => ({ ...prev, [cat.key]: true }))
                        }
                        className="absolute inset-0 w-full h-full object-cover object-right-bottom select-none transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    )}

                    <div className="relative z-10 h-full flex flex-col justify-between items-start p-2.5 sm:p-5 max-w-[60%] sm:max-w-[56%]">
                      <div className="space-y-0.5 sm:space-y-1">
                        <span
                          className={`block text-[13px] sm:text-lg md:text-xl font-bold tracking-tight leading-tight whitespace-nowrap ${
                            isDark ? 'text-white' : 'text-[#1E2420]'
                          }`}
                        >
                          {cat.label}
                        </span>
                        {isUpcoming && (
                          <span
                            className={`inline-block text-[9.5px] sm:text-[11px] font-semibold tracking-wide leading-none px-1.5 sm:px-2 py-0.5 rounded-full ${
                              isDark
                                ? 'bg-white/15 text-white border border-white/25'
                                : 'bg-[#1E2420]/10 text-[#1E2420]'
                            }`}
                          >
                            Upcoming
                          </span>
                        )}
                      </div>

                      <span
                        aria-hidden="true"
                        className={`w-6 h-6 sm:w-8 sm:h-8 rounded-full border flex items-center justify-center transition-transform duration-200 group-hover:translate-x-0.5 ${
                          isDark
                            ? 'border-white/50 text-white bg-white/10'
                            : 'border-[#1E2420]/30 text-[#1E2420] bg-[#F8F6F0]/45'
                        }`}
                      >
                        <ArrowRight className="w-3 h-3 sm:w-4 sm:h-4" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Daily Essentials — Vertical 2-Col Pure White Cards for Available Categories */}
          <section
            id="daily-essentials-section"
            data-testid="daily-essentials-section"
            className="space-y-7 pt-6 border-t border-[#E4DFD3] scroll-mt-24"
          >
            <div className="flex items-end justify-between gap-2">
              <div className="space-y-0.5">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1E2420]">
                  Daily Essentials
                </h2>
                <p className="text-xs sm:text-sm text-[#5B635D]">
                  Today&apos;s handpicked produce in Arifwala
                </p>
              </div>
            </div>

            {productsLoading ? (
              <ProductGrid
                list={[]}
                productsLoading={true}
                entranceReady={entranceReady}
                getPackCartCount={getPackCartCount}
                onSetPackCount={handleTrackAndSetPackCount}
              />
            ) : availableHomeSections.length === 0 ? (
              <ProductGrid
                list={[]}
                productsLoading={false}
                entranceReady={entranceReady}
                getPackCartCount={getPackCartCount}
                onSetPackCount={handleTrackAndSetPackCount}
              />
            ) : (
              <div className="space-y-9">
                {availableHomeSections.map(({ meta, items: sectionItems }, idx) => (
                  <div
                    key={meta.key}
                    id={`${meta.key}-section`}
                    className={`space-y-4 ${idx > 0 ? 'pt-6 border-t border-[#E4DFD3]' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-lg sm:text-xl font-bold tracking-tight text-[#1E2420]">
                        {meta.label}
                      </h3>
                      <button
                        type="button"
                        onClick={() => openFullCategory(meta.key)}
                        className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#2E7D32] hover:text-[#256628] transition-colors"
                      >
                        <span>View all</span>
                        <ChevronRight className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>

                    <ProductGrid
                      list={sectionItems}
                      productsLoading={false}
                      entranceReady={entranceReady}
                      getPackCartCount={getPackCartCount}
                      onSetPackCount={handleTrackAndSetPackCount}
                    />
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 3-Step How it Works — Clean Silent Luxury Editorial Strip */}
          <ScrollReveal
            as="section"
            once={false}
            ready={entranceReady}
            aria-label="How it Works"
            className="border-t border-[#E4DFD3] pt-7 pb-4 space-y-5"
          >
            <div className="space-y-0.5">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1E2420]">
                How it Works
              </h2>
              <p className="text-xs sm:text-sm text-[#5B635D]">
                Simple doorstep ordering across Arifwala
              </p>
            </div>

            <ol className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <li className="rounded-2xl bg-[#F3EFE6]/70 border border-[#E4DFD3] p-4 sm:p-5 space-y-2">
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#2E7D32] text-[#F8F6F0] text-xs font-bold tabular-nums">
                  1
                </span>
                <h3 className="text-sm sm:text-base font-bold text-[#1E2420]">
                  Pick Fresh Produce
                </h3>
                <p className="text-xs sm:text-sm text-[#5B635D] leading-relaxed">
                  Choose daily vegetables and seasonal fruits sorted fresh for your kitchen.
                </p>
              </li>

              <li className="rounded-2xl bg-[#F3EFE6]/70 border border-[#E4DFD3] p-4 sm:p-5 space-y-2">
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#2E7D32] text-[#F8F6F0] text-xs font-bold tabular-nums">
                  2
                </span>
                <h3 className="text-sm sm:text-base font-bold text-[#1E2420]">
                  Select Delivery Slot
                </h3>
                <p className="text-xs sm:text-sm text-[#5B635D] leading-relaxed">
                  Pick 10 AM – 1 PM, 3 PM – 5 PM, or Urgent delivery anywhere in Arifwala city.
                </p>
              </li>

              <li className="rounded-2xl bg-[#F3EFE6]/70 border border-[#E4DFD3] p-4 sm:p-5 space-y-2">
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#2E7D32] text-[#F8F6F0] text-xs font-bold tabular-nums">
                  3
                </span>
                <h3 className="text-sm sm:text-base font-bold text-[#1E2420]">
                  Pay on Delivery
                </h3>
                <p className="text-xs sm:text-sm text-[#5B635D] leading-relaxed">
                  Check freshness at your doorstep and pay easily via Cash or Online on Delivery.
                </p>
              </li>
            </ol>
          </ScrollReveal>
        </div>
      )}

      {settings.maintenanceMode && (
        <div
          role="status"
          className="fixed bottom-4 left-4 right-4 z-40 max-w-xl mx-auto bg-[#F1EDE4] border border-[#E4DFD3] px-4 py-3 flex items-center gap-3 text-xs font-semibold text-[#1E2420]"
        >
          <img
            src="/tokra-icon.png"
            alt="Tokra"
            width={26}
            height={26}
            className="w-6 h-6 object-contain shrink-0 select-none"
          />
          <AlertTriangle className="w-4 h-4 shrink-0 text-[#A63A3A]" aria-hidden="true" />
          <span>
            {settings.maintenanceMessage ||
              'Tokra is temporarily paused for maintenance. New orders will resume shortly.'}
          </span>
        </div>
      )}
    </div>
  );
};

export default CustomerStorefront;
