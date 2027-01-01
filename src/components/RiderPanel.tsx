// Flat zero-dabba Tokra Rider Panel (Page 33)
// Exact top header is rendered by App.tsx (Log Out pill left | /tokra-icon.png center | standalone RefreshCw right)
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  BookOpen,
  Check,
  CheckCircle2,
  Landmark,
  MapPin,
  Phone,
  Search,
  Truck,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  fetchRiderAssignedOrders,
  fetchRiderSettlements,
  riderCompleteDelivery,
  riderMarkFailedDelivery,
  riderMarkPaymentReceived,
} from '../lib/riderApi';
import type { Order, PaymentCollectedMethod } from '../types';
import {
  buildGoogleMapsUrl,
  formatProductName,
  formatQtyLabel,
  formatRs,
  getDeliverySlotDisplayLabel,
  isOnlinePaymentMethod,
  splitHouseAndLandmark,
} from '../utils/calculations';
import {
  getAlertsMuted,
  playOrderAlertSound,
  triggerOrderBrowserNotification,
  unlockOrderAlertAudio,
} from '../utils/notifications';
import {
  getPktOrderPrefix,
  isUntouchedDefaultPrefix,
  matchesOrderSearch,
} from '../utils/orderSearch';
import { FlatListSkeleton } from './ui/FlatSkeleton';
import { StaffPWAInstallControl } from './PWAInstallBanner';
import { StaffPushAlertsControl } from './StaffPushAlertsControl';

interface RiderPanelProps {
  refreshNonce?: number;
}

const FAILED_DELIVERY_REASONS = [
  'Customer unreachable / phone off',
  'Wrong or incomplete address',
  'Customer refused order',
  'House / shop gate closed',
];

