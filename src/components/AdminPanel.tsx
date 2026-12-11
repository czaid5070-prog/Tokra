// v5 - Tokra Admin Panel with incremental ?since= polling (D1 optimized), no colonies/sub-admins
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  BellRing,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Package,
  RefreshCw,
  Settings,
  ShoppingBasket,
  UserCog,
  Users,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import {
  ApiError,
  fetchOrdersByDate,
  fetchOrdersPage,
  fetchRiders,
  recomputeAndSaveDailySummary,
} from '../lib/apiService';
import type { BusinessSettings, DailySummary, Order, Product, Rider } from '../types';
import { formatRs, getTodayDateKey } from '../utils/calculations';
import {
  getAlertsMuted,
  getBrowserNotificationPermission,
  isOrderAudioUnlocked,
  playOrderAlertSound,
  requestBrowserNotificationPermission,
  setAlertsMuted,
  triggerOrderBrowserNotification,
  unlockOrderAlertAudio,
} from '../utils/notifications';
import { AdminCustomersSettings } from './admin/AdminCustomersSettings';
import { AdminDashboard } from './admin/AdminDashboard';
import { AdminExpensesReports } from './admin/AdminExpensesReports';
import { AdminMainAccount } from './admin/AdminMainAccount';
import { AdminMandiAccount } from './admin/AdminMandiAccount';
import { AdminOrders } from './admin/AdminOrders';
import { AdminProducts } from './admin/AdminProducts';
import { AdminRiders } from './admin/AdminRiders';

interface AdminPanelProps {
  products: Product[];
  settings: BusinessSettings;
  onRefreshPublic: () => Promise<void>;
  onSettingsUpdated: (next: BusinessSettings) => void;
}

type AdminTab =
  | 'dashboard'
  | 'orders'
  | 'products'
  | 'mandi'
  | 'expenses'
  | 'riders'
  | 'account'
  | 'settings';

const TABS: { id: AdminTab; labelEn: string; labelUr: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'dashboard', labelEn: 'Dashboard', labelUr: 'ڈیش بورڈ', icon: LayoutDashboard },
  { id: 'orders', labelEn: 'Orders', labelUr: 'آرڈرز', icon: ClipboardList },
  { id: 'products', labelEn: 'Items', labelUr: 'سبزیاں و پھل', icon: Package },
  { id: 'mandi', labelEn: 'Mandi Account', labelUr: 'منڈی کھاتہ', icon: ShoppingBasket },
  { id: 'expenses', labelEn: 'Expenses & P&L', labelUr: 'اخراجات و منافع', icon: BarChart3 },
  { id: 'riders', labelEn: 'Riders', labelUr: 'رائیڈرز', icon: Users },
  { id: 'account', labelEn: 'Main Admin Account', labelUr: 'مین ایڈمن اکاؤنٹ', icon: UserCog },
  { id: 'settings', labelEn: 'Settings', labelUr: 'سیٹنگز', icon: Settings },
];

