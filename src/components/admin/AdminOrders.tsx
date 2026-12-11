// v5 - Tokra Phase 5 Admin Orders: Compact Date+Status bar, Today & Yesterday 2-day sections, compressed archive lookup, zero popups/CSV
import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Banknote,
  CheckCircle2,
  CreditCard,
  MapPin,
  Phone,
  Truck,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import {
  adminUpdateOrder,
  fetchArchivedOrders,
  fetchOrdersPage,
} from '../../lib/apiService';
import type { Order, OrderStatus, Rider } from '../../types';
import {
  buildGoogleMapsUrl,
  formatQtyLabel,
  formatRs,
  isOnlinePaymentMethod,
  splitHouseAndLandmark,
} from '../../utils/calculations';
import { getOrderStatusLabel } from '../../utils/i18n';

interface AdminOrdersProps {
  orders: Order[];
  riders: Rider[];
  todayKey: string;
  yesterdayKey: string;
  loading?: boolean;
  onRefresh: () => Promise<void>;
}

const STATUS_FILTERS: { id: 'all' | OrderStatus; en: string; ur: string }[] = [
  { id: 'all', en: 'All Statuses', ur: 'تمام اسٹیٹس' },
  { id: 'pending', en: 'Pending', ur: 'زیرِ التواء' },
  { id: 'confirmed', en: 'Confirmed', ur: 'تصدیق شدہ' },
  { id: 'delivered', en: 'Delivered', ur: 'پہنچا دیا گیا' },
  { id: 'cancelled', en: 'Cancelled', ur: 'منسوخ' },
];

const STATUS_BADGE_MAP: Record<OrderStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  confirmed: 'bg-sky-50 text-sky-800 border-sky-200',
  delivered: 'bg-emerald-50 text-[#1B7F4B] border-emerald-200',
  cancelled: 'bg-red-50 text-red-700 border-red-200',
};

function sortOrdersNewestFirst(list: Order[]): Order[] {
  return [...list].sort((a, b) => {
    const ta = typeof a.createdAt === 'string' ? a.createdAt : '';
    const tb = typeof b.createdAt === 'string' ? b.createdAt : '';
    return tb.localeCompare(ta);
  });
}

