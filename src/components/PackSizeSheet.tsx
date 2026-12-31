// Custom Tokra Single-Select Pack Size Popup / Bottom-Sheet (no native OS dropdown)
import React, { useEffect } from 'react';
import { Check, X } from 'lucide-react';
import type { Product } from '../types';
import { formatProductName, formatRs } from '../utils/calculations';
import {
  calculatePackUnitPrice,
  getPackOptionsForUnit,
  getUnitRateSuffix,
  type PackSizeOption,
} from '../utils/packSizes';
import { ModalPortal, useBodyScrollLock } from './ui/ModalPortal';

interface PackSizeSheetProps {
  open: boolean;
  product: Product;
  selectedMultiplier: number;
  inCartQty: number;
  onSelectPack: (option: PackSizeOption) => void;
  onClose: () => void;
}

export const PackSizeSheet: React.FC<PackSizeSheetProps> = ({
  open,
  product,
  selectedMultiplier,
  inCartQty,
  onSelectPack,
  onClose,
}) => {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const displayName = formatProductName(product.nameEn);
  const options = getPackOptionsForUnit(product.unit);
  const rateSuffix = getUnitRateSuffix(product.unit);
  const baseUnitPrice = Math.round(product.pricePerUnit);

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[10050] bg-black/45 touch-none flex items-end sm:items-center justify-center sm:p-4 no-print tokra-backdrop-in"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Select pack size for ${displayName}`}
          data-testid={`pack-size-popup-${product.id}`}
          className="relative z-[10051] w-full sm:max-w-sm bg-[#FFFFFF] border border-[#EAE4D8] rounded-t-3xl sm:rounded-2xl max-h-[82vh] flex flex-col overflow-hidden shadow-[0_18px_48px_rgba(30,36,32,0.22)]"
        >
          {/* Solid opaque white header */}
          <div className="px-4 sm:px-5 py-3.5 bg-[#FFFFFF] border-b border-[#EAE4D8] flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#2E7D32] leading-none">
                Select Pack Size
              </p>
              <h3 className="mt-1 text-sm sm:text-base font-bold text-[#1E2420] truncate">
                {displayName}
              </h3>
              <p className="text-xs text-[#5B635D] tabular-nums">
                {formatRs(baseUnitPrice)} / {rateSuffix}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close pack selector"
              className="w-9 h-9 rounded-xl bg-[#F8F6F0] border border-[#E4DFD3] text-[#5B635D] hover:text-[#1E2420] hover:border-[#CFC8B8] flex items-center justify-center shrink-0 transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Solid opaque white single-select option list */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch] bg-[#FFFFFF] px-3 sm:px-4 py-2.5 divide-y divide-[#F1EDE4]">
            {options.map((opt) => {
              const isSelected = Math.abs(selectedMultiplier - opt.multiplier) < 0.0005;
              const isInCartMatch =
                inCartQty > 0 && Math.abs(inCartQty - opt.multiplier) < 0.0005;
              const packPrice = calculatePackUnitPrice(product.pricePerUnit, opt.multiplier);

              return (
                <button
                  key={`${product.id}-pack-${opt.multiplier}`}
                  type="button"
                  data-no-press="true"
                  data-testid={`pack-option-${opt.multiplier}`}
                  aria-pressed={isSelected}
                  onClick={() => {
                    onSelectPack(opt);
                    onClose();
                  }}
                  className={`w-full min-h-[48px] px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-start transition-colors ${
                    isSelected
                      ? 'bg-[#EBF2EC] text-[#1E2420]'
                      : 'bg-[#FFFFFF] hover:bg-[#F8F6F0] text-[#1E2420]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-[#2E7D32] border-[#2E7D32] text-white'
                          : 'border-[#CFC8B8] bg-[#FFFFFF]'
                      }`}
                      aria-hidden="true"
                    >
                      {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                    <span className={`text-sm truncate ${isSelected ? 'font-bold' : 'font-medium'}`}>
                      {opt.popupLabel}
                    </span>
                    {isInCartMatch && (
                      <span className="text-[11px] font-semibold text-[#2E7D32] whitespace-nowrap">
                        · In cart
                      </span>
                    )}
                  </div>

                  <span
                    className={`text-sm font-bold tabular-nums whitespace-nowrap shrink-0 ${
                      isSelected ? 'text-[#2E7D32]' : 'text-[#1E2420]'
                    }`}
                  >
                    {formatRs(packPrice)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};

export default PackSizeSheet;
