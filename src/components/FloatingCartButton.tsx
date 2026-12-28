// v4 - Silent Luxury Floating Bottom-Right View Cart Bar (#2E7D32 solid, #F8F6F0/#1E2420 badge — zero orange, zero shadow)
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
      className="fixed bottom-4 right-3.5 sm:bottom-6 sm:right-6 z-40 no-print inline-flex items-center gap-2.5 min-h-[48px] sm:min-h-[52px] pl-3 pr-4 py-2 rounded-full bg-[#2E7D32] hover:bg-[#256628] border border-[#256628] text-[#F8F6F0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F8F6F0] tokra-cart-spring"
    >
      <span className="relative inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#F8F6F0]/15 shrink-0">
        <ShoppingCart className="w-4 h-4 text-[#F8F6F0]" aria-hidden="true" />
        <span
          data-testid="floating-cart-badge"
          className={`absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#F8F6F0] text-[#1E2420] text-[10px] font-bold leading-none flex items-center justify-center tabular-nums ${
            popKey > 0 ? 'tokra-cart-pop' : ''
          }`}
        >
          {itemCount}
        </span>
      </span>

      <span className="flex flex-col items-start leading-tight">
        <span className="text-[10px] font-medium text-[#F8F6F0]/85 whitespace-nowrap">
          View Cart
        </span>
        <span className="text-xs sm:text-sm font-bold text-[#F8F6F0] tabular-nums whitespace-nowrap">
          {formatRs(cartTotal)}
        </span>
      </span>
    </button>
  );
};

export default FloatingCartButton;
