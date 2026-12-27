// v3 - Portal-rendered Slide-Over Cart Drawer with smooth open/close transition, live Free Delivery progress bar, and title-cased items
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
    }, 290);
    return () => window.clearTimeout(t);
  }, [open, rendered]);

  // Smoothly animate Free Delivery progress bar from 0% -> target% on open & subtotal changes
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
    }, 260);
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
        className={`fixed inset-0 z-[9999] bg-black/45 flex justify-end no-print ${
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
          className={`relative z-[10000] w-full max-w-md h-full bg-white border-s border-[#E5E7EB] flex flex-col ${
            isVisible ? 'tokra-drawer-in-right' : 'tokra-drawer-out-right'
          }`}
        >
          <div className="px-5 py-4 border-b border-[#E5E7EB] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <ShoppingBag className="w-5 h-5 text-[#0D6E3E]" />
              <h2 className="text-base sm:text-lg font-bold text-[#111827]">Shopping Cart</h2>
              {items.length > 0 && (
                <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-full bg-[#F97316] text-white text-xs font-bold tabular-nums">
                  {items.length}
                </span>
              )}
            </div>
            <button
              type="button"
              aria-label="Close cart"
              onClick={requestClose}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-gray-500 hover:bg-gray-100 hover:text-[#111827] transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Live Free Delivery Progress Bar (animates smoothly 0% -> target% in 700ms + sparkle at 100%) */}
          {items.length > 0 && freeProgress.showBar && (
            <div
              data-testid="free-delivery-progress"
              className="px-5 py-3 border-b border-[#E5E7EB] bg-[#F0FDF4] space-y-2 shrink-0"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                <span className="inline-flex items-center gap-1.5 text-[#0D6E3E]">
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
                <span className="text-[11px] font-bold text-[#0D6E3E] tabular-nums shrink-0">
                  {Math.round(freeProgress.progressPct)}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#DCEEE4] overflow-hidden">
                <div
                  data-testid="free-delivery-progress-fill"
                  className={`h-full rounded-full bg-[#0D6E3E] transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    freeProgress.unlocked && animatedPct >= 100 ? 'tokra-progress-sparkle' : ''
                  }`}
                  style={{ width: `${animatedPct}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
            {items.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4 space-y-4">
                <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center text-gray-400">
                  <ShoppingBag className="w-8 h-8" />
                </div>
                <div className="space-y-1">
                  <p className="text-base font-bold text-[#111827]">Your cart is empty</p>
                  <p className="text-xs text-gray-500 max-w-xs">
                    Add fresh vegetables and fruits to start your order.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={requestClose}
                  className="min-h-[44px] px-6 rounded-xl bg-[#0D6E3E] hover:bg-[#0A5A32] text-white text-sm font-semibold transition"
                >
                  Continue Shopping
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-[#E5E7EB]">
                {items.map((item) => {
                  const isKg = item.product.unit === 'kg';
                  const step = isKg ? 0.25 : 1;
                  const lineTotal = Math.round(item.qty * item.product.pricePerUnit);
                  const displayName = formatProductName(item.product.nameEn);
                  return (
                    <li key={item.product.id} className="py-3.5 flex items-center gap-3">
                      <div className="w-14 h-14 rounded-xl bg-gray-50 overflow-hidden shrink-0 flex items-center justify-center border border-[#E5E7EB]">
                        {item.product.imageUrl ? (
                          <img
                            src={item.product.imageUrl}
                            alt={displayName}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <ShoppingBag className="w-5 h-5 text-gray-300" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-bold text-[#111827] leading-snug line-clamp-1">
                            {displayName}
                          </p>
                          <button
                            type="button"
                            aria-label={`Remove ${displayName}`}
                            onClick={() => onRemoveItem(item.product.id)}
                            className="w-7 h-7 rounded-lg text-gray-400 hover:text-[#C62828] hover:bg-red-50 flex items-center justify-center shrink-0 transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="inline-flex items-center rounded-lg bg-gray-100/80">
                            <button
                              type="button"
                              aria-label={`Decrease ${displayName}`}
                              onClick={() =>
                                onUpdateQty(item.product, Number((item.qty - step).toFixed(3)))
                              }
                              className="w-8 h-8 flex items-center justify-center text-[#111827] hover:bg-gray-200/70 rounded-s-lg transition"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span
                              key={`${item.product.id}-${item.qty}`}
                              className="px-2.5 text-xs font-bold text-[#111827] tabular-nums min-w-[54px] text-center tokra-qty-pop"
                            >
                              {formatQtyLabel(item.qty, item.product.unit)}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase ${displayName}`}
                              onClick={() =>
                                onUpdateQty(item.product, Number((item.qty + step).toFixed(3)))
                              }
                              className="w-8 h-8 flex items-center justify-center text-[#111827] hover:bg-gray-200/70 rounded-e-lg transition"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <span className="text-sm font-extrabold text-[#0D6E3E] tabular-nums">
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
            <div className="border-t border-[#E5E7EB] bg-white p-5 space-y-3 shrink-0">
              <div className="flex items-center justify-between text-base">
                <span className="font-semibold text-gray-600">Subtotal</span>
                <span className="text-lg font-extrabold text-[#111827] tabular-nums">
                  {formatRs(subtotal)}
                </span>
              </div>

              {belowMinOrder && (
                <p
                  role="status"
                  className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2"
                >
                  Add {formatRs(safeMinOrder - subtotal)} more to place order (min {formatRs(safeMinOrder)})
                </p>
              )}

              <button
                type="button"
                disabled={belowMinOrder}
                onClick={onProceedToCheckout}
                className="w-full min-h-[50px] rounded-xl bg-[#0D6E3E] hover:bg-[#0A5A32] text-white text-sm sm:text-base font-bold transition flex items-center justify-center gap-2 disabled:opacity-50"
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
                className="w-full py-2 text-xs font-semibold text-gray-500 hover:text-[#111827] transition"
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
