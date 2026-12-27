// Pages 3 & 4 - 100% Flat "Your Orders" (My Orders | Track Order) with 5-Step Live Timeline & Order Cancellation Request
import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Banknote,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  Hash,
  Lock,
  MapPin,
  Phone,
  RotateCcw,
  ShoppingBag,
  Sprout,
  Target,
  Zap,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import {
  changeCustomerPassword,
  fetchCustomerOrders,
  fetchOrderById,
  requestOrderCancellation,
  trackOrderByNumberAndPhone,
} from '../lib/apiService';
import type { BusinessSettings, LocalOrderRecord, Order, OrderStatus, Product } from '../types';
import {
  formatProductName,
  formatQtyLabel,
  formatRs,
  getDeliverySlotDisplayLabel,
  getPaymentMethodDisplayLabel,
  getTodayDateKey,
  getYesterdayDateKey,
  isOnlinePaymentMethod,
  normalizePakistaniPhone,
  splitHouseAndLandmark,
} from '../utils/calculations';
import { getOrderStatusLabel } from '../utils/labels';
import OnlinePaymentDetailsCard from './OnlinePaymentDetailsCard';

interface OrderHistoryPageProps {
  products: Product[];
  settings: BusinessSettings;
  onRepeatToCart: () => void;
  onBackToShop?: () => void;
}

const STATUS_BADGE_STYLES: Record<OrderStatus, string> = {
  pending: 'bg-amber-50 text-amber-800',
  confirmed: 'bg-[#E8F5EE] text-[#0D6E3E]',
  delivered: 'bg-[#E8F5EE] text-[#0D6E3E]',
  failed: 'bg-red-50 text-[#C62828]',
  cancelled: 'bg-red-50 text-[#C62828]',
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
    cancelRequested: Boolean(o.cancelRequested),
    cancelReason: o.cancelReason || '',
    dateKey: o.dateKey,
    createdAtIso: typeof o.createdAt === 'string' ? o.createdAt : `${o.dateKey}T00:00:00.000Z`,
  };
}

function buildTimelineSteps(order: LocalOrderRecord & { riderId?: string; riderName?: string }) {
  const st = order.status;
  const hasRider = Boolean(order.riderId || order.riderName);
  const isDelivered = st === 'delivered';
  const isConfirmed = st === 'confirmed' || isDelivered;
  const slotLabel = getDeliverySlotDisplayLabel(order.deliverySlot);

  type StepState = 'done' | 'active' | 'pending';
  const s1: StepState = 'done';
  const s2: StepState = isConfirmed ? 'done' : 'active';
  const s3: StepState = isDelivered ? 'done' : isConfirmed ? (hasRider ? 'done' : 'active') : 'pending';
  const s4: StepState = isDelivered ? 'done' : hasRider ? 'active' : 'pending';
  const s5: StepState = isDelivered ? 'done' : 'pending';

  return [
    {
      label: 'Order Placed',
      sub: `${order.dateKey} · Received`,
      state: s1,
    },
    {
      label: 'Confirmed by Store',
      sub: isConfirmed ? 'Approved' : 'Awaiting store confirmation',
      state: s2,
    },
    {
      label: 'Preparing / Packing',
      sub: isConfirmed ? `In Progress · ${slotLabel}` : `Expected ${slotLabel}`,
      state: s3,
    },
    {
      label: 'Out with Rider',
      sub: hasRider ? `Assigned to ${order.riderName || 'Tokra Rider'}` : `Expected ${slotLabel}`,
      state: s4,
    },
    {
      label: 'Delivered',
      sub: isDelivered ? 'Completed' : 'Expected upon arrival',
      state: s5,
    },
  ];
}

