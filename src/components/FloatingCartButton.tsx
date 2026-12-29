// v7 - Compact Bottom-Right Floating Cart Pill + Circular WhatsApp Logo-Only Button:
// Empty cart: Circular WhatsApp logo-only button in bottom-right (bottom-left empty)
// Non-empty cart: Circular WhatsApp logo stacked neatly above compact right-anchored View Cart pill
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ShoppingBag } from 'lucide-react';
import type { BusinessSettings, CartItem, DeliverySlot } from '../types';
import {
  buildWhatsAppCartOrderUrl,
  buildWhatsAppContactUrl,
  formatRs,
} from '../utils/calculations';

interface FloatingCartButtonProps {
  itemCount: number;
  cartTotal: number;
  items: CartItem[];
  settings: BusinessSettings;
  deliverySlot?: DeliverySlot;
  onOpenCart: () => void;
}

const WhatsAppLogoIcon: React.FC<{ className?: string }> = ({ className = 'w-[22px] h-[22px]' }) => (
  <svg
    viewBox="0 0 32 32"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M16.002 3.2C8.94 3.2 3.2 8.94 3.2 16.002c0 2.258.59 4.462 1.71 6.404L3.09 29.06l6.814-1.787a12.74 12.74 0 0 0 6.098 1.552h.005c7.06 0 12.8-5.74 12.8-12.802 0-3.42-1.332-6.635-3.75-9.054A12.72 12.72 0 0 0 16.002 3.2Zm0 23.46h-.004a10.62 10.62 0 0 1-5.415-1.482l-.388-.23-4.043 1.06 1.08-3.942-.253-.403a10.61 10.61 0 0 1-1.628-5.661c0-5.87 4.777-10.646 10.652-10.646 2.844 0 5.517 1.11 7.528 3.122a10.576 10.576 0 0 1 3.118 7.528c-.002 5.872-4.78 10.654-10.647 10.654Zm5.84-7.975c-.32-.16-1.894-.934-2.187-1.04-.294-.107-.507-.16-.72.16-.214.32-.828 1.04-1.015 1.254-.187.213-.374.24-.694.08-.32-.16-1.352-.498-2.575-1.59-.952-.85-1.595-1.898-1.782-2.218-.187-.32-.02-.493.14-.652.144-.143.32-.374.48-.56.16-.187.213-.32.32-.534.107-.213.053-.4-.027-.56-.08-.16-.72-1.735-.987-2.375-.26-.624-.524-.54-.72-.55l-.614-.01c-.213 0-.56.08-.854.4-.294.32-1.12 1.095-1.12 2.67 0 1.575 1.147 3.096 1.307 3.31.16.213 2.257 3.446 5.468 4.832.764.33 1.36.527 1.825.675.767.244 1.465.21 2.017.127.615-.092 1.894-.774 2.16-1.522.268-.747.268-1.388.188-1.522-.08-.133-.294-.213-.614-.373Z" />
  </svg>
);

