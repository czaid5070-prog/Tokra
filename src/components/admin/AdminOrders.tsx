// v6 - Flat modern Admin Orders with hairline dividers, visible "Filter by Date" pill, and 2-day + archive lookup
import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Banknote,
  BookOpen,
  Calendar,
  CheckCircle2,
  CreditCard,
  MapPin,
  Phone,
  RotateCcw,
  Truck,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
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
import { getOrderStatusLabel } from '../../utils/labels';

interface AdminOrdersProps {
  orders: Order[];
  riders: Rider[];
  todayKey: string;
  yesterdayKey: string;
  loading?: boolean;
  onRefresh: () => Promise<void>;
}

const STATUS_FILTERS: { id: 'all' | OrderStatus; label: string }[] = [
  { id: 'all', label: 'All Statuses' },
  { id: 'pending', label: 'Pending' },
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'delivered', label: 'Delivered' },
  { id: 'failed', label: 'Failed Delivery' },
  { id: 'cancelled', label: 'Cancelled' },
];

const STATUS_BADGE_MAP: Record<OrderStatus, string> = {
  pending: 'bg-amber-50 text-amber-800',
  confirmed: 'bg-sky-50 text-sky-800',
  delivered: 'bg-emerald-50 text-[#1B7F4B]',
  failed: 'bg-red-50 text-red-700',
  cancelled: 'bg-red-50 text-red-700',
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
  const [dateFilter, setDateFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [archiveLoading, setArchiveLoading] = useState<boolean>(false);
  const [archivedOrders, setArchivedOrders] = useState<Order[]>([]);
  const [archiveMeta, setArchiveMeta] = useState<{
    dateKey: string;
    isArchived: boolean;
    totalSales: number;
  } | null>(null);

  const activeRiders = useMemo(() => riders.filter((r) => r.active), [riders]);
  const isOlderDateSelected = Boolean(
    dateFilter && dateFilter < yesterdayKey
  );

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
        const page = await fetchOrdersPage({ dateKey: dateFilter, pageSize: 100, offset: 0 });
        if (cancelled) return;
        const list = sortOrdersNewestFirst(page.orders);
        setArchivedOrders(list);
        setArchiveMeta({
          dateKey: dateFilter,
          isArchived: false,
          totalSales: list
            .filter((o) => o.status !== 'cancelled' && o.status !== 'failed')
            .reduce((sum, o) => sum + o.total, 0),
        });
      } catch (err) {
        if (!cancelled) {
          setActionError(err instanceof Error ? err.message : 'Failed to load archived orders.');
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
  const effectiveDeliveryDate = (o: Order) => o.deliveryDate || o.dateKey;

  const upcomingDeliveryOrders = useMemo(
    () =>
      sortOrdersNewestFirst(
        orders.filter(
          (o) =>
            effectiveDeliveryDate(o) > todayKey &&
            (dateFilter === '' || effectiveDeliveryDate(o) === dateFilter) &&
            matchesStatus(o)
        )
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orders, todayKey, dateFilter, statusFilter]
  );

  const todayOrders = useMemo(
    () =>
      sortOrdersNewestFirst(
        orders.filter((o) => effectiveDeliveryDate(o) === todayKey && matchesStatus(o))
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orders, todayKey, statusFilter]
  );

  const yesterdayOrders = useMemo(
    () =>
      sortOrdersNewestFirst(
        orders.filter((o) => effectiveDeliveryDate(o) === yesterdayKey && matchesStatus(o))
      ),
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
    setActionError(null);
    try {
      await adminUpdateOrder(order.id, { status: nextStatus });
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update order status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAssignRider = async (order: Order, riderId: string) => {
    setBusyId(order.id);
    setActionError(null);
    try {
      const selected = riders.find((r) => r.id === riderId || r.uid === riderId);
      await adminUpdateOrder(order.id, {
        riderId: selected ? selected.uid : '',
        riderName: selected ? selected.name : '',
      });
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to assign rider.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkPaymentPaid = async (order: Order) => {
    setBusyId(order.id);
    setActionError(null);
    try {
      await adminUpdateOrder(order.id, { paymentStatus: 'paid' });
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to mark payment as paid.');
    } finally {
      setBusyId(null);
    }
  };

  const renderOrderRow = (order: Order, readOnly = false) => {
    const isBusy = busyId === order.id;
    const isCredit = order.paymentStatus === 'credit' || order.paymentMethod === 'Credit / Udhaar';
    const isOnline = isOnlinePaymentMethod(order.paymentMethod);
    const isPaid = order.paymentStatus === 'paid' && !isCredit;
    const { houseAddress, landmark } = splitHouseAndLandmark(order.houseNo);
    const mapsUrl =
      order.lat != null && order.lng != null ? buildGoogleMapsUrl(order.lat, order.lng) : null;
    const slotText =
      order.deliverySlot === 'urgent'
        ? 'Urgent (45–60m)'
        : order.deliverySlot === 'evening'
        ? 'Evening (3–6 PM)'
        : 'Morning (9–1 PM)';

    return (
      <article
        key={order.id}
        className={`py-4 space-y-3 ${
          order.isUrgent && order.status !== 'delivered' && order.status !== 'cancelled'
            ? 'bg-amber-50/40 -mx-3 px-3 rounded-xl'
            : ''
        }`}
      >
        {/* Top Row: Order # + Status + Total */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-xs font-extrabold text-gray-900">
                {order.orderNumber}
              </span>
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  STATUS_BADGE_MAP[order.status] ?? STATUS_BADGE_MAP.pending
                }`}
              >
                {getOrderStatusLabel(order.status)}
              </span>
              {order.isUrgent && (
                <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-red-50 text-red-700 text-[10px] font-bold">
                  <Zap className="w-3 h-3" />
                  <span>Urgent</span>
                </span>
              )}
            </div>
            <p className="text-sm font-bold text-gray-900 mt-1 truncate">
              {order.customerName}
              {order.customerPhone ? (
                <span className="font-normal text-xs text-gray-500 ms-1.5 tabular-nums">
                  · {order.customerPhone}
                </span>
              ) : null}
            </p>
          </div>

          <div className="text-end shrink-0">
            <div className="text-base font-extrabold text-[#1B7F4B] tabular-nums">
              {formatRs(order.total)}
            </div>
            <div className="text-[11px] text-gray-500">{slotText}</div>
          </div>
        </div>

        {/* Address, Note & Payment Metadata */}
        <div className="space-y-1.5 text-xs text-gray-600">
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
            <p className="rounded-lg bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-900">
              <span className="font-semibold">Note:</span> {order.note}
            </p>
          )}
          {order.status === 'failed' && order.failedReason && (
            <p className="rounded-lg bg-red-50 border border-red-200 px-2.5 py-1.5 text-[11px] text-red-800 flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
              <span>
                <span className="font-bold">Failed Reason:</span> {order.failedReason}
              </span>
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {isCredit ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-100/90 text-amber-950 text-[11px] font-bold">
                <BookOpen className="w-3 h-3 text-amber-700" />
                <span>Credit / Udhaar</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gray-100 text-gray-800 text-[11px] font-medium">
                {isOnline ? (
                  <CreditCard className="w-3 h-3 text-[#1B7F4B]" />
                ) : (
                  <Banknote className="w-3 h-3 text-[#1B7F4B]" />
                )}
                <span>{isOnline ? 'Online on Delivery' : 'Cash on Delivery'}</span>
              </span>
            )}
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                isCredit
                  ? 'bg-amber-50 text-amber-800'
                  : isPaid
                  ? 'bg-emerald-50 text-[#1B7F4B]'
                  : 'bg-amber-50 text-amber-800'
              }`}
            >
              {isCredit ? 'Udhaar (In Customer Khata)' : isPaid ? 'Paid' : 'Unpaid'}
            </span>
            {order.transactionId && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 text-[11px] font-mono font-semibold">
                Txn: {order.transactionId}
              </span>
            )}
            {order.riderName && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 text-[11px] font-semibold">
                <Truck className="w-3 h-3" />
                <span>{order.riderName}</span>
              </span>
            )}
          </div>
        </div>

        {/* Flat Itemized Strip (with English + Urdu product names) */}
        <div className="rounded-xl bg-gray-50/70 px-3 py-2.5 divide-y divide-gray-200/60">
          {order.items.map((item, idx) => (
            <div
              key={`${order.id}-${item.productId}-${idx}`}
              className="py-1.5 first:pt-0 flex items-center justify-between gap-2 text-xs"
            >
              <span className="text-gray-900 font-medium truncate">
                {item.nameEn}
                <span className="text-gray-500 ms-1.5 font-normal">
                  × {formatQtyLabel(item.qty, item.unit)}
                </span>
              </span>
              <span className="font-semibold text-gray-900 tabular-nums shrink-0">
                {formatRs(item.lineTotal)}
              </span>
            </div>
          ))}
          <div className="pt-2 flex items-center justify-between text-[11px] text-gray-500">
            <span>
              Subtotal {formatRs(order.subtotal)} · Delivery{' '}
              {order.deliveryFee + (order.urgentFee || 0) === 0
                ? 'Free'
                : formatRs(order.deliveryFee + (order.urgentFee || 0))}
            </span>
            <span className="font-semibold text-gray-700">{order.deliveryDate || order.dateKey}</span>
          </div>
        </div>

        {/* Quick Links & Rider Assignment */}
        <div className="flex flex-wrap items-center gap-2">
          {order.customerPhone && (
            <a
              href={`tel:${order.customerPhone.replace(/[^\d+]/g, '')}`}
              className="min-h-[36px] px-3 rounded-lg bg-gray-100 hover:bg-gray-200/70 text-xs font-semibold text-gray-800 inline-flex items-center gap-1.5 transition-colors"
            >
              <Phone className="w-3.5 h-3.5 text-[#1B7F4B]" />
              <span>Call</span>
            </a>
          )}
          {mapsUrl && (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[36px] px-3 rounded-lg bg-gray-100 hover:bg-gray-200/70 text-xs font-semibold text-gray-800 inline-flex items-center gap-1.5 transition-colors"
            >
              <MapPin className="w-3.5 h-3.5 text-[#1B7F4B]" />
              <span>Map</span>
            </a>
          )}

          {!readOnly && (
            <select
              aria-label={`Assign rider for ${order.orderNumber}`}
              disabled={isBusy}
              value={order.riderId || ''}
              onChange={(e) => handleAssignRider(order, e.target.value)}
              className="min-h-[36px] px-2.5 rounded-lg bg-gray-100 hover:bg-gray-200/60 text-xs font-semibold text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30 flex-1 min-w-[140px]"
            >
              <option value="">Assign Rider</option>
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
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {order.status === 'pending' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleUpdateStatus(order, 'confirmed')}
                className="min-h-[36px] px-3 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-60"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Confirm</span>
              </button>
            )}

            {order.status === 'failed' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleUpdateStatus(order, 'confirmed')}
                className="min-h-[36px] px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-60"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Re-open / Confirm</span>
              </button>
            )}

            {order.status !== 'delivered' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleUpdateStatus(order, 'delivered')}
                className="min-h-[36px] px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#1B7F4B] text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-60"
              >
                <Truck className="w-3.5 h-3.5" />
                <span>Mark Delivered</span>
              </button>
            )}

            {!isPaid && !isCredit && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleMarkPaymentPaid(order)}
                className="min-h-[36px] px-3 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-60"
              >
                <Banknote className="w-3.5 h-3.5" />
                <span>Mark Paid</span>
              </button>
            )}

            {order.status !== 'delivered' &&
              (confirmCancelId === order.id ? (
                <div className="inline-flex items-center gap-1.5 ms-auto">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleUpdateStatus(order, 'cancelled')}
                    className="min-h-[34px] px-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                  >
                    Confirm Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmCancelId(null)}
                    className="min-h-[34px] px-2.5 rounded-lg bg-gray-100 text-xs font-semibold text-gray-600"
                  >
                    No
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setConfirmCancelId(order.id)}
                  className="min-h-[36px] px-3 rounded-lg bg-red-50/70 text-red-700 hover:bg-red-100/70 text-xs font-semibold inline-flex items-center gap-1 transition disabled:opacity-60 ms-auto"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
              ))}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="bg-white px-4 sm:px-6 py-4 space-y-5">
      {/* Flat Filter Bar with Visible "Filter by Date" Overlay (Never Empty Box) */}
      <div
        className="grid grid-cols-2 gap-2.5 items-center pb-4 border-b border-gray-100"
        data-testid="admin-orders-filter-bar"
      >
        <div
          className="relative flex items-center min-h-[40px] rounded-xl bg-gray-50 hover:bg-gray-100/80 px-3 transition-colors"
          data-testid="admin-orders-date-filter"
        >
          <Calendar className="w-4 h-4 text-[#1B7F4B] shrink-0 me-2 pointer-events-none" />
          <span
            className={`text-xs sm:text-sm font-semibold truncate pointer-events-none ${
              dateFilter ? 'text-gray-900 tabular-nums' : 'text-gray-600'
            }`}
          >
            {dateFilter || 'Filter by Date'}
          </span>
          <input
            type="date"
            aria-label="Filter by Date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          {dateFilter && (
            <button
              type="button"
              onClick={() => setDateFilter('')}
              aria-label="Clear date filter"
              className="relative z-10 ms-auto w-6 h-6 rounded-md flex items-center justify-center text-gray-500 hover:bg-gray-200/80"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | OrderStatus)}
          className="w-full min-h-[40px] px-3 rounded-xl bg-gray-50 hover:bg-gray-100/80 text-xs sm:text-sm font-semibold text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30"
        >
          {STATUS_FILTERS.map((sf) => (
            <option key={sf.id} value={sf.id}>
              {sf.label}
            </option>
          ))}
        </select>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-red-700"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Dismiss error"
            className="p-1 rounded hover:bg-red-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Older Archived Date View */}
      {isOlderDateSelected ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-100">
            <div className="flex items-center gap-2">
              <Archive className="w-4 h-4 text-[#1B7F4B]" />
              <h2 className="text-base font-extrabold text-gray-900">
                Archived Orders · {dateFilter}
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-gray-100 text-xs font-bold text-gray-700 tabular-nums">
                {filteredArchivedOrders.length}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setDateFilter('')}
              className="min-h-[34px] px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-[#1B7F4B]"
            >
              Back to Today & Yesterday
            </button>
          </div>

          {archiveMeta && (
            <p className="text-xs font-medium text-gray-500">
              Total Sales:{' '}
              <span className="text-gray-900 font-bold tabular-nums">
                {formatRs(archiveMeta.totalSales)}
              </span>
            </p>
          )}

          {archiveLoading ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-28 bg-gray-100 rounded-xl" />
              <div className="h-28 bg-gray-100 rounded-xl" />
            </div>
          ) : filteredArchivedOrders.length === 0 ? (
            <div className="py-10 text-center text-sm text-gray-500">
              No archived orders found for {dateFilter}.
            </div>
          ) : (
            <div className="divide-y divide-gray-100">
              {filteredArchivedOrders.map((ord) =>
                renderOrderRow(ord, Boolean(archiveMeta?.isArchived))
              )}
            </div>
          )}
        </section>
      ) : loading ? (
        <div className="space-y-3 animate-pulse">
          <div className="h-28 bg-gray-100 rounded-xl" />
          <div className="h-28 bg-gray-100 rounded-xl" />
        </div>
      ) : (
        <div className="space-y-8">
          {upcomingDeliveryOrders.length > 0 && (
            <section aria-label="Upcoming Scheduled Deliveries">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-gray-100">
                <div className="flex items-center gap-2">
                  <h2 className="text-base sm:text-lg font-extrabold text-gray-900">
                    Upcoming Scheduled Deliveries
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-amber-50 text-xs font-bold text-amber-800 tabular-nums">
                    {upcomingDeliveryOrders.length}
                  </span>
                </div>
                <span className="text-xs font-mono text-gray-400">
                  {upcomingDeliveryOrders[0]?.deliveryDate}
                </span>
              </div>

              <div className="divide-y divide-gray-100">
                {upcomingDeliveryOrders.map((order) => renderOrderRow(order, false))}
              </div>
            </section>
          )}

          {(dateFilter === '' || dateFilter === todayKey) && (
            <section aria-label="Today's Deliveries">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-gray-100">
                <div className="flex items-center gap-2">
                  <h2 className="text-base sm:text-lg font-extrabold text-gray-900">
                    Today&apos;s Deliveries
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-xs font-bold text-[#1B7F4B] tabular-nums">
                    {todayOrders.length}
                  </span>
                </div>
                <span className="text-xs font-mono text-gray-400">{todayKey}</span>
              </div>

              {todayOrders.length === 0 ? (
                <p className="py-8 text-center text-sm text-gray-400">
                  No deliveries scheduled for today yet.
                </p>
              ) : (
                <div className="divide-y divide-gray-100">
                  {todayOrders.map((order) => renderOrderRow(order, false))}
                </div>
              )}
            </section>
          )}

          {(dateFilter === '' || dateFilter === yesterdayKey) && (
            <section aria-label="Yesterday's Deliveries">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-gray-100">
                <div className="flex items-center gap-2">
                  <h2 className="text-base sm:text-lg font-extrabold text-gray-900">
                    Yesterday&apos;s Deliveries
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-gray-100 text-xs font-bold text-gray-600 tabular-nums">
                    {yesterdayOrders.length}
                  </span>
                </div>
                <span className="text-xs font-mono text-gray-400">{yesterdayKey}</span>
              </div>

              {yesterdayOrders.length === 0 ? (
                <p className="py-8 text-center text-sm text-gray-400">
                  No deliveries from yesterday.
                </p>
              ) : (
                <div className="divide-y divide-gray-100">
                  {yesterdayOrders.map((order) => renderOrderRow(order, false))}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
