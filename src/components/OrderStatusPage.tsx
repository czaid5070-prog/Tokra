// v2
import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Clock, PackageCheck, RefreshCw, Truck, XCircle, Zap } from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import { useLanguage } from '../contexts/LanguageContext';
import { fetchOrderById } from '../lib/apiService';
import type { Order, OrderStatus } from '../types';
import { formatQtyLabel, formatRs } from '../utils/calculations';
import { getOrderStatusLabel } from '../utils/i18n';

interface OrderStatusPageProps {
  orderId: string;
  onBack: () => void;
}

const STEPS: { key: OrderStatus; icon: React.FC<{ className?: string }> }[] = [
  { key: 'new', icon: Clock },
  { key: 'preparing', icon: PackageCheck },
  { key: 'out_for_delivery', icon: Truck },
  { key: 'delivered', icon: CheckCircle2 },
];

export const OrderStatusPage: React.FC<OrderStatusPageProps> = ({ orderId, onBack }) => {
  const { lang, t } = useLanguage();
  const { orderHistory, updateLocalOrderStatus } = useCart();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const buildLocalFallback = (): Order | null => {
    const local = orderHistory.find((o) => o.id === orderId);
    if (!local) return null;
    return {
      ...local,
      colonyId: local.colonySlug,
      paymentMethod: local.paymentMethod ?? 'cod',
      paymentStatus: local.paymentStatus ?? 'pending',
      transactionId: local.transactionId ?? '',
      senderNumber: local.senderNumber ?? '',
      isUrgent: Boolean(local.isUrgent),
      urgentFee: Number(local.urgentFee ?? 0),
      riderId: '',
      riderName: '',
    };
  };

  const loadOrder = async () => {
    setLoading(true);
    setError(null);
    try {
      const remote = await fetchOrderById(orderId);
      if (remote) {
        setOrder(remote);
        updateLocalOrderStatus(orderId, remote.status);
      } else {
        const fallback = buildLocalFallback();
        if (fallback) setOrder(fallback);
        else setError(lang === 'ur' ? 'آرڈر نہیں ملا۔' : 'Order not found.');
      }
    } catch {
      const fallback = buildLocalFallback();
      if (fallback) setOrder(fallback);
      else setError(lang === 'ur' ? 'آرڈر لوڈ نہیں ہو سکا۔' : 'Unable to load order details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOrder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  const currentIndex = order ? STEPS.findIndex((s) => s.key === order.status) : 0;

  const paymentStatusLabel = order
    ? order.paymentMethod === 'cod'
      ? order.paymentStatus === 'paid'
        ? `${t.codBadge} · ${t.paymentReceivedBadge}`
        : t.codBadge
      : `${order.paymentMethod === 'jazzcash' ? t.jazzcashLabel : t.easypaisaLabel} · ${
          order.paymentStatus === 'paid' ? t.paymentReceivedBadge : t.pendingVerificationBadge
        }`
    : '';

  return (
    <div className="max-w-xl mx-auto py-6 px-4 pb-24 space-y-4">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#5C665F] hover:text-[#1A201C] min-h-[44px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t.backToShop}</span>
        </button>

        <button
          type="button"
          onClick={loadOrder}
          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-[#1A201C] hover:bg-stone-50 min-h-[40px]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{lang === 'ur' ? 'تازہ کریں' : 'Refresh'}</span>
        </button>
      </div>

      {loading ? (
        <div className="bg-white rounded-3xl border border-stone-200 p-8 animate-pulse space-y-4">
          <div className="h-6 bg-stone-200 rounded w-1/2" />
          <div className="h-24 bg-stone-200 rounded-2xl" />
        </div>
      ) : error || !order ? (
        <div className="bg-white rounded-3xl border border-stone-200 p-8 text-center space-y-2">
          <p className="font-bold text-[#1A201C]">{error ?? 'Order not found'}</p>
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-stone-200 p-6 space-y-6 shadow-sm">
          <div className="flex items-start justify-between gap-4 border-b border-stone-100 pb-4">
            <div>
              <p className="text-xs text-[#5C665F]">{t.orderStatusTitle}</p>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-extrabold text-[#1A201C] font-mono">{order.orderNumber}</h1>
                {order.isUrgent && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-red-100 text-red-700 px-2 py-0.5 text-[11px] font-extrabold">
                    <Zap className="w-3 h-3" />
                    <span>{t.urgentBadge}</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-[#5C665F] mt-1">
                {order.colonyName} · {order.houseNo}
              </p>
            </div>
            <div className="text-end">
              <div className="text-base font-extrabold text-[#15803d] tabular-nums">
                {formatRs(order.total)}
              </div>
              <div className="text-xs text-[#5C665F]">{paymentStatusLabel}</div>
              {order.transactionId && (
                <div className="text-[11px] font-mono text-[#5C665F]">TID: {order.transactionId}</div>
              )}
            </div>
          </div>

          {/* Cancelled Banner or 4-Step Progress Timeline */}
          {order.status === 'cancelled' ? (
            <div className="rounded-2xl bg-red-50 border border-red-200 p-5 flex items-center gap-3.5 text-red-900">
              <div className="w-11 h-11 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0">
                <XCircle className="w-6 h-6" />
              </div>
              <div>
                <p className="text-base font-extrabold">{getOrderStatusLabel('cancelled', lang)}</p>
                <p className="text-xs text-red-700 mt-0.5">
                  {lang === 'ur'
                    ? 'یہ آرڈر منسوخ کر دیا گیا ہے۔ مزید معلومات کے لیے واٹس ایپ پر رابطہ کریں۔'
                    : 'This order has been cancelled. Please contact us on WhatsApp if you have any questions.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {STEPS.map((step, idx) => {
                const Icon = step.icon;
                const done = idx <= currentIndex;
                const isCurrent = idx === currentIndex;
                return (
                  <div
                    key={step.key}
                    className={`flex items-center gap-3.5 p-3 rounded-2xl border ${
                      isCurrent
                        ? 'bg-emerald-50 border-emerald-300 text-[#15803d]'
                        : done
                        ? 'bg-[#FAF9F6] border-stone-200 text-[#1A201C]'
                        : 'bg-white border-stone-100 text-stone-400'
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        done ? 'bg-[#15803d] text-white' : 'bg-stone-100 text-stone-400'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-bold">{getOrderStatusLabel(step.key, lang)}</p>
                    </div>
                    {isCurrent && (
                      <span className="text-xs font-semibold text-[#15803d]">
                        {lang === 'ur' ? 'موجودہ مرحلہ' : 'Current'}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Items */}
          <div className="bg-[#FAF9F6] rounded-2xl border border-stone-200 p-4 space-y-2">
            {order.items.map((item) => (
              <div key={item.productId} className="flex justify-between text-sm">
                <span>
                  {lang === 'ur' ? item.nameUr : item.nameEn} ({formatQtyLabel(item.qty, item.unit, lang)})
                </span>
                <span className="font-semibold tabular-nums">{formatRs(item.lineTotal)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default OrderStatusPage;
