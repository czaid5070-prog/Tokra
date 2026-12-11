// v4 - Tokra Phase 4: Your Orders with clean status badges, expandable Online Payment Details, and Repeat Order
import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  MapPin,
  RotateCcw,
  ShoppingBag,
  Sprout,
  Zap,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { useLanguage } from '../contexts/LanguageContext';
import { fetchCustomerOrders, fetchOrderById } from '../lib/apiService';
import type { BusinessSettings, LocalOrderRecord, Order, OrderStatus, Product } from '../types';
import {
  formatQtyLabel,
  formatRs,
  getDeliverySlotDisplayLabel,
  getPaymentMethodDisplayLabel,
  isOnlinePaymentMethod,
  splitHouseAndLandmark,
} from '../utils/calculations';
import { getOrderStatusLabel } from '../utils/i18n';
import OnlinePaymentDetailsCard from './OnlinePaymentDetailsCard';

interface OrderHistoryPageProps {
  products: Product[];
  settings: BusinessSettings;
  onRepeatToCart: () => void;
  onBackToShop?: () => void;
}

const STATUS_BADGE_STYLES: Record<OrderStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  confirmed: 'bg-blue-50 text-blue-700 border-blue-200',
  delivered: 'bg-emerald-50 text-[#15803d] border-emerald-200',
  cancelled: 'bg-red-50 text-red-700 border-red-200',
};

function formatDisplayOrderNumber(num: string): string {
  const cleaned = String(num || '').trim();
  if (!cleaned) return '#—';
  return cleaned.startsWith('#') ? cleaned : `#${cleaned}`;
}

function orderToLocalRecord(o: Order): LocalOrderRecord {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    customerName: o.customerName,
    customerPhone: o.customerPhone,
    houseNo: o.houseNo,
    deliverySlot: o.deliverySlot,
    deliveryDate: o.deliveryDate || o.dateKey,
    note: o.note,
    lat: o.lat,
    lng: o.lng,
    items: o.items,
    subtotal: o.subtotal,
    deliveryFee: o.deliveryFee,
    total: o.total,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    transactionId: o.transactionId,
    senderNumber: o.senderNumber,
    isUrgent: o.isUrgent,
    urgentFee: o.urgentFee,
    status: o.status,
    dateKey: o.dateKey,
    createdAtIso: typeof o.createdAt === 'string' ? o.createdAt : `${o.dateKey}T00:00:00.000Z`,
  };
}

