// v1 - Flat, modern borderless ProductCard (Blinkit / Krave Mart grocery aesthetic)
import React, { useEffect, useRef, useState } from 'react';
import { Check, Minus, Plus, Sprout } from 'lucide-react';
import type { Product } from '../types';
import { formatProductName, formatQtyLabel, formatRs } from '../utils/calculations';

interface ProductCardProps {
  product: Product;
  cartQty: number;
  onUpdateCart: (product: Product, qty: number) => void;
  staggerIndex?: number;
}

const KG_PRESETS = [
  { label: '250g', qty: 0.25 },
  { label: '500g', qty: 0.5 },
  { label: '750g', qty: 0.75 },
  { label: '1kg', qty: 1 },
];

const UNIT_PRESETS = [
  { label: '1', qty: 1 },
  { label: '2', qty: 2 },
  { label: '3', qty: 3 },
  { label: '4', qty: 4 },
];

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  cartQty,
  onUpdateCart,
  staggerIndex = 0,
}) => {
  const isKg = product.unit === 'kg';
  const defaultQty = isKg ? 0.5 : 1;
  const [selectedQty, setSelectedQty] = useState<number>(defaultQty);
  const [customOpen, setCustomOpen] = useState(false);
  const [customInput, setCustomInput] = useState('');
  const [customUnit, setCustomUnit] = useState<'g' | 'kg'>('g');
  const [customError, setCustomError] = useState('');
  const [justUpdated, setJustUpdated] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const displayName = formatProductName(product.nameEn);

  useEffect(() => {
    setImgError(false);
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setImgLoaded(true);
    } else {
      setImgLoaded(false);
    }
  }, [product.imageUrl]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  const triggerCartUpdate = (qty: number) => {
    onUpdateCart(product, qty);
    if (qty > 0) {
      setJustUpdated(true);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setJustUpdated(false), 480);
    }
  };

  const activeQty = cartQty > 0 ? cartQty : selectedQty;
  const presets = isKg ? KG_PRESETS : UNIT_PRESETS;
  const unitSuffix =
    product.unit === 'kg' ? 'kg' : product.unit === 'dozen' ? 'dozen' : 'bunch';

  const applyCustomWeight = () => {
    setCustomError('');
    const raw = Number(customInput);
    if (!Number.isFinite(raw) || raw <= 0) {
      setCustomError('Enter a valid amount.');
      return;
    }
    let qtyVal = raw;
    if (isKg) {
      if (customUnit === 'g') {
        if (raw < 50 || raw > 50000) {
          setCustomError('Enter 50g – 50,000g (or switch to kg).');
          return;
        }
        qtyVal = raw / 1000;
      } else {
        if (raw < 0.05 || raw > 50) {
          setCustomError('Enter 0.05 – 50 kg.');
          return;
        }
        qtyVal = raw;
      }
    } else if (raw < 1 || raw > 100) {
      setCustomError('Enter 1 – 100.');
      return;
    }
    const normalized = Number(qtyVal.toFixed(3));
    setSelectedQty(normalized);
    triggerCartUpdate(normalized);
    setCustomOpen(false);
    setCustomError('');
  };

  const staggerDelayMs = Math.min(Math.max(0, staggerIndex), 3) * 35;

  return (
    <article
      className="bg-white flex flex-col justify-between min-w-0 overflow-hidden group tokra-stagger-item"
      style={{ '--stagger-delay': `${staggerDelayMs}ms` } as React.CSSProperties}
      data-testid={`product-card-${product.id}`}
    >
      {/* Top: Clean borderless image & crisp typography */}
      <div className="min-w-0">
        <div className="relative aspect-[4/3] rounded-2xl bg-[#F3F4F6] overflow-hidden">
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
              className={`w-full h-full object-cover transition-[opacity,transform] duration-250 ease-out ${
                imgLoaded ? (product.inStock ? 'opacity-100' : 'opacity-50 grayscale') : 'opacity-0'
              } ${product.inStock ? 'group-hover:scale-105' : ''}`}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-[#F3F4F6] text-[#0D6E3E] p-3 text-center">
              <Sprout className="w-7 h-7 mb-1" aria-hidden="true" />
              <span className="text-xs font-semibold line-clamp-1">{displayName}</span>
            </div>
          )}

          {!product.inStock && (
            <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
              <span className="px-2.5 py-1 rounded-lg bg-black/75 text-white text-[11px] font-semibold">
                Out of Stock
              </span>
            </div>
          )}
        </div>

        <div className="pt-2.5 pb-2 px-0.5 space-y-0.5 min-w-0">
          <h3 className="text-sm sm:text-[15px] font-bold text-[#111827] leading-snug line-clamp-1">
            {displayName}
          </h3>
          <div className="pt-0.5 flex items-baseline gap-1 flex-wrap">
            <span className="text-sm sm:text-[15px] font-extrabold text-[#111827] tabular-nums">
              Rs. {Math.round(product.pricePerUnit).toLocaleString('en-PK')}
            </span>
            <span className="text-[11px] text-gray-500">/ {unitSuffix}</span>
          </div>
        </div>
      </div>

      {/* Bottom Controls: 4 weights in 1 row -> Custom button -> Full-width Add to Cart */}
      <div className="pt-1 space-y-1.5 min-w-0">
        {!product.inStock ? (
          <button
            type="button"
            disabled
            className="w-full min-h-[38px] rounded-xl bg-gray-100 text-gray-400 text-xs font-semibold cursor-not-allowed"
          >
            Out of Stock
          </button>
        ) : (
          <>
            {/* Row 1: All 4 preset weights in ONE single horizontal row with zero overflow */}
            <div className="grid grid-cols-4 gap-1 min-w-0" data-testid="weight-presets-row">
              {presets.map((preset) => {
                const isSelected = Math.abs(activeQty - preset.qty) < 0.001;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    aria-label={`${displayName} ${preset.label}`}
                    onClick={() => {
                      setSelectedQty(preset.qty);
                      setCustomOpen(false);
                      setCustomError('');
                      if (cartQty > 0) triggerCartUpdate(preset.qty);
                    }}
                    className={`min-w-0 h-7 px-0.5 rounded-lg text-[10.5px] sm:text-[11px] font-semibold transition-colors whitespace-nowrap truncate flex items-center justify-center ${
                      isSelected
                        ? 'bg-[#1B7F4B] text-white'
                        : 'bg-gray-100/90 text-gray-700 hover:bg-emerald-50 hover:text-[#1B7F4B]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {/* Row 2: Full-width Custom weight toggle button */}
            <button
              type="button"
              onClick={() => {
                setCustomOpen((v) => !v);
                setCustomError('');
              }}
              aria-expanded={customOpen}
              className={`w-full h-7 rounded-lg text-[11px] font-semibold transition-colors ${
                customOpen
                  ? 'bg-emerald-50 text-[#1B7F4B]'
                  : 'bg-gray-50 text-gray-600 hover:bg-gray-100 hover:text-[#111827]'
              }`}
            >
              Custom
            </button>

            {customOpen && (
              <div className="space-y-1">
                <div className="flex items-center gap-1 min-w-0">
                  <input
                    type="number"
                    min={isKg ? (customUnit === 'g' ? 50 : 0.05) : 1}
                    step={isKg ? (customUnit === 'g' ? 50 : 0.25) : 1}
                    placeholder={isKg ? (customUnit === 'g' ? 'e.g. 600' : 'e.g. 2.5') : 'Qty'}
                    value={customInput}
                    onChange={(e) => {
                      setCustomInput(e.target.value);
                      if (customError) setCustomError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        applyCustomWeight();
                      }
                    }}
                    className="flex-1 min-w-0 h-8 rounded-lg bg-gray-50 border border-gray-200 px-2 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1B7F4B] focus:bg-white"
                  />
                  {isKg && (
                    <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setCustomUnit('g');
                          setCustomError('');
                        }}
                        className={`px-1.5 h-7 rounded-md text-[10px] font-bold transition ${
                          customUnit === 'g' ? 'bg-[#1B7F4B] text-white' : 'text-gray-600'
                        }`}
                      >
                        g
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomUnit('kg');
                          setCustomError('');
                        }}
                        className={`px-1.5 h-7 rounded-md text-[10px] font-bold transition ${
                          customUnit === 'kg' ? 'bg-[#1B7F4B] text-white' : 'text-gray-600'
                        }`}
                      >
                        kg
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    aria-label="Apply custom weight"
                    onClick={applyCustomWeight}
                    className="w-8 h-8 rounded-lg bg-[#1B7F4B] text-white flex items-center justify-center shrink-0 hover:bg-[#15663C]"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
                {customError && <p className="text-[10px] text-red-600 font-medium">{customError}</p>}
              </div>
            )}

            {/* Row 3: Full-width Emerald Add to Cart CTA or Stepper */}
            {cartQty > 0 ? (
              <div
                className={`flex items-center justify-between gap-1 rounded-xl px-1 py-1 min-w-0 transition-colors duration-200 ${
                  justUpdated
                    ? 'bg-[#d4f0e1] ring-1 ring-[#0D6E3E]/40'
                    : 'bg-[#E8F5EE]'
                }`}
              >
                <button
                  type="button"
                  aria-label={`Decrease ${displayName}`}
                  onClick={() => {
                    const step = isKg ? 0.25 : 1;
                    const next = Number((cartQty - step).toFixed(3));
                    triggerCartUpdate(next > 0 ? next : 0);
                  }}
                  className="w-8 h-8 rounded-lg bg-white border border-[#E5E7EB] flex items-center justify-center text-[#0D6E3E] hover:bg-emerald-50 shrink-0"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>

                <div className="text-center min-w-0 px-0.5">
                  <div
                    key={cartQty}
                    className="tokra-qty-pop text-[11px] font-bold text-[#0D6E3E] tabular-nums truncate leading-tight inline-flex items-center justify-center gap-0.5"
                  >
                    {justUpdated && (
                      <Check className="w-3 h-3 shrink-0 tokra-check-pop" aria-hidden="true" />
                    )}
                    <span>{formatQtyLabel(cartQty, product.unit)}</span>
                  </div>
                  <div className="text-[10px] font-semibold text-emerald-950 tabular-nums truncate leading-tight">
                    {formatRs(Math.round(cartQty * product.pricePerUnit))}
                  </div>
                </div>

                <button
                  type="button"
                  aria-label={`Increase ${displayName}`}
                  onClick={() => {
                    const step = isKg ? 0.25 : 1;
                    triggerCartUpdate(Number((cartQty + step).toFixed(3)));
                  }}
                  className="w-8 h-8 rounded-lg bg-[#0D6E3E] flex items-center justify-center text-white hover:bg-[#0A5A32] shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => triggerCartUpdate(activeQty)}
                className="w-full min-h-[38px] rounded-xl bg-[#0D6E3E] hover:bg-[#0A5A32] text-white text-xs sm:text-[13px] font-semibold flex items-center justify-center px-2"
              >
                <span className="truncate">Add to cart</span>
              </button>
            )}
          </>
        )}
      </div>
    </article>
  );
};

export default ProductCard;
