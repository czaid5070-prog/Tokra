// v5 - Flat modern 2-day "Your Orders" timeline with hairline dividers and English + Urdu product names
import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  Lock,
  MapPin,
  RotateCcw,
  Search,
  ShoppingBag,
  Sprout,
  Zap,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import {
  changeCustomerPassword,
  fetchCustomerOrders,
  fetchOrderById,
  trackOrderByNumberAndPhone,
} from '../lib/apiService';
import type { BusinessSettings, LocalOrderRecord, Order, OrderStatus, Product } from '../types';
import {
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
  confirmed: 'bg-sky-50 text-sky-800',
  delivered: 'bg-emerald-50 text-[#1B7F4B]',
  failed: 'bg-red-50 text-red-700',
  cancelled: 'bg-red-50 text-red-700',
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
  const { role, user, updateSessionFromAuth } = useAuth();
  const { orderHistory, loadRepeatOrder, updateLocalOrderStatus } = useCart();
  const [serverOrders, setServerOrders] = useState<LocalOrderRecord[]>([]);
  const [ordersLoadError, setOrdersLoadError] = useState<string | null>(null);
  const [trackedOrders, setTrackedOrders] = useState<LocalOrderRecord[]>([]);
  const [trackOrderNum, setTrackOrderNum] = useState('');
  const [trackPhone, setTrackPhone] = useState('');
  const [trackBusy, setTrackBusy] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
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

  const handleTrackOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setTrackError(null);
    const numClean = trackOrderNum.trim();
    const phoneNorm = normalizePakistaniPhone(trackPhone);
    if (!numClean) {
      setTrackError('Please enter your order number (e.g. TK-1223-0001).');
      return;
    }
    if (!/^03\d{9}$/.test(phoneNorm)) {
      setTrackError('Please enter the 11-digit phone number used for this order.');
      return;
    }
    setTrackBusy(true);
    try {
      const res = await trackOrderByNumberAndPhone({ orderNumber: numClean, phone: phoneNorm });
      const rec = orderToLocalRecord(res.order);
      setTrackedOrders((prev) => [rec, ...prev.filter((o) => o.id !== rec.id)]);
      setTrackPhone(phoneNorm);
    } catch (err) {
      setTrackError(err instanceof Error ? err.message : 'Order not found.');
    } finally {
      setTrackBusy(false);
    }
  };

  // Combine tracked orders, local orders, and full customer history (including archived summaries beyond 2 days)
  const combinedOrders = useMemo(() => {
    const map = new Map<string, LocalOrderRecord>();
    for (const o of orderHistory) {
      map.set(o.id, o);
    }
    for (const o of serverOrders) {
      map.set(o.id, o);
    }
    for (const o of trackedOrders) {
      map.set(o.id, o);
    }
    return Array.from(map.values()).sort((a, b) =>
      String(b.createdAtIso || b.dateKey).localeCompare(String(a.createdAtIso || a.dateKey))
    );
  }, [orderHistory, serverOrders, trackedOrders]);

  const togglePaymentDetails = (orderId: string) => {
    setExpandedPaymentIds((prev) => ({
      ...prev,
      [orderId]: !prev[orderId],
    }));
  };

  return (
    <div
      data-testid="your-orders-page"
      className="max-w-2xl mx-auto bg-white pt-4 pb-24 px-4 sm:px-6"
    >
      {/* Clean Page Header */}
      <div className="pb-4 border-b border-gray-100 space-y-1.5">
        {onBackToShop && (
          <button
            type="button"
            onClick={onBackToShop}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B7F4B] hover:text-[#15663C]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Shop</span>
          </button>
        )}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-extrabold text-gray-900 tracking-tight">Your Orders</h1>
          <span className="text-xs font-medium text-gray-500">Recent &amp; archived order history</span>
        </div>
      </div>

      {/* Guest & Quick Order Tracker (Order # + Phone Verification) */}
      <form
        onSubmit={handleTrackOrder}
        className="py-4 border-b border-gray-100 space-y-2.5"
        data-testid="guest-order-tracker"
      >
        <p className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
          <Search className="w-3.5 h-3.5 text-[#1B7F4B]" />
          <span>Track an Order (Guest or Older Order)</span>
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
          <input
            type="text"
            placeholder="Order # (e.g. TK-1223-0001)"
            value={trackOrderNum}
            onChange={(e) => setTrackOrderNum(e.target.value)}
            className="min-h-[42px] rounded-xl border border-gray-200 bg-gray-50/70 focus:bg-white px-3 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
          />
          <input
            type="tel"
            placeholder="Phone (e.g. 03001234567)"
            value={trackPhone}
            onChange={(e) => setTrackPhone(e.target.value)}
            onBlur={() => {
              const norm = normalizePakistaniPhone(trackPhone);
              if (/^03\d{9}$/.test(norm)) setTrackPhone(norm);
            }}
            className="min-h-[42px] rounded-xl border border-gray-200 bg-gray-50/70 focus:bg-white px-3 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
          />
          <button
            type="submit"
            disabled={trackBusy}
            className="min-h-[42px] px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold transition disabled:opacity-60"
          >
            {trackBusy ? 'Searching...' : 'Track'}
          </button>
        </div>
        {trackError && <p className="text-xs font-medium text-red-600">{trackError}</p>}
      </form>

      {ordersLoadError && (
        <div role="alert" className="my-3 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700">
          {ordersLoadError}
        </div>
      )}

      {combinedOrders.length === 0 ? (
        <div className="py-16 text-center space-y-3">
          <div className="w-14 h-14 rounded-full bg-gray-50 text-gray-300 flex items-center justify-center mx-auto">
            <ShoppingBag className="w-7 h-7" />
          </div>
          <h2 className="text-base font-bold text-gray-900">No orders found yet</h2>
          <p className="text-sm text-gray-500 max-w-xs mx-auto">
            Orders you place will appear here, or use the tracker above with your order number and phone number.
          </p>
          {onBackToShop && (
            <button
              type="button"
              onClick={onBackToShop}
              className="mt-2 inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#1B7F4B] text-white text-sm font-bold hover:bg-[#15663C] transition-colors"
            >
              <Sprout className="w-4 h-4" />
              <span>Browse Fresh Produce</span>
            </button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-gray-100">
          {combinedOrders.map((ord) => {
            const isOnline = isOnlinePaymentMethod(ord.paymentMethod);
            const isPaymentExpanded = Boolean(expandedPaymentIds[ord.id]);
            const methodLabel = getPaymentMethodDisplayLabel(ord.paymentMethod);
            const { houseAddress, landmark } = splitHouseAndLandmark(ord.houseNo);
            const dayBadge =
              ord.dateKey === todayKey
                ? 'Today'
                : ord.dateKey === yesterdayKey
                ? 'Yesterday'
                : ord.dateKey;

            return (
              <article key={ord.id} className="py-6 space-y-3.5">
                {/* Order header row */}
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-extrabold text-gray-900 font-mono">
                        {formatDisplayOrderNumber(ord.orderNumber)}
                      </span>
                      <span className="text-[11px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-md">
                        {dayBadge}
                      </span>
                      {ord.isUrgent && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-50 text-red-700 px-2 py-0.5 text-[10px] font-bold">
                          <Zap className="w-3 h-3" />
                          <span>Urgent</span>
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
                        <MapPin className="w-3.5 h-3.5 shrink-0 text-[#1B7F4B]" />
                        <span className="truncate max-w-[280px] sm:max-w-[400px]">
                          {houseAddress || 'GPS Pin Location'}
                          {landmark ? ` (${landmark})` : ''}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                        STATUS_BADGE_STYLES[ord.status] ?? 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {getOrderStatusLabel(ord.status)}
                    </span>
                    <span className="text-base font-extrabold text-[#1B7F4B] tabular-nums">
                      {formatRs(ord.total)}
                    </span>
                  </div>
                </div>

                {/* Flat Itemized Strip */}
                <div className="rounded-xl bg-gray-50/70 px-3.5 py-3 space-y-2">
                  <div className="divide-y divide-gray-200/60">
                    {ord.items.map((item, idx) => (
                      <div
                        key={`${item.productId}-${idx}`}
                        className="py-1.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs sm:text-sm"
                      >
                        <span className="text-gray-900 font-medium min-w-0 truncate">
                          {item.nameEn}{' '}
                          <span className="text-gray-500 font-normal">
                            ({formatQtyLabel(item.qty, item.unit)})
                          </span>
                        </span>
                        <span className="font-semibold text-gray-900 tabular-nums shrink-0">
                          {formatRs(item.lineTotal)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 border-t border-gray-200/70 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
                    <span>
                      Subtotal {formatRs(ord.subtotal)} · Delivery{' '}
                      {ord.deliveryFee === 0 ? 'Free' : formatRs(ord.deliveryFee)}
                      {ord.isUrgent && (ord.urgentFee ?? 0) > 0
                        ? ` · Urgent +${formatRs(ord.urgentFee ?? 0)}`
                        : ''}
                    </span>
                    <span className="font-bold text-gray-900 tabular-nums">
                      Total {formatRs(ord.total)}
                    </span>
                  </div>
                </div>

                {/* Payment row + Repeat button */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {isOnline ? (
                      <button
                        type="button"
                        onClick={() => togglePaymentDetails(ord.id)}
                        aria-expanded={isPaymentExpanded}
                        className="min-h-[38px] px-3 rounded-lg bg-emerald-50/70 hover:bg-emerald-50 inline-flex items-center gap-2 text-xs font-semibold text-emerald-900 transition-colors"
                      >
                        <CreditCard className="w-3.5 h-3.5 text-[#1B7F4B] shrink-0" />
                        <span>{methodLabel}</span>
                        {isPaymentExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5 text-[#1B7F4B]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#1B7F4B]" />
                        )}
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600">
                        <Banknote className="w-3.5 h-3.5 text-[#1B7F4B] shrink-0" />
                        <span>{methodLabel}</span>
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        loadRepeatOrder(ord, products);
                        onRepeatToCart();
                      }}
                      className="min-h-[38px] px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Repeat Order</span>
                    </button>
                  </div>

                  {isOnline && isPaymentExpanded && (
                    <div className="space-y-2 pt-1">
                      <OnlinePaymentDetailsCard settings={settings} />
                      <p className="rounded-xl bg-amber-50 px-3.5 py-2 text-xs text-amber-900 font-medium">
                        You can transfer online when the rider arrives at your doorstep.
                      </p>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {role === 'customer' && (
        <section className="pt-4 border-t border-gray-100">
          <div className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#1B7F4B] flex items-center justify-center">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[#1A201C]">Account Security</h2>
                  <p className="text-xs text-[#5C665F]">Update your customer account password.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowChangePassword((prev) => !prev);
                  setPwError(null);
                  setPwSuccess(null);
                }}
                className="text-xs font-semibold text-[#1B7F4B] hover:underline"
              >
                {showChangePassword ? 'Close' : 'Change Password'}
              </button>
            </div>

            {showChangePassword && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setPwError(null);
                  setPwSuccess(null);
                  if (newPassword.length < 6) {
                    setPwError('New password must be at least 6 characters.');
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
                    setPwError(err instanceof Error ? err.message : 'Could not update password.');
                  } finally {
                    setPwBusy(false);
                  }
                }}
                className="space-y-3 pt-2 border-t border-gray-100"
              >
                <div>
                  <label htmlFor="cp-current" className="block text-xs font-semibold text-[#5C665F] mb-1">
                    Current Password
                  </label>
                  <input
                    id="cp-current"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="cp-new" className="block text-xs font-semibold text-[#5C665F] mb-1">
                      New Password
                    </label>
                    <input
                      id="cp-new"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
                    />
                  </div>
                  <div>
                    <label htmlFor="cp-confirm" className="block text-xs font-semibold text-[#5C665F] mb-1">
                      Confirm New Password
                    </label>
                    <input
                      id="cp-confirm"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={6}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
                    />
                  </div>
                </div>
                {pwError && (
                  <div className="rounded-xl bg-red-50 border border-red-200 p-2.5 text-xs text-red-700">
                    {pwError}
                  </div>
                )}
                {pwSuccess && (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5 text-xs text-[#1B7F4B]">
                    {pwSuccess}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={pwBusy}
                  className="min-h-[42px] px-5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs sm:text-sm font-semibold transition disabled:opacity-60"
                >
                  {pwBusy ? 'Updating...' : 'Update Password'}
                </button>
              </form>
            )}
          </div>
        </section>
      )}
    </div>
  );
};

export default OrderHistoryPage;