export const OrderHistoryPage: React.FC<OrderHistoryPageProps> = ({
  products,
  settings,
  onRepeatToCart,
  onBackToShop,
}) => {
  const { role, user, updateSessionFromAuth } = useAuth();
  const { orderHistory, loadRepeatOrder, updateLocalOrderStatus } = useCart();

  const [activeTab, setActiveTab] = useState<'my_orders' | 'track_order'>('my_orders');
  const [serverOrders, setServerOrders] = useState<LocalOrderRecord[]>([]);
  const [ordersLoadError, setOrdersLoadError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  // Track Order & Cancel Request state (Page 4)
  const [trackOrderNum, setTrackOrderNum] = useState('');
  const [trackPhone, setTrackPhone] = useState('');
  const [trackBusy, setTrackBusy] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [activeTrackedOrder, setActiveTrackedOrder] = useState<
    (LocalOrderRecord & { riderId?: string; riderName?: string }) | null
  >(null);

  const [cancelReason, setCancelReason] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelSuccess, setCancelSuccess] = useState<string | null>(null);

  const [expandedPaymentIds, setExpandedPaymentIds] = useState<Record<string, boolean>>({});
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  const todayKey = getTodayDateKey();
  const yesterdayKey = getYesterdayDateKey();

  useEffect(() => {
    if (role !== 'customer') {
      setServerOrders([]);
      setOrdersLoadError(null);
      return;
    }
    let cancelled = false;
    setOrdersLoadError(null);
    fetchCustomerOrders(true)
      .then((list) => {
        if (!cancelled) setServerOrders(list.map(orderToLocalRecord));
      })
      .catch((err) => {
        if (!cancelled) {
          setOrdersLoadError(
            err instanceof Error && err.message
              ? err.message
              : 'Could not load your saved account orders right now. Please refresh.'
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [role]);

  useEffect(() => {
    const active = orderHistory
      .filter((o) => o.status !== 'delivered' && o.status !== 'cancelled' && o.status !== 'failed')
      .slice(0, 5);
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
    if (activeTrackedOrder) {
      const existing = map.get(activeTrackedOrder.id);
      map.set(activeTrackedOrder.id, existing ? { ...existing, ...activeTrackedOrder } : activeTrackedOrder);
    }
    return Array.from(map.values()).sort((a, b) =>
      String(b.createdAtIso || b.dateKey).localeCompare(String(a.createdAtIso || a.dateKey))
    );
  }, [orderHistory, serverOrders, activeTrackedOrder]);

  const recentOrders = useMemo(
    () => combinedOrders.filter((o) => o.dateKey >= yesterdayKey || o.deliveryDate >= yesterdayKey),
    [combinedOrders, yesterdayKey]
  );
  const olderArchivedOrders = useMemo(
    () => combinedOrders.filter((o) => o.dateKey < yesterdayKey && o.deliveryDate < yesterdayKey),
    [combinedOrders, yesterdayKey]
  );
  const displayedOrders = showArchived || recentOrders.length === 0 ? combinedOrders : recentOrders;

  const handleTrackOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setTrackError(null);
    setCancelError(null);
    setCancelSuccess(null);
    const numClean = trackOrderNum.trim();
    const phoneNorm = normalizePakistaniPhone(trackPhone);
    if (!numClean) {
      setTrackError('Please enter your order number (e.g. TK-1225-0001).');
      return;
    }
    if (!/^03\d{9}$/.test(phoneNorm)) {
      setTrackError('Please enter the 11-digit phone number used for this order.');
      return;
    }
    setTrackBusy(true);
    try {
      const res = await trackOrderByNumberAndPhone({ orderNumber: numClean, phone: phoneNorm });
      const rec = {
        ...orderToLocalRecord(res.order),
        riderId: res.order.riderId,
        riderName: res.order.riderName,
      };
      setActiveTrackedOrder(rec);
      setTrackPhone(phoneNorm);
    } catch (err) {
      setTrackError(err instanceof Error ? err.message : 'Order not found.');
    } finally {
      setTrackBusy(false);
    }
  };

  const openOrderInTracker = (ord: LocalOrderRecord) => {
    setActiveTrackedOrder(ord);
    setTrackOrderNum(ord.orderNumber.replace(/^#/, ''));
    setTrackPhone(ord.customerPhone || '');
    setCancelReason('');
    setCancelError(null);
    setCancelSuccess(null);
    setActiveTab('track_order');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmitCancelRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTrackedOrder) return;
    setCancelError(null);
    setCancelSuccess(null);
    const trimmed = cancelReason.trim();
    if (trimmed.length < 3) {
      setCancelError('Please provide a valid reason for cancellation.');
      return;
    }
    setCancelBusy(true);
    try {
      const res = await requestOrderCancellation({
        orderId: activeTrackedOrder.id,
        orderNumber: activeTrackedOrder.orderNumber,
        phone: trackPhone || activeTrackedOrder.customerPhone,
        reason: trimmed,
      });
      const updated = {
        ...activeTrackedOrder,
        ...(res.order ? orderToLocalRecord(res.order) : {}),
        cancelRequested: true,
        cancelReason: trimmed,
      };
      setActiveTrackedOrder(updated);
      setServerOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      setCancelReason('');
      setCancelSuccess('Cancellation request submitted. Your order will remain pending until Admin reviews it.');
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Could not submit cancellation request.');
    } finally {
      setCancelBusy(false);
    }
  };

  const togglePaymentDetails = (orderId: string) => {
    setExpandedPaymentIds((prev) => ({
      ...prev,
      [orderId]: !prev[orderId],
    }));
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);
    if (newPassword.length < 8) {
      setPwError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwError('New passwords do not match.');
      return;
    }
    setPwBusy(true);
    try {
      const res = await changeCustomerPassword({ currentPassword, newPassword });
      if (res.token && user) {
        updateSessionFromAuth({ token: res.token, user });
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwSuccess('Password updated successfully.');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Failed to update password.');
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div
      data-testid="your-orders-page"
      className="max-w-xl mx-auto bg-white rounded-2xl border border-[#E5E7EB] pt-5 pb-10 px-4 sm:px-6 space-y-5"
    >
      {/* Page Header */}
      <div className="space-y-2">
        {onBackToShop && (
          <button
            type="button"
            onClick={onBackToShop}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0D6E3E] hover:text-[#0A5A32]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Shop</span>
          </button>
        )}
        <div className="flex items-center gap-3">
          <img
            src="/tokra-icon.png"
            alt={settings.businessNameEn || 'Tokra'}
            width={36}
            height={36}
            className="w-9 h-9 object-contain shrink-0 select-none"
          />
          <div>
            <h1 className="text-2xl font-extrabold text-gray-950 tracking-tight leading-tight">
              {activeTab === 'my_orders' ? 'Your Orders' : 'Track Order'}
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
              {activeTab === 'my_orders'
                ? 'Recent & archived order history'
                : 'Track your live order status or view progress'}
            </p>
          </div>
        </div>
      </div>

      {/* Underline Tab Bar: My Orders | Track Order */}
      <div className="grid grid-cols-2 border-b border-[#E5E7EB]">
        <button
          type="button"
          onClick={() => setActiveTab('my_orders')}
          className={`pb-3 text-sm font-bold text-center transition-colors border-b-2 -mb-px ${
            activeTab === 'my_orders'
              ? 'border-[#0D6E3E] text-[#0D6E3E]'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          My Orders
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('track_order')}
          className={`pb-3 text-sm font-bold text-center transition-colors border-b-2 -mb-px ${
            activeTab === 'track_order'
              ? 'border-[#0D6E3E] text-[#0D6E3E]'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          Track Order
        </button>
      </div>

      {activeTab === 'my_orders' ? (
        <div key="tab-my-orders" className="space-y-4 tokra-tab-panel">
          {ordersLoadError && (
            <div role="alert" className="py-2.5 px-3 rounded-lg bg-red-50 text-xs font-semibold text-[#C62828]">
              {ordersLoadError}
            </div>
          )}

          {displayedOrders.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <div className="w-14 h-14 rounded-full bg-[#E8F5EE] text-[#0D6E3E] flex items-center justify-center mx-auto">
                <ShoppingBag className="w-7 h-7" />
              </div>
              <h2 className="text-base font-bold text-gray-900">No orders found yet</h2>
              <p className="text-sm text-gray-500 max-w-xs mx-auto">
                Orders you place will appear here, or switch to Track Order to look up a guest order.
              </p>
              {onBackToShop && (
                <button
                  type="button"
                  onClick={onBackToShop}
                  className="mt-2 inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#0D6E3E] text-white text-sm font-bold hover:bg-[#0A5A32] transition-colors"
                >
                  <Sprout className="w-4 h-4" />
                  <span>Browse Fresh Produce</span>
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-[#E5E7EB]">
              {displayedOrders.map((ord) => {
                const isOnline = isOnlinePaymentMethod(ord.paymentMethod);
                const isPaymentExpanded = Boolean(expandedPaymentIds[ord.id]);
                const methodLabel = getPaymentMethodDisplayLabel(ord.paymentMethod);
                const { houseAddress, landmark } = splitHouseAndLandmark(ord.houseNo);
                const dayBadge =
                  ord.dateKey === todayKey
                    ? 'Today'
                    : ord.dateKey === yesterdayKey
                    ? 'Yesterday'
                    : '';
                const canRequestCancel =
                  (ord.status === 'pending' || ord.status === 'confirmed') && !ord.cancelRequested;

                return (
                  <article key={ord.id} className="py-5 first:pt-2 space-y-3.5">
                    {/* Header row */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-extrabold text-gray-950 font-mono">
                            {formatDisplayOrderNumber(ord.orderNumber)}
                          </span>
                          {dayBadge && (
                            <span className="text-xs font-medium text-gray-400">{dayBadge}</span>
                          )}
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                              ord.cancelRequested
                                ? 'bg-red-50 text-[#C62828]'
                                : STATUS_BADGE_STYLES[ord.status] ?? 'bg-gray-100 text-gray-700'
                            }`}
                          >
                            {ord.cancelRequested ? 'Cancel Requested' : getOrderStatusLabel(ord.status)}
                          </span>
                          {ord.isUrgent && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FFF7ED] border border-[#F97316]/30 px-2 py-0.5 text-[11px] font-bold text-[#EA580C]">
                              <Zap className="w-3 h-3 text-[#F97316]" />
                              Urgent Express
                            </span>
                          )}
                        </div>

                        <div className="text-xs text-gray-500 flex flex-wrap items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 shrink-0 text-gray-400" />
                          <span>{ord.deliveryDate || ord.dateKey}</span>
                          <span>·</span>
                          <span>{getDeliverySlotDisplayLabel(ord.deliverySlot)}</span>
                        </div>

                        {(houseAddress || (ord.lat != null && ord.lng != null)) && (
                          <div className="text-xs text-gray-500 flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 shrink-0 text-gray-400" />
                            <span className="truncate max-w-[280px] sm:max-w-[400px]">
                              {houseAddress || 'GPS Pin Location'}
                              {landmark ? ` (${landmark})` : ''}
                            </span>
                          </div>
                        )}
                      </div>

                      <span className="text-base font-extrabold text-gray-950 tabular-nums shrink-0">
                        {formatRs(ord.total)}
                      </span>
                    </div>

                    {/* Zero-Dabba Itemized Rows */}
                    <div className="border-t border-[#E5E7EB] pt-2.5 space-y-1.5">
                      {ord.items.map((item, idx) => (
                        <div
                          key={`${item.productId}-${idx}`}
                          className="flex items-center justify-between gap-2 text-xs sm:text-sm"
                        >
                          <span className="text-gray-800 font-medium min-w-0 truncate">
                            {formatProductName(item.nameEn)}{' '}
                            <span className="text-gray-400 font-normal">
                              ({formatQtyLabel(item.qty, item.unit)})
                            </span>
                          </span>
                          <span className="font-semibold text-gray-950 tabular-nums shrink-0">
                            {formatRs(item.lineTotal)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <p className="text-xs text-gray-500 pt-1 border-t border-[#E5E7EB]">
                      Subtotal {formatRs(ord.subtotal)} · Delivery{' '}
                      {ord.deliveryFee === 0 ? 'Free' : formatRs(ord.deliveryFee)} · {methodLabel}
                    </p>

                    {ord.cancelRequested && ord.cancelReason && (
                      <p className="border-l-2 border-[#C62828] pl-2.5 text-xs text-[#C62828]">
                        Cancel requested: {ord.cancelReason}
                      </p>
                    )}

                    {/* Action Row: Repeat Order | Request Cancel / Track */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          loadRepeatOrder(ord, products);
                          onRepeatToCart();
                        }}
                        className="min-h-[38px] px-4 rounded-lg bg-[#0D6E3E] hover:bg-[#0A5A32] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Repeat Order</span>
                      </button>

                      <div className="flex items-center gap-2">
                        {isOnline && (
                          <button
                            type="button"
                            onClick={() => togglePaymentDetails(ord.id)}
                            className="min-h-[38px] px-3 rounded-lg border border-[#E5E7EB] text-xs font-semibold text-gray-700 inline-flex items-center gap-1"
                          >
                            <CreditCard className="w-3.5 h-3.5 text-[#0D6E3E]" />
                            <span>Payment</span>
                            {isPaymentExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        )}
                        {canRequestCancel ? (
                          <button
                            type="button"
                            onClick={() => openOrderInTracker(ord)}
                            className="min-h-[38px] px-3.5 rounded-lg border border-[#C62828]/50 text-[#C62828] hover:bg-red-50 text-xs font-semibold transition-colors"
                          >
                            Request Cancel
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openOrderInTracker(ord)}
                            className="min-h-[38px] px-3 rounded-lg border border-[#E5E7EB] text-xs font-semibold text-gray-600 hover:text-gray-900"
                          >
                            Track
                          </button>
                        )}
                      </div>
                    </div>

                    {isOnline && isPaymentExpanded && (
                      <div className="space-y-2 pt-1">
                        <OnlinePaymentDetailsCard settings={settings} />
                        <p className="text-xs text-amber-800">
                          You can transfer online when the rider arrives at your doorstep.
                        </p>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {olderArchivedOrders.length > 0 && (
            <div className="pt-2 text-center border-t border-[#E5E7EB]">
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className="py-3 text-xs sm:text-sm font-semibold text-[#0D6E3E] hover:text-[#0A5A32]"
              >
                {showArchived
                  ? 'Hide Archived Orders'
                  : `View Archived Orders (${olderArchivedOrders.length})`}
              </button>
            </div>
          )}
        </div>
      ) : (
        /* Page 4: Track Order & Cancellation Request Tab */
        <div key="tab-track-order" className="space-y-6 tokra-tab-panel">
          <form
            onSubmit={handleTrackOrder}
            className="space-y-4 pb-5 border-b border-[#E5E7EB]"
            data-testid="guest-order-tracker"
          >
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
              Track Guest or Existing Order
            </p>

            <div>
              <label htmlFor="track-order-num" className="block text-xs font-semibold text-gray-600 mb-1">
                Order Number
              </label>
              <div className="flex items-center gap-2 border-b border-[#E5E7EB] focus-within:border-[#0D6E3E] pb-1.5">
                <Hash className="w-4 h-4 text-gray-400 shrink-0" />
                <input
                  id="track-order-num"
                  type="text"
                  placeholder="e.g. TK-1225-0001"
                  value={trackOrderNum}
                  onChange={(e) => setTrackOrderNum(e.target.value)}
                  className="w-full bg-transparent text-sm font-mono text-gray-900 placeholder:text-gray-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="track-order-phone" className="block text-xs font-semibold text-gray-600 mb-1">
                Phone Number
              </label>
              <div className="flex items-center gap-2 border-b border-[#E5E7EB] focus-within:border-[#0D6E3E] pb-1.5">
                <Phone className="w-4 h-4 text-gray-400 shrink-0" />
                <input
                  id="track-order-phone"
                  type="tel"
                  placeholder="e.g. 03257300909"
                  value={trackPhone}
                  onChange={(e) => setTrackPhone(e.target.value)}
                  onBlur={() => {
                    const norm = normalizePakistaniPhone(trackPhone);
                    if (/^03\d{9}$/.test(norm)) setTrackPhone(norm);
                  }}
                  className="w-full bg-transparent text-sm tabular-nums text-gray-900 placeholder:text-gray-400 focus:outline-none"
                />
              </div>
            </div>

            {trackError && (
              <p role="alert" className="text-xs font-medium text-[#C62828]">
                {trackError}
              </p>
            )}

            <button
              type="submit"
              disabled={trackBusy}
              className="min-h-[42px] px-5 rounded-lg bg-[#0D6E3E] hover:bg-[#0A5A32] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition disabled:opacity-60"
            >
              <Target className="w-4 h-4" />
              <span>{trackBusy ? 'Tracking...' : 'Track Order'}</span>
            </button>
          </form>

          {activeTrackedOrder && (
            <div className="space-y-5">
              {/* Order Header */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-extrabold text-gray-950 font-mono">
                    {formatDisplayOrderNumber(activeTrackedOrder.orderNumber)}
                  </span>
                  {activeTrackedOrder.dateKey === todayKey && (
                    <span className="text-xs text-gray-400">· Today</span>
                  )}
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                      activeTrackedOrder.cancelRequested
                        ? 'bg-red-50 text-[#C62828]'
                        : activeTrackedOrder.status === 'pending'
                        ? 'bg-amber-50 text-amber-800'
                        : STATUS_BADGE_STYLES[activeTrackedOrder.status]
                    }`}
                  >
                    {activeTrackedOrder.cancelRequested
                      ? 'Cancel Requested'
                      : activeTrackedOrder.status === 'pending'
                      ? 'Pending Approval'
                      : getOrderStatusLabel(activeTrackedOrder.status)}
                  </span>
                </div>
                <span className="text-base font-extrabold text-gray-950 tabular-nums">
                  {formatRs(activeTrackedOrder.total)}
                </span>
              </div>

              {/* 5-Step Vertical Live Timeline (Page 4) */}
              {activeTrackedOrder.status === 'cancelled' || activeTrackedOrder.status === 'failed' ? (
                <div className="border-l-2 border-[#C62828] pl-3.5 py-1 text-xs text-[#C62828] font-medium">
                  Order status: {getOrderStatusLabel(activeTrackedOrder.status)}
                </div>
              ) : (
                <ol className="space-y-3.5 pl-1">
                  {buildTimelineSteps(activeTrackedOrder).map((step, idx, arr) => (
                    <li key={step.label} className="relative flex items-start gap-3">
                      {idx < arr.length - 1 && (
                        <span
                          className="absolute left-[9px] top-5 w-0.5 h-6 bg-gray-200 overflow-hidden"
                          aria-hidden="true"
                        >
                          <span
                            className={`block w-full bg-[#0D6E3E] transition-all duration-500 ease-out ${
                              step.state === 'done' ? 'h-full' : 'h-0'
                            }`}
                          />
                        </span>
                      )}
                      <span
                        className={`relative z-10 mt-0.5 w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors duration-300 ${
                          step.state === 'done'
                            ? 'bg-[#0D6E3E] text-white tokra-step-done-pop'
                            : step.state === 'active'
                            ? 'bg-[#E8F5EE] border-2 border-[#0D6E3E]'
                            : 'bg-white border-2 border-gray-200'
                        }`}
                      >
                        {step.state === 'done' && <Check className="w-3 h-3 stroke-[3]" />}
                        {step.state === 'active' && (
                          <>
                            <span className="tokra-radar-ring" aria-hidden="true" />
                            <span className="relative z-10 w-2 h-2 rounded-full bg-[#0D6E3E] tokra-step-breathe" />
                          </>
                        )}
                      </span>
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-bold leading-snug ${
                            step.state === 'pending' ? 'text-gray-400' : 'text-gray-950'
                          }`}
                        >
                          {step.label}
                        </p>
                        <p className="text-xs text-gray-400">{step.sub}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}

              {/* Meta Details */}
              <div className="space-y-1.5 text-xs text-gray-600 pt-2 border-t border-[#E5E7EB]">
                <p className="flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                  <span>
                    GPS Pin Location:{' '}
                    <span className="text-gray-900 font-medium">
                      {splitHouseAndLandmark(activeTrackedOrder.houseNo).houseAddress || 'Arifwala GPS Pin'}
                    </span>
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <ShoppingBag className="w-3.5 h-3.5 text-gray-400 shrink-0 mt-0.5" />
                  <span>
                    {activeTrackedOrder.items.length} Items:{' '}
                    {activeTrackedOrder.items
                      .map((i) => `${formatProductName(i.nameEn)} (${formatQtyLabel(i.qty, i.unit)})`)
                      .join(', ')}
                  </span>
                </p>
                <p className="flex items-center gap-2">
                  <Banknote className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                  <span>
                    {getPaymentMethodDisplayLabel(activeTrackedOrder.paymentMethod)}
                    {!isOnlinePaymentMethod(activeTrackedOrder.paymentMethod) ? ' · Pay rider on arrival' : ''}
                  </span>
                </p>
              </div>

              {/* Request Order Cancellation Form (Page 4) */}
              {(activeTrackedOrder.status === 'pending' || activeTrackedOrder.status === 'confirmed') && (
                <div className="pt-4 border-t border-[#E5E7EB] space-y-3">
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold text-gray-950 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-gray-700" />
                      <span>Request Order Cancellation</span>
                    </p>
                    <p className="text-xs text-gray-500">
                      If you need to cancel, provide a valid reason. Subject to Admin approval.
                    </p>
                  </div>

                  {activeTrackedOrder.cancelRequested ? (
                    <div className="border-l-2 border-[#C62828] pl-3 py-1 space-y-1">
                      <p className="text-xs font-bold text-[#C62828]">
                        Cancellation Requested — Pending Admin Review
                      </p>
                      {activeTrackedOrder.cancelReason && (
                        <p className="text-xs text-gray-700">Reason: {activeTrackedOrder.cancelReason}</p>
                      )}
                    </div>
                  ) : (
                    <form onSubmit={handleSubmitCancelRequest} className="space-y-2.5">
                      <div>
                        <input
                          type="text"
                          required
                          maxLength={240}
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          placeholder="Reason for cancellation (e.g., ordered wrong items, mistake, emergency...)"
                          className="w-full min-h-[42px] px-3 rounded-lg border border-[#E5E7EB] focus:border-[#C62828] text-xs sm:text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none"
                        />
                        <p className="text-[11px] text-gray-400 mt-1">Required</p>
                      </div>

                      {cancelError && (
                        <p role="alert" className="text-xs font-medium text-[#C62828]">
                          {cancelError}
                        </p>
                      )}
                      {cancelSuccess && (
                        <p role="status" className="text-xs font-medium text-[#0D6E3E]">
                          {cancelSuccess}
                        </p>
                      )}

                      <button
                        type="submit"
                        disabled={cancelBusy}
                        className="min-h-[40px] px-4 rounded-lg border border-[#C62828] text-[#C62828] hover:bg-red-50 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition disabled:opacity-50"
                      >
                        <AlertCircle className="w-4 h-4" />
                        <span>{cancelBusy ? 'Submitting...' : 'Submit Cancellation Request'}</span>
                      </button>

                      <p className="text-[11px] text-gray-400">
                        Your order will remain pending until Admin reviews and approves.
                      </p>
                    </form>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Authenticated Customer Change Password (Clean Flat Collapsible) */}
      {role === 'customer' && user && (
        <section className="pt-5 border-t border-[#E5E7EB] space-y-3">
          <button
            type="button"
            onClick={() => setShowChangePassword((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-bold text-gray-700 hover:text-gray-950"
          >
            <span className="inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[#0D6E3E]" />
              <span>Account Security · Change Password</span>
            </span>
            {showChangePassword ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showChangePassword && (
            <form onSubmit={handleChangePassword} className="space-y-3 pt-1">
              <input
                type="password"
                required
                placeholder="Current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="flat-input text-sm"
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="New password (min 8 characters)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="flat-input text-sm"
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="Confirm new password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                className="flat-input text-sm"
              />
              {pwError && <p className="text-xs font-medium text-[#C62828]">{pwError}</p>}
              {pwSuccess && <p className="text-xs font-medium text-[#0D6E3E]">{pwSuccess}</p>}
              <button
                type="submit"
                disabled={pwBusy}
                className="min-h-[40px] px-4 rounded-lg bg-[#0D6E3E] hover:bg-[#0A5A32] text-white text-xs font-bold disabled:opacity-50"
              >
                {pwBusy ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          )}
        </section>
      )}
    </div>
  );
};

export default OrderHistoryPage;
