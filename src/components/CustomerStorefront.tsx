// v6 - Tokra Flat Modern Storefront: full-bleed banner, circular categories, borderless flat ProductCard grid
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, ChevronRight, ShieldCheck, Sprout, X } from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import { HERO_IMAGE_URL } from '../data/seedData';
import { sendSessionTelemetryBeacon } from '../lib/apiService';
import type { BusinessSettings, Product } from '../types';
import { ProductCard } from './ProductCard';
import { ScrollReveal } from './ui/ScrollReveal';

export type StorefrontViewMode = 'home' | 'vegetables' | 'fruits';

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
  entranceReady = true,
  viewMode,
  onChangeViewMode,
  searchQuery,
  onClearSearch,
}) => {
  const { items, addOrUpdateItem } = useCart();

  const [heroImgError, setHeroImgError] = useState(false);
  const [heroLoaded, setHeroLoaded] = useState(false);
  const [fruitsCatError, setFruitsCatError] = useState(false);
  const [vegCatError, setVegCatError] = useState(false);
  const heroImgRef = useRef<HTMLImageElement | null>(null);
  const interactedProductIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const img = heroImgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setHeroLoaded(true);
    }
  }, [viewMode]);

  const handleTrackAndUpdateCart = useCallback(
    (product: Product, qty: number) => {
      if (product?.id) {
        interactedProductIdsRef.current.add(product.id);
      }
      addOrUpdateItem(product, qty);
    },
    [addOrUpdateItem]
  );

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

  const q = searchQuery
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 80)
    .toLowerCase();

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

  // Once-per-session lightweight telemetry beacon (Navigation Timing page load + viewed/interacted items)
  useEffect(() => {
    if (productsLoading || sortedProducts.length === 0) return;

    const flushBeacon = () => {
      const visibleIds = (viewMode === 'home'
        ? [...homeVegetables.slice(0, 6), ...homeFruits.slice(0, 4)]
        : filteredProducts.slice(0, 10)
      ).map((p) => p.id);
      const mergedIds = [...Array.from(interactedProductIdsRef.current), ...visibleIds].slice(0, 15);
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
  }, [productsLoading, sortedProducts.length, viewMode, homeVegetables, homeFruits, filteredProducts]);

  const getCartQty = (productId: string) =>
    items.find((i) => i.product.id === productId)?.qty ?? 0;

  const businessTitle = settings.businessNameEn || 'Tokra';

  const openFullCategory = (mode: StorefrontViewMode) => {
    onChangeViewMode(mode);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const showFullListing = viewMode !== 'home' || q.length > 0;

  const ProductGrid: React.FC<{ list: Product[]; emptyTitle?: string; emptySubtitle?: string }> = ({
    list,
    emptyTitle,
    emptySubtitle,
  }) => {
    if (productsLoading) {
      return (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3.5 gap-y-6 sm:gap-x-6 sm:gap-y-8">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="space-y-2.5">
              <div className="aspect-[4/3] rounded-2xl tokra-shimmer" />
              <div className="h-4 tokra-shimmer rounded w-3/4" />
              <div className="h-3 tokra-shimmer rounded w-1/2" />
              <div className="h-9 tokra-shimmer rounded-xl" />
            </div>
          ))}
        </div>
      );
    }

    if (list.length === 0) {
      return (
        <div className="border-y border-[#E5E7EB] py-10 text-center space-y-1.5">
          <Sprout className="w-7 h-7 text-gray-400 mx-auto" aria-hidden="true" />
          <p className="text-sm sm:text-base font-semibold text-[#111827]">
            {emptyTitle || 'No items available right now'}
          </p>
          <p className="text-xs sm:text-sm text-gray-500">
            {emptySubtitle || 'Fresh produce will appear here as soon as items are added.'}
          </p>
        </div>
      );
    }

    return (
      <div
        key={`${viewMode}:${q}`}
        className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-5"
      >
        {list.map((product, idx) => (
          <ProductCard
            key={product.id}
            product={product}
            cartQty={getCartQty(product.id)}
            onUpdateCart={handleTrackAndUpdateCart}
            staggerIndex={idx}
            entranceReady={entranceReady}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="pb-6">
      {showFullListing ? (
        <div className="w-full max-w-[1160px] mx-auto px-4 md:px-7 pt-5">
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-4">
              <div className="space-y-1">
                {viewMode !== 'home' && (
                  <button
                    type="button"
                    onClick={() => openFullCategory('home')}
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#1B7F4B] hover:text-[#15663C] mb-1"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    <span>Back to Home</span>
                  </button>
                )}
                <h1 className="text-2xl sm:text-3xl font-bold text-[#111827] tracking-tight">
                  {q ? 'Search Results' : viewMode === 'fruits' ? 'Fruits' : 'Vegetables'}
                </h1>
                <p className="text-xs sm:text-sm text-gray-500 tabular-nums">
                  {filteredProducts.length} {filteredProducts.length === 1 ? 'item' : 'items'}
                </p>
              </div>

              {q && (
                <button
                  type="button"
                  onClick={onClearSearch}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-gray-100 text-xs font-semibold text-gray-700 hover:bg-gray-200/70"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Clear search</span>
                </button>
              )}
            </div>

            <ProductGrid
              list={filteredProducts}
              emptyTitle="No matching items found"
              emptySubtitle={
                q ? 'Try searching with a different vegetable or fruit name.' : undefined
              }
            />
          </section>
        </div>
      ) : (
        <>
          {/* Full-Width Official High-Res Hero Banner (Zero cropping on any viewport, slide-in after splash + gentle float) */}
          <section
            data-testid="storefront-hero-banner"
            className="w-full overflow-hidden bg-gradient-to-r from-[#FCFEFD] via-[#F9FDFA] to-[#EDF7F1] border-b border-[#E5E7EB]"
          >
            {!heroImgError ? (
              <div
                className={`w-full max-w-[1160px] mx-auto pt-2 ${
                  entranceReady ? 'tokra-hero-in' : 'opacity-0'
                }`}
              >
                <div className={entranceReady && heroLoaded ? 'tokra-float-y' : ''}>
                  <img
                    ref={heroImgRef}
                    src={HERO_IMAGE_URL}
                    alt="Arifwala Mein Fresh Sabziyan Aur Phal — Ab Aap Ke Darwaze Par — 100% Fresh & Clean Direct From Mandi"
                    width={1920}
                    height={1080}
                    loading="eager"
                    fetchPriority="high"
                    referrerPolicy="no-referrer"
                    decoding="async"
                    onLoad={() => setHeroLoaded(true)}
                    onError={() => setHeroImgError(true)}
                    className={`block w-full h-auto max-h-[560px] object-contain object-center mx-auto select-none transition-opacity duration-300 ease-out ${
                      heroLoaded ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                </div>
              </div>
            ) : (
              <div className="w-full min-h-[200px] sm:min-h-[300px] flex flex-col items-center justify-center bg-[#F8FAF9] text-[#0D6E3E] p-6 text-center gap-2">
                <img
                  src="/tokra-icon.png"
                  alt={businessTitle}
                  width={56}
                  height={56}
                  className="w-14 h-14 object-contain select-none"
                />
                <span className="text-lg font-bold">{businessTitle}</span>
              </div>
            )}
          </section>

          <div className="w-full max-w-[1160px] mx-auto px-4 md:px-7 pt-7 sm:pt-9 space-y-9">
            {/* Shop By Category: Compact Circular Realistic Basket Icons */}
            <ScrollReveal as="section" ready={entranceReady} className="space-y-4 sm:space-y-5">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#111827]">
                Shop By Category
              </h2>

              <div className="flex flex-wrap items-start gap-7 sm:gap-10">
                <button
                  type="button"
                  onClick={() => openFullCategory('fruits')}
                  className="group flex flex-col items-center w-24 sm:w-28 focus-visible:outline-none"
                >
                  <span className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-gray-100/90 group-hover:ring-2 group-hover:ring-[#1B7F4B]/40 group-focus-visible:ring-2 group-focus-visible:ring-[#1B7F4B] transition-all flex items-center justify-center overflow-hidden">
                    {!fruitsCatError ? (
                      <img
                        src="/category-fruits.webp"
                        alt="Fresh Fruits"
                        width={160}
                        height={160}
                        referrerPolicy="no-referrer"
                        onError={() => setFruitsCatError(true)}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    ) : (
                      <Sprout className="w-8 h-8 text-[#1B7F4B]" />
                    )}
                  </span>
                  <span className="mt-2.5 text-xs sm:text-sm font-medium text-[#111827] group-hover:text-[#1B7F4B] transition-colors text-center leading-snug">
                    Fresh Fruits
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => openFullCategory('vegetables')}
                  className="group flex flex-col items-center w-24 sm:w-28 focus-visible:outline-none"
                >
                  <span className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-gray-100/90 group-hover:ring-2 group-hover:ring-[#1B7F4B]/40 group-focus-visible:ring-2 group-focus-visible:ring-[#1B7F4B] transition-all flex items-center justify-center overflow-hidden">
                    {!vegCatError ? (
                      <img
                        src="/category-vegetables.webp"
                        alt="Fresh Vegetables"
                        width={160}
                        height={160}
                        referrerPolicy="no-referrer"
                        onError={() => setVegCatError(true)}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    ) : (
                      <Sprout className="w-8 h-8 text-[#1B7F4B]" />
                    )}
                  </span>
                  <span className="mt-2.5 text-xs sm:text-sm font-medium text-[#111827] group-hover:text-[#1B7F4B] transition-colors text-center leading-snug">
                    Fresh Vegetables
                  </span>
                </button>
              </div>
            </ScrollReveal>

            {/* Vegetables Section */}
            <ScrollReveal
              as="section"
              ready={entranceReady}
              id="vegetables-section"
              className="space-y-5 scroll-mt-24 pt-2 border-t border-[#E5E7EB]"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#111827]">
                  Vegetables
                </h2>
                <button
                  type="button"
                  onClick={() => openFullCategory('vegetables')}
                  className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#1B7F4B] hover:text-[#15663C] transition-colors"
                >
                  <span>View all</span>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <ProductGrid list={homeVegetables} />
            </ScrollReveal>

            {/* Fruits Section */}
            <ScrollReveal
              as="section"
              ready={entranceReady}
              id="fruits-section"
              className="space-y-5 scroll-mt-24 pt-2 border-t border-[#E5E7EB]"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#111827]">
                  Fruits
                </h2>
                <button
                  type="button"
                  onClick={() => openFullCategory('fruits')}
                  className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#1B7F4B] hover:text-[#15663C] transition-colors"
                >
                  <span>View all</span>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <ProductGrid list={homeFruits} />
            </ScrollReveal>

            {/* Page 1: 100% Freshness & Quality Guarantee Flat Banner */}
            <ScrollReveal
              as="section"
              ready={entranceReady}
              aria-label="Freshness and Quality Guarantee"
              className="rounded-2xl border border-[#CBE6D6] bg-[#F0FDF4] px-4 sm:px-6 py-5 sm:py-6"
            >
              <div className="flex items-start gap-3.5">
                <span className="mt-0.5 text-[#0D6E3E] shrink-0" aria-hidden="true">
                  <ShieldCheck className="w-6 h-6" />
                </span>
                <div className="space-y-2 min-w-0">
                  <h2 className="text-base sm:text-lg font-extrabold text-[#0B4F2C] tracking-tight leading-snug">
                    100% Freshness &amp; Quality Guarantee
                  </h2>
                  <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
                    Not fresh or damaged on arrival? Return or replace it immediately — no hassle.
                  </p>
                  <div className="pt-0.5">
                    <span className="inline-flex items-center rounded-full border border-[#A6D8BC] bg-[#E8F5EE] px-3 py-1 text-xs font-semibold text-[#0D6E3E]">
                      Instant Return &amp; Replacement
                    </span>
                  </div>
                </div>
              </div>
            </ScrollReveal>
          </div>
        </>
      )}

      {settings.maintenanceMode && (
        <div
          role="status"
          className="fixed bottom-4 left-4 right-4 z-40 max-w-xl mx-auto bg-amber-50 border border-amber-200 px-4 py-3 flex items-center gap-3 text-xs font-semibold text-amber-900"
        >
          <img
            src="/tokra-icon.png"
            alt="Tokra"
            width={26}
            height={26}
            className="w-6 h-6 object-contain shrink-0 select-none"
          />
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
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
