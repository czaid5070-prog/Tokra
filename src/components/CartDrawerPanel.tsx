// Cohesive Step 1 Cart Popup with top progress stepper, pure-white item rows, Sign-in basket card, and sticky bottom bar
import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  LogIn,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type { CartItem, Product } from '../types';
import {
  calculateFreeDeliveryProgress,
  formatProductName,
  formatRs,
} from '../utils/calculations';
import {
  calculatePackLineTotal,
  calculatePackUnitPrice,
  formatPackShortLabel,
  makeCartLineKey,
} from '../utils/packSizes';
import { CheckoutStepper } from './CheckoutStepper';
import { ModalPortal, useBodyScrollLock } from './ui/ModalPortal';

interface CartDrawerPanelProps {
  open?: boolean;
  items: CartItem[];
  subtotal: number;
  standardDeliveryFee?: number;
  freeDeliveryAbove?: number;
  minOrderAmount?: number;
  isSignedIn?: boolean;
  onOpenLogin?: () => void;
  onSetPackCount?: (product: Product, packMultiplier: number, packCount: number) => void;
  onRemoveLine?: (lineKey: string) => void;
  onUpdateQty?: (product: Product, qty: number) => void;
  onRemoveItem?: (productId: string) => void;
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
  isSignedIn = false,
  onOpenLogin,
  onSetPackCount,
  onRemoveLine,
  onUpdateQty,
  onRemoveItem,
  onClose,
  onProceedToCheckout,
}) => {
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);
  const [animatedPct, setAnimatedPct] = useState(0);

  useBodyScrollLock(rendered);

  const freeProgress = calculateFreeDeliveryProgress(
    subtotal,
    standardDeliveryFee,
    freeDeliveryAbove
  );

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
    }, 220);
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
    }, 200);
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
  const totalPackCount = items.reduce((sum, item) => sum + Math.max(1, item.packCount ?? 1), 0);

  return (
    <ModalPortal>
      <div
        className={`fixed inset-0 z-[9999] bg-[#1E2420]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4 no-print ${
          isVisible ? 'tokra-backdrop-in' : 'tokra-backdrop-out'
        }`}
        onClick={(e) => {
          if (e.target === e.currentTarget) requestClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Your Cart"
          data-testid="cart-popup-dialog"
          className={`relative z-[10000] w-full sm:max-w-[560px] max-h-[92vh] sm:max-h-[86vh] rounded-t-3xl sm:rounded-2xl bg-[#F8F6F0] border border-[#EAE4D8] shadow-[0_18px_48px_rgba(30,36,32,0.18)] flex flex-col overflow-hidden ${
            isVisible ? 'tokra-tab-panel' : 'opacity-0 transition-opacity duration-200'
          }`}
        >
          {/* Popup Header */}
          <div className="px-4 sm:px-6 h-14 bg-[#FFFFFF] border-b border-[#EAE4D8] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <ShoppingBag className="w-5 h-5 text-[#2E7D32]" aria-hidden="true" />
              <h2 className="text-base sm:text-lg font-bold text-[#1E2420]">Your Cart</h2>
              {totalPackCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#EBF2EC] text-[#2E7D32] text-xs font-bold tabular-nums">
                  {totalPackCount}
                </span>
              )}
            </div>
            <button
              type="button"
              aria-label="Close cart"
              onClick={requestClose}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[#5B635D] hover:bg-[#F3EFE6] hover:text-[#1E2420] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Shared Stepper: Step 1 Cart active */}
          <CheckoutStepper activeStep={1} />

          {/* Live Free Delivery Progress Bar */}
          {items.length > 0 && freeProgress.showBar && (
            <div
              data-testid="free-delivery-progress"
              className="px-4 sm:px-6 py-2.5 border-b border-[#EAE4D8] bg-[#F3EFE6]/70 space-y-1.5 shrink-0"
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

          {/* Scrollable Body */}
          <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-3">
            {items.length === 0 ? (
              <div className="flex flex-col items-center justify-center text-center py-10 px-4 space-y-4">
                <div className="w-16 h-16 rounded-full bg-[#FFFFFF] border border-[#EAE4D8] flex items-center justify-center text-[#5B635D]">
                  <ShoppingBag className="w-7 h-7" />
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
                  className="min-h-[44px] px-6 rounded-xl bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-sm font-bold transition-colors"
                >
                  Continue Shopping
                </button>
              </div>
            ) : (
              <>
                <ul className="space-y-2.5">
                  {items.map((item) => {
                    const packMultiplier =
                      typeof item.packMultiplier === 'number' && item.packMultiplier > 0
                        ? item.packMultiplier
                        : item.qty;
                    const packCount = Math.max(1, Math.round(item.packCount ?? 1));
                    const lineKey = item.lineKey || makeCartLineKey(item.product.id, packMultiplier);
                    const packLabel =
                      item.packLabel?.trim() || formatPackShortLabel(packMultiplier, item.product.unit);
                    const packUnitPrice = calculatePackUnitPrice(
                      item.product.pricePerUnit,
                      packMultiplier
                    );
                    const lineTotal = calculatePackLineTotal(
                      item.product.pricePerUnit,
                      packMultiplier,
                      packCount
                    );
                    const displayName = formatProductName(item.product.nameEn);
                    const totalProductQtyInCart = items.reduce(
                      (sum, entry) => (entry.product.id === item.product.id ? sum + entry.qty : sum),
                      0
                    );
                    const maxStock =
                      item.product.stockQty != null && Number.isFinite(Number(item.product.stockQty))
                        ? Number(item.product.stockQty)
                        : null;
                    const canIncrement =
                      maxStock === null ||
                      totalProductQtyInCart + packMultiplier <= maxStock + 0.0001;

                    const handleDecrement = () => {
                      if (onSetPackCount) {
                        onSetPackCount(item.product, packMultiplier, packCount - 1);
                      } else if (onUpdateQty) {
                        onUpdateQty(item.product, Number((item.qty - packMultiplier).toFixed(3)));
                      }
                    };

                    const handleIncrement = () => {
                      if (!canIncrement) return;
                      if (onSetPackCount) {
                        onSetPackCount(item.product, packMultiplier, packCount + 1);
                      } else if (onUpdateQty) {
                        onUpdateQty(item.product, Number((item.qty + packMultiplier).toFixed(3)));
                      }
                    };

                    const handleRemove = () => {
                      if (onRemoveLine) onRemoveLine(lineKey);
                      else if (onRemoveItem) onRemoveItem(lineKey);
                    };

                    return (
                      <li
                        key={lineKey}
                        className="rounded-xl bg-[#FFFFFF] border border-[#EAE4D8] p-3 flex items-center gap-3"
                      >
                        <div className="w-14 h-14 rounded-xl bg-[#F8F6F0] overflow-hidden shrink-0 flex items-center justify-center border border-[#EAE4D8]">
                          {item.product.imageUrl ? (
                            <img
                              src={item.product.imageUrl}
                              alt={displayName}
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-contain p-1"
                            />
                          ) : (
                            <ShoppingBag className="w-5 h-5 text-[#5B635D]" />
                          )}
                        </div>

                        <div className="flex-1 min-w-0 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#1E2420] leading-snug line-clamp-1">
                                {displayName}
                              </p>
                              <p className="text-[11px] font-medium text-[#5B635D] tabular-nums">
                                {packLabel} · {formatRs(packUnitPrice)}
                              </p>
                            </div>
                            <button
                              type="button"
                              aria-label={`Remove ${displayName} (${packLabel})`}
                              onClick={handleRemove}
                              className="w-7 h-7 rounded-lg text-[#5B635D] hover:text-[#A63A3A] hover:bg-[#F9EFEF] flex items-center justify-center shrink-0 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <div className="inline-flex items-center rounded-lg bg-[#F8F6F0] border border-[#E4DFD3]">
                              <button
                                type="button"
                                data-no-press="true"
                                aria-label={`Decrease ${displayName} (${packLabel})`}
                                onClick={handleDecrement}
                                className="w-8 h-8 flex items-center justify-center text-[#1E2420] hover:bg-[#E4DFD3]/60 rounded-s-lg transition-colors"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span
                                key={`${lineKey}-${packCount}`}
                                className="px-2.5 text-xs font-bold text-[#1E2420] tabular-nums min-w-[34px] text-center tokra-qty-pop"
                              >
                                {packCount}
                              </span>
                              <button
                                type="button"
                                data-no-press="true"
                                disabled={!canIncrement}
                                aria-label={`Increase ${displayName} (${packLabel})`}
                                onClick={handleIncrement}
                                className="w-8 h-8 flex items-center justify-center text-[#1E2420] hover:bg-[#E4DFD3]/60 rounded-e-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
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

                {/* Compact "Shop this basket again" card when logged out */}
                {!isSignedIn && onOpenLogin && (
                  <div
                    data-testid="cart-shop-again-card"
                    className="rounded-xl bg-[#FFFFFF] border border-[#EAE4D8] px-3.5 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#1E2420]">Shop this basket again</p>
                      <p className="text-[11px] text-[#5B635D] leading-snug mt-0.5">
                        Sign in to auto-fill your saved address &amp; reorder in one tap.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenLogin}
                      className="min-h-[36px] px-3.5 rounded-lg border border-[#2E7D32] text-[#2E7D32] hover:bg-[#EBF2EC] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors"
                    >
                      <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Sign in</span>
                    </button>
                  </div>
                )}

                {belowMinOrder && (
                  <p
                    role="status"
                    className="text-xs font-semibold text-[#1E2420] bg-[#FFFFFF] border border-[#EAE4D8] rounded-xl px-3.5 py-2.5"
                  >
                    Add {formatRs(safeMinOrder - subtotal)} more to place order (min {formatRs(safeMinOrder)})
                  </p>
                )}
              </>
            )}
          </div>

          {/* Sticky Bottom Action Bar */}
          {items.length > 0 && (
            <div className="border-t border-[#EAE4D8] bg-[#FFFFFF] px-4 sm:px-6 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:pb-3.5 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#5B635D] leading-none">Order total</p>
                <p className="text-base sm:text-lg font-extrabold text-[#1E2420] tabular-nums whitespace-nowrap mt-1 leading-none">
                  {formatRs(subtotal)}
                </p>
              </div>

              <button
                type="button"
                disabled={belowMinOrder}
                data-testid="cart-proceed-checkout"
                onClick={onProceedToCheckout}
                className="min-h-[46px] px-5 rounded-xl bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-sm font-bold transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-45 shrink-0"
              >
                <span>Proceed to checkout</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
};

export default CartDrawerPanel;