export const FloatingCartButton: React.FC<FloatingCartButtonProps> = ({
  itemCount,
  cartTotal,
  items,
  settings,
  deliverySlot = 'morning',
  onOpenCart,
}) => {
  const [bumpKey, setBumpKey] = useState(0);
  const [animMode, setAnimMode] = useState<'enter' | 'bump'>('enter');
  const prevRef = useRef<{ count: number; total: number }>({
    count: itemCount,
    total: cartTotal,
  });

  useEffect(() => {
    const prev = prevRef.current;
    if (prev.count === 0 && itemCount > 0) {
      setAnimMode('enter');
      setBumpKey((k) => k + 1);
    } else if (itemCount > 0 && (itemCount !== prev.count || cartTotal !== prev.total)) {
      setAnimMode('bump');
      setBumpKey((k) => k + 1);
    }
    prevRef.current = { count: itemCount, total: cartTotal };
  }, [itemCount, cartTotal]);

  const whatsappContactUrl = useMemo(
    () => buildWhatsAppContactUrl(settings.whatsappNumber),
    [settings.whatsappNumber]
  );

  const whatsappCartOrderUrl = useMemo(
    () =>
      buildWhatsAppCartOrderUrl({
        items,
        settings,
        deliverySlot,
      }),
    [items, settings, deliverySlot]
  );

  const hasItems = itemCount > 0;
  const activeWhatsappUrl = hasItems ? whatsappCartOrderUrl : whatsappContactUrl;

  if (!hasItems && !activeWhatsappUrl) {
    return null;
  }

  const cartAnimClass = animMode === 'enter' ? 'tokra-cart-enter' : 'tokra-cart-bump';

  return (
    <div
      data-testid="floating-storefront-dock"
      className="fixed right-4 sm:right-6 bottom-[max(1rem,env(safe-area-inset-bottom))] sm:bottom-6 z-40 no-print pointer-events-none"
    >
      <div className="relative flex items-end justify-end min-w-[46px] min-h-[46px]">
        {/* Circular WhatsApp Logo-Only Button (glides smoothly upward via transform when Cart pill rises in) */}
        {activeWhatsappUrl && (
          <a
            href={activeWhatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid={hasItems ? 'floating-whatsapp-order-button' : 'floating-whatsapp-chat-button'}
            aria-label={hasItems ? 'Order on WhatsApp' : 'Chat on WhatsApp'}
            title={hasItems ? 'Order on WhatsApp' : 'Chat on WhatsApp'}
            className={`pointer-events-auto absolute right-0 bottom-0 w-11 h-11 sm:w-[46px] sm:h-[46px] rounded-full bg-[#F8F6F0] hover:bg-[#EBF2EC] active:scale-95 border border-[#2E7D32] text-[#2E7D32] shadow-[0_2px_10px_rgba(30,36,32,0.12)] flex items-center justify-center transition-[transform,background-color] duration-[240ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F8F6F0] ${
              hasItems ? '-translate-y-[58px]' : 'translate-y-0'
            }`}
          >
            <WhatsAppLogoIcon className="w-[22px] h-[22px] sm:w-[23px] sm:h-[23px]" />
          </a>
        )}

        {/* Compact Right-Anchored Cart Pill (only when cart.length > 0) */}
        {hasItems && (
          <button
            key={animMode === 'enter' ? `cart-enter-${bumpKey}` : `cart-bump-${bumpKey}`}
            type="button"
            onClick={onOpenCart}
            aria-label={`View Cart (${itemCount}) ${formatRs(cartTotal)}`}
            data-testid="floating-cart-button"
            className={`pointer-events-auto w-fit h-[48px] pl-3 pr-4 rounded-full bg-[#2E7D32] hover:bg-[#256628] border border-[#256628] text-[#F8F6F0] shadow-[0_4px_14px_rgba(30,36,32,0.16)] inline-flex items-center gap-2.5 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F8F6F0] ${cartAnimClass}`}
          >
            <span className="relative inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#F8F6F0]/15 shrink-0">
              <ShoppingBag className="w-4 h-4 text-[#F8F6F0]" aria-hidden="true" />
              <span
                key={`badge-${bumpKey}`}
                data-testid="floating-cart-badge"
                className={`absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#F8F6F0] text-[#1E2420] text-[10px] font-bold leading-none flex items-center justify-center tabular-nums ${
                  bumpKey > 0 ? 'tokra-cart-pop' : ''
                }`}
              >
                {itemCount}
              </span>
            </span>

            <span className="flex flex-col items-start leading-tight text-left">
              <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#F8F6F0]/85 leading-none">
                View Cart
              </span>
              <span className="text-[13.5px] font-bold text-[#F8F6F0] tabular-nums leading-tight mt-0.5">
                {formatRs(cartTotal)}
              </span>
            </span>
          </button>
        )}
      </div>
    </div>
  );
};

export default FloatingCartButton;