export const OrderHistoryPage: React.FC<OrderHistoryPageProps> = ({
  products,
  settings,
  onRepeatToCart,
  onBackToShop,
}) => {
  const { lang, t } = useLanguage();
  const { role } = useAuth();
  const { orderHistory, loadRepeatOrder, updateLocalOrderStatus } = useCart();
  const [serverOrders, setServerOrders] = useState<LocalOrderRecord[]>([]);
  const [expandedPaymentIds, setExpandedPaymentIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (role !== 'customer') {
      setServerOrders([]);
      return;
    }
    let cancelled = false;
    fetchCustomerOrders()
      .then((list) => {
        if (!cancelled) setServerOrders(list.map(orderToLocalRecord));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [role]);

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

  const combinedOrders = useMemo(() => {
    const map = new Map<string, LocalOrderRecord>();
    for (const o of orderHistory) map.set(o.id, o);
    for (const o of serverOrders) map.set(o.id, o);
    return Array.from(map.values()).sort((a, b) =>
      String(b.createdAtIso || b.dateKey).localeCompare(String(a.createdAtIso || a.dateKey))
    );
  }, [orderHistory, serverOrders]);

  const togglePaymentDetails = (orderId: string) => {
    setExpandedPaymentIds((prev) => ({
      ...prev,
      [orderId]: !prev[orderId],
    }));
  };

  return (
    <div className="max-w-3xl mx-auto py-4 pb-32 md:pb-24 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          {onBackToShop && (
            <button
              type="button"
              onClick={onBackToShop}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#15803d] hover:text-[#166534]"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t.backToShop}</span>
            </button>
          )}
          <h1 className="text-2xl font-extrabold text-[#1A201C]">{t.yourOrders}</h1>
        </div>
      </div>

      {combinedOrders.length === 0 ? (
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
              <span>{lang === 'ur' ? 'تازہ سبزیاں اور پھل دیکھیں' : 'Browse Fresh Produce'}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {combinedOrders.map((ord) => {
            const isOnline = isOnlinePaymentMethod(ord.paymentMethod);
            const isPaymentExpanded = Boolean(expandedPaymentIds[ord.id]);
            const methodLabel = getPaymentMethodDisplayLabel(ord.paymentMethod, lang);
            const { houseAddress, landmark } = splitHouseAndLandmark(ord.houseNo);

            return (
              <article
                key={ord.id}
                className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 shadow-sm space-y-4"
              >
                {/* Header: Order Number, Date/Time Slot, Status Badge */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 pb-3.5">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base sm:text-lg font-extrabold text-[#1A201C] font-mono">
                        {formatDisplayOrderNumber(ord.orderNumber)}
                      </span>
                      {ord.isUrgent && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-red-100 text-red-700 px-2 py-0.5 text-[10px] font-extrabold">
                          <Zap className="w-3 h-3" />
                          <span>{t.urgentBadge}</span>
                        </span>
                      )}
                    </div>

                    <div className="text-xs text-[#5C665F] flex flex-wrap items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>{ord.deliveryDate || ord.dateKey}</span>
                      <span>·</span>
                      <span>{getDeliverySlotDisplayLabel(ord.deliverySlot, lang)}</span>
                    </div>

                    {(houseAddress || (ord.lat != null && ord.lng != null)) && (
                      <div className="text-xs text-[#5C665F] flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 shrink-0 text-[#15803d]" />
                        <span className="truncate max-w-[280px] sm:max-w-[380px]">
                          {houseAddress || (lang === 'ur' ? 'سیٹلائٹ GPS پن' : 'Satellite GPS Pin')}
                          {landmark ? ` (${landmark})` : ''}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <span
                      className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${
                        STATUS_BADGE_STYLES[ord.status] ?? 'bg-stone-100 text-stone-700 border-stone-200'
                      }`}
                    >
                      {getOrderStatusLabel(ord.status, lang)}
                    </span>
                    <span className="text-base sm:text-lg font-extrabold text-[#15803d] tabular-nums">
                      {formatRs(ord.total)}
                    </span>
                  </div>
                </div>

                {/* Itemized List with Weights + Fees + Total */}
                <div className="rounded-xl bg-[#FAF9F6] border border-stone-200/80 p-3.5 space-y-2">
                  <div className="divide-y divide-stone-200/60">
                    {ord.items.map((item, idx) => (
                      <div
                        key={`${item.productId}-${idx}`}
                        className="py-1.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs sm:text-sm"
                      >
                        <span className="text-[#1A201C] font-medium">
                          {lang === 'ur' ? item.nameUr : item.nameEn}{' '}
                          <span className="text-[#5C665F] font-normal">
                            ({formatQtyLabel(item.qty, item.unit, lang)})
                          </span>
                        </span>
                        <span className="font-semibold text-[#1A201C] tabular-nums shrink-0">
                          {formatRs(item.lineTotal)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 border-t border-stone-200/80 space-y-1 text-xs">
                    <div className="flex justify-between text-[#5C665F]">
                      <span>{t.subtotal}</span>
                      <span className="tabular-nums font-medium">{formatRs(ord.subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-[#5C665F]">
                      <span>{t.deliveryFee}</span>
                      <span className="tabular-nums font-semibold">
                        {ord.deliveryFee === 0 ? t.free : formatRs(ord.deliveryFee)}
                      </span>
                    </div>
                    {ord.isUrgent && (ord.urgentFee ?? 0) > 0 && (
                      <div className="flex justify-between text-amber-700 font-semibold">
                        <span>{t.urgentFeeLabel}</span>
                        <span className="tabular-nums">+{formatRs(ord.urgentFee ?? 0)}</span>
                      </div>
                    )}
                    <div className="pt-1.5 border-t border-stone-200 flex justify-between text-sm font-extrabold text-[#1A201C]">
                      <span>{t.total}</span>
                      <span className="text-[#15803d] tabular-nums">{formatRs(ord.total)}</span>
                    </div>
                  </div>
                </div>

                {/* Payment Method: Cash on Delivery OR Clickable Expandable Online Payment Details */}
                {isOnline ? (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => togglePaymentDetails(ord.id)}
                      aria-expanded={isPaymentExpanded}
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-50 text-start flex items-center justify-between gap-2 transition-colors"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <CreditCard className="w-4 h-4 text-[#15803d] shrink-0" />
                        <span className="text-xs sm:text-sm font-bold text-[#14532D] truncate">
                          {methodLabel}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803d] shrink-0">
                        <span>
                          {isPaymentExpanded ? t.hidePaymentDetails : t.viewPaymentDetails}
                        </span>
                        {isPaymentExpanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </span>
                    </button>

                    {isPaymentExpanded && (
                      <div className="space-y-2.5 pt-1">
                        <OnlinePaymentDetailsCard settings={settings} />
                        <p className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 font-medium">
                          {t.onlineOnDeliveryHint}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-2 rounded-xl bg-stone-50 border border-stone-200/80 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#1A201C]">
                    <Banknote className="w-4 h-4 text-[#15803d] shrink-0" />
                    <span>{methodLabel}</span>
                  </div>
                )}

                {/* Repeat Order CTA */}
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      loadRepeatOrder(ord, products);
                      onRepeatToCart();
                    }}
                    className="w-full min-h-[46px] rounded-xl bg-[#15803d] text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-[#166534] transition shadow-xs"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{t.repeatOrder}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default OrderHistoryPage;
