// v5 - Tokra Phase 4 Single Order Details View (Clean status badge only, expandable Online Payment Details, Repeat Order)
import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  CreditCard,
  MapPin,
  RefreshCw,
  RotateCcw,
  Zap,
} from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import { useLanguage } from '../contexts/LanguageContext';
import { fetchOrderById } from '../lib/apiService';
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

interface OrderStatusPageProps {
  orderId: string;
  settings: BusinessSettings;
  products: Product[];
  onRepeatToCart: () => void;
  onViewOrders: () => void;
  onBack: () => void;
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

export const OrderStatusPage: React.FC<OrderStatusPageProps> = ({
  orderId,
  settings,
  products,
  onRepeatToCart,
  onViewOrders,
  onBack,
}) => {
  const { lang, t } = useLanguage();
  const { orderHistory, loadRepeatOrder, updateLocalOrderStatus } = useCart();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paymentExpanded, setPaymentExpanded] = useState(false);

  const buildLocalFallback = (): Order | null => {
    const local = orderHistory.find((o) => o.id === orderId);
    if (!local) return null;
    return {
      ...local,
      deliveryDate: local.deliveryDate || local.dateKey,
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

  const isOnline = order ? isOnlinePaymentMethod(order.paymentMethod) : false;
  const paymentMethodLabel = order ? getPaymentMethodDisplayLabel(order.paymentMethod, lang) : '';
  const parsedAddress = order ? splitHouseAndLandmark(order.houseNo) : { houseAddress: '', landmark: '' };

  const handleRepeat = () => {
    if (!order) return;
    const record: LocalOrderRecord = {
      id: order.id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      houseNo: order.houseNo,
      deliverySlot: order.deliverySlot,
      deliveryDate: order.deliveryDate || order.dateKey,
      note: order.note,
      lat: order.lat,
      lng: order.lng,
      items: order.items,
      subtotal: order.subtotal,
      deliveryFee: order.deliveryFee,
      total: order.total,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      transactionId: order.transactionId,
      senderNumber: order.senderNumber,
      isUrgent: order.isUrgent,
      urgentFee: order.urgentFee,
      status: order.status,
      dateKey: order.dateKey,
      createdAtIso: typeof order.createdAt === 'string' ? order.createdAt : `${order.dateKey}T00:00:00.000Z`,
    };
    loadRepeatOrder(record, products);
    onRepeatToCart();
  };

  return (
    <div className="max-w-xl mx-auto py-6 px-4 pb-32 md:pb-24 space-y-4">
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
          <p className="font-bold text-[#1A201C]">{error ?? (lang === 'ur' ? 'آرڈر نہیں ملا۔' : 'Order not found.')}</p>
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-stone-200 p-5 sm:p-6 space-y-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 mb-1">
                <img
                  src="/tokra-icon.png"
                  alt={settings.businessNameEn || 'Tokra'}
                  width={40}
                  height={40}
                  className="w-10 h-10 object-contain shrink-0 select-none"
                />
                <p className="text-xs font-semibold text-[#5C665F]">
                  {settings.businessNameEn || 'Tokra'} · {t.orderStatusTitle}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-extrabold text-[#1A201C] font-mono">
                  {formatDisplayOrderNumber(order.orderNumber)}
                </h1>
                {order.isUrgent && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-red-100 text-red-700 px-2 py-0.5 text-[11px] font-extrabold">
                    <Zap className="w-3 h-3" />
                    <span>{t.urgentBadge}</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-[#5C665F] flex flex-wrap items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                <span>{order.deliveryDate || order.dateKey}</span>
                <span>·</span>
                <span>{getDeliverySlotDisplayLabel(order.deliverySlot, lang)}</span>
              </p>
              {(parsedAddress.houseAddress || (order.lat != null && order.lng != null)) && (
                <p className="text-xs text-[#5C665F] flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#15803d]" />
                  <span>
                    {parsedAddress.houseAddress || (lang === 'ur' ? 'سیٹلائٹ GPS پن' : 'Satellite GPS Pin')}
                    {parsedAddress.landmark ? ` (${parsedAddress.landmark})` : ''}
                  </span>
                </p>
              )}
            </div>

            <div className="flex flex-col items-end gap-1.5 shrink-0">
              <span
                className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${
                  STATUS_BADGE_STYLES[order.status] ?? 'bg-stone-100 text-stone-700 border-stone-200'
                }`}
              >
                {getOrderStatusLabel(order.status, lang)}
              </span>
              <span className="text-lg font-extrabold text-[#15803d] tabular-nums">
                {formatRs(order.total)}
              </span>
            </div>
          </div>

          {/* Itemized List */}
          <div className="bg-[#FAF9F6] rounded-2xl border border-stone-200 p-4 space-y-2">
            {order.items.map((item, idx) => (
              <div key={`${item.productId}-${idx}`} className="flex justify-between text-sm">
                <span>
                  {lang === 'ur' ? item.nameUr : item.nameEn} ({formatQtyLabel(item.qty, item.unit, lang)})
                </span>
                <span className="font-semibold tabular-nums">{formatRs(item.lineTotal)}</span>
              </div>
            ))}
            <div className="pt-2 border-t border-stone-200/70 flex justify-between text-xs text-[#5C665F]">
              <span>{t.subtotal}</span>
              <span className="font-medium tabular-nums">{formatRs(order.subtotal)}</span>
            </div>
            <div className="flex justify-between text-xs text-[#5C665F]">
              <span>{t.deliveryFee}</span>
              <span className="font-semibold tabular-nums">
                {order.deliveryFee === 0 ? t.free : formatRs(order.deliveryFee)}
              </span>
            </div>
            {order.isUrgent && (order.urgentFee ?? 0) > 0 && (
              <div className="flex justify-between text-xs font-semibold text-amber-700">
                <span>{t.urgentFeeLabel}</span>
                <span className="tabular-nums">+{formatRs(order.urgentFee ?? 0)}</span>
              </div>
            )}
            <div className="pt-2 border-t border-stone-200 flex justify-between text-sm font-extrabold text-[#1A201C]">
              <span>{t.total}</span>
              <span className="text-[#15803d] tabular-nums">{formatRs(order.total)}</span>
            </div>
          </div>

          {/* Interactive Payment Details */}
          {isOnline ? (
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setPaymentExpanded((prev) => !prev)}
                aria-expanded={paymentExpanded}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-50 flex items-center justify-between gap-2 transition-colors"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <CreditCard className="w-4 h-4 text-[#15803d] shrink-0" />
                  <span className="text-xs sm:text-sm font-bold text-[#14532D] truncate">
                    {paymentMethodLabel}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803d] shrink-0">
                  <span>{paymentExpanded ? t.hidePaymentDetails : t.viewPaymentDetails}</span>
                  {paymentExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </span>
              </button>

              {paymentExpanded && (
                <div className="space-y-2.5">
                  <OnlinePaymentDetailsCard settings={settings} />
                  <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 font-medium">
                    {t.onlineOnDeliveryHint}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl bg-stone-50 border border-stone-200 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#1A201C]">
              <Banknote className="w-4 h-4 text-[#15803d] shrink-0" />
              <span>{paymentMethodLabel}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={handleRepeat}
              className="flex-1 min-h-[46px] rounded-xl bg-[#15803d] text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-[#166534] transition"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{t.repeatOrder}</span>
            </button>
            <button
              type="button"
              onClick={onViewOrders}
              className="min-h-[46px] px-4 rounded-xl border border-stone-300 bg-white text-sm font-semibold text-[#1A201C] hover:bg-stone-50 flex items-center justify-center gap-2"
            >
              <ClipboardList className="w-4 h-4 text-[#15803d]" />
              <span>{t.yourOrders}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default OrderStatusPage;
