// v2 - Tokra Floating Bottom-Right Cart Button (hidden when cart is empty)
import React from 'react';
import { ShoppingCart } from 'lucide-react';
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
  if (itemCount <= 0) return null;

  return (
    <button
      type="button"
      onClick={onOpenCart}
      aria-label={`View Cart (${itemCount}) ${formatRs(cartTotal)}`}
      data-testid="floating-cart-button"
      className="fixed bottom-4 right-3.5 sm:bottom-6 sm:right-6 z-40 no-print inline-flex items-center gap-2.5 min-h-[48px] sm:min-h-[52px] pl-3 pr-4 py-2 rounded-full bg-[#1B7F4B] hover:bg-[#15663C] text-white shadow-lg shadow-emerald-950/20 transition-transform duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B7F4B] focus-visible:ring-offset-2"
    >
      <span className="relative inline-flex items-center justify-center w-8 h-8 rounded-full bg-white/15 shrink-0">
        <ShoppingCart className="w-4 h-4 text-white" aria-hidden="true" />
        <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-400 text-[#061C2E] text-[10px] font-bold leading-none flex items-center justify-center tabular-nums">
          {itemCount}
        </span>
      </span>

      <span className="flex flex-col items-start leading-tight">
        <span className="text-[10px] font-medium text-emerald-100 whitespace-nowrap">
          View Cart
        </span>
        <span className="text-xs sm:text-sm font-bold text-white tabular-nums whitespace-nowrap">
          Rs. {Math.round(cartTotal).toLocaleString('en-PK')}
        </span>
      </span>
    </button>
  );
};

export default FloatingCartButton;
