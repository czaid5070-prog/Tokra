// v3 - Admin Orders with Pending -> Confirm / Preparing, Cancel Order, and Online/Cash Payment Verification
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Info,
  MapPin,
  PackageCheck,
  Phone,
  ShieldCheck,
  XCircle,
  Zap,
} from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { adminUpdateOrder, fetchOrdersPage } from '../../lib/apiService';
import type { Colony, Language, Order, OrderStatus, Rider } from '../../types';
import {
  buildGoogleMapsUrl,
  downloadCsv,
  formatQtyLabel,
  formatRs,
  getPaymentMethodDisplayLabel,
  getTodayDateKey,
  isOnlinePaymentMethod,
  splitHouseAndLandmark,
} from '../../utils/calculations';
import { getOrderStatusLabel } from '../../utils/i18n';

interface AdminOrdersProps {
  colonies: Colony[];
  riders: Rider[];
  todayKey?: string;
  todayOrders?: Order[];
  todayOverflowed?: boolean;
  latestOrders?: Order[];
  latestHasMore?: boolean;
  syncVersion?: number;
  isSubAdmin?: boolean;
  onOrderUpdated: () => Promise<void>;
  onOrderMutated?: (
    orderId: string,
    patch: Partial<Pick<Order, 'status' | 'riderId' | 'riderName' | 'paymentStatus'>>
  ) => Promise<void>;
}

const STATUS_OPTIONS: OrderStatus[] = ['new', 'preparing', 'out_for_delivery', 'delivered', 'cancelled'];

function getStatusBadge(status: OrderStatus, lang: Language = 'en'): { label: string; className: string } {
  const label = getOrderStatusLabel(status, lang);
  switch (status) {
    case 'new':
      return { label, className: 'bg-amber-100 text-amber-900 border-amber-300' };
    case 'preparing':
      return { label, className: 'bg-blue-100 text-blue-900 border-blue-300' };
    case 'out_for_delivery':
      return { label, className: 'bg-indigo-100 text-indigo-900 border-indigo-300' };
    case 'delivered':
      return { label, className: 'bg-emerald-100 text-emerald-900 border-emerald-300' };
    case 'cancelled':
      return { label, className: 'bg-red-100 text-red-900 border-red-300' };
    default:
      return { label, className: 'bg-stone-100 text-stone-700 border-stone-200' };
  }
}

