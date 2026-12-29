// v6 - Silent Luxury Floating Storefront Controls (WhatsApp Only + View Cart):
// Empty cart: Bottom-right flat WhatsApp pill (bottom-left completely empty)
// Non-empty cart: Bottom-right Order on WhatsApp pill stacked cleanly above full-width #2E7D32 View Cart bar
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, ShoppingBag } from 'lucide-react';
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

export const FloatingCartButton: React.FC<FloatingCartButtonProps> = ({
  itemCount,
  cartTotal,
  items,
  settings,
  deliverySlot = 'morning',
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

  if (!hasItems && !whatsappContactUrl) {
    return null;
  }

  return (
    <div
      data-testid="floating-storefront-dock"
      className="fixed inset-x-0 bottom-0 z-40 no-print pointer-events-none px-3 sm:px-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-5"
    >
      <div className="w-full max-w-[1160px] mx-auto flex flex-col gap-2">
        {/* Right-aligned WhatsApp pill (bottom-left stays completely empty) */}
        {(hasItems ? whatsappCartOrderUrl : whatsappContactUrl) && (
          <div className="w-full flex items-center justify-end">
            {hasItems
              ? whatsappCartOrderUrl && (
                  <a
                    href={whatsappCartOrderUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="floating-whatsapp-order-button"
                    aria-label="Order cart items on WhatsApp"
                    className="pointer-events-auto inline-flex items-center gap-1.5 min-h-[42px] px-3.5 sm:px-4 rounded-full bg-[#F8F6F0] hover:bg-[#EBF2EC] border border-[#2E7D32] text-[#2E7D32] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F8F6F0]"
                  >
                    <MessageCircle className="w-4 h-4 text-[#2E7D32] shrink-0" aria-hidden="true" />
                    <span>Order on WhatsApp</span>
                  </a>
                )
              : whatsappContactUrl && (
                  <a
                    href={whatsappContactUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="floating-whatsapp-chat-button"
                    aria-label="Chat on WhatsApp"
                    className="pointer-events-auto inline-flex items-center gap-1.5 min-h-[42px] px-3.5 sm:px-4 rounded-full bg-[#F8F6F0] hover:bg-[#EBF2EC] border border-[#2E7D32] text-[#2E7D32] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F8F6F0]"
                  >
                    <MessageCircle className="w-4 h-4 text-[#2E7D32] shrink-0" aria-hidden="true" />
                    <span>WhatsApp</span>
                  </a>
                )}
          </div>
        )}

        {/* Lower Row (Non-Empty Cart Only): Full-Width #2E7D32 View Cart Bar */}
        {hasItems && (
          <button
            key={popKey > 0 ? `cart-spring-${popKey}` : 'cart-init'}
            type="button"
            onClick={onOpenCart}
            aria-label={`View Cart (${itemCount}) ${formatRs(cartTotal)}`}
            data-testid="floating-cart-button"
            className="pointer-events-auto w-full min-h-[48px] sm:min-h-[52px] px-4 rounded-xl bg-[#2E7D32] hover:bg-[#256628] border border-[#256628] text-[#F8F6F0] flex items-center justify-between gap-3 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F8F6F0] tokra-cart-spring"
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <span className="relative inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#F8F6F0]/15 shrink-0">
                <ShoppingBag className="w-4 h-4 text-[#F8F6F0]" aria-hidden="true" />
                <span
                  data-testid="floating-cart-badge"
                  className={`absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#F8F6F0] text-[#1E2420] text-[10px] font-bold leading-none flex items-center justify-center tabular-nums ${
                    popKey > 0 ? 'tokra-cart-pop' : ''
                  }`}
                >
                  {itemCount}
                </span>
              </span>
              <span className="text-sm font-bold text-[#F8F6F0] whitespace-nowrap">
                View Cart
              </span>
            </span>

            <span className="text-sm sm:text-base font-bold text-[#F8F6F0] tabular-nums whitespace-nowrap">
              {formatRs(cartTotal)}
            </span>
          </button>
        )}
      </div>
    </div>
  );
};

export default FloatingCartButton;