export const AdminOrders: React.FC<AdminOrdersProps> = ({
  orders,
  riders,
  todayKey,
  yesterdayKey,
  loading = false,
  onRefresh,
}) => {
  const { lang, t } = useLanguage();
  const [dateFilter, setDateFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  // Older date archive state
  const [archiveLoading, setArchiveLoading] = useState<boolean>(false);
  const [archivedOrders, setArchivedOrders] = useState<Order[]>([]);
  const [archiveMeta, setArchiveMeta] = useState<{
    dateKey: string;
    isArchived: boolean;
    totalSales: number;
  } | null>(null);

  const activeRiders = useMemo(() => riders.filter((r) => r.active), [riders]);
  const isOlderDateSelected = Boolean(
    dateFilter && dateFilter !== todayKey && dateFilter !== yesterdayKey
  );

  // Fetch archived orders automatically when an older date (< yesterday) is picked
  useEffect(() => {
    if (!isOlderDateSelected) {
      setArchivedOrders([]);
      setArchiveMeta(null);
      setArchiveLoading(false);
      return;
    }

    let cancelled = false;
    setArchiveLoading(true);

    const loadOlderDate = async () => {
      try {
        const archiveDays = await fetchArchivedOrders(dateFilter);
        if (cancelled) return;
        const archive = archiveDays[0];
        if (archive && Array.isArray(archive.orders) && archive.orders.length > 0) {
          setArchivedOrders(sortOrdersNewestFirst(archive.orders));
          setArchiveMeta({
            dateKey: dateFilter,
            isArchived: true,
            totalSales: archive.totalSales,
          });
          return;
        }
        // Fallback to active orders table if not yet compressed
        const page = await fetchOrdersPage({ dateKey: dateFilter, pageSize: 100, offset: 0 });
        if (cancelled) return;
        const list = sortOrdersNewestFirst(page.orders);
        setArchivedOrders(list);
        setArchiveMeta({
          dateKey: dateFilter,
          isArchived: false,
          totalSales: list
            .filter((o) => o.status !== 'cancelled')
            .reduce((sum, o) => sum + o.total, 0),
        });
      } catch {
        if (!cancelled) {
          setArchivedOrders([]);
          setArchiveMeta({ dateKey: dateFilter, isArchived: true, totalSales: 0 });
        }
      } finally {
        if (!cancelled) setArchiveLoading(false);
      }
    };

    void loadOlderDate();
    return () => {
      cancelled = true;
    };
  }, [dateFilter, isOlderDateSelected]);

  const matchesStatus = (o: Order) => statusFilter === 'all' || o.status === statusFilter;

  const todayOrders = useMemo(
    () => sortOrdersNewestFirst(orders.filter((o) => o.dateKey === todayKey && matchesStatus(o))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orders, todayKey, statusFilter]
  );

  const yesterdayOrders = useMemo(
    () => sortOrdersNewestFirst(orders.filter((o) => o.dateKey === yesterdayKey && matchesStatus(o))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orders, yesterdayKey, statusFilter]
  );

  const filteredArchivedOrders = useMemo(
    () => archivedOrders.filter((o) => statusFilter === 'all' || o.status === statusFilter),
    [archivedOrders, statusFilter]
  );

  const handleUpdateStatus = async (order: Order, nextStatus: OrderStatus) => {
    setBusyId(order.id);
    setConfirmCancelId(null);
    try {
      await adminUpdateOrder(order.id, { status: nextStatus });
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleAssignRider = async (order: Order, riderId: string) => {
    setBusyId(order.id);
    try {
      const selected = riders.find((r) => r.id === riderId || r.uid === riderId);
      await adminUpdateOrder(order.id, {
        riderId: selected ? selected.uid : '',
        riderName: selected ? selected.name : '',
      });
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkPaymentPaid = async (order: Order) => {
    setBusyId(order.id);
    try {
      await adminUpdateOrder(order.id, { paymentStatus: 'paid' });
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const renderOrderCard = (order: Order, readOnly = false) => {
    const isBusy = busyId === order.id;
    const isOnline = isOnlinePaymentMethod(order.paymentMethod);
    const isPaid = order.paymentStatus === 'paid';
    const { houseAddress, landmark } = splitHouseAndLandmark(order.houseNo);
    const mapsUrl =
      order.lat != null && order.lng != null ? buildGoogleMapsUrl(order.lat, order.lng) : null;
    const slotText =
      order.deliverySlot === 'urgent'
        ? lang === 'ur'
          ? 'ارجنٹ (45–60 منٹ)'
          : 'Urgent (45–60m)'
        : order.deliverySlot === 'evening'
        ? lang === 'ur'
          ? 'شام (3–6 PM)'
          : 'Evening (3–6 PM)'
        : lang === 'ur'
        ? 'صبح (9–1 PM)'
        : 'Morning (9–1 PM)';

    return (
      <article
        key={order.id}
        className={`bg-white rounded-xl border p-3.5 sm:p-4 space-y-3 shadow-xs ${
          order.isUrgent && order.status !== 'delivered' && order.status !== 'cancelled'
            ? 'border-amber-300 ring-1 ring-amber-200/70'
            : 'border-stone-200'
        }`}
      >
        {/* Header row */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-xs font-extrabold text-[#1A201C]">
                {order.orderNumber}
              </span>
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                  STATUS_BADGE_MAP[order.status] ?? STATUS_BADGE_MAP.pending
                }`}
              >
                {getOrderStatusLabel(order.status, lang)}
              </span>
              {order.isUrgent && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                  <Zap className="w-3 h-3" />
                  <span>{t.urgentBadge}</span>
                </span>
              )}
            </div>
            <p className="text-sm font-bold text-[#1A201C] mt-1 truncate">
              {order.customerName}
              {order.customerPhone ? (
                <span className="font-normal text-xs text-[#5C665F] ms-1.5 tabular-nums">
                  · {order.customerPhone}
                </span>
              ) : null}
            </p>
          </div>

          <div className="text-end shrink-0">
            <div className="text-base font-extrabold text-[#1B7F4B] tabular-nums">
              {formatRs(order.total)}
            </div>
            <div className="text-[11px] text-[#5C665F]">{slotText}</div>
          </div>
        </div>

        {/* Address & Payment badges */}
        <div className="space-y-1.5 text-xs text-[#374151]">
          {(houseAddress || landmark) && (
            <p className="flex items-start gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#1B7F4B] shrink-0 mt-0.5" />
              <span className="break-words">
                {houseAddress}
                {landmark ? ` (${landmark})` : ''}
              </span>
            </p>
          )}
          {order.note && (
            <p className="rounded-lg bg-amber-50/70 border border-amber-100 px-2.5 py-1 text-[11px] text-amber-950">
              <span className="font-semibold">{t.deliveryNoteLabel}</span> {order.note}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-100 text-[#1A201C] text-[11px] font-semibold">
              {isOnline ? (
                <CreditCard className="w-3 h-3 text-[#1B7F4B]" />
              ) : (
                <Banknote className="w-3 h-3 text-[#1B7F4B]" />
              )}
              <span>{isOnline ? t.onlineOnDeliveryLabel : t.codLabel}</span>
            </span>
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold ${
                isPaid
                  ? 'bg-emerald-50 text-[#1B7F4B] border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {isPaid ? t.paymentReceivedBadge : t.pendingVerificationBadge}
            </span>
            {order.riderName && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200 text-[11px] font-semibold">
                <Truck className="w-3 h-3" />
                <span>{order.riderName}</span>
              </span>
            )}
          </div>
        </div>

        {/* Ordered Items */}
        <div className="rounded-lg bg-[#FAF9F6] border border-stone-200/80 px-3 py-2 divide-y divide-stone-100">
          {order.items.map((item, idx) => (
            <div
              key={`${order.id}-${item.productId}-${idx}`}
              className="py-1 flex items-center justify-between gap-2 text-xs"
            >
              <span className="text-[#1A201C] font-medium truncate">
                {lang === 'ur' ? item.nameUr || item.nameEn : item.nameEn}
                <span className="text-[#5C665F] ms-1">
                  × {formatQtyLabel(item.qty, item.unit, lang)}
                </span>
              </span>
              <span className="font-bold text-[#1A201C] tabular-nums shrink-0">
                {formatRs(item.lineTotal)}
              </span>
            </div>
          ))}
          <div className="pt-1.5 flex items-center justify-between text-[11px] text-[#5C665F]">
            <span>
              {t.subtotal}: {formatRs(order.subtotal)} · {t.deliveryFee}:{' '}
              {order.deliveryFee + (order.urgentFee || 0) === 0
                ? t.free
                : formatRs(order.deliveryFee + (order.urgentFee || 0))}
            </span>
            <span className="font-bold text-[#1A201C]">{order.deliveryDate || order.dateKey}</span>
          </div>
        </div>

        {/* Quick Links & Controls */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {order.customerPhone && (
            <a
              href={`tel:${order.customerPhone}`}
              className="min-h-[36px] px-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-[#1A201C] inline-flex items-center gap-1"
            >
              <Phone className="w-3.5 h-3.5 text-[#1B7F4B]" />
              <span>{lang === 'ur' ? 'کال کریں' : 'Call'}</span>
            </a>
          )}
          {mapsUrl && (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[36px] px-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-[#1A201C] inline-flex items-center gap-1"
            >
              <MapPin className="w-3.5 h-3.5 text-[#1B7F4B]" />
              <span>{lang === 'ur' ? 'میپ پن' : 'Map'}</span>
            </a>
          )}

          {!readOnly && (
            <select
              aria-label={`Assign rider for ${order.orderNumber}`}
              disabled={isBusy}
              value={order.riderId || ''}
              onChange={(e) => handleAssignRider(order, e.target.value)}
              className="min-h-[36px] px-2.5 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#1B7F4B] flex-1 min-w-[140px]"
            >
              <option value="">
                {lang === 'ur' ? '— رائیڈر منتخب کریں —' : '— Assign Rider —'}
              </option>
              {activeRiders.map((r) => (
                <option key={r.id} value={r.uid}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Action Buttons for Active Orders */}
        {!readOnly && order.status !== 'cancelled' && (
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-stone-100">
            {order.status === 'pending' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleUpdateStatus(order, 'confirmed')}
                className="min-h-[38px] px-3 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-60"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{lang === 'ur' ? 'آرڈر کنفرم کریں' : 'Confirm Order'}</span>
              </button>
            )}

            {order.status !== 'delivered' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleUpdateStatus(order, 'delivered')}
                className="min-h-[38px] px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[#1B7F4B] text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-60"
              >
                <Truck className="w-3.5 h-3.5" />
                <span>{t.markDeliveredBtn}</span>
              </button>
            )}

            {!isPaid && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleMarkPaymentPaid(order)}
                className="min-h-[38px] px-3 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-60"
              >
                <Banknote className="w-3.5 h-3.5" />
                <span>{t.paymentReceivedBtn}</span>
              </button>
            )}

            {order.status !== 'delivered' &&
              (confirmCancelId === order.id ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleUpdateStatus(order, 'cancelled')}
                    className="min-h-[36px] px-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
                  >
                    {lang === 'ur' ? 'ہاں منسوخ کریں' : 'Confirm Cancel'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmCancelId(null)}
                    className="min-h-[36px] px-2 rounded-lg border border-stone-200 text-xs font-semibold text-stone-600"
                  >
                    {lang === 'ur' ? 'نہیں' : 'No'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setConfirmCancelId(order.id)}
                  className="min-h-[38px] px-3 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-bold inline-flex items-center gap-1 transition disabled:opacity-60 ms-auto"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>{lang === 'ur' ? 'منسوخ' : 'Cancel'}</span>
                </button>
              ))}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="space-y-4">
      {/* Compact single-row horizontal filter bar: Date Picker + Status Filter (NO Export CSV, NO Colony filter) */}
      <div
        className="grid grid-cols-2 gap-2 items-center bg-white rounded-xl border border-stone-200 p-2.5 shadow-xs"
        data-testid="admin-orders-filter-bar"
      >
        <div className="relative flex items-center">
          <input
            type="date"
            aria-label={lang === 'ur' ? 'تاریخ منتخب کریں' : 'Select order date'}
            value={dateFilter}
            max={todayKey}
            onChange={(e) => setDateFilter(e.target.value)}
            className="w-full min-h-[40px] px-2.5 pe-7 rounded-lg border border-stone-300 bg-white text-xs sm:text-sm font-semibold text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
          />
          {dateFilter && (
            <button
              type="button"
              onClick={() => setDateFilter('')}
              aria-label={lang === 'ur' ? 'تاریخ صاف کریں' : 'Clear date filter'}
              className="absolute end-1.5 w-6 h-6 rounded-md flex items-center justify-center text-stone-500 hover:bg-stone-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <select
          aria-label={lang === 'ur' ? 'اسٹیٹس فلٹر' : 'Filter by status'}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | OrderStatus)}
          className="w-full min-h-[40px] px-3 rounded-lg border border-stone-300 bg-white text-xs sm:text-sm font-semibold text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
        >
          {STATUS_FILTERS.map((sf) => (
            <option key={sf.id} value={sf.id}>
              {lang === 'ur' ? sf.ur : sf.en}
            </option>
          ))}
        </select>
      </div>

      {/* Older Archived Date View */}
      {isOlderDateSelected ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Archive className="w-4 h-4 text-[#1B7F4B]" />
              <h2 className="text-base font-extrabold text-[#1A201C]">
                {lang === 'ur'
                  ? `آرکائیو آرڈرز · ${dateFilter}`
                  : `Archived Orders · ${dateFilter}`}
              </h2>
              <span className="px-2 py-0.5 rounded-md bg-stone-100 text-xs font-bold text-[#1A201C] tabular-nums">
                {filteredArchivedOrders.length}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setDateFilter('')}
              className="min-h-[34px] px-3 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-bold text-[#1B7F4B]"
            >
              {lang === 'ur' ? 'آج اور کل کے آرڈرز دیکھیں' : 'Today & Yesterday'}
            </button>
          </div>

          {archiveMeta && (
            <div className="text-xs font-semibold text-[#5C665F]">
              {lang === 'ur' ? 'کل فروخت:' : 'Total Sales:'}{' '}
              <span className="text-[#1A201C] font-bold tabular-nums">
                {formatRs(archiveMeta.totalSales)}
              </span>
            </div>
          )}

          {archiveLoading ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-32 bg-stone-200 rounded-xl" />
              <div className="h-32 bg-stone-200 rounded-xl" />
            </div>
          ) : filteredArchivedOrders.length === 0 ? (
            <div className="bg-white rounded-xl border border-stone-200 p-6 text-center text-sm text-[#5C665F]">
              {lang === 'ur'
                ? `${dateFilter} کے لیے کوئی آرڈر موجود نہیں۔`
                : `No archived orders found for ${dateFilter}.`}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredArchivedOrders.map((ord) =>
                renderOrderCard(ord, Boolean(archiveMeta?.isArchived))
              )}
            </div>
          )}
        </section>
      ) : loading ? (
        <div className="space-y-3 animate-pulse">
          <div className="h-32 bg-stone-200 rounded-xl" />
          <div className="h-32 bg-stone-200 rounded-xl" />
        </div>
      ) : (
        /* Default 2-Day View: Today's Orders at top, Yesterday's Orders directly below */
        <div className="space-y-6">
          {(dateFilter === '' || dateFilter === todayKey) && (
            <section className="space-y-2.5" aria-label="Today's Orders">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-base sm:text-lg font-extrabold text-[#1A201C]">
                    {lang === 'ur' ? 'آج کے آرڈرز' : "Today's Orders"}
                  </h2>
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs font-bold text-[#1B7F4B] tabular-nums">
                    {todayOrders.length}
                  </span>
                </div>
                <span className="text-xs font-mono text-[#5C665F]">{todayKey}</span>
              </div>

              {todayOrders.length === 0 ? (
                <div className="bg-white rounded-xl border border-stone-200 p-5 text-center text-sm text-[#5C665F]">
                  {lang === 'ur' ? 'آج کوئی آرڈر نہیں ملا۔' : 'No orders for today.'}
                </div>
              ) : (
                <div className="space-y-3">
                  {todayOrders.map((order) => renderOrderCard(order, false))}
                </div>
              )}
            </section>
          )}

          {(dateFilter === '' || dateFilter === yesterdayKey) && (
            <section className="space-y-2.5" aria-label="Yesterday's Orders">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-base sm:text-lg font-extrabold text-[#1A201C]">
                    {lang === 'ur' ? 'کل کے آرڈرز' : "Yesterday's Orders"}
                  </h2>
                  <span className="px-2 py-0.5 rounded-md bg-stone-100 border border-stone-200 text-xs font-bold text-[#374151] tabular-nums">
                    {yesterdayOrders.length}
                  </span>
                </div>
                <span className="text-xs font-mono text-[#5C665F]">{yesterdayKey}</span>
              </div>

              {yesterdayOrders.length === 0 ? (
                <div className="bg-white rounded-xl border border-stone-200 p-5 text-center text-sm text-[#5C665F]">
                  {lang === 'ur' ? 'کل کوئی آرڈر نہیں تھا۔' : 'No orders from yesterday.'}
                </div>
              ) : (
                <div className="space-y-3">
                  {yesterdayOrders.map((order) => renderOrderCard(order, false))}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