function formatOrderTime(isoOrSql: unknown): string {
  if (typeof isoOrSql !== 'string' || !isoOrSql) return '';
  const normalized = isoOrSql.includes('T') ? isoOrSql : `${isoOrSql.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-PK', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export const RiderPanel: React.FC<RiderPanelProps> = ({ refreshNonce = 0 }) => {
  const { user, riderProfile } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [justPaidId, setJustPaidId] = useState<string | null>(null);
  const [codKpiFlash, setCodKpiFlash] = useState(false);
  const [unsettledCashTotal, setUnsettledCashTotal] = useState(0);
  const [settledHandoversCount, setSettledHandoversCount] = useState(0);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Secondary expandable options per order (Online Txn ID / Udhaar / Failed Delivery)
  const [moreOptionsOrderId, setMoreOptionsOrderId] = useState<string | null>(null);
  const [verifiedTxnId, setVerifiedTxnId] = useState('');
  const [failedReason, setFailedReason] = useState(FAILED_DELIVERY_REASONS[0]);

  const [defaultPrefix, setDefaultPrefix] = useState<string>(() => getPktOrderPrefix());
  const [searchQuery, setSearchQuery] = useState<string>(() => getPktOrderPrefix());
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const knownOrderIdsRef = useRef<Set<string> | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const pendingSoundUrgentRef = useRef<boolean | null>(null);

  // Auto-update daily PKT order prefix at midnight PKT if rider has not edited the search input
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
    const timer = window.setInterval(syncPrefix, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Keep Screen Awake during active shifts when Wake Lock API is available
  useEffect(() => {
    let sentinel: { release?: () => Promise<void> } | null = null;
    const requestWakeLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
        };
        if (nav.wakeLock && document.visibilityState === 'visible') {
          sentinel = await nav.wakeLock.request('screen');
        }
      } catch {
        // Wake Lock not supported or blocked
      }
    };
    void requestWakeLock();
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      void sentinel?.release?.().catch(() => {});
    };
  }, []);

  // Silently unlock audio alert on first touch/tap so new order alerts still chime
  useEffect(() => {
    const handleGestureUnlock = async () => {
      const unlocked = await unlockOrderAlertAudio();
      if (unlocked && pendingSoundUrgentRef.current !== null) {
        const urgent = pendingSoundUrgentRef.current;
        pendingSoundUrgentRef.current = null;
        void playOrderAlertSound(urgent);
      }
    };
    const events: (keyof WindowEventMap)[] = ['pointerdown', 'touchstart', 'keydown', 'click'];
    for (const ev of events) {
      window.addEventListener(ev, handleGestureUnlock, { passive: true });
    }
    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, handleGestureUnlock);
      }
    };
  }, []);

  const userUid = user?.uid ?? null;

  const loadSettlements = useCallback(async () => {
    if (!userUid) return;
    try {
      const data = await fetchRiderSettlements();
      setUnsettledCashTotal(data.unsettledCashTotal || 0);
      setSettledHandoversCount(Array.isArray(data.settlements) ? data.settlements.length : 0);
    } catch {
      // non-fatal
    }
  }, [userUid]);

  const loadDeliveries = useCallback(
    async (isBackground = false) => {
      if (!userUid || inFlightRef.current) return;
      inFlightRef.current = true;
      if (!isBackground) setLoading(true);
      setErrorMsg(null);
      try {
        const list = await fetchRiderAssignedOrders(userUid);
        setOrders(list);

        if (knownOrderIdsRef.current === null) {
          knownOrderIdsRef.current = new Set(list.map((o) => o.id));
        } else {
          const freshlyAssigned = list.filter((o) => !knownOrderIdsRef.current!.has(o.id));
          if (freshlyAssigned.length > 0) {
            freshlyAssigned.forEach((o) => knownOrderIdsRef.current!.add(o.id));
            const hasUrgent = freshlyAssigned.some((o) => o.isUrgent);
            const played = await playOrderAlertSound(hasUrgent);
            if (!played && !getAlertsMuted()) {
              pendingSoundUrgentRef.current = hasUrgent;
            }
            freshlyAssigned.forEach((o) => triggerOrderBrowserNotification(o));
          }
        }
      } catch {
        setErrorMsg('Could not load assigned deliveries.');
      } finally {
        inFlightRef.current = false;
        setLoading(false);
      }
    },
    [userUid]
  );

  useEffect(() => {
    void loadSettlements();
  }, [loadSettlements]);

  useEffect(() => {
    if (refreshNonce > 0) {
      void loadDeliveries(true);
      void loadSettlements();
    }
  }, [refreshNonce, loadDeliveries, loadSettlements]);

  useEffect(() => {
    void loadDeliveries(false);

    let timer: number | null = null;
    const scheduleNext = () => {
      if (timer) window.clearInterval(timer);
      const intervalMs = document.visibilityState === 'visible' ? 25_000 : 60_000;
      timer = window.setInterval(() => {
        if (navigator.onLine !== false) {
          void loadDeliveries(true);
        }
      }, intervalMs);
    };

    const handleWakeReconnect = () => {
      if (document.visibilityState === 'visible') {
        void loadDeliveries(true);
      }
      scheduleNext();
    };

    scheduleNext();
    document.addEventListener('visibilitychange', handleWakeReconnect);
    window.addEventListener('focus', handleWakeReconnect);
    window.addEventListener('pageshow', handleWakeReconnect);
    window.addEventListener('online', handleWakeReconnect);

    return () => {
      if (timer) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleWakeReconnect);
      window.removeEventListener('focus', handleWakeReconnect);
      window.removeEventListener('pageshow', handleWakeReconnect);
      window.removeEventListener('online', handleWakeReconnect);
    };
  }, [loadDeliveries]);

  const activeDeliveries = useMemo(
    () => orders.filter((o) => o.status === 'pending' || o.status === 'confirmed'),
    [orders]
  );
  const completedDeliveries = useMemo(
    () => orders.filter((o) => o.status === 'delivered'),
    [orders]
  );
  const isSearchActive = !isUntouchedDefaultPrefix(searchQuery, defaultPrefix);
  const filteredActiveDeliveries = useMemo(
    () => activeDeliveries.filter((o) => matchesOrderSearch(o, searchQuery, defaultPrefix)),
    [activeDeliveries, searchQuery, defaultPrefix]
  );
  const filteredCompletedDeliveries = useMemo(
    () => completedDeliveries.filter((o) => matchesOrderSearch(o, searchQuery, defaultPrefix)),
    [completedDeliveries, searchQuery, defaultPrefix]
  );

  const showToast = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => setStatusNotice(null), 4500);
  };

  // Row 2 Left: "Cash Paid OK" — marks COD cash received and updates rider balance
  const handleCashPaidOk = async (order: Order) => {
    setUpdatingId(order.id);
    setErrorMsg(null);
    try {
      await riderMarkPaymentReceived(order.id);
      setJustPaidId(order.id);
      setCodKpiFlash(true);
      window.setTimeout(() => setJustPaidId((cur) => (cur === order.id ? null : cur)), 700);
      window.setTimeout(() => setCodKpiFlash(false), 1250);
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? { ...o, paymentStatus: 'paid', paymentCollectedMethod: 'cash' }
            : o
        )
      );
      void loadSettlements();
      showToast(`Cash received (${formatRs(order.total)}) for #${order.orderNumber}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not confirm cash payment.');
    } finally {
      setUpdatingId(null);
    }
  };

  // Row 2 Right: "✓ Mark Delivered" — completes delivery and syncs to Khata Book
  const handleMarkDelivered = async (
    order: Order,
    methodOverride?: Exclude<PaymentCollectedMethod, ''>,
    txnId?: string
  ) => {
    const resolvedMethod: Exclude<PaymentCollectedMethod, ''> =
      methodOverride ??
      (isOnlinePaymentMethod(order.paymentMethod) && order.paymentStatus === 'paid'
        ? 'online_bank'
        : 'cash');

    setUpdatingId(order.id);
    setErrorMsg(null);
    try {
      const res = await riderCompleteDelivery(order.id, resolvedMethod, undefined, txnId);
      setMoreOptionsOrderId(null);
      setVerifiedTxnId('');
      setCompletingId(order.id);
      window.setTimeout(() => {
        setOrders((prev) =>
          prev.map((o) =>
            o.id === order.id
              ? {
                  ...o,
                  status: 'delivered',
                  failedReason: '',
                  paymentStatus: resolvedMethod === 'udhaar' ? 'credit' : 'paid',
                  paymentCollectedMethod: resolvedMethod,
                  transactionId: res.transactionId || txnId?.trim() || o.transactionId,
                }
              : o
          )
        );
        setCompletingId((cur) => (cur === order.id ? null : cur));
      }, 210);
      void loadSettlements();
      showToast(`Order #${order.orderNumber} marked as Delivered.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to mark order delivered.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleMarkFailed = async (order: Order) => {
    const reason = failedReason.trim();
    if (reason.length < 3) {
      setErrorMsg('Please select a reason for failed delivery.');
      return;
    }
    setUpdatingId(order.id);
    setErrorMsg(null);
    try {
      await riderMarkFailedDelivery(order.id, reason);
      setMoreOptionsOrderId(null);
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, status: 'failed', failedReason: reason } : o))
      );
      showToast(`Order #${order.orderNumber} marked as Failed Delivery.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not report failed delivery.');
    } finally {
      setUpdatingId(null);
    }
  };

  const riderDisplayName =
    riderProfile?.name || (user?.username ? `@${user.username}` : 'Rider');
  const riderIdBadge = riderProfile?.username ? `@${riderProfile.username}` : 'Rider';
  const riderZone = riderProfile?.zone || 'Arifwala Zone';

  return (
    <div className="w-full bg-[#F8F6F0] pb-12">
      {/* Greeting Block (Page 33) */}
      <section className="pt-3 pb-4 border-b border-[#E4DFD3]">
        <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#2E7D32]">
          Tokra Rider Panel
        </p>
        <h1 className="text-[20px] sm:text-2xl font-extrabold text-[#1E2420] mt-1 truncate">
          Assalam-o-Alaikum, {riderDisplayName}
        </h1>
        <p className="text-xs text-[#5B635D] mt-1 flex flex-wrap items-center gap-1.5">
          <span>{riderIdBadge}</span>
          <span>·</span>
          <span>{riderZone}</span>
          <span>·</span>
          <span
            data-testid="rider-status-indicator"
            className="inline-flex items-center gap-1.5 font-semibold text-[#2E7D32]"
          >
            <span className="tokra-live-dot" aria-hidden="true" />
            <span>Active</span>
          </span>
        </p>

        {/* Staff-Only PWA Install & Background Delivery Alerts */}
        <div className="mt-3 pt-3 border-t border-[#E4DFD3] flex flex-wrap items-center gap-2">
          <StaffPWAInstallControl variant="compact" />
          <StaffPushAlertsControl compact roleLabel="Delivery Alerts" />
        </div>
      </section>

      {/* Flat 3-Column KPI Strip (Page 33) */}
      <section
        aria-label="Rider Shift Summary"
        className="grid grid-cols-3 divide-x divide-[#E4DFD3] border-b border-[#E4DFD3]"
      >
        <div
          className={`pr-2 sm:pr-5 py-4 min-w-0 tokra-kpi-in transition-colors ${
            codKpiFlash ? 'tokra-row-highlight rounded-lg px-2' : ''
          }`}
        >
          <p className="kpi-label">Cash (COD)</p>
          <p className="mt-1 kpi-value text-[#1E2420] whitespace-nowrap">
            {formatRs(unsettledCashTotal)}
          </p>
          <p className="mt-0.5 text-[10px] text-[#5B635D] tabular-nums truncate">
            {settledHandoversCount} handovers
          </p>
        </div>

        <div className="px-2.5 sm:px-5 py-4 min-w-0 tokra-kpi-in">
          <p className="kpi-label">Assigned</p>
          <p className="mt-1 kpi-value text-[#1E2420] whitespace-nowrap">
            {activeDeliveries.length} Active
          </p>
          <p className="mt-0.5 text-[10px] text-[#5B635D] truncate">Pending delivery</p>
        </div>

        <div className="pl-2.5 sm:pl-5 py-4 min-w-0 tokra-kpi-in">
          <p className="kpi-label">Delivered</p>
          <p className="mt-1 kpi-value text-[#2E7D32] whitespace-nowrap">
            {completedDeliveries.length}
          </p>
          <p className="mt-0.5 text-[10px] text-[#2E7D32] font-medium truncate">Completed today</p>
        </div>
      </section>

      {/* Alerts */}
      {errorMsg && (
        <div
          role="alert"
          className="mt-3 border-l-2 border-[#A63A3A] bg-[#F9EFEF] px-3 py-2 flex items-center justify-between gap-2 text-xs font-semibold text-[#A63A3A] tokra-toast-in"
        >
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} aria-label="Dismiss error">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          className="mt-3 border-l-2 border-[#2E7D32] bg-[#EBF2EC] px-3 py-2 flex items-center justify-between gap-2 text-xs font-semibold text-[#2E7D32] tokra-toast-in"
        >
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {statusNotice}
          </span>
          <button type="button" onClick={() => setStatusNotice(null)} aria-label="Dismiss status">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Order Search Bar (strictly filters this rider's own assigned & completed deliveries) */}
      <div className="pt-4">
        <div className="relative flex items-center min-h-[40px] rounded-xl bg-[#FFFFFF] border border-[#E4DFD3] px-3 focus-within:border-[#2E7D32] transition-colors">
          <Search className="w-4 h-4 text-[#2E7D32] shrink-0 me-2" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search order ID, name, or phone..."
            aria-label="Search your assigned orders by ID, name, or phone"
            data-testid="rider-orders-search-input"
            className="w-full bg-transparent text-xs sm:text-sm font-semibold text-[#1E2420] placeholder:text-[#8A928C] placeholder:font-normal focus:outline-none py-1.5"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                searchInputRef.current?.focus();
              }}
              aria-label="Clear rider order search"
              data-testid="rider-orders-search-clear"
              className="ms-1.5 w-6 h-6 rounded-full flex items-center justify-center text-[#5B635D] hover:bg-[#F1EDE4] shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Assigned Deliveries Section */}
      <section className="pt-4">
        <div className="flex items-center justify-between pb-2 border-b border-[#E4DFD3]">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D]">
            Assigned Deliveries ({filteredActiveDeliveries.length}{' '}
            {filteredActiveDeliveries.length === 1 ? 'Order' : 'Orders'})
          </h2>
          <span className="text-xs font-bold text-[#2E7D32] tabular-nums">
            {filteredActiveDeliveries.length} pending
          </span>
        </div>

        {loading ? (
          <FlatListSkeleton rows={3} />
        ) : filteredActiveDeliveries.length === 0 ? (
          /* Borderless Zero-Dabba Empty State (Page 33) */
          <div className="py-12 text-center space-y-2">
            <Truck className="w-8 h-8 text-[#CFC8B8] mx-auto" />
            <p className="text-sm font-bold text-[#1E2420]">
              {isSearchActive ? 'No matching assigned orders' : 'No deliveries assigned yet'}
            </p>
            <p className="text-xs text-[#5B635D] max-w-xs mx-auto">
              {isSearchActive
                ? 'Try clearing the search bar or searching another assigned order ID, name, or phone.'
                : 'Orders assigned to you by admin will appear here.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E4DFD3] lg:grid lg:grid-cols-2 lg:gap-x-8 lg:divide-y-0">
            {filteredActiveDeliveries.map((order) => {
              const isBusy = updatingId === order.id;
              const isCompleting = completingId === order.id;
              const isJustPaid = justPaidId === order.id;
              const isPaid = order.paymentStatus === 'paid';
              const { houseAddress, landmark } = splitHouseAndLandmark(order.houseNo);
              const mapsUrl =
                order.lat != null && order.lng != null
                  ? buildGoogleMapsUrl(order.lat, order.lng)
                  : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                      `${houseAddress || 'Arifwala'}, Arifwala, Pakistan`
                    )}`;
              const timeStr = formatOrderTime(order.createdAt);
              const isExpanded = moreOptionsOrderId === order.id;

              return (
                <article
                  key={order.id}
                  className={`py-5 space-y-3.5 bg-[#F8F6F0] lg:border-b lg:border-[#E4DFD3] ${
                    isCompleting ? 'tokra-row-exit' : ''
                  }`}
                >
                  {/* Order # + Status Badge + Timestamp */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-sm font-extrabold text-[#1E2420]">
                        #{order.orderNumber}
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#EBF2EC] text-[#2E7D32] text-[10px] font-bold">
                        {order.status === 'confirmed' && (
                          <span className="tokra-live-dot" aria-hidden="true" />
                        )}
                        <span>{order.status === 'confirmed' ? 'Ready to Deliver' : 'Assigned'}</span>
                      </span>
                      {order.isUrgent && (
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[#F9EFEF] text-[#A63A3A] text-[10px] font-bold">
                          <Zap className="w-3 h-3" />
                          Urgent
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-[#5B635D] tabular-nums shrink-0">
                      {timeStr || getDeliverySlotDisplayLabel(order.deliverySlot)}
                    </span>
                  </div>

                  {/* Customer Name, Phone & Full Delivery Address */}
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-[#1E2420]">
                      {order.customerName}
                      {order.customerPhone && (
                        <span className="font-normal text-xs text-[#5B635D] ms-1.5 tabular-nums">
                          · {order.customerPhone}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-[#5B635D] flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#2E7D32] shrink-0 mt-0.5" />
                      <span>
                        {houseAddress || 'Arifwala Delivery Location'}
                        {landmark ? ` (${landmark})` : ''}
                      </span>
                    </p>
                  </div>

                  {/* Items Summary */}
                  <p className="text-xs text-[#5B635D] border-y border-[#E4DFD3] py-2">
                    {order.items
                      .map((it) => `${formatProductName(it.nameEn)} × ${formatQtyLabel(it.qty, it.unit)}`)
                      .join(', ')}
                  </p>

                  {/* Total to Collect Row (Page 33) */}
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-[#1E2420]">
                        {isPaid ? 'Payment Collected' : 'Total to Collect'}
                      </p>
                      <p className="text-[11px] text-[#5B635D]">
                        {isOnlinePaymentMethod(order.paymentMethod)
                          ? 'Online Payment'
                          : 'Cash on Delivery'}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-base font-extrabold text-[#1E2420] tabular-nums whitespace-nowrap">
                        {formatRs(order.total)}{' '}
                        <span className="text-xs font-bold text-[#2E7D32]">
                          {isPaid
                            ? 'Paid ✓'
                            : isOnlinePaymentMethod(order.paymentMethod)
                            ? 'Online'
                            : 'COD'}
                        </span>
                      </p>
                      <p className="text-[11px] text-[#5B635D]">
                        {isPaid
                          ? 'Settled at doorstep'
                          : isOnlinePaymentMethod(order.paymentMethod)
                          ? 'Verify bank / txn'
                          : 'Cash on Delivery'}
                      </p>
                    </div>
                  </div>

                  {/* Mandatory 2×2 Flat Pill Action Buttons (Strict 60-30-10 Palette) */}
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    {/* Row 1 Left: View Map (#F1EDE4 / #1E2420) */}
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] rounded-full bg-[#F1EDE4] border border-[#E4DFD3] hover:border-[#1E2420] text-[#1E2420] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
                    >
                      <MapPin className="w-3.5 h-3.5 text-[#1E2420]" />
                      <span>View Map</span>
                    </a>

                    {/* Row 1 Right: Call Customer (Outline #1E2420) */}
                    <a
                      href={`tel:${(order.customerPhone || '').replace(/[^\d+]/g, '')}`}
                      className="min-h-[42px] rounded-full border border-[#1E2420] hover:bg-[#F1EDE4] text-[#1E2420] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
                    >
                      <Phone className="w-3.5 h-3.5 text-[#1E2420]" />
                      <span>Call Customer</span>
                    </a>

                    {/* Row 2 Left: Cash Paid OK (Solid #1E2420 -> Confirmed #EBF2EC/#2E7D32) */}
                    <button
                      type="button"
                      disabled={isBusy || isPaid}
                      onClick={() => void handleCashPaidOk(order)}
                      className={`min-h-[42px] rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all duration-200 ${
                        isPaid
                          ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]/30'
                          : 'bg-[#1E2420] hover:bg-[#1E2420]/90 text-[#F8F6F0]'
                      } ${isJustPaid ? 'tokra-cart-pop' : ''} disabled:opacity-90`}
                    >
                      {isPaid ? (
                        <Check className="w-3.5 h-3.5 tokra-check-pop" />
                      ) : (
                        <Banknote className="w-3.5 h-3.5" />
                      )}
                      <span>{isPaid ? 'Cash Paid ✓' : 'Cash Paid OK'}</span>
                    </button>

                    {/* Row 2 Right: ✓ Mark Delivered (Solid Fresh Leaf Green #2E7D32) */}
                    <button
                      type="button"
                      disabled={isBusy || isCompleting}
                      onClick={() => void handleMarkDelivered(order)}
                      className="min-h-[42px] rounded-full bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
                    >
                      <Check className={`w-3.5 h-3.5 ${isCompleting ? 'tokra-check-pop' : ''}`} />
                      <span>
                        {isCompleting ? 'Delivered!' : isBusy ? 'Saving...' : 'Mark Delivered'}
                      </span>
                    </button>
                  </div>

                  {/* Subtle Secondary Options (Online Bank Txn / Udhaar / Failed Delivery) */}
                  <div className="pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOptionsOrderId(isExpanded ? null : order.id);
                        setVerifiedTxnId(order.transactionId || '');
                      }}
                      className="text-[11px] font-semibold text-[#5B635D] hover:text-[#1E2420]"
                    >
                      {isExpanded
                        ? 'Hide extra delivery options'
                        : 'Online Bank Txn / Udhaar / Report Failed Delivery'}
                    </button>

                    {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-[#E4DFD3] space-y-3 text-xs">
                        <div className="flex items-end gap-2">
                          <div className="flex-1">
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                              Online Payment Txn ID (Optional)
                            </label>
                            <input
                              type="text"
                              value={verifiedTxnId}
                              onChange={(e) => setVerifiedTxnId(e.target.value)}
                              placeholder="Enter Bank / Easypaisa Txn ID"
                              className="flat-input text-xs"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void handleMarkDelivered(order, 'online_bank', verifiedTxnId)
                            }
                            className="min-h-[34px] px-3 rounded-full bg-[#EBF2EC] text-[#2E7D32] font-bold inline-flex items-center gap-1 shrink-0"
                          >
                            <Landmark className="w-3.5 h-3.5" />
                            <span>Bank Paid</span>
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleMarkDelivered(order, 'udhaar')}
                            className="min-h-[34px] px-3 rounded-full border border-[#E4DFD3] hover:bg-[#F1EDE4] text-[#1E2420] font-semibold inline-flex items-center gap-1"
                          >
                            <BookOpen className="w-3.5 h-3.5 text-[#1E2420]" />
                            <span>Mark Delivered on Udhaar</span>
                          </button>
                        </div>

                        <div className="pt-2 border-t border-[#E4DFD3] space-y-2">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-[#A63A3A]">
                            Report Failed Delivery
                          </label>
                          <div className="flex items-end gap-2">
                            <select
                              value={failedReason}
                              onChange={(e) => setFailedReason(e.target.value)}
                              className="flat-input text-xs flex-1"
                            >
                              {FAILED_DELIVERY_REASONS.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleMarkFailed(order)}
                              className="min-h-[34px] px-3 rounded-full bg-[#A63A3A] hover:bg-[#8E2F2F] text-[#F8F6F0] font-bold inline-flex items-center gap-1 shrink-0"
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>Mark Failed</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Completed Today Summary */}
      {filteredCompletedDeliveries.length > 0 && (
        <section className="pt-6">
          <div className="pb-2 border-b border-[#E4DFD3] flex items-center justify-between">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D]">
              Completed Deliveries
            </h2>
            <span className="text-xs font-semibold text-[#5B635D] tabular-nums">
              {filteredCompletedDeliveries.length}
            </span>
          </div>
          <div className="divide-y divide-[#E4DFD3]">
            {filteredCompletedDeliveries.slice(0, 10).map((ord) => (
              <div
                key={ord.id}
                className="py-3 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-[#1E2420] truncate">
                    #{ord.orderNumber} · {ord.customerName}
                  </p>
                  <p className="text-[11px] text-[#5B635D]">
                    Delivered ·{' '}
                    {ord.paymentCollectedMethod === 'online_bank'
                      ? 'Bank'
                      : ord.paymentCollectedMethod === 'udhaar'
                      ? 'Udhaar'
                      : 'Cash'}
                  </p>
                </div>
                <span className="font-extrabold text-[#2E7D32] tabular-nums shrink-0 whitespace-nowrap">
                  {formatRs(ord.total)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Mandatory Page 33 Counter Handover Footer Note */}
      <footer className="pt-8 text-center">
        <p className="text-xs text-[#5B635D] border-t border-[#E4DFD3] pt-4">
          All cash collections must be handed over &amp; settled with Admin Khata Book at the
          counter.
        </p>
      </footer>
    </div>
  );
};
