// v4 - Silent Luxury Slide-Over Cart Drawer (#F8F6F0 canvas, #E4DFD3 dividers, #1E2420 checkout CTA, #2E7D32 free delivery bar)
import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Minus, Plus, ShoppingBag, Trash2, Truck, X } from 'lucide-react';
import type { CartItem, Product } from '../types';
import {
  calculateFreeDeliveryProgress,
  formatProductName,
  formatQtyLabel,
  formatRs,
} from '../utils/calculations';
import { ModalPortal, useBodyScrollLock } from './ui/ModalPortal';

interface CartDrawerPanelProps {
  open?: boolean;
  items: CartItem[];
  subtotal: number;
  standardDeliveryFee?: number;
  freeDeliveryAbove?: number;
  minOrderAmount?: number;
  onUpdateQty: (product: Product, qty: number) => void;
  onRemoveItem: (productId: string) => void;
  onClose: () => void;
  onProceedToCheckout: () => void;
}

export const CartDrawerPanel: React.FC<CartDrawerPanelProps> = ({
  open = true,
  items,
  subtotal,
  standardDeliveryFee = 0,
  freeDeliveryAbove = 0,
  minOrderAmount = 0,
  onUpdateQty,
  onRemoveItem,
  onClose,
  onProceedToCheckout,
}) => {
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);
  const [animatedPct, setAnimatedPct] = useState(0);

  useBodyScrollLock(rendered);

  const freeProgress = calculateFreeDeliveryProgress(subtotal, standardDeliveryFee, freeDeliveryAbove);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
      return;
    }
    if (!rendered) return;
    setClosing(true);
    const t = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
      setAnimatedPct(0);
    }, 260);
    return () => window.clearTimeout(t);
  }, [open, rendered]);

  // Smoothly animate Free Delivery progress bar 0% -> target% in 600ms
  useEffect(() => {
    if (!rendered || !open || !freeProgress.showBar) {
      setAnimatedPct(0);
      return;
    }
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setAnimatedPct(freeProgress.progressPct);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [rendered, open, freeProgress.showBar, freeProgress.progressPct]);

  const requestClose = () => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(() => {
      onClose();
    }, 240);
  };

  useEffect(() => {
    if (!rendered || closing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rendered, closing]);

  if (!rendered) return null;

  const isVisible = open && !closing;
  const safeMinOrder = Math.max(0, Math.round(Number(minOrderAmount) || 0));
  const belowMinOrder = safeMinOrder > 0 && subtotal > 0 && subtotal < safeMinOrder;

  return (
    <ModalPortal>
      <div
        className={`fixed inset-0 z-[9999] bg-[#1E2420]/35 flex justify-end no-print ${
          isVisible ? 'tokra-backdrop-in' : 'tokra-backdrop-out'
        }`}
        onClick={(e) => {
          if (e.target === e.currentTarget) requestClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Shopping Cart"
          className={`relative z-[10000] w-full max-w-md h-full bg-[#F8F6F0] border-s border-[#E4DFD3] flex flex-col ${
            isVisible ? 'tokra-drawer-in-right' : 'tokra-drawer-out-right'
          }`}
        >
          <div className="px-5 py-4 border-b border-[#E4DFD3] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <ShoppingBag className="w-5 h-5 text-[#2E7D32]" />
              <h2 className="text-base sm:text-lg font-bold text-[#1E2420]">Shopping Cart</h2>
              {items.length > 0 && (
                <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-full bg-[#1E2420] text-[#F8F6F0] text-xs font-bold tabular-nums">
                  {items.length}
                </span>
              )}
            </div>
            <button
              type="button"
              aria-label="Close cart"
              onClick={requestClose}
              className="w-10 h-10 rounded-lg flex items-center justify-center text-[#5B635D] hover:bg-[#F1EDE4] hover:text-[#1E2420] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Live Free Delivery Progress Bar (600ms smooth #2E7D32 fill on #E4DFD3 track) */}
          {items.length > 0 && freeProgress.showBar && (
            <div
              data-testid="free-delivery-progress"
              className="px-5 py-3 border-b border-[#E4DFD3] bg-[#F1EDE4]/60 space-y-2 shrink-0"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                <span className="inline-flex items-center gap-1.5 text-[#2E7D32]">
                  {freeProgress.unlocked ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 tokra-check-pop" />
                  ) : (
                    <Truck className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {freeProgress.unlocked
                      ? 'You unlocked FREE Standard Delivery!'
                      : `Add ${formatRs(freeProgress.remaining)} more for FREE delivery`}
                  </span>
                </span>
                <span className="text-[11px] font-bold text-[#2E7D32] tabular-nums shrink-0">
                  {Math.round(freeProgress.progressPct)}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#E4DFD3] overflow-hidden">
                <div
                  data-testid="free-delivery-progress-fill"
                  className="h-full rounded-full bg-[#2E7D32] transition-[width] duration-[600ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{ width: `${animatedPct}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
            {items.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4 space-y-4">
                <div className="w-16 h-16 rounded-full bg-[#F1EDE4] flex items-center justify-center text-[#5B635D]">
                  <ShoppingBag className="w-8 h-8" />
                </div>
                <div className="space-y-1">
                  <p className="text-base font-bold text-[#1E2420]">Your cart is empty</p>
                  <p className="text-xs text-[#5B635D] max-w-xs">
                    Add fresh vegetables and fruits to start your order.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={requestClose}
                  className="min-h-[44px] px-6 rounded-lg bg-[#1E2420] hover:bg-[#1E2420]/90 text-[#F8F6F0] text-sm font-semibold transition-colors"
                >
                  Continue Shopping
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-[#E4DFD3]">
                {items.map((item) => {
                  const isKg = item.product.unit === 'kg';
                  const step = isKg ? 0.25 : 1;
                  const lineTotal = Math.round(item.qty * item.product.pricePerUnit);
                  const displayName = formatProductName(item.product.nameEn);
                  return (
                    <li key={item.product.id} className="py-3.5 flex items-center gap-3">
                      <div className="w-14 h-14 rounded-lg bg-[#F1EDE4] overflow-hidden shrink-0 flex items-center justify-center border border-[#E4DFD3]">
                        {item.product.imageUrl ? (
                          <img
                            src={item.product.imageUrl}
                            alt={displayName}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover mix-blend-multiply"
                          />
                        ) : (
                          <ShoppingBag className="w-5 h-5 text-[#5B635D]" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-bold text-[#1E2420] leading-snug line-clamp-1">
                            {displayName}
                          </p>
                          <button
                            type="button"
                            aria-label={`Remove ${displayName}`}
                            onClick={() => onRemoveItem(item.product.id)}
                            className="w-7 h-7 rounded-md text-[#5B635D] hover:text-[#A63A3A] hover:bg-[#F9EFEF] flex items-center justify-center shrink-0 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="inline-flex items-center rounded-md bg-[#F1EDE4] border border-[#E4DFD3]">
                            <button
                              type="button"
                              data-no-press="true"
                              aria-label={`Decrease ${displayName}`}
                              onClick={() =>
                                onUpdateQty(item.product, Number((item.qty - step).toFixed(3)))
                              }
                              className="w-8 h-8 flex items-center justify-center text-[#1E2420] hover:bg-[#E4DFD3]/60 rounded-s-md transition-colors"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span
                              key={`${item.product.id}-${item.qty}`}
                              className="px-2.5 text-xs font-bold text-[#1E2420] tabular-nums min-w-[54px] text-center tokra-qty-pop"
                            >
                              {formatQtyLabel(item.qty, item.product.unit)}
                            </span>
                            <button
                              type="button"
                              data-no-press="true"
                              aria-label={`Increase ${displayName}`}
                              onClick={() =>
                                onUpdateQty(item.product, Number((item.qty + step).toFixed(3)))
                              }
                              className="w-8 h-8 flex items-center justify-center text-[#1E2420] hover:bg-[#E4DFD3]/60 rounded-e-md transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <span className="text-sm font-extrabold text-[#1E2420] tabular-nums whitespace-nowrap">
                            {formatRs(lineTotal)}
                          </span>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {items.length > 0 && (
            <div className="border-t border-[#E4DFD3] bg-[#F8F6F0] p-5 space-y-3 shrink-0">
              <div className="flex items-center justify-between text-base">
                <span className="font-semibold text-[#5B635D]">Subtotal</span>
                <span className="text-lg font-extrabold text-[#1E2420] tabular-nums whitespace-nowrap">
                  {formatRs(subtotal)}
                </span>
              </div>

              {belowMinOrder && (
                <p
                  role="status"
                  className="text-xs font-semibold text-[#1E2420] bg-[#F1EDE4] border border-[#E4DFD3] rounded-lg px-3 py-2"
                >
                  Add {formatRs(safeMinOrder - subtotal)} more to place order (min {formatRs(safeMinOrder)})
                </p>
              )}

              <button
                type="button"
                disabled={belowMinOrder}
                onClick={onProceedToCheckout}
                className="w-full min-h-[50px] rounded-lg bg-[#1E2420] hover:bg-[#1E2420]/90 text-[#F8F6F0] text-sm sm:text-base font-bold transition-colors flex items-center justify-center gap-2 disabled:opacity-45"
              >
                <span>
                  {belowMinOrder
                    ? `Add ${formatRs(safeMinOrder - subtotal)} more to place order`
                    : 'Proceed to Checkout'}
                </span>
                {!belowMinOrder && <ArrowRight className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={requestClose}
                className="w-full py-2 text-xs font-semibold text-[#5B635D] hover:text-[#1E2420] transition-colors"
              >
                Continue Shopping
              </button>
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
};

export default CartDrawerPanel;
