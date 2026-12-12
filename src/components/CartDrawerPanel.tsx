// v1 - Unified Slide-Over Cart Drawer panel for Tokra
import React from 'react';
import { ArrowRight, Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import type { CartItem, Product } from '../types';
import { formatQtyLabel, formatRs } from '../utils/calculations';

interface CartDrawerPanelProps {
  items: CartItem[];
  subtotal: number;
  onUpdateQty: (product: Product, qty: number) => void;
  onRemoveItem: (productId: string) => void;
  onClose: () => void;
  onProceedToCheckout: () => void;
}

export const CartDrawerPanel: React.FC<CartDrawerPanelProps> = ({
  items,
  subtotal,
  onUpdateQty,
  onRemoveItem,
  onClose,
  onProceedToCheckout,
}) => {
  const { lang, t } = useLanguage();

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.shoppingCartTitle}
        className="w-full max-w-md h-full bg-white shadow-2xl flex flex-col animate-in slide-in-from-right duration-200"
      >
        {/* Top Header */}
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="w-5 h-5 text-[#15803d]" />
            <h2 className="text-base sm:text-lg font-bold text-[#1A201C]">{t.shoppingCartTitle}</h2>
            {items.length > 0 && (
              <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-full bg-emerald-50 text-[#15803d] text-xs font-bold tabular-nums">
                {items.length}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label={lang === 'ur' ? 'کارٹ بند کریں' : 'Close cart'}
            onClick={onClose}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-stone-500 hover:bg-stone-100 hover:text-[#1A201C] transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4 space-y-4">
              <div className="w-16 h-16 rounded-full bg-stone-100 flex items-center justify-center text-stone-400">
                <ShoppingBag className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <p className="text-base font-bold text-[#1A201C]">{t.noProductsInCart}</p>
                <p className="text-xs text-[#5C665F] max-w-xs">{t.emptyCartDesc}</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-6 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-sm font-semibold transition shadow-sm"
              >
                {t.continueShopping}
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-stone-100">
              {items.map((item) => {
                const isKg = item.product.unit === 'kg';
                const step = isKg ? 0.25 : 1;
                const lineTotal = Math.round(item.qty * item.product.pricePerUnit);
                return (
                  <li key={item.product.id} className="py-3.5 flex items-center gap-3">
                    <div className="w-14 h-14 rounded-xl bg-gray-50 overflow-hidden shrink-0 flex items-center justify-center">
                      {item.product.imageUrl ? (
                        <img
                          src={item.product.imageUrl}
                          alt={item.product.nameEn}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ShoppingBag className="w-5 h-5 text-stone-300" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#1A201C] leading-snug line-clamp-1">
                            {item.product.nameEn}
                          </p>
                          {item.product.nameUr && (
                            <p className="text-xs text-gray-500 font-urdu leading-relaxed truncate" dir="rtl">
                              {item.product.nameUr}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${item.product.nameEn}`}
                          onClick={() => onRemoveItem(item.product.id)}
                          className="w-7 h-7 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center shrink-0 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-center rounded-lg bg-gray-100/80">
                          <button
                            type="button"
                            aria-label={`Decrease ${item.product.nameEn}`}
                            onClick={() => onUpdateQty(item.product, Number((item.qty - step).toFixed(3)))}
                            className="w-8 h-8 flex items-center justify-center text-[#1A201C] hover:bg-gray-200/70 rounded-s-lg transition"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-2.5 text-xs font-bold text-[#1A201C] tabular-nums min-w-[54px] text-center">
                            {formatQtyLabel(item.qty, item.product.unit, 'en')}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase ${item.product.nameEn}`}
                            onClick={() => onUpdateQty(item.product, Number((item.qty + step).toFixed(3)))}
                            className="w-8 h-8 flex items-center justify-center text-[#1A201C] hover:bg-gray-200/70 rounded-e-lg transition"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <span className="text-sm font-extrabold text-[#1B7F4B] tabular-nums">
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

        {/* Sticky Footer */}
        {items.length > 0 && (
          <div className="border-t border-stone-200 bg-[#FAF9F6] p-5 space-y-3.5 shrink-0">
            <div className="flex items-center justify-between text-base">
              <span className="font-semibold text-[#5C665F]">{t.subtotal}</span>
              <span className="text-lg font-extrabold text-[#1A201C] tabular-nums">{formatRs(subtotal)}</span>
            </div>

            <button
              type="button"
              onClick={onProceedToCheckout}
              className="w-full min-h-[50px] rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-sm sm:text-base font-bold transition shadow-md flex items-center justify-center gap-2"
            >
              <span>{t.proceedToCheckout}</span>
              <ArrowRight className="w-4 h-4 rtl:rotate-180" />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-full py-2 text-xs font-semibold text-[#5C665F] hover:text-[#1A201C] transition"
            >
              {t.continueShopping}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default CartDrawerPanel;