export const AdminPanel: React.FC<AdminPanelProps> = ({
  products,
  settings,
  onRefreshPublic,
  onSettingsUpdated,
}) => {
  const { user, signOut, refreshAuthRole } = useAuth();
  const { lang, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [riders, setRiders] = useState<Rider[]>([]);
  const [latestOrders, setLatestOrders] = useState<Order[]>([]);
  const [latestOrdersHasMore, setLatestOrdersHasMore] = useState<boolean>(false);
  const [todayKeyState, setTodayKeyState] = useState<string>(() => getTodayDateKey());
  const [todayOrders, setTodayOrders] = useState<Order[]>([]);
  const [todayOverflowed, setTodayOverflowed] = useState<boolean>(false);
  const [todaySummary, setTodaySummary] = useState<DailySummary | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSynced, setLastSynced] = useState<Date>(new Date());
  const [syncVersion, setSyncVersion] = useState(0);

  const knownOrderIdsRef = useRef<Set<string> | null>(null);
  const lastServerCursorRef = useRef<string | null>(null);
  const latestOrdersRef = useRef<Order[]>([]);
  const lastTodaySignatureRef = useRef<string>('');
  const hasTodaySummaryRef = useRef<boolean>(false);
  const inFlightRef = useRef<boolean>(false);
  const pendingSoundUrgentRef = useRef<boolean | null>(null);
  const lastRidersFetchRef = useRef<number>(0);
  const lastSummaryRecomputeAtRef = useRef<number>(0);
  const summaryDirtyRef = useRef<boolean>(true);
  const summaryInFlightRef = useRef<boolean>(false);
  const todayOrdersRef = useRef<Order[]>([]);

  const SUMMARY_RECOMPUTE_INTERVAL_MS = 3.5 * 60 * 1000;

  const [newOrderAlerts, setNewOrderAlerts] = useState<Order[]>([]);
  const [muted, setMuted] = useState<boolean>(() => getAlertsMuted());
  const [audioReady, setAudioReady] = useState<boolean>(() => isOrderAudioUnlocked());
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getBrowserNotificationPermission()
  );

  useEffect(() => {
    if (muted) return;

    const handleGestureUnlock = async () => {
      const unlocked = await unlockOrderAlertAudio();
      if (unlocked) {
        setAudioReady(true);
        if (pendingSoundUrgentRef.current !== null) {
          const urgent = pendingSoundUrgentRef.current;
          pendingSoundUrgentRef.current = null;
          void playOrderAlertSound(urgent);
        }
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
  }, [muted]);

  const toggleMute = async () => {
    if (!muted && !audioReady) {
      const unlocked = await unlockOrderAlertAudio();
      setAudioReady(unlocked);
      if (unlocked) {
        await playOrderAlertSound(false);
      }
      return;
    }

    const nextMuted = !muted;
    setMuted(nextMuted);
    setAlertsMuted(nextMuted);
    if (!nextMuted) {
      const unlocked = await unlockOrderAlertAudio();
      setAudioReady(unlocked);
      if (unlocked) {
        await playOrderAlertSound(false);
      }
    }
  };

  const handleEnableBrowserNotifs = async () => {
    const res = await requestBrowserNotificationPermission();
    setNotifPermission(res);
  };

  const runSummaryRecompute = useCallback(async (dateKey: string) => {
    if (summaryInFlightRef.current) return;
    summaryInFlightRef.current = true;
    try {
      const sum = await recomputeAndSaveDailySummary(dateKey);
      hasTodaySummaryRef.current = true;
      lastSummaryRecomputeAtRef.current = Date.now();
      summaryDirtyRef.current = false;
      setTodaySummary(sum);
    } finally {
      summaryInFlightRef.current = false;
    }
  }, []);

  const syncTodayAndLoad = useCallback(
    async (options: boolean | { forceRiders?: boolean; forceSummary?: boolean; fullReload?: boolean } = false) => {
      if (inFlightRef.current) return;
      const forceRiders = typeof options === 'boolean' ? options : Boolean(options.forceRiders);
      const forceSummary = typeof options === 'boolean' ? options : Boolean(options.forceSummary);
      const fullReload = typeof options === 'boolean' ? options : Boolean(options.fullReload);

      inFlightRef.current = true;
      setSyncError(null);
      setIsRefreshing(true);
      try {
        const today = getTodayDateKey();
        const dateRolledOver = today !== todayKeyState;
        setTodayKeyState(today);

        const shouldFetchRiders = forceRiders || Date.now() - lastRidersFetchRef.current >= 5 * 60_000;
        const canIncremental = !fullReload && !dateRolledOver && Boolean(lastServerCursorRef.current);

        const [riderList, latestRes] = await Promise.all([
          shouldFetchRiders ? fetchRiders() : Promise.resolve(null),
          canIncremental
            ? fetchOrdersPage({ since: lastServerCursorRef.current!, pageSize: 100, offset: 0 })
            : fetchOrdersPage({ pageSize: 50, offset: 0 }),
        ]);

        if (riderList !== null) {
          lastRidersFetchRef.current = Date.now();
          setRiders(riderList);
        }

        if (latestRes.serverTime) {
          // Slight 2-second overlap buffer so orders written in the same second are never missed
          const cursorMs = Date.parse(latestRes.serverTime);
          lastServerCursorRef.current = Number.isFinite(cursorMs)
            ? new Date(cursorMs - 2000).toISOString()
            : latestRes.serverTime;
        }

        let mergedLatest: Order[];
        if (canIncremental) {
          const updatesById = new Map<string, Order>();
          for (const o of latestRes.orders) {
            updatesById.set(o.id, o);
          }
          const combined: Order[] = [...latestRes.orders];
          for (const prev of latestOrdersRef.current) {
            if (!updatesById.has(prev.id)) {
              combined.push(prev);
            }
          }
          combined.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
          mergedLatest = combined.slice(0, 120);
        } else {
          mergedLatest = latestRes.orders;
          setLatestOrdersHasMore(latestRes.hasMore);
        }

        latestOrdersRef.current = mergedLatest;
        setLatestOrders(mergedLatest);

        // Detect newly arrived orders
        if (knownOrderIdsRef.current === null) {
          knownOrderIdsRef.current = new Set(mergedLatest.map((o) => o.id));
        } else {
          const freshlyArrived = latestRes.orders.filter((o) => !knownOrderIdsRef.current!.has(o.id));
          if (freshlyArrived.length > 0) {
            freshlyArrived.forEach((o) => knownOrderIdsRef.current!.add(o.id));
            setNewOrderAlerts((prev) => {
              const seen = new Set<string>();
              const merged: Order[] = [];
              for (const o of [...freshlyArrived, ...prev]) {
                if (!seen.has(o.id)) {
                  seen.add(o.id);
                  merged.push(o);
                }
              }
              return merged.slice(0, 8);
            });
            const hasUrgent = freshlyArrived.some((o) => o.isUrgent);
            const played = await playOrderAlertSound(hasUrgent);
            setAudioReady(isOrderAudioUnlocked());
            if (!played && !getAlertsMuted()) {
              pendingSoundUrgentRef.current = hasUrgent;
            }
            freshlyArrived.forEach((o) => triggerOrderBrowserNotification(o, lang));
          }
        }

        let todayOrdList = mergedLatest.filter((o) => o.dateKey === today);
        let overflowed = false;
        if (!canIncremental && latestRes.hasMore && mergedLatest.length === 50 && mergedLatest[49]?.dateKey === today) {
          todayOrdList = await fetchOrdersByDate(today);
          overflowed = todayOrdList.length >= 200;
        }
        todayOrdersRef.current = todayOrdList;
        setTodayOrders(todayOrdList);
        setTodayOverflowed(overflowed);

        const sig = todayOrdList
          .map((o) => `${o.id}:${o.status === 'cancelled' ? 0 : 1}:${o.total}`)
          .join('|');
        if (sig !== lastTodaySignatureRef.current) {
          lastTodaySignatureRef.current = sig;
          summaryDirtyRef.current = true;
        }

        const intervalElapsed =
          Date.now() - lastSummaryRecomputeAtRef.current >= SUMMARY_RECOMPUTE_INTERVAL_MS;
        if (forceSummary || !hasTodaySummaryRef.current || (summaryDirtyRef.current && intervalElapsed)) {
          await runSummaryRecompute(today);
        }

        setLastSynced(new Date());
        setSyncVersion((v) => v + 1);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await refreshAuthRole();
        }
        const msg =
          err instanceof Error
            ? err.message
            : lang === 'ur'
            ? 'ایڈمن ڈیٹا لوڈ نہیں ہو سکا۔'
            : 'Failed to sync admin data.';
        setSyncError(msg);
      } finally {
        inFlightRef.current = false;
        setIsRefreshing(false);
      }
    },
    [todayKeyState, refreshAuthRole, runSummaryRecompute, SUMMARY_RECOMPUTE_INTERVAL_MS, lang]
  );

  useEffect(() => {
    if (activeTab === 'dashboard' && summaryDirtyRef.current && hasTodaySummaryRef.current) {
      void runSummaryRecompute(getTodayDateKey());
    }
  }, [activeTab, runSummaryRecompute]);

  const handleOrderMutatedLocally = useCallback(
    async (
      orderId: string,
      patch: Partial<Pick<Order, 'status' | 'riderId' | 'riderName' | 'paymentStatus'>>
    ) => {
      const prevOrder = todayOrdersRef.current.find((o) => o.id === orderId);
      const nextTodayList = todayOrdersRef.current.map((o) =>
        o.id === orderId ? { ...o, ...patch } : o
      );
      todayOrdersRef.current = nextTodayList;
      latestOrdersRef.current = latestOrdersRef.current.map((o) =>
        o.id === orderId ? { ...o, ...patch } : o
      );
      setLatestOrders(latestOrdersRef.current);
      setTodayOrders(nextTodayList);

      if (patch.status !== undefined && prevOrder && prevOrder.status !== patch.status) {
        const wasCancelled = prevOrder.status === 'cancelled';
        const isCancelled = patch.status === 'cancelled';
        if (wasCancelled !== isCancelled) {
          const deltaCount = isCancelled ? -1 : 1;
          const deltaSales = isCancelled ? -prevOrder.total : prevOrder.total;
          summaryDirtyRef.current = true;
          lastTodaySignatureRef.current = nextTodayList
            .map((o) => `${o.id}:${o.status === 'cancelled' ? 0 : 1}:${o.total}`)
            .join('|');
          setTodaySummary((prevSum) =>
            prevSum
              ? {
                  ...prevSum,
                  ordersCount: Math.max(0, prevSum.ordersCount + deltaCount),
                  totalSales: Math.max(0, prevSum.totalSales + deltaSales),
                  grossProfit: prevSum.grossProfit + deltaSales,
                  netProfit: prevSum.netProfit + deltaSales,
                }
              : prevSum
          );
        }
      }
    },
    []
  );

  // 35-second incremental auto-refresh with page visibility pause/resume
  useEffect(() => {
    void syncTodayAndLoad({ fullReload: true, forceRiders: true });

    let timer: number | null = null;

    const scheduleNext = () => {
      if (timer) window.clearInterval(timer);
      timer = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          void syncTodayAndLoad(false);
        }
      }, 35_000);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void syncTodayAndLoad(false);
        scheduleNext();
      } else if (timer) {
        window.clearInterval(timer);
        timer = null;
      }
    };

    scheduleNext();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (timer) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [syncTodayAndLoad]);

  return (
    <div className="max-w-7xl mx-auto py-4 px-4 pb-16">
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        <aside className="w-full lg:w-60 shrink-0 bg-white rounded-2xl border border-stone-200 p-3 shadow-sm no-print">
          <div className="px-3 py-2 border-b border-stone-100 mb-2 flex items-center justify-between lg:block">
            <div>
              <div className="text-sm font-extrabold text-[#1A201C]">{t.adminPanel}</div>
              <div className="text-xs text-[#5C665F] truncate">@{user?.username || user?.email}</div>
            </div>
            <button
              type="button"
              onClick={signOut}
              className="lg:hidden min-h-[38px] px-3 rounded-xl bg-stone-100 text-xs font-semibold text-[#1A201C] flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t.signOut}</span>
            </button>
          </div>

          <nav
            aria-label="Admin sections"
            className="grid grid-cols-2 sm:grid-cols-4 lg:flex lg:flex-col gap-1.5 lg:gap-1"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`w-full min-h-[42px] px-2.5 sm:px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 transition ${
                    active ? 'bg-[#15803d] text-white' : 'text-[#5C665F] hover:bg-stone-100 hover:text-[#1A201C]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{lang === 'ur' ? tab.labelUr : tab.labelEn}</span>
                </button>
              );
            })}
          </nav>

          <div className="hidden lg:block pt-3 mt-3 border-t border-stone-100">
            <button
              type="button"
              onClick={signOut}
              className="w-full min-h-[42px] px-3 rounded-xl text-xs font-semibold text-red-700 hover:bg-red-50 flex items-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              <span>{t.signOut}</span>
            </button>
          </div>
        </aside>

        <div className="flex-1 min-w-0 w-full space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-stone-200 p-3.5 shadow-sm no-print">
            <div className="text-xs text-[#5C665F]">
              {lang === 'ur'
                ? 'خودکار اپڈیٹ (ہر 35 سیکنڈ) · آخری اپڈیٹ: '
                : 'Auto-refresh active (every 35s) · Last updated: '}
              <span className="font-semibold text-[#1A201C] tabular-nums">
                {lastSynced.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {notifPermission === 'default' && (
                <button
                  type="button"
                  onClick={handleEnableBrowserNotifs}
                  className="min-h-[38px] px-3 rounded-xl border border-amber-300 bg-amber-50 text-xs font-semibold text-amber-900 flex items-center gap-1.5 hover:bg-amber-100"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>{lang === 'ur' ? 'الرٹ آن کریں' : 'Enable Alerts'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void toggleMute()}
                aria-label={muted ? 'Unmute order alerts' : 'Mute order alerts'}
                className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition ${
                  muted
                    ? 'border-stone-300 bg-stone-100 text-[#5C665F]'
                    : !audioReady
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-emerald-200 bg-emerald-50 text-[#15803d]'
                }`}
              >
                {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                <span>
                  {muted
                    ? lang === 'ur'
                      ? 'خاموش'
                      : 'Muted'
                    : !audioReady
                    ? lang === 'ur'
                      ? 'آواز چالو کریں'
                      : 'Tap to Enable Sound'
                    : lang === 'ur'
                    ? 'آواز آن'
                    : 'Sound On'}
                </span>
              </button>
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => void syncTodayAndLoad(true)}
                className="min-h-[38px] px-3.5 rounded-xl border border-stone-300 bg-white text-xs font-semibold text-[#1A201C] flex items-center gap-1.5 hover:bg-stone-50 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#15803d] ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>
                  {isRefreshing
                    ? lang === 'ur'
                      ? 'تازہ ہو رہا ہے...'
                      : 'Refreshing...'
                    : lang === 'ur'
                    ? 'ابھی تازہ کریں'
                    : 'Manual Refresh'}
                </span>
              </button>
            </div>
          </div>

          {newOrderAlerts.length > 0 && (
            <div className="space-y-2 no-print" role="status" aria-live="polite">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-bold text-[#1A201C] flex items-center gap-1.5">
                  <BellRing className="w-4 h-4 text-[#15803d]" />
                  <span>
                    {lang === 'ur'
                      ? `نئے آرڈرز موصول ہوئے (${newOrderAlerts.length})`
                      : `New Orders Received (${newOrderAlerts.length})`}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setNewOrderAlerts([])}
                  className="text-xs font-semibold text-[#5C665F] hover:text-[#1A201C] hover:underline"
                >
                  {lang === 'ur' ? 'سب بند کریں' : 'Dismiss All'}
                </button>
              </div>
              {newOrderAlerts.map((ord) => (
                <div
                  key={ord.id}
                  className={`rounded-2xl border p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3 ${
                    ord.isUrgent
                      ? 'bg-red-50 border-red-300 text-red-950'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-sm">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-extrabold ${
                        ord.isUrgent ? 'bg-red-600 text-white' : 'bg-[#15803d] text-white'
                      }`}
                    >
                      {ord.isUrgent && <Zap className="w-3 h-3" />}
                      <span>{ord.isUrgent ? t.urgentBadge : t.normalBadge}</span>
                    </span>
                    <span className="font-mono font-bold">{ord.orderNumber}</span>
                    <span>·</span>
                    <span className="font-bold">{ord.customerName}</span>
                    {ord.houseNo && (
                      <>
                        <span>·</span>
                        <span className="truncate max-w-[180px]">{ord.houseNo}</span>
                      </>
                    )}
                    <span>·</span>
                    <span className="font-extrabold tabular-nums">{formatRs(ord.total)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('orders')}
                      className="min-h-[32px] px-3 rounded-lg bg-white border border-stone-200 text-xs font-bold text-[#1A201C] hover:bg-stone-50"
                    >
                      {lang === 'ur' ? 'آرڈرز دیکھیں' : 'View Orders'}
                    </button>
                    <button
                      type="button"
                      aria-label={lang === 'ur' ? 'اطلاع بند کریں' : 'Dismiss notification'}
                      onClick={() => setNewOrderAlerts((prev) => prev.filter((a) => a.id !== ord.id))}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-stone-500 hover:bg-white/70"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {syncError && (
            <div className="rounded-2xl bg-red-50 border border-red-200 p-4 flex flex-wrap items-center justify-between gap-3 no-print">
              <p className="text-xs font-medium text-red-800">{syncError}</p>
              <button
                type="button"
                onClick={async () => {
                  await refreshAuthRole();
                  await syncTodayAndLoad(true);
                }}
                className="min-h-[36px] px-3.5 rounded-xl bg-red-700 text-white text-xs font-bold hover:bg-red-800"
              >
                {lang === 'ur' ? 'سیشن تازہ کر کے دوبارہ کوشش کریں' : 'Refresh Session & Retry'}
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <AdminDashboard
              todaySummary={todaySummary}
              todayOrders={todayOrders}
              onRefreshSync={() => syncTodayAndLoad({ forceSummary: true })}
              onNavigateTab={(tabName) => setActiveTab(tabName as AdminTab)}
            />
          )}
          {activeTab === 'orders' && (
            <AdminOrders
              riders={riders}
              todayKey={todayKeyState}
              todayOrders={todayOrders}
              todayOverflowed={todayOverflowed}
              latestOrders={latestOrders}
              latestHasMore={latestOrdersHasMore}
              syncVersion={syncVersion}
              onOrderUpdated={() => syncTodayAndLoad(false)}
              onOrderMutated={handleOrderMutatedLocally}
            />
          )}
          {activeTab === 'products' && <AdminProducts products={products} onRefresh={onRefreshPublic} />}
          {activeTab === 'mandi' && (
            <AdminMandiAccount
              products={products}
              onDataChanged={() => syncTodayAndLoad({ forceSummary: true })}
            />
          )}
          {activeTab === 'expenses' && (
            <AdminExpensesReports onDataChanged={() => syncTodayAndLoad({ forceSummary: true })} />
          )}
          {activeTab === 'riders' && (
            <AdminRiders
              riders={riders}
              onRefresh={async () => {
                lastRidersFetchRef.current = Date.now();
                setRiders(await fetchRiders());
              }}
            />
          )}
          {activeTab === 'account' && <AdminMainAccount />}
          {activeTab === 'settings' && (
            <AdminCustomersSettings
              settings={settings}
              onSettingsSaved={onSettingsUpdated}
              onDataReset={async () => {
                await onRefreshPublic();
                await syncTodayAndLoad(true);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
