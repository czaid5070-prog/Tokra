// Flat zero-dabba Admin Orders (Page 5) with Cancel Request approval workflow and 2-day + archive lookup
import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Search,
  Truck,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  adminResolveOrderCancelRequest,
  adminUpdateOrder,
  fetchArchivedOrders,
  fetchOrdersPage,
} from '../../lib/adminApi';
import type { Order, OrderStatus, Rider } from '../../types';
import {
  buildGoogleMapsUrl,
  formatProductName,
  formatQtyLabel,
  formatRs,
  isOnlinePaymentMethod,
  splitHouseAndLandmark,
} from '../../utils/calculations';
import { getOrderStatusLabel } from '../../utils/labels';
import {
  formatArchiveDayLabel,
  getPktOrderPrefix,
  isUntouchedDefaultPrefix,
  matchesOrderSearch,
  resolveOrderPrefixDateKey,
} from '../../utils/orderSearch';
import { FlatListSkeleton } from '../ui/FlatSkeleton';

interface AdminOrdersProps {
  orders: Order[];
  riders: Rider[];
  todayKey: string;
  yesterdayKey: string;
  loading?: boolean;
  onRefresh: () => Promise<void>;
}

type OrderQuickTab = 'all' | 'pending' | 'cancel_requests' | 'delivered';

const STATUS_FILTERS: { id: 'all' | OrderStatus; label: string }[] = [
  { id: 'all', label: 'All Status' },
  { id: 'pending', label: 'Pending' },
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'delivered', label: 'Delivered' },
  { id: 'failed', label: 'Failed Delivery' },
  { id: 'cancelled', label: 'Cancelled' },
];

const STATUS_BADGE_MAP: Record<OrderStatus, string> = {
  pending: 'bg-[#F1EDE4] text-[#1E2420]',
  confirmed: 'bg-[#F1EDE4] text-[#1E2420]',
  delivered: 'bg-[#EBF2EC] text-[#2E7D32]',
  failed: 'bg-[#F9EFEF] text-[#A63A3A]',
  cancelled: 'bg-[#F9EFEF] text-[#A63A3A]',
};

function sortOrdersNewestFirst(list: Order[]): Order[] {
  return [...list].sort((a, b) => {
    const ta = typeof a.createdAt === 'string' ? a.createdAt : '';
    const tb = typeof b.createdAt === 'string' ? b.createdAt : '';
    return tb.localeCompare(ta);
  });
}

