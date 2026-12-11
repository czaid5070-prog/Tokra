// v1 - Tokra Floating Bottom-Right Cart Button
import React from 'react';
import { ShoppingCart } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { formatRs } from '../utils/calculations';

interface FloatingCartButtonProps {
  itemCount: number;
  cartTotal: number;
  onOpenCart: () => void;
}

export const FloatingCartButton: React.FC<FloatingCartButtonProps> = ({
  itemCount,
  cartTotal,
  onOpenCart,
}) => {
  const { t } = useLanguage();

  return (
    <button
      type="button"
      onClick={onOpenCart}
      aria-label={`${t.viewCart} (${itemCount}) ${formatRs(cartTotal)}`}
      className="fixed bottom-4 right-3.5 sm:bottom-6 sm:right-6 z-40 no-print inline-flex items-center gap-2.5 min-h-[48px] sm:min-h-[52px] pl-3 pr-3.5 sm:pl-3.5 sm:pr-4 py-2 rounded-2xl bg-[#15803d] hover:bg-[#166534] text-white shadow-xl shadow-emerald-950/25 border border-emerald-400/30 transition-transform duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d] focus-visible:ring-offset-2"
    >
      <span className="relative inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-white/15 shrink-0">
        <ShoppingCart className="w-4 h-4 sm:w-5 sm:h-5 text-white" aria-hidden="true" />
        <span className="absolute -top-1.5 -right-1.5 min-w-[19px] h-[19px] px-1 rounded-full bg-amber-400 text-[#061C2E] text-[10px] font-bold leading-none flex items-center justify-center tabular-nums shadow-sm">
          {itemCount}
        </span>
      </span>

      <span className="flex flex-col items-start leading-tight">
        <span className="text-[10px] sm:text-[11px] font-medium text-emerald-100 whitespace-nowrap">
          {t.viewCart}
        </span>
        <span className="text-xs sm:text-sm font-bold text-white tabular-nums whitespace-nowrap">
          Rs. {Math.round(cartTotal).toLocaleString('en-PK')}
        </span>
      </span>
    </button>
  );
};

export default FloatingCartButton;