function getPaymentBadge(ord: Order, lang: Language = 'en'): { label: string; className: string } {
  const isOnline = isOnlinePaymentMethod(ord.paymentMethod);
  const methodLabel =
    ord.paymentMethod === 'online_now'
      ? lang === 'ur'
        ? 'آن لائن (پیشگی ادائیگی)'
        : 'Online (Pay Now)'
      : ord.paymentMethod === 'online_on_delivery'
      ? lang === 'ur'
        ? 'ڈیلیوری پر آن لائن'
        : 'Online on Delivery'
      : ord.paymentMethod === 'jazzcash'
      ? lang === 'ur'
        ? 'آن لائن · جاز کیش'
        : 'Online · JazzCash'
      : ord.paymentMethod === 'easypaisa'
      ? lang === 'ur'
        ? 'آن لائن · ایزی پیسہ'
        : 'Online · Easypaisa'
      : lang === 'ur'
      ? 'کیش آن ڈیلیوری (نقد)'
      : 'Cash (COD)';

  if (ord.paymentStatus === 'paid') {
    return {
      label: isOnline
        ? `${methodLabel} · ${lang === 'ur' ? 'تصدیق شدہ / ادا شدہ' : 'Verified / Paid'}`
        : `${methodLabel} · ${lang === 'ur' ? 'ادائیگی موصول' : 'Payment Received'}`,
      className: 'bg-emerald-50 text-[#15803d] border-emerald-200',
    };
  }
  if (ord.paymentMethod === 'online_on_delivery') {
    return {
      label: `${methodLabel} · ${lang === 'ur' ? 'ڈیلیوری پر ادائیگی' : 'Pay on Arrival'}`,
      className: 'bg-blue-50 text-blue-800 border-blue-200',
    };
  }
  if (isOnline || ord.paymentStatus === 'pending_verification') {
    return {
      label: `${methodLabel} · ${lang === 'ur' ? 'تصدیق جاری ہے' : 'Pending Verification'}`,
      className: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  return {
    label: `${methodLabel} · ${lang === 'ur' ? 'ڈیلیوری پر وصول کریں' : 'Collect on Delivery'}`,
    className: 'bg-stone-100 text-stone-700 border-stone-200',
  };
}

export const AdminOrders: React.FC<AdminOrdersProps> = ({
  colonies,
  riders,
  todayKey,
  todayOrders,
  todayOverflowed = false,
  latestOrders,
  latestHasMore = true,
  syncVersion = 0,
  isSubAdmin = false,
  onOrderUpdated,
  onOrderMutated,
}) => {
  const { lang, t } = useLanguage();
  const effectiveToday = todayKey || getTodayDateKey();
  const [dateFilter, setDateFilter] = useState(effectiveToday);
  const [colonyFilter, setColonyFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [remoteOrders, setRemoteOrders] = useState<Order[]>([]);
  const [nextOffset, setNextOffset] = useState<number>(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Use live orders already fetched by AdminPanel whenever covered (0 duplicate /api/admin/orders calls on 35s tick)
  const canUseTodayProp =
    todayOrders !== undefined && dateFilter === effectiveToday && !todayOverflowed;
  const canUseLatestProp = !canUseTodayProp && latestOrders !== undefined && !latestHasMore;
  const usesLiveProps = canUseTodayProp || canUseLatestProp;

  const liveFilteredOrders = useMemo(() => {
    if (!usesLiveProps) return [];
    const source = canUseTodayProp ? todayOrders ?? [] : latestOrders ?? [];
    return source.filter((o) => {
      if (dateFilter && o.dateKey !== dateFilter) return false;
      if (colonyFilter !== 'all' && o.colonySlug !== colonyFilter) return false;
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      return true;
    });
  }, [usesLiveProps, canUseTodayProp, todayOrders, latestOrders, dateFilter, colonyFilter, statusFilter]);

  const orders = usesLiveProps ? liveFilteredOrders : remoteOrders;

  const loadRemoteOrders = useCallback(
    async (append = false, offsetVal = 0) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetchOrdersPage({
          dateKey: dateFilter || undefined,
          colonySlug: colonyFilter,
          status: statusFilter,
          pageSize: 20,
          offset: offsetVal,
        });
        setRemoteOrders((prev) => (append ? [...prev, ...res.orders] : res.orders));
        setNextOffset(res.nextOffset);
        setHasMore(res.hasMore);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : lang === 'ur'
            ? 'آرڈرز لوڈ نہیں ہو سکے۔'
            : 'Failed to load orders.'
        );
      } finally {
        setLoading(false);
      }
    },
    [dateFilter, colonyFilter, statusFilter, lang]
  );

  useEffect(() => {
    if (usesLiveProps) {
      setLoading(false);
      return;
    }
    void loadRemoteOrders(false, 0);
  }, [usesLiveProps, loadRemoteOrders]);

  const notifyOrderPatch = async (
    orderId: string,
    patch: Partial<Pick<Order, 'status' | 'riderId' | 'riderName' | 'paymentStatus'>>
  ) => {
    if (onOrderMutated) {
      await onOrderMutated(orderId, patch);
    } else {
      await onOrderUpdated();
    }
  };

  const handleStatusChange = async (orderId: string, status: OrderStatus) => {
    setSavingId(orderId);
    setConfirmCancelId(null);
    setErrorMsg(null);
    try {
      await adminUpdateOrder(orderId, { status });
      if (!usesLiveProps) {
        setRemoteOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status } : o)));
      }
      await notifyOrderPatch(orderId, { status });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'ur'
          ? 'آرڈر اسٹیٹس اپ ڈیٹ نہیں ہو سکا۔'
          : 'Failed to update order status.'
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleMarkPaymentReceived = async (orderId: string) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (isSubAdmin && targetOrder && isOnlinePaymentMethod(targetOrder.paymentMethod)) {
      return;
    }
    setSavingId(orderId);
    setErrorMsg(null);
    try {
      await adminUpdateOrder(orderId, { paymentStatus: 'paid' });
      if (!usesLiveProps) {
        setRemoteOrders((prev) =>
          prev.map((o) => (o.id === orderId ? { ...o, paymentStatus: 'paid' } : o))
        );
      }
      await notifyOrderPatch(orderId, { paymentStatus: 'paid' });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'ur'
          ? 'ادائیگی اپ ڈیٹ نہیں ہو سکی۔'
          : 'Failed to update payment status.'
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleAssignRider = async (orderId: string, riderUid: string) => {
    const rider = riders.find((r) => r.uid === riderUid);
    const patch = {
      riderId: rider ? rider.uid : '',
      riderName: rider ? rider.name : '',
    };
    setSavingId(orderId);
    setErrorMsg(null);
    try {
      await adminUpdateOrder(orderId, patch);
      if (!usesLiveProps) {
        setRemoteOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, ...patch } : o)));
      }
      await notifyOrderPatch(orderId, patch);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'ur'
          ? 'رائیڈر تفویض نہیں ہو سکا۔'
          : 'Failed to assign rider.'
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      `orders-${dateFilter || 'all'}.csv`,
      [
        'Order #',
        'Date',
        'Colony',
        'Customer',
        'Phone',
        'House/Flat',
        'Slot',
        'Speed',
        'Urgent Fee (Rs)',
        'Items',
        'Total (Rs)',
        'Payment Method',
        'Payment Status',
        'Transaction ID',
        'Status',
        'Rider',
      ],
      orders.map((o) => [
        o.orderNumber,
        o.dateKey,
        o.colonyName,
        o.customerName,
        o.customerPhone,
        o.houseNo,
        o.deliverySlot,
        o.isUrgent ? 'Urgent' : 'Normal',
        o.urgentFee ?? 0,
        o.items.map((i) => `${i.nameEn} ${formatQtyLabel(i.qty, i.unit)}`).join('; '),
        o.total,
        getPaymentMethodDisplayLabel(o.paymentMethod, 'en'),
        o.paymentStatus,
        o.transactionId || '',
        getStatusBadge(o.status).label,
        o.riderName || 'Unassigned',
      ])
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold text-[#1A201C]">
          {lang === 'ur' ? 'آرڈرز کا انتظام' : 'Orders Management'}
        </h2>
        <button
          type="button"
          onClick={handleExportCsv}
          className="min-h-[40px] px-3.5 rounded-xl border border-stone-300 bg-white text-xs font-semibold text-[#1A201C] flex items-center gap-1.5 hover:bg-stone-50"
        >
          <Download className="w-4 h-4 text-[#15803d]" />
          <span>{lang === 'ur' ? 'CSV ڈاؤن لوڈ' : 'Export CSV'}</span>
        </button>
      </div>

      {/* Workflow & Verification Notice */}
      <div className="rounded-2xl bg-blue-50 border border-blue-200 px-4 py-3 flex items-start gap-2.5 text-xs text-blue-900 leading-relaxed">
        <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
        {lang === 'ur' ? (
          <p>
            <strong>آرڈر اور ادائیگی کا طریقہ کار:</strong> نئے آرڈرز <strong>زیرِ التواء (Pending)</strong> کے طور پر آتے ہیں۔ قبول کرنے کے لیے{' '}
            <strong>کنفرم کریں اور تیاری شروع کریں</strong> دبائیں یا منسوخ کرنے کے لیے <strong>آرڈر منسوخ کریں</strong> منتخب کریں۔ آن لائن ادائیگی والے آرڈرز کے لیے واٹس ایپ پر رسید دیکھ کر{' '}
            <strong>آن لائن ادائیگی تصدیق / موصول</strong> دبائیں تاکہ رائیڈر کو ادائیگی مکمل نظر آئے۔
          </p>
        ) : (
          <p>
            <strong>Order &amp; Payment Workflow:</strong> New orders arrive as <strong>Pending</strong>. Tap{' '}
            <strong>Confirm &amp; Start Preparing</strong> to accept, or <strong>Cancel Order</strong> to cancel. For{' '}
            <strong>Online (Pay Now)</strong> or <strong>Online on Delivery</strong> orders, verify the receipt on
            WhatsApp and tap <strong>Online Payment Verified / Received</strong> so the Rider sees it is already paid.
          </p>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-stone-200 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label htmlFor="ord-date" className="block text-xs font-semibold text-[#5C665F] mb-1">
            {lang === 'ur' ? 'تاریخ' : 'Date'}
          </label>
          <input
            id="ord-date"
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
          />
        </div>

        <div>
          <label htmlFor="ord-colony" className="block text-xs font-semibold text-[#5C665F] mb-1">
            {lang === 'ur' ? 'کالونی' : 'Colony'}
          </label>
          <select
            id="ord-colony"
            value={colonyFilter}
            onChange={(e) => setColonyFilter(e.target.value)}
            className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm bg-white"
          >
            <option value="all">{lang === 'ur' ? 'تمام کالونیاں' : 'All Colonies'}</option>
            {colonies.map((c) => (
              <option key={c.id} value={c.slug}>
                {lang === 'ur' ? c.nameUr || c.nameEn : c.nameEn}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="ord-status" className="block text-xs font-semibold text-[#5C665F] mb-1">
            {lang === 'ur' ? 'اسٹیٹس' : 'Status'}
          </label>
          <select
            id="ord-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as OrderStatus | 'all')}
            className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm bg-white"
          >
            <option value="all">{lang === 'ur' ? 'تمام اسٹیٹس' : 'All Statuses'}</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {getStatusBadge(s, lang).label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Orders List */}
      {(loading || (usesLiveProps && syncVersion === 0)) && orders.length === 0 ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="bg-white rounded-2xl border border-stone-200 p-5 h-28 animate-pulse" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-white rounded-2xl border border-stone-200 p-10 text-center text-sm text-[#5C665F]">
          {lang === 'ur' ? 'ان فلٹرز کے لیے کوئی آرڈر نہیں ملا۔' : 'No orders found for these filters.'}
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((ord) => {
            const statusBadge = getStatusBadge(ord.status, lang);
            const payBadge = getPaymentBadge(ord, lang);
            const isOnline = isOnlinePaymentMethod(ord.paymentMethod);
            const hasPin = ord.lat != null && ord.lng != null;
            const { houseAddress, landmark } = splitHouseAndLandmark(ord.houseNo);
            const isActiveUrgent = ord.isUrgent && ord.status !== 'delivered' && ord.status !== 'cancelled';
            const isCancelled = ord.status === 'cancelled';
            const slotLabel =
              ord.deliverySlot === 'morning'
                ? lang === 'ur'
                  ? 'صبح'
                  : 'morning'
                : lang === 'ur'
                ? 'شام'
                : 'evening';

            return (
              <div
                key={ord.id}
                className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-3 shadow-sm ${
                  isCancelled
                    ? 'border-stone-200 bg-stone-50/60 opacity-80'
                    : isActiveUrgent
                    ? 'border-red-300 ring-1 ring-red-100 bg-red-50/15'
                    : 'border-stone-200'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C665F] font-mono">
                      <span>
                        {ord.orderNumber} · {ord.dateKey} · <span className="font-sans">{slotLabel}</span>
                      </span>
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-sans font-bold ${statusBadge.className}`}
                      >
                        {statusBadge.label}
                      </span>
                      {ord.isUrgent && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-red-600 text-white px-2 py-0.5 text-[11px] font-sans font-extrabold tracking-wide">
                          <Zap className="w-3 h-3" />
                          <span>
                            {t.urgentBadge}
                            {ord.urgentFee > 0 ? ` (+${formatRs(ord.urgentFee)})` : ''}
                          </span>
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-bold text-[#1A201C] mt-1">
                      {ord.customerName}
                      {houseAddress
                        ? ` — ${houseAddress}`
                        : hasPin
                        ? lang === 'ur'
                          ? ' — GPS پن'
                          : ' — GPS Pin Only'
                        : ''}
                    </h3>
                    {landmark && (
                      <p className="text-xs font-semibold text-[#15803d] mt-0.5">
                        {t.landmarkBadgeLabel} {landmark}
                      </p>
                    )}
                    <p className="text-xs text-[#5C665F]">
                      {ord.colonyName} · {ord.customerPhone}
                    </p>
                  </div>
                  <div className="text-end space-y-1.5">
                    <div
                      className={`text-base font-extrabold tabular-nums ${
                        isCancelled ? 'text-stone-400 line-through' : 'text-[#15803d]'
                      }`}
                    >
                      {formatRs(ord.total)}
                    </div>
                    <div
                      className={`inline-block rounded-lg border px-2.5 py-0.5 text-[11px] font-bold ${payBadge.className}`}
                    >
                      {payBadge.label}
                    </div>
                  </div>
                </div>

                {(ord.transactionId || ord.senderNumber) && (
                  <div className="rounded-xl bg-amber-50/70 border border-amber-200 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="space-x-3">
                      {ord.transactionId && (
                        <span>
                          TID: <strong className="font-mono text-[#1A201C]">{ord.transactionId}</strong>
                        </span>
                      )}
                      {ord.senderNumber && (
                        <span>
                          {lang === 'ur' ? 'بھیجنے والا:' : 'Sender:'}{' '}
                          <strong className="font-mono text-[#1A201C]">{ord.senderNumber}</strong>
                        </span>
                      )}
                    </div>
                    {ord.paymentStatus !== 'paid' && !isCancelled && (
                      isSubAdmin ? (
                        <span className="text-[11px] font-semibold text-amber-800 bg-amber-100/70 border border-amber-300 rounded-lg px-2.5 py-1">
                          {lang === 'ur' ? 'آن لائن تصدیق: صرف مین ایڈمن' : 'Online Verification: Main Admin only'}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={savingId === ord.id}
                          onClick={() => handleMarkPaymentReceived(ord.id)}
                          className="min-h-[38px] px-3.5 rounded-lg bg-[#15803d] text-white font-bold inline-flex items-center gap-1.5 hover:bg-[#166534] disabled:opacity-60"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span>
                            {lang === 'ur' ? 'آن لائن ادائیگی تصدیق / موصول' : 'Online Payment Verified / Received'}
                          </span>
                        </button>
                      )
                    )}
                  </div>
                )}

                {/* Quick Pending / Cancel / Payment Actions */}
                {!isCancelled && (ord.status === 'new' || ord.status !== 'delivered' || ord.paymentStatus !== 'paid') && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {ord.status === 'new' && (
                      <button
                        type="button"
                        disabled={savingId === ord.id}
                        onClick={() => handleStatusChange(ord.id, 'preparing')}
                        className="min-h-[42px] px-4 rounded-xl bg-[#15803d] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#166534] disabled:opacity-60 shadow-sm"
                      >
                        <PackageCheck className="w-4 h-4" />
                        <span>
                          {lang === 'ur' ? 'کنفرم کریں اور تیاری شروع کریں' : 'Confirm & Start Preparing'}
                        </span>
                      </button>
                    )}

                    {ord.paymentStatus !== 'paid' && !ord.transactionId && (
                      isOnline ? (
                        isSubAdmin ? (
                          <span className="text-[11px] font-semibold text-amber-800 bg-amber-100/70 border border-amber-300 rounded-xl px-3 py-2">
                            {lang === 'ur' ? 'آن لائن تصدیق: صرف مین ایڈمن' : 'Online Verification: Main Admin only'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={savingId === ord.id}
                            onClick={() => handleMarkPaymentReceived(ord.id)}
                            className="min-h-[42px] px-3.5 rounded-xl border border-emerald-300 bg-emerald-50 text-[#15803d] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-100 disabled:opacity-60"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>
                              {lang === 'ur'
                                ? 'آن لائن ادائیگی تصدیق / موصول'
                                : 'Online Payment Verified / Received'}
                            </span>
                          </button>
                        )
                      ) : (
                        <button
                          type="button"
                          disabled={savingId === ord.id}
                          onClick={() => handleMarkPaymentReceived(ord.id)}
                          className="min-h-[42px] px-3.5 rounded-xl border border-emerald-300 bg-emerald-50 text-[#15803d] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-100 disabled:opacity-60"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {lang === 'ur' ? 'نقد ادائیگی موصول' : 'Mark Cash Received'}
                          </span>
                        </button>
                      )
                    )}

                    {ord.status !== 'delivered' && (
                      confirmCancelId === ord.id ? (
                        <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-xl px-2.5 py-1">
                          <span className="text-xs font-semibold text-red-800">
                            {lang === 'ur' ? 'آرڈر منسوخ کریں؟' : 'Cancel order?'}
                          </span>
                          <button
                            type="button"
                            disabled={savingId === ord.id}
                            onClick={() => handleStatusChange(ord.id, 'cancelled')}
                            className="min-h-[34px] px-3 rounded-lg bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-60"
                          >
                            {lang === 'ur' ? 'جی ہاں، منسوخ کریں' : 'Yes, Cancel'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmCancelId(null)}
                            className="min-h-[34px] px-2.5 rounded-lg bg-white border border-stone-200 text-xs font-semibold text-stone-600"
                          >
                            {lang === 'ur' ? 'رہنے دیں' : 'Keep'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={savingId === ord.id}
                          onClick={() => setConfirmCancelId(ord.id)}
                          className="min-h-[42px] px-3.5 rounded-xl border border-red-200 bg-white text-red-700 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-red-50 disabled:opacity-60"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>{lang === 'ur' ? 'آرڈر منسوخ کریں' : 'Cancel Order'}</span>
                        </button>
                      )
                    )}
                  </div>
                )}

                <div className="bg-[#FAF9F6] rounded-xl p-3 text-xs space-y-1">
                  {ord.items.map((item) => (
                    <div key={item.productId} className="flex justify-between">
                      <span>
                        {lang === 'ur' ? item.nameUr || item.nameEn : item.nameEn} (
                        {formatQtyLabel(item.qty, item.unit, lang)})
                      </span>
                      <span className="tabular-nums font-semibold">{formatRs(item.lineTotal)}</span>
                    </div>
                  ))}
                  {ord.isUrgent && ord.urgentFee > 0 && (
                    <div className="flex justify-between text-amber-800 font-semibold pt-1 border-t border-stone-200">
                      <span>{t.urgentFeeLabel}</span>
                      <span className="tabular-nums">+{formatRs(ord.urgentFee)}</span>
                    </div>
                  )}
                  {ord.note && (
                    <div className="text-[#5C665F] pt-1 border-t border-stone-200">
                      {lang === 'ur' ? 'ہدایت:' : 'Note:'} {ord.note}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-center">
                  <select
                    aria-label={`Status for ${ord.orderNumber}`}
                    value={ord.status}
                    disabled={savingId === ord.id}
                    onChange={(e) => handleStatusChange(ord.id, e.target.value as OrderStatus)}
                    className="min-h-[42px] rounded-xl border border-stone-300 px-3 text-xs font-semibold bg-white"
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {getStatusBadge(s, lang).label}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label={`Assign rider for ${ord.orderNumber}`}
                    value={ord.riderId}
                    disabled={savingId === ord.id || isCancelled}
                    onChange={(e) => handleAssignRider(ord.id, e.target.value)}
                    className="min-h-[42px] rounded-xl border border-stone-300 px-3 text-xs font-semibold bg-white disabled:opacity-60"
                  >
                    <option value="">{lang === 'ur' ? 'رائیڈر منتخب نہیں' : 'Unassigned Rider'}</option>
                    {riders
                      .filter((r) => r.active)
                      .map((r) => (
                        <option key={r.uid} value={r.uid}>
                          {r.name}
                        </option>
                      ))}
                  </select>

                  {hasPin ? (
                    <a
                      href={buildGoogleMapsUrl(ord.lat as number, ord.lng as number)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-[#1A201C] flex items-center justify-center gap-1.5 hover:bg-stone-50"
                    >
                      <MapPin className="w-4 h-4 text-[#15803d]" />
                      <span>{lang === 'ur' ? 'گوگل میپس' : 'Google Maps'}</span>
                    </a>
                  ) : (
                    <div className="min-h-[42px] rounded-xl border border-stone-200 bg-stone-50 px-3 text-[11px] text-stone-400 flex items-center justify-center">
                      {lang === 'ur' ? 'GPS پن شیئر نہیں کیا گیا' : 'No GPS pin shared'}
                    </div>
                  )}

                  <a
                    href={`tel:${ord.customerPhone.replace(/[^\d+]/g, '')}`}
                    className="min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-[#1A201C] flex items-center justify-center gap-1.5 hover:bg-stone-50"
                  >
                    <Phone className="w-4 h-4 text-[#15803d]" />
                    <span>{lang === 'ur' ? 'کسٹمر کو کال کریں' : 'Call Customer'}</span>
                  </a>
                </div>
              </div>
            );
          })}

          {!usesLiveProps && hasMore && (
            <button
              type="button"
              onClick={() => loadRemoteOrders(true, nextOffset)}
              className="w-full min-h-[44px] rounded-xl border border-stone-300 bg-white text-sm font-semibold text-[#1A201C] hover:bg-stone-50"
            >
              {lang === 'ur' ? 'مزید آرڈرز لوڈ کریں' : 'Load More Orders'}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
