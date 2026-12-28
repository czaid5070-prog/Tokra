// v3 - Silent Luxury Flat Zero-Dabba ProductCard (#F8F6F0 canvas, 1kg default, #1E2420 Add -> #2E7D32 Added ✓, zero ghost-flash/resize)
import React, { useEffect, useRef, useState } from 'react';
import { Check, Minus, Plus, Sprout } from 'lucide-react';
import type { Product } from '../types';
import { formatProductName, formatQtyLabel, formatRs } from '../utils/calculations';

interface ProductCardProps {
  product: Product;
  cartQty: number;
  onUpdateCart: (product: Product, qty: number) => void;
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
}) => {
  const isKg = product.unit === 'kg';
  // Always default to 1kg (for kg items) or 1 unit
  const [selectedQty, setSelectedQty] = useState<number>(1);
  const [customOpen, setCustomOpen] = useState(false);
  const [customInput, setCustomInput] = useState('');
  const [customUnit, setCustomUnit] = useState<'g' | 'kg'>('g');
  const [customError, setCustomError] = useState('');
  const [justUpdated, setJustUpdated] = useState(false);
  const [addedFlash, setAddedFlash] = useState(false);
  const [pricePopKey, setPricePopKey] = useState(0);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const addedTimerRef = useRef<number | null>(null);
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
      if (addedTimerRef.current) window.clearTimeout(addedTimerRef.current);
    };
  }, []);

  const triggerCartUpdate = (qty: number, isFirstAdd = false) => {
    onUpdateCart(product, qty);
    if (qty > 0) {
      setJustUpdated(true);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setJustUpdated(false), 420);

      if (isFirstAdd) {
        setAddedFlash(true);
        if (addedTimerRef.current) window.clearTimeout(addedTimerRef.current);
        addedTimerRef.current = window.setTimeout(() => setAddedFlash(false), 260);
      }
    }
  };

  const activeQty = cartQty > 0 ? cartQty : selectedQty;
  const presets = isKg ? KG_PRESETS : UNIT_PRESETS;
  const unitSuffix =
    product.unit === 'kg' ? 'kg' : product.unit === 'dozen' ? 'dozen' : 'bunch';
  const computedPrice = Math.round(activeQty * product.pricePerUnit);
  const perUnitPrice = Math.round(product.pricePerUnit);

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
    setPricePopKey((k) => k + 1);
    triggerCartUpdate(normalized, cartQty === 0);
    setCustomOpen(false);
    setCustomError('');
  };

  return (
    <article
      className="flex-1 bg-transparent border-b border-[#E4DFD3] pb-4 flex flex-col justify-between min-w-0 group"
      data-testid={`product-card-${product.id}`}
    >
      {/* Top: Borderless studio product photo on warm subtle oat tint + crisp typography */}
      <div className="min-w-0">
        <div className="relative aspect-[4/3] rounded-xl bg-[#F1EDE4]/70 overflow-hidden">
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
              className={`w-full h-full object-cover mix-blend-multiply transition-opacity duration-[250ms] ease-out ${
                imgLoaded ? (product.inStock ? 'opacity-100' : 'opacity-45 grayscale') : 'opacity-0'
              }`}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-[#F1EDE4]/70 text-[#2E7D32] p-3 text-center">
              <Sprout className="w-7 h-7 mb-1" aria-hidden="true" />
              <span className="text-xs font-semibold line-clamp-1 capitalize">{displayName}</span>
            </div>
          )}

          {!product.inStock && (
            <div className="absolute inset-0 bg-[#F8F6F0]/65 flex items-center justify-center">
              <span className="px-2.5 py-1 rounded-lg bg-[#F9EFEF] border border-[#A63A3A]/20 text-[#A63A3A] text-[11px] font-semibold">
                Out of Stock
              </span>
            </div>
          )}
        </div>

        <div className="pt-2.5 pb-2 space-y-0.5 min-w-0">
          <h3 className="text-sm sm:text-[15px] font-bold text-[#1E2420] leading-snug line-clamp-1 capitalize">
            {displayName}
          </h3>
          <div className="pt-0.5 flex items-baseline justify-between gap-1 flex-wrap min-h-[22px]">
            <div className="flex items-baseline gap-1 min-w-0">
              <span
                key={`price-${product.id}-${pricePopKey}`}
                data-testid={`product-price-${product.id}`}
                className={`text-sm sm:text-[15px] font-extrabold text-[#1E2420] tabular-nums whitespace-nowrap ${
                  pricePopKey > 0 ? 'tokra-price-pop text-[#2E7D32]' : ''
                }`}
              >
                {formatRs(computedPrice)}
              </span>
              <span className="text-[11px] font-medium text-[#5B635D] whitespace-nowrap">
                / {formatQtyLabel(activeQty, product.unit)}
              </span>
            </div>
            {Math.abs(activeQty - 1) > 0.001 && (
              <span className="text-[10px] text-[#5B635D] tabular-nums whitespace-nowrap">
                {formatRs(perUnitPrice)}/{unitSuffix}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Controls: Equal-width 4-col weight pills -> Custom toggle -> #1E2420 Add / #2E7D32 Added ✓ / Stepper */}
      <div className="pt-1 space-y-1.5 min-w-0">
        {!product.inStock ? (
          <button
            type="button"
            disabled
            className="w-full min-h-[38px] rounded-lg bg-[#F9EFEF] border border-[#A63A3A]/20 text-[#A63A3A] text-xs font-semibold cursor-not-allowed"
          >
            Out of Stock
          </button>
        ) : (
          <>
            {/* Row 1: Equal-width 4 preset weights (data-no-press prevents any tap resize/shift) */}
            <div className="grid grid-cols-4 gap-1 min-w-0" data-testid="weight-presets-row">
              {presets.map((preset) => {
                const isSelected = Math.abs(activeQty - preset.qty) < 0.001;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    data-no-press="true"
                    aria-label={`${displayName} ${preset.label}`}
                    onClick={() => {
                      setSelectedQty(preset.qty);
                      setPricePopKey((k) => k + 1);
                      setCustomOpen(false);
                      setCustomError('');
                      if (cartQty > 0) triggerCartUpdate(preset.qty, false);
                    }}
                    className={`min-w-0 h-7 px-0.5 rounded-md text-[10.5px] sm:text-[11px] font-semibold transition-colors whitespace-nowrap truncate flex items-center justify-center border ${
                      isSelected
                        ? 'bg-[#1E2420] text-[#F8F6F0] border-[#1E2420]'
                        : 'bg-transparent text-[#5B635D] border-[#E4DFD3] hover:border-[#1E2420] hover:text-[#1E2420]'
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
              data-no-press="true"
              onClick={() => {
                setCustomOpen((v) => !v);
                setCustomError('');
              }}
              aria-expanded={customOpen}
              className={`w-full h-7 rounded-md text-[11px] font-semibold transition-colors border ${
                customOpen
                  ? 'bg-[#F1EDE4] text-[#1E2420] border-[#1E2420]'
                  : 'bg-transparent text-[#5B635D] border-[#E4DFD3] hover:bg-[#F1EDE4]/60 hover:text-[#1E2420]'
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
                    className="flex-1 min-w-0 h-8 bg-transparent border-0 border-b border-[#CFC8B8] focus:border-[#2E7D32] px-1.5 text-xs text-[#1E2420] tabular-nums focus:outline-none"
                  />
                  {isKg && (
                    <div className="inline-flex rounded-md border border-[#E4DFD3] bg-[#F1EDE4]/60 p-0.5 shrink-0">
                      <button
                        type="button"
                        data-no-press="true"
                        onClick={() => {
                          setCustomUnit('g');
                          setCustomError('');
                        }}
                        className={`px-1.5 h-6 rounded text-[10px] font-bold transition ${
                          customUnit === 'g' ? 'bg-[#1E2420] text-[#F8F6F0]' : 'text-[#5B635D]'
                        }`}
                      >
                        g
                      </button>
                      <button
                        type="button"
                        data-no-press="true"
                        onClick={() => {
                          setCustomUnit('kg');
                          setCustomError('');
                        }}
                        className={`px-1.5 h-6 rounded text-[10px] font-bold transition ${
                          customUnit === 'kg' ? 'bg-[#1E2420] text-[#F8F6F0]' : 'text-[#5B635D]'
                        }`}
                      >
                        kg
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    data-no-press="true"
                    aria-label="Apply custom weight"
                    onClick={applyCustomWeight}
                    className="w-8 h-8 rounded-md bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] flex items-center justify-center shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
                {customError && <p className="text-[10px] text-[#A63A3A] font-medium">{customError}</p>}
              </div>
            )}

            {/* Row 3: Brief #2E7D32 "Added ✓" confirmation (260ms) -> Flat Stepper OR #1E2420 Add button */}
            {addedFlash ? (
              <div
                data-testid={`added-flash-${product.id}`}
                className="w-full min-h-[38px] rounded-lg bg-[#2E7D32] text-[#F8F6F0] text-xs sm:text-[13px] font-semibold flex items-center justify-center gap-1 px-2 tokra-added-bounce"
              >
                <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                <span>Added</span>
              </div>
            ) : cartQty > 0 ? (
              <div
                className={`flex items-center justify-between gap-1 rounded-lg px-1 py-1 min-w-0 transition-colors duration-200 border ${
                  justUpdated
                    ? 'bg-[#EBF2EC] border-[#2E7D32]/35'
                    : 'bg-[#F1EDE4] border-[#E4DFD3]'
                }`}
              >
                <button
                  type="button"
                  data-no-press="true"
                  aria-label={`Decrease ${displayName}`}
                  onClick={() => {
                    const step = isKg ? 0.25 : 1;
                    const next = Number((cartQty - step).toFixed(3));
                    setPricePopKey((k) => k + 1);
                    triggerCartUpdate(next > 0 ? next : 0, false);
                  }}
                  className="w-8 h-8 rounded-md bg-[#F8F6F0] border border-[#E4DFD3] flex items-center justify-center text-[#1E2420] hover:border-[#1E2420] shrink-0"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>

                <div className="text-center min-w-0 px-0.5">
                  <div
                    key={cartQty}
                    className="tokra-qty-pop text-[11px] font-bold text-[#2E7D32] tabular-nums truncate leading-tight inline-flex items-center justify-center gap-0.5"
                  >
                    {justUpdated && (
                      <Check className="w-3 h-3 shrink-0 tokra-check-pop" aria-hidden="true" />
                    )}
                    <span>{formatQtyLabel(cartQty, product.unit)}</span>
                  </div>
                  <div className="text-[10px] font-semibold text-[#1E2420] tabular-nums whitespace-nowrap truncate leading-tight">
                    {formatRs(Math.round(cartQty * product.pricePerUnit))}
                  </div>
                </div>

                <button
                  type="button"
                  data-no-press="true"
                  aria-label={`Increase ${displayName}`}
                  onClick={() => {
                    const step = isKg ? 0.25 : 1;
                    setPricePopKey((k) => k + 1);
                    triggerCartUpdate(Number((cartQty + step).toFixed(3)), false);
                  }}
                  className="w-8 h-8 rounded-md bg-[#2E7D32] hover:bg-[#256628] flex items-center justify-center text-[#F8F6F0] shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-no-press="true"
                onClick={() => triggerCartUpdate(activeQty, true)}
                className="w-full min-h-[38px] rounded-lg bg-[#1E2420] hover:bg-[#1E2420]/90 text-[#F8F6F0] text-xs sm:text-[13px] font-semibold flex items-center justify-center px-2 transition-colors"
              >
                <span className="truncate">Add</span>
              </button>
            )}
          </>
        )}
      </div>
    </article>
  );
};

export default ProductCard;