function isCancelRequestActive(o: Order): boolean {
  return Boolean(o.cancelRequested) && o.status !== 'cancelled' && o.status !== 'delivered';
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
  const [activeTab, setActiveTab] = useState<OrderQuickTab>('all');
  const [defaultPrefix, setDefaultPrefix] = useState<string>(() => getPktOrderPrefix());
  const [searchQuery, setSearchQuery] = useState<string>(() => getPktOrderPrefix());
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const archiveCacheRef = useRef<
    Map<string, { orders: Order[]; isArchived: boolean; totalSales: number }>
  >(new Map());

  const [busyId, setBusyId] = useState<string | null>(null);
  const [exitingOrderId, setExitingOrderId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [archiveLoading, setArchiveLoading] = useState<boolean>(false);
  const [archivedOrders, setArchivedOrders] = useState<Order[]>([]);
  const [archiveMeta, setArchiveMeta] = useState<{
    dateKey: string;
    isArchived: boolean;
    totalSales: number;
  } | null>(null);

  // Auto-update daily PKT order prefix at midnight PKT if admin has not typed a custom search
  useEffect(() => {
    const syncPrefix = () => {
      const nextPrefix = getPktOrderPrefix();
      setDefaultPrefix((prevPrefix) => {
        if (prevPrefix !== nextPrefix) {
          setSearchQuery((current) =>
            isUntouchedDefaultPrefix(current, prevPrefix) && current.trim() !== ''
              ? nextPrefix
              : current
          );
          return nextPrefix;
        }
        return prevPrefix;
      });
    };
    syncPrefix();
    const timer = window.setInterval(syncPrefix, 60_000);
    return () => window.clearInterval(timer);
  }, [todayKey]);

  const activeRiders = useMemo(() => riders.filter((r) => r.active), [riders]);
  const isSearchActive = !isUntouchedDefaultPrefix(searchQuery, defaultPrefix);

  const searchArchiveDateKey = useMemo(() => {
    if (!isSearchActive) return '';
    const resolved = resolveOrderPrefixDateKey(searchQuery, todayKey);
    return resolved && resolved < yesterdayKey ? resolved : '';
  }, [isSearchActive, searchQuery, todayKey, yesterdayKey]);

  const targetOlderDateKey = useMemo(() => {
    if (dateFilter && dateFilter < yesterdayKey) return dateFilter;
    return searchArchiveDateKey;
  }, [dateFilter, yesterdayKey, searchArchiveDateKey]);

  const isOlderDateSelected = Boolean(targetOlderDateKey);

  useEffect(() => {
    if (!targetOlderDateKey) {
      setArchivedOrders([]);
      setArchiveMeta(null);
      setArchiveLoading(false);
      return;
    }

    const cached = archiveCacheRef.current.get(targetOlderDateKey);
    if (cached) {
      setArchivedOrders(cached.orders);
      setArchiveMeta({
        dateKey: targetOlderDateKey,
        isArchived: cached.isArchived,
        totalSales: cached.totalSales,
      });
      setArchiveLoading(false);
      return;
    }

    let cancelled = false;
    setArchiveLoading(true);

    const loadOlderDate = async () => {
      try {
        const archiveDays = await fetchArchivedOrders(targetOlderDateKey);
        if (cancelled) return;
        const archive = archiveDays[0];
        if (archive && Array.isArray(archive.orders) && archive.orders.length > 0) {
          const sorted = sortOrdersNewestFirst(archive.orders);
          archiveCacheRef.current.set(targetOlderDateKey, {
            orders: sorted,
            isArchived: true,
            totalSales: archive.totalSales,
          });
          setArchivedOrders(sorted);
          setArchiveMeta({
            dateKey: targetOlderDateKey,
            isArchived: true,
            totalSales: archive.totalSales,
          });
          return;
        }
        const page = await fetchOrdersPage({ dateKey: targetOlderDateKey, pageSize: 100, offset: 0 });
        if (cancelled) return;
        const list = sortOrdersNewestFirst(page.orders);
        const computedSales = list
          .filter((o) => o.status !== 'cancelled' && o.status !== 'failed')
          .reduce((sum, o) => sum + o.total, 0);
        archiveCacheRef.current.set(targetOlderDateKey, {
          orders: list,
          isArchived: false,
          totalSales: computedSales,
        });
        setArchivedOrders(list);
        setArchiveMeta({
          dateKey: targetOlderDateKey,
          isArchived: false,
          totalSales: computedSales,
        });
      } catch (err) {
        if (!cancelled) {
          setActionError(err instanceof Error ? err.message : 'Failed to load archived orders.');
          setArchivedOrders([]);
          setArchiveMeta({ dateKey: targetOlderDateKey, isArchived: true, totalSales: 0 });
        }
      } finally {
        if (!cancelled) setArchiveLoading(false);
      }
    };

    void loadOlderDate();
    return () => {
      cancelled = true;
    };
  }, [targetOlderDateKey]);

  const cancelRequestCount = useMemo(
    () => orders.filter((o) => isCancelRequestActive(o)).length,
    [orders]
  );

  const pendingCount = useMemo(
    () => orders.filter((o) => o.status === 'pending').length,
    [orders]
  );

  const handleSelectStatusFilter = (nextStatus: 'all' | OrderStatus) => {
    setStatusFilter(nextStatus);
    if (nextStatus === 'all') setActiveTab('all');
    else if (nextStatus === 'pending') setActiveTab('pending');
    else if (nextStatus === 'delivered') setActiveTab('delivered');
    else setActiveTab('all');
  };

  const handleSelectQuickTab = (tab: OrderQuickTab) => {
    setActiveTab(tab);
    if (tab === 'pending') setStatusFilter('pending');
    else if (tab === 'delivered') setStatusFilter('delivered');
    else setStatusFilter('all');
  };

  const matchesFilters = (o: Order) => {
    if (!matchesOrderSearch(o, searchQuery, defaultPrefix)) return false;
    if (statusFilter !== 'all' && o.status !== statusFilter) return false;
    if (activeTab === 'pending') return o.status === 'pending';
    if (activeTab === 'delivered') return o.status === 'delivered';
    if (activeTab === 'cancel_requests') return isCancelRequestActive(o);
    return true;
  };

  const effectiveDeliveryDate = (o: Order) => o.deliveryDate || o.dateKey;

  const upcomingDeliveryOrders = useMemo(
    () =>
      sortOrdersNewestFirst(
        orders.filter(
          (o) =>
            effectiveDeliveryDate(o) > todayKey &&
            (dateFilter === '' || effectiveDeliveryDate(o) === dateFilter) &&
            matchesFilters(o)
        )
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orders, todayKey, dateFilter, statusFilter, activeTab, searchQuery, defaultPrefix]
  );

  const todayOrders = useMemo(
    () =>
      sortOrdersNewestFirst(
        orders.filter((o) => effectiveDeliveryDate(o) === todayKey && matchesFilters(o))
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orders, todayKey, statusFilter, activeTab, searchQuery, defaultPrefix]
  );

  const yesterdayOrders = useMemo(
    () =>
      sortOrdersNewestFirst(
        orders.filter((o) => effectiveDeliveryDate(o) === yesterdayKey && matchesFilters(o))
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orders, yesterdayKey, statusFilter, activeTab, searchQuery, defaultPrefix]
  );

  const filteredArchivedOrders = useMemo(
    () => archivedOrders.filter((o) => matchesFilters(o)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [archivedOrders, statusFilter, activeTab, searchQuery, defaultPrefix]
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

  const handleResolveCancelRequest = async (order: Order, action: 'approve' | 'keep') => {
    setBusyId(order.id);
    setActionError(null);
    try {
      await adminResolveOrderCancelRequest(order.id, action);
      setExitingOrderId(order.id);
      await new Promise((resolve) => window.setTimeout(resolve, 180));
      await onRefresh();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to resolve cancellation request.'
      );
    } finally {
      setExitingOrderId(null);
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
    const hasCancelReq = isCancelRequestActive(order);
    const { houseAddress, landmark } = splitHouseAndLandmark(order.houseNo);
    const mapsUrl =
      order.lat != null && order.lng != null ? buildGoogleMapsUrl(order.lat, order.lng) : null;
    const slotText =
      order.deliverySlot === 'urgent'
        ? 'Urgent (9 AM – 5 PM · 45–60m)'
        : order.deliverySlot === 'evening'
        ? 'Evening (3 PM – 5 PM)'
        : 'Morning (10 AM – 1 PM)';

    return (
      <article
        key={order.id}
        className={`py-4 space-y-3 bg-[#F8F6F0] lg:border-b lg:border-[#E4DFD3] ${
          exitingOrderId === order.id ? 'tokra-row-exit' : ''
        }`}
      >
        {/* Top Row: Order # + Status + Total */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-xs font-extrabold text-[#1E2420]">
                #{order.orderNumber}
              </span>
              {hasCancelReq ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F9EFEF] text-[#A63A3A] text-[11px] font-bold">
                  Cancel Requested
                </span>
              ) : (
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                    STATUS_BADGE_MAP[order.status] ?? STATUS_BADGE_MAP.pending
                  }`}
                >
                  {getOrderStatusLabel(order.status)}
                </span>
              )}
              {order.isUrgent && (
                <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[#F9EFEF] text-[#A63A3A] text-[10px] font-bold">
                  <Zap className="w-3 h-3" />
                  <span>Urgent</span>
                </span>
              )}
            </div>
            <p className="text-sm font-bold text-[#1E2420] mt-1 truncate">
              {order.customerName}
              {order.customerPhone ? (
                <span className="font-normal text-xs text-[#5B635D] ms-1.5 tabular-nums">
                  · {order.customerPhone}
                </span>
              ) : null}
            </p>
          </div>

          <div className="text-end shrink-0">
            <div className="text-base font-extrabold text-[#2E7D32] tabular-nums">
              {formatRs(order.total)}
            </div>
            <div className="text-[11px] text-[#5B635D]">{slotText}</div>
          </div>
        </div>

        {/* Cancel Request Banner & Direct Approve/Keep Actions (Page 5) */}
        {hasCancelReq && (
          <div className="border-l-2 border-[#A63A3A] pl-3 py-1 space-y-2.5">
            <div className="text-xs text-[#1E2420]">
              <span className="font-bold text-[#A63A3A] uppercase tracking-wide text-[10px] block">
                Customer Reason
              </span>
              <p className="mt-0.5 text-[#1E2420] font-medium">
                {order.cancelReason || 'Customer requested order cancellation.'}
              </p>
            </div>
            {!readOnly && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleResolveCancelRequest(order, 'approve')}
                  className="min-h-[36px] px-3.5 rounded-full bg-[#A63A3A] hover:bg-[#8E2F2F] text-[#F8F6F0] text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-60"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Approve Cancel</span>
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleResolveCancelRequest(order, 'keep')}
                  className="min-h-[36px] px-3.5 rounded-full border border-[#E4DFD3] hover:border-[#CFC8B8] text-[#1E2420] text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-60"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#2E7D32]" />
                  <span>Keep Order</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Address, Note & Payment Metadata */}
        <div className="space-y-1.5 text-xs text-[#5B635D]">
          {(houseAddress || landmark) && (
            <p className="flex items-start gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#2E7D32] shrink-0 mt-0.5" />
              <span className="break-words">
                {houseAddress}
                {landmark ? ` (${landmark})` : ''}
              </span>
            </p>
          )}
          {order.note && (
            <p className="border-l-2 border-[#1E2420] pl-2.5 py-0.5 text-[11px] text-[#1E2420]">
              <span className="font-semibold">Note:</span> {order.note}
            </p>
          )}
          {order.status === 'failed' && order.failedReason && (
            <p className="border-l-2 border-[#A63A3A] pl-2.5 py-0.5 text-[11px] text-[#A63A3A] flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                <span className="font-bold">Failed Reason:</span> {order.failedReason}
              </span>
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {isCredit ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F1EDE4] text-[#1E2420] text-[11px] font-semibold">
                <BookOpen className="w-3 h-3 text-[#1E2420]" />
                <span>Credit / Udhaar</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[#E4DFD3] text-[#5B635D] text-[11px] font-medium">
                {isOnline ? (
                  <CreditCard className="w-3 h-3 text-[#2E7D32]" />
                ) : (
                  <Banknote className="w-3 h-3 text-[#2E7D32]" />
                )}
                <span>{isOnline ? 'Online on Delivery' : 'COD'}</span>
              </span>
            )}
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                isCredit
                  ? 'bg-[#F1EDE4] text-[#1E2420]'
                  : isPaid
                  ? 'bg-[#EBF2EC] text-[#2E7D32]'
                  : 'bg-[#F1EDE4] text-[#1E2420]'
              }`}
            >
              {isCredit ? 'Udhaar' : isPaid ? 'Paid' : 'Unpaid'}
            </span>
            {order.transactionId && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-[#E4DFD3] text-[#5B635D] text-[11px] font-mono font-semibold">
                Txn: {order.transactionId}
              </span>
            )}
            {order.riderName && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EBF2EC] text-[#2E7D32] text-[11px] font-semibold">
                <Truck className="w-3 h-3" />
                <span>{order.riderName}</span>
              </span>
            )}
          </div>
        </div>

        {/* Borderless Hairline Itemized List */}
        <div className="border-t border-b border-[#E4DFD3] py-2 divide-y divide-[#E4DFD3]">
          {order.items.map((item, idx) => (
            <div
              key={`${order.id}-${item.productId}-${idx}`}
              className="py-1 first:pt-0 flex items-center justify-between gap-2 text-xs"
            >
              <span className="text-[#1E2420] font-medium truncate">
                {formatProductName(item.nameEn)}
                <span className="text-[#5B635D] ms-1.5 font-normal">
                  × {formatQtyLabel(item.qty, item.unit)}
                </span>
              </span>
              <span className="font-semibold text-[#1E2420] tabular-nums shrink-0">
                {formatRs(item.lineTotal)}
              </span>
            </div>
          ))}
          <div className="pt-1.5 flex items-center justify-between text-[11px] text-[#5B635D]">
            <span>
              Subtotal {formatRs(order.subtotal)} · Delivery{' '}
              {order.deliveryFee + (order.urgentFee || 0) === 0
                ? 'Free'
                : formatRs(order.deliveryFee + (order.urgentFee || 0))}
            </span>
            <span className="font-semibold text-[#5B635D]">{order.deliveryDate || order.dateKey}</span>
          </div>
        </div>

        {/* Quick Links & Rider Assignment */}
        <div className="flex flex-wrap items-center gap-2">
          {order.customerPhone && (
            <a
              href={`tel:${order.customerPhone.replace(/[^\d+]/g, '')}`}
              className="min-h-[36px] px-3 rounded-full border border-[#E4DFD3] hover:border-[#CFC8B8] text-xs font-semibold text-[#1E2420] inline-flex items-center gap-1.5 transition-colors"
            >
              <Phone className="w-3.5 h-3.5 text-[#2E7D32]" />
              <span>Call</span>
            </a>
          )}
          {mapsUrl && (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[36px] px-3 rounded-full border border-[#E4DFD3] hover:border-[#CFC8B8] text-xs font-semibold text-[#1E2420] inline-flex items-center gap-1.5 transition-colors"
            >
              <MapPin className="w-3.5 h-3.5 text-[#2E7D32]" />
              <span>Map</span>
            </a>
          )}

          {!readOnly && (
            <select
              aria-label={`Assign rider for ${order.orderNumber}`}
              disabled={isBusy}
              value={order.riderId || ''}
              onChange={(e) => handleAssignRider(order, e.target.value)}
              className="min-h-[36px] px-2.5 border-b border-[#E4DFD3] bg-transparent text-xs font-semibold text-[#1E2420] focus:outline-none focus:border-[#2E7D32] flex-1 min-w-[140px]"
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
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {order.status === 'pending' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleUpdateStatus(order, 'confirmed')}
                className="min-h-[36px] px-3.5 rounded-full bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-60"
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
                className="min-h-[36px] px-3.5 rounded-full bg-[#1E2420] hover:bg-[#1E2420] text-[#F8F6F0] text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-60"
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
                className="min-h-[36px] px-3.5 rounded-full bg-[#EBF2EC] hover:bg-[#EBF2EC] text-[#2E7D32] text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-60"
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
                className="min-h-[36px] px-3.5 rounded-full border border-[#E4DFD3] hover:border-[#2E7D32] text-[#1E2420] text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-60"
              >
                <Banknote className="w-3.5 h-3.5 text-[#2E7D32]" />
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
                    className="min-h-[34px] px-3 rounded-full bg-[#A63A3A] hover:bg-[#8E2F2F] text-[#F8F6F0] text-xs font-semibold"
                  >
                    Confirm Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmCancelId(null)}
                    className="min-h-[34px] px-2.5 rounded-full border border-[#E4DFD3] text-xs font-semibold text-[#5B635D]"
                  >
                    No
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setConfirmCancelId(order.id)}
                  className="min-h-[36px] px-3 rounded-full text-[#A63A3A] hover:bg-[#F9EFEF] text-xs font-semibold inline-flex items-center gap-1 transition disabled:opacity-60 ms-auto"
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
    <div className="bg-[#F8F6F0] py-3 space-y-5">
      {/* Page Header */}
      <div className="pb-3 border-b border-[#E4DFD3]">
        <p className="text-[11px] font-bold uppercase tracking-wider text-[#2E7D32]">
          Tokra Admin
        </p>
        <div className="flex items-baseline justify-between gap-2 mt-0.5">
          <h2 className="text-[20px] sm:text-2xl font-extrabold text-[#1E2420]">Orders</h2>
          <span className="text-xs font-semibold text-[#5B635D] tabular-nums shrink-0">
            {orders.length} active
          </span>
        </div>
      </div>

      {/* Order Search + Hairline Date & Status Filters */}
      <div className="space-y-3 pb-3 border-b border-[#E4DFD3]" data-testid="admin-orders-filter-bar">
        <div className="relative flex items-center min-h-[40px] rounded-xl bg-[#FFFFFF] border border-[#E4DFD3] px-3 focus-within:border-[#2E7D32] transition-colors">
          <Search className="w-4 h-4 text-[#2E7D32] shrink-0 me-2" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search order ID, name, or phone..."
            aria-label="Search orders by ID, customer name, or phone"
            data-testid="admin-orders-search-input"
            className="w-full bg-transparent text-xs sm:text-sm font-semibold text-[#1E2420] placeholder:text-[#8A928C] placeholder:font-normal focus:outline-none py-1.5"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                searchInputRef.current?.focus();
              }}
              aria-label="Clear order search"
              data-testid="admin-orders-search-clear"
              className="ms-1.5 w-6 h-6 rounded-full flex items-center justify-center text-[#5B635D] hover:bg-[#F1EDE4] shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 items-center">
          <div
            className="relative flex items-center min-h-[38px] border-b border-[#E4DFD3] pb-1"
            data-testid="admin-orders-date-filter"
          >
            <Calendar className="w-4 h-4 text-[#2E7D32] shrink-0 me-2 pointer-events-none" />
            <span
              className={`text-xs sm:text-sm font-semibold truncate pointer-events-none ${
                dateFilter ? 'text-[#1E2420] tabular-nums' : 'text-[#5B635D]'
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
                className="relative z-10 ms-auto w-6 h-6 rounded-full flex items-center justify-center text-[#5B635D] hover:bg-[#F1EDE4]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            aria-label="Filter by status"
            data-testid="admin-orders-status-select"
            value={statusFilter}
            onChange={(e) => handleSelectStatusFilter(e.target.value as 'all' | OrderStatus)}
            className="w-full min-h-[38px] pb-1 border-b border-[#E4DFD3] bg-transparent text-xs sm:text-sm font-semibold text-[#1E2420] focus:outline-none focus:border-[#2E7D32]"
          >
            {STATUS_FILTERS.map((sf) => (
              <option key={sf.id} value={sf.id}>
                {sf.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Underline Quick Filter Tabs: All | Pending | Cancel Requests | Delivered */}
      <div className="flex items-center gap-4 border-b border-[#E4DFD3] overflow-x-auto whitespace-nowrap no-scrollbar -mx-1 px-1">
        {(
          [
            { id: 'all', label: 'All', count: 0 },
            { id: 'pending', label: 'Pending', count: pendingCount },
            { id: 'cancel_requests', label: 'Cancel Requests', count: cancelRequestCount },
            { id: 'delivered', label: 'Delivered', count: 0 },
          ] as { id: OrderQuickTab; label: string; count: number }[]
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSelectQuickTab(tab.id)}
              className={`shrink-0 pb-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors inline-flex items-center gap-1.5 ${
                isActive
                  ? 'border-[#2E7D32] text-[#2E7D32]'
                  : 'border-transparent text-[#5B635D] hover:text-[#1E2420]'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                    tab.id === 'cancel_requests'
                      ? 'bg-[#F9EFEF] text-[#A63A3A]'
                      : 'bg-[#EBF2EC] text-[#2E7D32]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {actionError && (
        <div
          role="alert"
          className="tokra-toast-in border-l-2 border-[#A63A3A] pl-3 py-1.5 flex items-center justify-between gap-2 text-xs font-semibold text-[#A63A3A]"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Dismiss error"
            className="p-1 text-[#5B635D] hover:text-[#A63A3A]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Older Archived Date View (Targeted Single-Day Archive Uncompression) */}
      {isOlderDateSelected ? (
        <section className="space-y-3" data-testid="admin-archived-day-section">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E4DFD3]">
            <div className="flex flex-wrap items-center gap-2">
              <Archive className="w-4 h-4 text-[#2E7D32]" />
              <h3 className="text-base font-extrabold text-[#1E2420]">
                Archived · {formatArchiveDayLabel(targetOlderDateKey)}
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-[#EBF2EC] text-xs font-bold text-[#2E7D32] tabular-nums">
                {filteredArchivedOrders.length}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setDateFilter('');
                if (searchArchiveDateKey) setSearchQuery(defaultPrefix);
              }}
              className="min-h-[34px] px-3 rounded-full bg-[#EBF2EC] hover:bg-[#EBF2EC] text-xs font-semibold text-[#2E7D32]"
            >
              Back to Today &amp; Yesterday
            </button>
          </div>

          {archiveMeta && (
            <p className="text-xs font-medium text-[#5B635D]">
              Date: <span className="font-mono text-[#1E2420]">{targetOlderDateKey}</span> · Total Sales:{' '}
              <span className="text-[#1E2420] font-bold tabular-nums">
                {formatRs(archiveMeta.totalSales)}
              </span>
            </p>
          )}

          {archiveLoading ? (
            <FlatListSkeleton rows={3} />
          ) : filteredArchivedOrders.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#5B635D]">
              No matching archived orders found for {formatArchiveDayLabel(targetOlderDateKey)}.
            </div>
          ) : (
            <div className="divide-y divide-[#E4DFD3] lg:grid lg:grid-cols-2 lg:gap-x-8 lg:divide-y-0">
              {filteredArchivedOrders.map((ord) =>
                renderOrderRow(ord, Boolean(archiveMeta?.isArchived))
              )}
            </div>
          )}
        </section>
      ) : loading ? (
        <FlatListSkeleton rows={4} />
      ) : (
        <div key={activeTab} className="tokra-tab-panel space-y-7">
          {upcomingDeliveryOrders.length > 0 && (
            <section aria-label="Upcoming Scheduled Deliveries">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E4DFD3]">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm sm:text-base font-extrabold text-[#1E2420]">
                    Upcoming Scheduled Deliveries
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-[#F1EDE4] text-xs font-bold text-[#1E2420] tabular-nums">
                    {upcomingDeliveryOrders.length}
                  </span>
                </div>
                <span className="text-xs font-mono text-[#5B635D]">
                  {upcomingDeliveryOrders[0]?.deliveryDate}
                </span>
              </div>

              <div className="divide-y divide-[#E4DFD3] lg:grid lg:grid-cols-2 lg:gap-x-8 lg:divide-y-0">
                {upcomingDeliveryOrders.map((order) => renderOrderRow(order, false))}
              </div>
            </section>
          )}

          {(dateFilter === '' || dateFilter === todayKey) && (
            <section aria-label="Today's Deliveries">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E4DFD3]">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm sm:text-base font-extrabold text-[#1E2420]">
                    Today&apos;s Deliveries
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-[#EBF2EC] text-xs font-bold text-[#2E7D32] tabular-nums">
                    {todayOrders.length}
                  </span>
                </div>
                <span className="text-xs font-mono text-[#5B635D]">{todayKey}</span>
              </div>

              {todayOrders.length === 0 ? (
                <p className="py-8 text-center text-sm text-[#5B635D]">
                  {activeTab === 'cancel_requests'
                    ? 'No cancellation requests today.'
                    : 'No deliveries scheduled for today yet.'}
                </p>
              ) : (
                <div className="divide-y divide-[#E4DFD3] lg:grid lg:grid-cols-2 lg:gap-x-8 lg:divide-y-0">
                  {todayOrders.map((order) => renderOrderRow(order, false))}
                </div>
              )}
            </section>
          )}

          {(dateFilter === '' || dateFilter === yesterdayKey) && (
            <section aria-label="Yesterday's Deliveries">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E4DFD3]">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm sm:text-base font-extrabold text-[#1E2420]">
                    Yesterday&apos;s Deliveries
                  </h3>
                  <span className="px-2 py-0.5 rounded-full border border-[#E4DFD3] text-xs font-bold text-[#5B635D] tabular-nums">
                    {yesterdayOrders.length}
                  </span>
                </div>
                <span className="text-xs font-mono text-[#5B635D]">{yesterdayKey}</span>
              </div>

              {yesterdayOrders.length === 0 ? (
                <p className="py-8 text-center text-sm text-[#5B635D]">
                  {activeTab === 'cancel_requests'
                    ? 'No cancellation requests from yesterday.'
                    : 'No deliveries from yesterday.'}
                </p>
              ) : (
                <div className="divide-y divide-[#E4DFD3] lg:grid lg:grid-cols-2 lg:gap-x-8 lg:divide-y-0">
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
