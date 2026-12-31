// v5 - Curved-Bottom Pure White ProductCard (#FFFFFF, Silent Luxury #2E7D32) with Option A Auto-Merge Stepper & Live Price/Cart Strip
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Minus, Plus, Sprout } from 'lucide-react';
import type { Product } from '../types';
import { formatProductName, formatRs } from '../utils/calculations';
import {
  calculatePackUnitPrice,
  findPackOption,
  formatPackShortLabel,
  formatStepperQtyLabel,
  getDefaultPackOption,
  getNextSteppedQty,
  getUnitRateSuffix,
  normalizeProductUnit,
  type PackSizeOption,
} from '../utils/packSizes';
import { PackSizeSheet } from './PackSizeSheet';

interface ProductCardProps {
  product: Product;
  inCartQty: number;
  onSetQty: (product: Product, qty: number) => void;
  onStepQty: (product: Product, direction: 1 | -1) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  inCartQty,
  onSetQty,
  onStepQty,
}) => {
  const normalizedUnit = normalizeProductUnit(product.unit);
  const defaultPack = useMemo(() => getDefaultPackOption(normalizedUnit), [normalizedUnit]);

  const [selectedMultiplier, setSelectedMultiplier] = useState<number>(defaultPack.multiplier);
  const [packPopupOpen, setPackPopupOpen] = useState(false);
  const [pricePopKey, setPricePopKey] = useState(0);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const prevInCartQtyRef = useRef<number>(inCartQty);

  const displayName = formatProductName(product.nameEn);
  const isInCart = inCartQty > 0;

  // Keep local selector synced with active in-cart quantity or unit defaults
  useEffect(() => {
    if (inCartQty > 0) {
      setSelectedMultiplier(inCartQty);
    } else if (!findPackOption(normalizedUnit, selectedMultiplier)) {
      setSelectedMultiplier(defaultPack.multiplier);
    }
    if (prevInCartQtyRef.current !== inCartQty) {
      prevInCartQtyRef.current = inCartQty;
      setPricePopKey((k) => k + 1);
    }
  }, [inCartQty, normalizedUnit, selectedMultiplier, defaultPack.multiplier]);

  useEffect(() => {
    setImgError(false);
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setImgLoaded(true);
    } else {
      setImgLoaded(false);
    }
  }, [product.imageUrl]);

  const activeQty = isInCart ? inCartQty : selectedMultiplier;
  const activeSelectorLabel = formatPackShortLabel(activeQty, normalizedUnit);
  const stepperTotalLabel = formatStepperQtyLabel(inCartQty, normalizedUnit);
  const displayedPrice = calculatePackUnitPrice(product.pricePerUnit, activeQty);
  const baseUnitPrice = Math.round(product.pricePerUnit);
  const unitSuffix = getUnitRateSuffix(normalizedUnit);

  const maxStock =
    product.stockQty != null && Number.isFinite(Number(product.stockQty))
      ? Number(product.stockQty)
      : null;
  const canIncrement =
    isInCart
      ? getNextSteppedQty(normalizedUnit, inCartQty, maxStock) !== null
      : maxStock === null || selectedMultiplier <= maxStock + 0.0001;

  const handleSelectPack = (option: PackSizeOption) => {
    setSelectedMultiplier(option.multiplier);
    setPricePopKey((k) => k + 1);
    if (isInCart) {
      onSetQty(product, option.multiplier);
    }
  };

  return (
    <>
      <article
        className="flex-1 bg-[#FFFFFF] border border-[#EAE4D8] rounded-t-2xl rounded-b-[50%_18px] shadow-[0_6px_20px_rgba(30,36,32,0.06)] p-2.5 sm:p-3.5 pb-3 sm:pb-3.5 flex flex-col justify-between min-w-0 transition-colors hover:border-[#D7CEBE]"
        data-testid={`product-card-${product.id}`}
      >
        {/* Top Stack: Pure White Image -> Product Name -> Price Row -> Pack Size Selector */}
        <div className="min-w-0 space-y-2">
          {/* 1. Pure white image container */}
          <div className="relative aspect-[4/3] w-full rounded-xl bg-[#FFFFFF] overflow-hidden">
            {product.imageUrl && !imgError ? (
              <img
                ref={imgRef}
                src={product.imageUrl}
                alt={displayName}
                loading="lazy"
                decoding="async"
                width={400}
                height={300}
                referrerPolicy="no-referrer"
                onLoad={() => setImgLoaded(true)}
                onError={() => setImgError(true)}
                className={`w-full h-full object-cover transition-opacity duration-[220ms] ease-out ${
                  imgLoaded ? (product.inStock ? 'opacity-100' : 'opacity-45 grayscale') : 'opacity-0'
                }`}
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center bg-[#F8F6F0] text-[#2E7D32] p-3 text-center">
                <Sprout className="w-7 h-7 mb-1" aria-hidden="true" />
                <span className="text-xs font-semibold line-clamp-1">{displayName}</span>
              </div>
            )}

            {!product.inStock && (
              <div className="absolute inset-0 bg-white/75 flex items-center justify-center">
                <span className="px-2.5 py-1 rounded-lg bg-[#F9EFEF] border border-[#A63A3A]/20 text-[#A63A3A] text-[11px] font-semibold">
                  Out of Stock
                </span>
              </div>
            )}
          </div>

          {/* 2. Crisp 1-2 line Product Name */}
          <h3 className="text-[13.5px] sm:text-[15px] font-semibold text-[#1E2420] leading-snug line-clamp-2 min-h-[2.45em]">
            {displayName}
          </h3>

          {/* 3. Live Price Row: Left = live total price (selected size or in-cart total), Right = muted base rate */}
          <div className="flex items-baseline justify-between gap-1.5 min-w-0">
            <span
              key={`price-${product.id}-${pricePopKey}`}
              data-testid={`product-price-${product.id}`}
              className={`text-[15px] sm:text-base font-extrabold text-[#1E2420] tabular-nums whitespace-nowrap ${
                pricePopKey > 0 ? 'tokra-price-pop' : ''
              }`}
            >
              {formatRs(displayedPrice)}
            </span>
            <span
              data-testid={`product-base-price-${product.id}`}
              className="text-[10.5px] sm:text-[11px] font-medium text-[#5B635D] tabular-nums whitespace-nowrap truncate"
            >
              {formatRs(baseUnitPrice)} / {unitSuffix}
            </span>
          </div>

          {/* 4. Pack Size Selector Button (opens opaque Select Pack Size popup) */}
          <button
            type="button"
            data-no-press="true"
            disabled={!product.inStock}
            data-testid={`pack-selector-${product.id}`}
            aria-label={`Choose pack size for ${displayName}, currently ${activeSelectorLabel}`}
            aria-haspopup="dialog"
            aria-expanded={packPopupOpen}
            onClick={() => setPackPopupOpen(true)}
            className="w-full min-h-[34px] px-2.5 py-1.5 rounded-xl bg-[#F8F6F0] hover:bg-[#F1EDE4] border border-[#E4DFD3] text-[12px] sm:text-[12.5px] font-semibold text-[#1E2420] flex items-center justify-between gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32]"
          >
            <span className="truncate">{activeSelectorLabel}</span>
            <ChevronDown className="w-3.5 h-3.5 text-[#5B635D] shrink-0" aria-hidden="true" />
          </button>
        </div>

        {/* Bottom Stack: Slim 1-Line In-Cart Strip (only when >0 in cart) + Curved-Bottom #2E7D32 Action / Stepper Button */}
        <div className="pt-2.5 space-y-2 min-w-0">
          {product.inStock && isInCart && (
            <div
              data-testid={`in-cart-summary-${product.id}`}
              className="w-full bg-[#EEF6EE] text-[#1E5622] text-[11px] font-medium rounded-lg px-2 py-1 text-center truncate tabular-nums"
            >
              In cart: {stepperTotalLabel} · {formatRs(displayedPrice)}
            </div>
          )}

          {!product.inStock ? (
            <button
              type="button"
              disabled
              className="w-full min-h-[42px] rounded-t-lg rounded-b-[50%_16px] bg-[#F9EFEF] border border-[#A63A3A]/20 text-[#A63A3A] text-xs font-semibold cursor-not-allowed"
            >
              Out of Stock
            </button>
          ) : isInCart ? (
            <div
              data-testid={`pack-stepper-${product.id}`}
              className="w-full min-h-[44px] rounded-t-lg rounded-b-[50%_16px] bg-[#2E7D32] px-1.5 py-1 flex items-center justify-between gap-1"
            >
              <button
                type="button"
                data-no-press="true"
                aria-label={`Decrease ${displayName} quantity`}
                onClick={() => onStepQty(product, -1)}
                className="w-9 h-9 rounded-full border border-white/80 text-white hover:bg-white/15 active:scale-95 flex items-center justify-center shrink-0 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <Minus className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
              </button>

              <span
                key={`${product.id}-${inCartQty}`}
                data-testid={`pack-stepper-count-${product.id}`}
                className="text-[12.5px] sm:text-[13.5px] font-bold text-white tabular-nums whitespace-nowrap px-0.5 tokra-qty-pop"
              >
                {stepperTotalLabel}
              </span>

              <button
                type="button"
                data-no-press="true"
                disabled={!canIncrement}
                aria-label={`Increase ${displayName} quantity`}
                onClick={() => onStepQty(product, 1)}
                className="w-9 h-9 rounded-full border border-white/80 text-white hover:bg-white/15 active:scale-95 flex items-center justify-center shrink-0 transition-all disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              data-no-press="true"
              disabled={!canIncrement}
              data-testid={`add-pack-button-${product.id}`}
              onClick={() => onSetQty(product, selectedMultiplier)}
              className="w-full min-h-[44px] rounded-t-lg rounded-b-[50%_16px] bg-[#2E7D32] hover:bg-[#256628] active:bg-[#1F5A22] text-white text-[13px] sm:text-sm font-bold inline-flex items-center justify-center gap-1 px-3 transition-colors disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32] focus-visible:ring-offset-1"
            >
              <Plus className="w-4 h-4 stroke-[2.6]" aria-hidden="true" />
              <span>Add</span>
            </button>
          )}
        </div>
      </article>

      <PackSizeSheet
        open={packPopupOpen}
        product={product}
        selectedMultiplier={activeQty}
        inCartQty={inCartQty}
        onSelectPack={handleSelectPack}
        onClose={() => setPackPopupOpen(false)}
      />
    </>
  );
};

export default ProductCard;
