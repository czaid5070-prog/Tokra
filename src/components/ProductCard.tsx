// v4 - Pure White Vertical ProductCard (#FFFFFF, #EAE4D8 border, 5-unit pack selector opening custom PackSizeSheet, #2E7D32 + Add -> - qty + pack stepper)
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Minus, Plus, Sprout } from 'lucide-react';
import type { Product } from '../types';
import { formatProductName, formatRs } from '../utils/calculations';
import {
  calculatePackUnitPrice,
  findPackOption,
  getDefaultPackOption,
  getUnitRateSuffix,
  normalizeProductUnit,
  type PackSizeOption,
} from '../utils/packSizes';
import { PackSizeSheet } from './PackSizeSheet';

interface ProductCardProps {
  product: Product;
  getPackCartCount: (productId: string, packMultiplier: number) => number;
  onSetPackCount: (product: Product, packMultiplier: number, packCount: number) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  getPackCartCount,
  onSetPackCount,
}) => {
  const normalizedUnit = normalizeProductUnit(product.unit);
  const defaultPack = useMemo(() => getDefaultPackOption(normalizedUnit), [normalizedUnit]);

  const [selectedMultiplier, setSelectedMultiplier] = useState<number>(defaultPack.multiplier);
  const [packPopupOpen, setPackPopupOpen] = useState(false);
  const [pricePopKey, setPricePopKey] = useState(0);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const displayName = formatProductName(product.nameEn);

  // If product unit changes dynamically (e.g. Admin updated it), snap cleanly to that unit's default pack
  useEffect(() => {
    if (!findPackOption(normalizedUnit, selectedMultiplier)) {
      setSelectedMultiplier(defaultPack.multiplier);
    }
  }, [normalizedUnit, selectedMultiplier, defaultPack.multiplier]);

  useEffect(() => {
    setImgError(false);
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setImgLoaded(true);
    } else {
      setImgLoaded(false);
    }
  }, [product.imageUrl]);

  const activePackOption: PackSizeOption =
    findPackOption(normalizedUnit, selectedMultiplier) ?? defaultPack;
  const packCartCount = getPackCartCount(product.id, activePackOption.multiplier);
  const selectedPackPrice = calculatePackUnitPrice(product.pricePerUnit, activePackOption.multiplier);
  const baseUnitPrice = Math.round(product.pricePerUnit);
  const unitSuffix = getUnitRateSuffix(normalizedUnit);

  const maxStock =
    product.stockQty != null && Number.isFinite(Number(product.stockQty))
      ? Number(product.stockQty)
      : null;
  const nextPackExceedsStock =
    maxStock !== null &&
    (packCartCount + 1) * activePackOption.multiplier > maxStock + 0.0001;

  const handleSelectPack = (option: PackSizeOption) => {
    setSelectedMultiplier(option.multiplier);
    setPricePopKey((k) => k + 1);
  };

  return (
    <>
      <article
        className="flex-1 bg-white border border-[#EAE4D8] rounded-2xl p-2.5 sm:p-3.5 flex flex-col justify-between min-w-0 transition-colors hover:border-[#D7CEBE]"
        data-testid={`product-card-${product.id}`}
      >
        {/* Top Stack: Pure White Image -> Product Name -> Pack Size Selector -> Price Row */}
        <div className="min-w-0 space-y-2.5">
          {/* 1. Pure white image container */}
          <div className="relative aspect-[4/3] w-full rounded-xl bg-white overflow-hidden">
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
              <div className="absolute inset-0 bg-white/70 flex items-center justify-center">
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

          {/* 3. Pack Size Selector Button (opens Tokra's custom single-select popup) */}
          <button
            type="button"
            data-no-press="true"
            disabled={!product.inStock}
            data-testid={`pack-selector-${product.id}`}
            aria-label={`Choose pack size for ${displayName}, currently ${activePackOption.shortLabel}`}
            aria-haspopup="dialog"
            aria-expanded={packPopupOpen}
            onClick={() => setPackPopupOpen(true)}
            className="w-full min-h-[34px] px-2.5 py-1.5 rounded-xl bg-[#F8F6F0] hover:bg-[#F1EDE4] border border-[#E4DFD3] text-[12px] sm:text-[12.5px] font-semibold text-[#1E2420] flex items-center justify-between gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32]"
          >
            <span className="truncate">{activePackOption.shortLabel}</span>
            <ChevronDown className="w-3.5 h-3.5 text-[#5B635D] shrink-0" aria-hidden="true" />
          </button>

          {/* 4. Price Row: Left bold selected pack price, Right muted base unit price */}
          <div className="flex items-baseline justify-between gap-1.5 pt-0.5 min-w-0">
            <span
              key={`price-${product.id}-${pricePopKey}`}
              data-testid={`product-price-${product.id}`}
              className={`text-[15px] sm:text-base font-extrabold text-[#1E2420] tabular-nums whitespace-nowrap ${
                pricePopKey > 0 ? 'tokra-price-pop' : ''
              }`}
            >
              {formatRs(selectedPackPrice)}
            </span>
            <span
              data-testid={`product-base-price-${product.id}`}
              className="text-[10.5px] sm:text-[11px] font-medium text-[#5B635D] tabular-nums whitespace-nowrap truncate"
            >
              {formatRs(baseUnitPrice)} / {unitSuffix}
            </span>
          </div>
        </div>

        {/* 5. Action Button: Full-width #2E7D32 "+ Add" -> clean "- {qty} +" pack stepper */}
        <div className="pt-3 min-w-0">
          {!product.inStock ? (
            <button
              type="button"
              disabled
              className="w-full min-h-[40px] rounded-xl bg-[#F9EFEF] border border-[#A63A3A]/20 text-[#A63A3A] text-xs font-semibold cursor-not-allowed"
            >
              Out of Stock
            </button>
          ) : packCartCount > 0 ? (
            <div
              data-testid={`pack-stepper-${product.id}`}
              className="w-full min-h-[40px] rounded-xl bg-[#EBF2EC] border border-[#2E7D32]/30 px-1 flex items-center justify-between gap-1"
            >
              <button
                type="button"
                data-no-press="true"
                aria-label={`Decrease ${displayName} (${activePackOption.shortLabel})`}
                onClick={() =>
                  onSetPackCount(product, activePackOption.multiplier, packCartCount - 1)
                }
                className="w-8 h-8 rounded-lg bg-white border border-[#E4DFD3] text-[#1E2420] hover:border-[#2E7D32] flex items-center justify-center shrink-0 transition-colors"
              >
                <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <span
                key={`${product.id}-${activePackOption.multiplier}-${packCartCount}`}
                data-testid={`pack-stepper-count-${product.id}`}
                className="text-sm font-bold text-[#2E7D32] tabular-nums px-1 tokra-qty-pop"
              >
                {packCartCount}
              </span>

              <button
                type="button"
                data-no-press="true"
                disabled={nextPackExceedsStock}
                aria-label={`Increase ${displayName} (${activePackOption.shortLabel})`}
                onClick={() =>
                  onSetPackCount(product, activePackOption.multiplier, packCartCount + 1)
                }
                className="w-8 h-8 rounded-lg bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] flex items-center justify-center shrink-0 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              data-no-press="true"
              disabled={nextPackExceedsStock}
              data-testid={`add-pack-button-${product.id}`}
              onClick={() => onSetPackCount(product, activePackOption.multiplier, 1)}
              className="w-full min-h-[40px] rounded-xl bg-[#2E7D32] hover:bg-[#256628] active:bg-[#1F5A22] text-[#F8F6F0] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1 px-3 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
              <span>Add</span>
            </button>
          )}
        </div>
      </article>

      <PackSizeSheet
        open={packPopupOpen}
        product={product}
        selectedMultiplier={activePackOption.multiplier}
        getPackCartCount={(mult) => getPackCartCount(product.id, mult)}
        onSelectPack={handleSelectPack}
        onClose={() => setPackPopupOpen(false)}
      />
    </>
  );
};

export default ProductCard;
