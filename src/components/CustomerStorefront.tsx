// v7 - Tokra Silent Luxury Flat Storefront: hoisted ProductGrid (zero ghost-flash), static oat-white hero, centered 50/50 categories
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

interface ProductGridProps {
  list: Product[];
  productsLoading: boolean;
  entranceReady: boolean;
  getCartQty: (productId: string) => number;
  onUpdateCart: (product: Product, qty: number) => void;
  emptyTitle?: string;
  emptySubtitle?: string;
}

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
  getCartQty,
  onUpdateCart,
  emptyTitle,
  emptySubtitle,
}) => {
  if (productsLoading) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-6 sm:gap-x-6 sm:gap-y-8">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} className="space-y-2.5 pb-4 border-b border-[#E4DFD3]">
            <div className="aspect-[4/3] rounded-xl tokra-shimmer" />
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
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-6 sm:gap-x-6 sm:gap-y-8">
      {list.map((product) => (
        <ScrollReveal
          key={product.id}
          once={false}
          ready={entranceReady}
          className="flex flex-col min-w-0"
        >
          <ProductCard
            product={product}
            cartQty={getCartQty(product.id)}
            onUpdateCart={onUpdateCart}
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

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      map.set(item.product.id, item.qty);
    }
    return map;
  }, [items]);

  const getCartQty = useCallback(
    (productId: string) => cartQtyMap.get(productId) ?? 0,
    [cartQtyMap]
  );

  const businessTitle = settings.businessNameEn || 'Tokra';

  const openFullCategory = (mode: StorefrontViewMode) => {
    onChangeViewMode(mode);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const showFullListing = viewMode !== 'home' || q.length > 0;

  return (
    <div className="pb-2">
      {showFullListing ? (
        <div className="w-full max-w-[1160px] mx-auto px-4 md:px-7 pt-5 pb-4">
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4DFD3] pb-4">
              <div className="space-y-1">
                {viewMode !== 'home' && (
                  <button
                    type="button"
                    onClick={() => openFullCategory('home')}
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#2E7D32] hover:text-[#256628] mb-1"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    <span>Back to Home</span>
                  </button>
                )}
                <h1 className="text-2xl sm:text-3xl font-bold text-[#1E2420] tracking-tight">
                  {q ? 'Search Results' : viewMode === 'fruits' ? 'Fruits' : 'Vegetables'}
                </h1>
                <p className="text-xs sm:text-sm text-[#5B635D] tabular-nums">
                  {filteredProducts.length} {filteredProducts.length === 1 ? 'item' : 'items'}
                </p>
              </div>

              {q && (
                <button
                  type="button"
                  onClick={onClearSearch}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#F1EDE4] text-xs font-semibold text-[#1E2420] hover:bg-[#E4DFD3]/70"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Clear search</span>
                </button>
              )}
            </div>

            <ProductGrid
              list={filteredProducts}
              productsLoading={productsLoading}
              entranceReady={entranceReady}
              getCartQty={getCartQty}
              onUpdateCart={handleTrackAndUpdateCart}
              emptyTitle="No matching items found"
              emptySubtitle={
                q ? 'Try searching with a different vegetable or fruit name.' : undefined
              }
            />
          </section>
        </div>
      ) : (
        <>
          {/* Static Edge-to-Edge Oat-White Hero Banner (Zero cropping, blends seamlessly into #F8F6F0) */}
          <section
            data-testid="storefront-hero-banner"
            className="w-full overflow-hidden bg-[#F8F6F0] border-b border-[#E4DFD3]"
          >
            {!heroImgError ? (
              <div
                className={`relative w-full max-w-[1160px] mx-auto flex justify-center ${
                  entranceReady ? 'tokra-hero-in' : 'opacity-0'
                }`}
              >
                <div className="relative inline-block max-w-full">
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
                    className={`block w-full h-auto max-h-[540px] object-contain object-center mx-auto select-none transition-opacity duration-300 ease-out ${
                      heroLoaded ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none hidden sm:block absolute inset-y-0 left-0 w-14 bg-gradient-to-r from-[#F8F6F0] to-transparent"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none hidden sm:block absolute inset-y-0 right-0 w-14 bg-gradient-to-l from-[#F8F6F0] to-transparent"
                  />
                </div>
              </div>
            ) : (
              <div className="w-full min-h-[200px] sm:min-h-[300px] flex flex-col items-center justify-center bg-[#F8F6F0] text-[#1E2420] p-6 text-center gap-2">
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
            {/* Shop By Category: Centered 50/50 Balanced Circular Categories */}
            <ScrollReveal as="section" once={false} ready={entranceReady} className="space-y-5">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1E2420] text-center sm:text-start">
                Shop By Category
              </h2>

              <div className="grid grid-cols-2 max-w-md sm:max-w-lg mx-auto gap-6 sm:gap-10 justify-items-center">
                <button
                  type="button"
                  onClick={() => openFullCategory('fruits')}
                  className="group flex flex-col items-center w-full max-w-[140px] focus-visible:outline-none"
                >
                  <span className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-[#F1EDE4] border border-[#E4DFD3] group-hover:border-[#2E7D32] group-focus-visible:ring-2 group-focus-visible:ring-[#2E7D32] transition-colors flex items-center justify-center overflow-hidden">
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
                      <Sprout className="w-8 h-8 text-[#2E7D32]" />
                    )}
                  </span>
                  <span className="mt-2.5 text-xs sm:text-sm font-semibold text-[#1E2420] group-hover:text-[#2E7D32] transition-colors text-center leading-snug">
                    Fresh Fruits
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => openFullCategory('vegetables')}
                  className="group flex flex-col items-center w-full max-w-[140px] focus-visible:outline-none"
                >
                  <span className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-[#F1EDE4] border border-[#E4DFD3] group-hover:border-[#2E7D32] group-focus-visible:ring-2 group-focus-visible:ring-[#2E7D32] transition-colors flex items-center justify-center overflow-hidden">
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
                      <Sprout className="w-8 h-8 text-[#2E7D32]" />
                    )}
                  </span>
                  <span className="mt-2.5 text-xs sm:text-sm font-semibold text-[#1E2420] group-hover:text-[#2E7D32] transition-colors text-center leading-snug">
                    Fresh Vegetables
                  </span>
                </button>
              </div>
            </ScrollReveal>

            {/* Vegetables Section */}
            <section
              id="vegetables-section"
              className="space-y-5 scroll-mt-24 pt-6 border-t border-[#E4DFD3]"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1E2420]">
                  Vegetables
                </h2>
                <button
                  type="button"
                  onClick={() => openFullCategory('vegetables')}
                  className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#2E7D32] hover:text-[#256628] transition-colors"
                >
                  <span>View all</span>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <ProductGrid
                list={homeVegetables}
                productsLoading={productsLoading}
                entranceReady={entranceReady}
                getCartQty={getCartQty}
                onUpdateCart={handleTrackAndUpdateCart}
              />
            </section>

            {/* Fruits Section */}
            <section
              id="fruits-section"
              className="space-y-5 scroll-mt-24 pt-6 border-t border-[#E4DFD3]"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1E2420]">
                  Fruits
                </h2>
                <button
                  type="button"
                  onClick={() => openFullCategory('fruits')}
                  className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#2E7D32] hover:text-[#256628] transition-colors"
                >
                  <span>View all</span>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <ProductGrid
                list={homeFruits}
                productsLoading={productsLoading}
                entranceReady={entranceReady}
                getCartQty={getCartQty}
                onUpdateCart={handleTrackAndUpdateCart}
              />
            </section>

            {/* 100% Freshness & Quality Guarantee — Flat Hairline Strip (Zero-Dabba, #F8F6F0 base) */}
            <ScrollReveal
              as="section"
              once={false}
              ready={entranceReady}
              aria-label="Freshness and Quality Guarantee"
              className="border-t border-[#E4DFD3] pt-7 pb-4"
            >
              <div className="flex items-start gap-3.5">
                <span className="mt-0.5 text-[#2E7D32] shrink-0" aria-hidden="true">
                  <ShieldCheck className="w-6 h-6" />
                </span>
                <div className="space-y-2 min-w-0">
                  <h2 className="text-base sm:text-lg font-bold text-[#1E2420] tracking-tight leading-snug">
                    100% Freshness &amp; Quality Guarantee
                  </h2>
                  <p className="text-xs sm:text-sm text-[#5B635D] leading-relaxed">
                    Not fresh or damaged on arrival? Return or replace it immediately — no hassle.
                  </p>
                  <div className="pt-0.5">
                    <span className="inline-flex items-center rounded-full bg-[#EBF2EC] px-3 py-1 text-xs font-semibold text-[#2E7D32]">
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
          className="fixed bottom-4 left-4 right-4 z-40 max-w-xl mx-auto bg-[#F1EDE4] border border-[#E4DFD3] px-4 py-3 flex items-center gap-3 text-xs font-semibold text-[#1E2420]"
        >
          <img
            src="/tokra-icon.png"
            alt="Tokra"
            width={26}
            height={26}
            className="w-6 h-6 object-contain shrink-0 select-none"
          />
          <AlertTriangle className="w-4 h-4 shrink-0 text-[#A63A3A]" />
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
