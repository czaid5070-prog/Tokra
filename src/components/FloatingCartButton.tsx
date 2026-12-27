// v3 - Flat Floating Bottom-Right Cart Button with tactile bounce/pop on count & total updates
import React, { useEffect, useRef, useState } from 'react';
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
  const [popKey, setPopKey] = useState(0);
  const prevSignatureRef = useRef<string>(`${itemCount}:${cartTotal}`);

  useEffect(() => {
    const nextSig = `${itemCount}:${cartTotal}`;
    if (prevSignatureRef.current !== nextSig && itemCount > 0) {
      setPopKey((k) => k + 1);
    }
    prevSignatureRef.current = nextSig;
  }, [itemCount, cartTotal]);

  if (itemCount <= 0) return null;

  return (
    <button
      key={popKey > 0 ? `cart-spring-${popKey}` : 'cart-init'}
      type="button"
      onClick={onOpenCart}
      aria-label={`View Cart (${itemCount}) ${formatRs(cartTotal)}`}
      data-testid="floating-cart-button"
      className={`fixed bottom-4 right-3.5 sm:bottom-6 sm:right-6 z-40 no-print inline-flex items-center gap-2.5 min-h-[48px] sm:min-h-[52px] pl-3 pr-4 py-2 rounded-full bg-[#0D6E3E] hover:bg-[#0A5A32] border border-[#0A5A32] text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6E3E] focus-visible:ring-offset-2 ${
        popKey > 0 ? 'tokra-cart-spring' : 'tokra-cart-spring'
      }`}
    >
      <span className="relative inline-flex items-center justify-center w-8 h-8 rounded-full bg-white/15 shrink-0">
        <ShoppingCart className="w-4 h-4 text-white" aria-hidden="true" />
        <span
          data-testid="floating-cart-badge"
          className={`absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#F97316] text-white text-[10px] font-bold leading-none flex items-center justify-center tabular-nums ${
            popKey > 0 ? 'tokra-cart-pop' : ''
          }`}
        >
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
