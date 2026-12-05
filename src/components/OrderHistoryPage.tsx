// v2
import React from 'react';
import { Clock, RotateCcw, ShoppingBag, Zap } from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import { useLanguage } from '../contexts/LanguageContext';
import type { Product } from '../types';
import { formatQtyLabel, formatRs } from '../utils/calculations';
import { getOrderStatusLabel } from '../utils/i18n';

interface OrderHistoryPageProps {
  products: Product[];
  onRepeatToCart: () => void;
  onTrackOrder: (orderId: string) => void;
}

export const OrderHistoryPage: React.FC<OrderHistoryPageProps> = ({
  products,
  onRepeatToCart,
  onTrackOrder,
}) => {
  const { lang, t } = useLanguage();
  const { orderHistory, loadRepeatOrder } = useCart();

  return (
    <div className="max-w-3xl mx-auto py-4 pb-24 space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-extrabold text-[#1A201C]">{t.orderHistory}</h1>
      </div>

      {orderHistory.length === 0 ? (
        <div className="bg-white rounded-3xl border border-stone-200 p-10 text-center space-y-3">
          <ShoppingBag className="w-10 h-10 text-stone-300 mx-auto" />
          <h2 className="text-base font-bold text-[#1A201C]">{t.noOrdersYet}</h2>
          <p className="text-sm text-[#5C665F]">{t.noOrdersDesc}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {orderHistory.map((ord) => {
            const methodLabel =
              ord.paymentMethod === 'jazzcash'
                ? t.jazzcashLabel
                : ord.paymentMethod === 'easypaisa'
                ? t.easypaisaLabel
                : t.codBadge;
            return (
              <div key={ord.id} className="bg-white rounded-2xl border border-stone-200 p-5 shadow-sm space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-stone-100 pb-3">
                  <div>
                    <div className="text-xs text-[#5C665F] flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{ord.dateKey}</span>
                      <span>·</span>
                      <span>{ord.colonyName}</span>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-base font-bold text-[#1A201C] font-mono">{ord.orderNumber}</span>
                      {ord.isUrgent && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-red-100 text-red-700 px-2 py-0.5 text-[10px] font-extrabold">
                          <Zap className="w-3 h-3" />
                          <span>{t.urgentBadge}</span>
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-end">
                    <div className="text-base font-extrabold text-[#15803d] tabular-nums">{formatRs(ord.total)}</div>
                    <div className="text-xs font-semibold text-[#5C665F]">
                      {getOrderStatusLabel(ord.status, lang)} · {methodLabel}
                    </div>
                  </div>
                </div>

                <div className="text-xs text-[#5C665F] space-y-1">
                  {ord.items.map((item) => (
                    <div key={item.productId} className="flex justify-between">
                      <span>
                        {lang === 'ur' ? item.nameUr : item.nameEn} ({formatQtyLabel(item.qty, item.unit, lang)})
                      </span>
                      <span className="tabular-nums">{formatRs(item.lineTotal)}</span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      loadRepeatOrder(ord, products);
                      onRepeatToCart();
                    }}
                    className="flex-1 min-h-[44px] rounded-xl bg-[#15803d] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-[#166534] transition"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{t.repeatOrder}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onTrackOrder(ord.id)}
                    className="min-h-[44px] px-4 rounded-xl border border-stone-300 bg-white text-xs sm:text-sm font-semibold text-[#1A201C] hover:bg-stone-50"
                  >
                    {t.trackOrder}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default OrderHistoryPage;
