// v8 - Compact Bottom-Right Floating Cart Pill + Support-Only Circular WhatsApp Logo Button:
// Empty cart: Circular WhatsApp support button in bottom-right
// Non-empty cart: Circular WhatsApp support button stacked neatly above compact right-anchored View Cart pill
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ShoppingBag } from 'lucide-react';
import type { BusinessSettings } from '../types';
import { buildWhatsAppContactUrl, formatRs } from '../utils/calculations';
import { WhatsAppLogoIcon } from './ui/WhatsAppLogoIcon';

interface FloatingCartButtonProps {
  itemCount: number;
  cartTotal: number;
  settings: BusinessSettings;
  onOpenCart: () => void;
  showCartPill?: boolean;
  showWhatsApp?: boolean;
  elevatedForCartDrawer?: boolean;
}

export const FloatingCartButton: React.FC<FloatingCartButtonProps> = ({
  itemCount,
  cartTotal,
  settings,
  onOpenCart,
  showCartPill = true,
  showWhatsApp = true,
  elevatedForCartDrawer = false,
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

  // Strictly customer support / help chat — never dumps cart items as an order
  const whatsappHelpUrl = useMemo(
    () => buildWhatsAppContactUrl(settings.whatsappNumber),
    [settings.whatsappNumber]
  );

  const renderCartPill = showCartPill && itemCount > 0;
  const renderWhatsApp = showWhatsApp && Boolean(whatsappHelpUrl);

  if (!renderCartPill && !renderWhatsApp) {
    return null;
  }

  const cartAnimClass = animMode === 'enter' ? 'tokra-cart-enter' : 'tokra-cart-bump';
  const dockPositionClass = elevatedForCartDrawer
    ? itemCount > 0
      ? 'z-[10000] bottom-[188px] sm:bottom-[196px]'
      : 'z-[10000] bottom-[max(1rem,env(safe-area-inset-bottom))] sm:bottom-6'
    : 'z-40 bottom-[max(1rem,env(safe-area-inset-bottom))] sm:bottom-6';

  return (
    <div
      data-testid="floating-storefront-dock"
      className={`fixed right-4 sm:right-6 ${dockPositionClass} no-print pointer-events-none`}
    >
      <div className="relative flex items-end justify-end min-w-[46px] min-h-[46px]">
        {/* Circular WhatsApp Support Button (glides smoothly upward via transform when Cart pill rises in) */}
        {renderWhatsApp && whatsappHelpUrl && (
          <a
            href={whatsappHelpUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="floating-whatsapp-help-button"
            aria-label="Help on WhatsApp"
            title="Help on WhatsApp"
            className={`pointer-events-auto absolute right-0 bottom-0 w-11 h-11 sm:w-[46px] sm:h-[46px] rounded-full bg-[#F8F6F0] hover:bg-[#EBF2EC] active:scale-95 border border-[#2E7D32] text-[#2E7D32] shadow-[0_2px_10px_rgba(30,36,32,0.12)] flex items-center justify-center transition-[transform,background-color] duration-[240ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F8F6F0] ${
              renderCartPill ? '-translate-y-[58px]' : 'translate-y-0'
            }`}
          >
            <WhatsAppLogoIcon className="w-[22px] h-[22px] sm:w-[23px] sm:h-[23px]" />
          </a>
        )}

        {/* Compact Right-Anchored Cart Pill (only when cart.length > 0 and cart pill is enabled) */}
        {renderCartPill && (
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
