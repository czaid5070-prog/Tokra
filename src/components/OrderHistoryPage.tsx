// v2
import React, { useEffect } from 'react';
import { Clock, RotateCcw, ShoppingBag, Sprout, Zap } from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import { useLanguage } from '../contexts/LanguageContext';
import { fetchOrderById } from '../lib/apiService';
import type { OrderStatus, Product } from '../types';
import { formatQtyLabel, formatRs, getPaymentMethodDisplayLabel } from '../utils/calculations';
import { getOrderStatusLabel } from '../utils/i18n';

interface OrderHistoryPageProps {
  products: Product[];
  onRepeatToCart: () => void;
  onTrackOrder: (orderId: string) => void;
  onBackToShop?: () => void;
}

const STATUS_BADGE_STYLES: Record<OrderStatus, string> = {
  new: 'bg-blue-50 text-blue-700 border-blue-200',
  preparing: 'bg-amber-50 text-amber-800 border-amber-200',
  out_for_delivery: 'bg-purple-50 text-purple-700 border-purple-200',
  delivered: 'bg-emerald-50 text-[#15803d] border-emerald-200',
  cancelled: 'bg-red-50 text-red-700 border-red-200',
};

export const OrderHistoryPage: React.FC<OrderHistoryPageProps> = ({
  products,
  onRepeatToCart,
  onTrackOrder,
  onBackToShop,
}) => {
  const { lang, t } = useLanguage();
  const { orderHistory, loadRepeatOrder, updateLocalOrderStatus } = useCart();

  useEffect(() => {
    const active = orderHistory.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled').slice(0, 5);
    if (active.length === 0) return;
    let cancelled = false;
    void Promise.all(
      active.map((o) =>
        fetchOrderById(o.id)
          .then((remote) => {
            if (!cancelled && remote && remote.status !== o.status) {
              updateLocalOrderStatus(o.id, remote.status);
            }
          })
          .catch(() => {})
      )
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="max-w-3xl mx-auto py-4 pb-36 md:pb-24 space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-extrabold text-[#1A201C]">{t.orderHistory}</h1>
      </div>

      {orderHistory.length === 0 ? (
        <div className="bg-white rounded-3xl border border-stone-200 p-10 text-center space-y-3">
          <ShoppingBag className="w-10 h-10 text-stone-300 mx-auto" />
          <h2 className="text-base font-bold text-[#1A201C]">{t.noOrdersYet}</h2>
          <p className="text-sm text-[#5C665F]">{t.noOrdersDesc}</p>
          {onBackToShop && (
            <button
              type="button"
              onClick={onBackToShop}
              className="mt-2 inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#15803d] text-white text-sm font-bold hover:bg-[#166534] transition"
            >
              <Sprout className="w-4 h-4" />
              <span>{lang === 'ur' ? 'تازہ سبزیاں دیکھیں' : 'Browse Fresh Sabzi'}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {orderHistory.map((ord) => {
            const methodLabel = getPaymentMethodDisplayLabel(ord.paymentMethod, lang);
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
                    <div className="mt-1 flex items-center justify-end gap-1.5 flex-wrap">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${STATUS_BADGE_STYLES[ord.status] ?? 'bg-stone-100 text-stone-700 border-stone-200'}`}>
                        {getOrderStatusLabel(ord.status, lang)}
                      </span>
                      <span className="text-[11px] font-medium text-[#5C665F]">{methodLabel}</span>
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
