// v7 - Tokra Admin Shell: Lazy-loaded tabs, graceful 401 re-login modal, initial recovery codes modal, deliveryDate-aware polling
import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Copy, Lock, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  ApiError,
  fetchOrdersPage,
  fetchRiders,
} from '../lib/apiService';
import type { BusinessSettings, Order, Product, Rider } from '../types';
import { getTodayDateKey, getYesterdayDateKey } from '../utils/calculations';
import {
  playOrderAlertSound,
  triggerOrderBrowserNotification,
  unlockOrderAlertAudio,
} from '../utils/notifications';
import { getTurnstileSiteKey, TurnstileWidget } from './TurnstileWidget';

const AdminOrders = lazy(() =>
  import('./admin/AdminOrders').then((m) => ({ default: m.AdminOrders }))
);
const AdminProducts = lazy(() =>
  import('./admin/AdminProducts').then((m) => ({ default: m.AdminProducts }))
);
const KhataBook = lazy(() =>
  import('./admin/khata/KhataBook').then((m) => ({ default: m.KhataBook }))
);
const AdminSalesProfit = lazy(() =>
  import('./admin/AdminSalesProfit').then((m) => ({ default: m.AdminSalesProfit }))
);
const AdminRiders = lazy(() =>
  import('./admin/AdminRiders').then((m) => ({ default: m.AdminRiders }))
);
const AdminReviews = lazy(() =>
  import('./admin/AdminReviews').then((m) => ({ default: m.AdminReviews }))
);
const AdminCustomersSettings = lazy(() =>
  import('./admin/AdminCustomersSettings').then((m) => ({ default: m.AdminCustomersSettings }))
);
const AdminCustomers = lazy(() =>
  import('./admin/AdminCustomers').then((m) => ({ default: m.AdminCustomers }))
);
const AdminWatchdog = lazy(() =>
  import('./admin/AdminWatchdog').then((m) => ({ default: m.AdminWatchdog }))
);

export type AdminTab =
  | 'orders'
  | 'items'
  | 'expenses'
  | 'reports'
  | 'riders'
  | 'reviews'
  | 'customers'
  | 'watchdog'
  | 'settings';

interface AdminPanelProps {
  activeTab: AdminTab;
  onSelectTab?: (tab: AdminTab) => void;
  refreshNonce?: number;
  products: Product[];
  settings: BusinessSettings;
  onRefreshPublic: () => Promise<void>;
  onSettingsUpdated: (s: BusinessSettings) => void;
}

const SILENT_REFRESH_INTERVAL_MS = 35_000;

function mergeUpdatedOrders(existing: Order[], incoming: Order[]): Order[] {
  const byId = new Map<string, Order>();
  for (const o of existing) byId.set(o.id, o);
  for (const o of incoming) byId.set(o.id, o);
  return Array.from(byId.values()).sort((a, b) => {
    const ta = typeof a.createdAt === 'string' ? a.createdAt : '';
    const tb = typeof b.createdAt === 'string' ? b.createdAt : '';
    return tb.localeCompare(ta);
  });
}

function isWithinActiveDeliveryWindow(order: Order, yesterdayKey: string): boolean {
  const effDelivery = order.deliveryDate || order.dateKey;
  return effDelivery >= yesterdayKey || order.dateKey >= yesterdayKey;
}

const TabLoadingFallback: React.FC = () => (
  <div className="mx-auto max-w-4xl px-4 py-12 text-center text-sm text-slate-400">
    Loading section...
  </div>
);

export const AdminPanel: React.FC<AdminPanelProps> = ({
  activeTab,
  onSelectTab,
  refreshNonce = 0,
  products,
  settings,
  onRefreshPublic,
  onSettingsUpdated,
}) => {
  const {
    user,
    role,
    signIn,
    signOut,
    initialAdminRecoveryCodes,
    dismissInitialAdminRecoveryCodes,
    adminReloginRequired,
    triggerAdminRelogin,
  } = useAuth();

  const [orders, setOrders] = useState<Order[]>([]);
  const [riders, setRiders] = useState<Rider[]>([]);
  const [ordersLoading, setOrdersLoading] = useState<boolean>(true);
  const [todayKey, setTodayKey] = useState<string>(() => getTodayDateKey());
  const [yesterdayKey, setYesterdayKey] = useState<string>(() => getYesterdayDateKey());
  const [panelError, setPanelError] = useState<string | null>(null);
  const [khataSubTab, setKhataSubTab] = useState<'parties' | 'daily' | 'team' | 'tijori'>('parties');

  // Initial recovery codes copy state
  const [copiedInitCodes, setCopiedInitCodes] = useState(false);

  // Graceful 401 re-login modal state (keeps AdminPanel & unsaved forms mounted!)
  const [reloginPassword, setReloginPassword] = useState('');
  const [reloginBusy, setReloginBusy] = useState(false);
  const [reloginError, setReloginError] = useState<string | null>(null);
  const [reloginTurnstile, setReloginTurnstile] = useState('');
  const [reloginTurnstileKey, setReloginTurnstileKey] = useState(0);

  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef<boolean>(false);
  const lastSinceRef = useRef<string | null>(null);
  const pollingBusyRef = useRef<boolean>(false);
  const adminReloginRequiredRef = useRef<boolean>(adminReloginRequired);

  useEffect(() => {
    adminReloginRequiredRef.current = adminReloginRequired;
  }, [adminReloginRequired]);

  // Unlock Web Audio automatically on first admin interaction so alert sound is always ready
  useEffect(() => {
    const unlock = () => {
      void unlockOrderAlertAudio();
    };
    const events: (keyof WindowEventMap)[] = ['pointerdown', 'touchstart', 'keydown', 'click'];
    for (const ev of events) {
      window.addEventListener(ev, unlock, { passive: true });
    }
    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, unlock);
      }
    };
  }, []);

  // Load initial active orders (Yesterday, Today, Upcoming Delivery Dates) + Riders
  const loadInitialOrdersAndRiders = useCallback(async () => {
    try {
      setPanelError(null);
      const currentToday = getTodayDateKey();
      const currentYesterday = getYesterdayDateKey();
      setTodayKey(currentToday);
      setYesterdayKey(currentYesterday);

      const [firstPage, ridersList] = await Promise.all([
        fetchOrdersPage({ pageSize: 200, offset: 0 }),
        fetchRiders(),
      ]);

      const collected: Order[] = [...firstPage.orders];
      let hasMore = firstPage.hasMore;
      let nextOffset = firstPage.orders.length;
      const latestServerTime = firstPage.serverTime || new Date().toISOString();

      // Paginate up to 500 active orders if volume exceeds the first page
      while (hasMore && collected.length < 500) {
        const nextPage = await fetchOrdersPage({ pageSize: 200, offset: nextOffset });
        if (!nextPage.orders.length) break;
        collected.push(...nextPage.orders);
        hasMore = nextPage.hasMore;
        nextOffset += nextPage.orders.length;
      }

      const activeWindowOrders = collected.filter((o) =>
        isWithinActiveDeliveryWindow(o, currentYesterday)
      );

      setOrders(activeWindowOrders);
      setRiders(ridersList);

      for (const o of collected) {
        knownOrderIdsRef.current.add(o.id);
      }
      lastSinceRef.current = latestServerTime;
      initializedRef.current = true;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        triggerAdminRelogin();
      } else {
        setPanelError(err instanceof Error ? err.message : 'Failed to load admin orders.');
      }
    } finally {
      setOrdersLoading(false);
    }
  }, [triggerAdminRelogin]);

  // Silent incremental background refresh every 35s (?since=<iso_timestamp>)
  const runSilentIncrementalRefresh = useCallback(async () => {
    if (pollingBusyRef.current || adminReloginRequiredRef.current) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    pollingBusyRef.current = true;
    try {
      const currentToday = getTodayDateKey();
      const currentYesterday = getYesterdayDateKey();
      setTodayKey(currentToday);
      setYesterdayKey(currentYesterday);

      const since = lastSinceRef.current;
      const res = await fetchOrdersPage(
        since ? { since, pageSize: 100, offset: 0 } : { pageSize: 100, offset: 0 }
      );

      if (res.serverTime) {
        lastSinceRef.current = res.serverTime;
      }

      if (res.orders.length > 0) {
        const newlyArrived: Order[] = [];
        for (const o of res.orders) {
          if (initializedRef.current && !knownOrderIdsRef.current.has(o.id)) {
            newlyArrived.push(o);
          }
          knownOrderIdsRef.current.add(o.id);
        }

        setOrders((prev) => {
          const merged = mergeUpdatedOrders(prev, res.orders);
          return merged.filter((o) => isWithinActiveDeliveryWindow(o, currentYesterday));
        });

        // Always-on alert sound whenever new order(s) arrive
        if (newlyArrived.length > 0) {
          const hasUrgent = newlyArrived.some((o) => o.isUrgent);
          void playOrderAlertSound(hasUrgent, true);
          for (const ord of newlyArrived) {
            triggerOrderBrowserNotification(ord);
          }
        }
      }
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        triggerAdminRelogin();
      }
    } finally {
      pollingBusyRef.current = false;
    }
  }, [triggerAdminRelogin]);

  useEffect(() => {
    if (role !== 'admin') return;

    void loadInitialOrdersAndRiders();

    const intervalId = window.setInterval(() => {
      void runSilentIncrementalRefresh();
    }, SILENT_REFRESH_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runSilentIncrementalRefresh();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [role, loadInitialOrdersAndRiders, runSilentIncrementalRefresh]);

  const reloadRiders = useCallback(async () => {
    try {
      const ridersList = await fetchRiders();
      setRiders(ridersList);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        triggerAdminRelogin();
      } else {
        setPanelError(err instanceof Error ? err.message : 'Could not refresh riders list.');
      }
    }
  }, [triggerAdminRelogin]);

  const handleAdminReloginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReloginError(null);
    const uname = (user?.username || '').trim().toLowerCase();
    if (!uname || !reloginPassword) {
      setReloginError('Please enter your admin password.');
      return;
    }
    if (getTurnstileSiteKey() && !reloginTurnstile) {
      setReloginError('Please complete the security verification check.');
      return;
    }
    setReloginBusy(true);
    try {
      await signIn(uname, reloginPassword, reloginTurnstile || undefined);
      setReloginPassword('');
      setReloginTurnstile('');
      setReloginTurnstileKey((k) => k + 1);
      void loadInitialOrdersAndRiders();
    } catch (err) {
      setReloginTurnstile('');
      setReloginTurnstileKey((k) => k + 1);
      setReloginError(err instanceof Error ? err.message : 'Re-authentication failed.');
    } finally {
      setReloginBusy(false);
    }
  };

  const handleCopyInitialCodes = async () => {
    if (!initialAdminRecoveryCodes) return;
    try {
      await navigator.clipboard.writeText(initialAdminRecoveryCodes.join('\n'));
      setCopiedInitCodes(true);
      window.setTimeout(() => setCopiedInitCodes(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  useEffect(() => {
    if (refreshNonce > 0 && role === 'admin') {
      void loadInitialOrdersAndRiders();
    }
  }, [refreshNonce, role, loadInitialOrdersAndRiders]);

  return (
    <div className="w-full max-w-4xl mx-auto">
      {panelError && (
        <div
          role="alert"
          className="mx-4 sm:mx-6 mb-3 rounded-lg bg-red-50 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[#C62828]"
        >
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{panelError}</span>
          </span>
          <button
            type="button"
            onClick={() => setPanelError(null)}
            aria-label="Dismiss error"
            className="p-1 rounded hover:bg-red-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <Suspense fallback={<TabLoadingFallback />}>
        {activeTab === 'orders' && (
          <AdminOrders
            orders={orders}
            riders={riders}
            todayKey={todayKey}
            yesterdayKey={yesterdayKey}
            loading={ordersLoading}
            onRefresh={loadInitialOrdersAndRiders}
          />
        )}

        {activeTab === 'items' && (
          <AdminProducts products={products} onRefresh={onRefreshPublic} />
        )}

        {activeTab === 'expenses' && (
          <KhataBook
            key={refreshNonce > 0 ? `khata-${refreshNonce}` : 'khata'}
            initialSubTab={khataSubTab}
          />
        )}

        {activeTab === 'reports' && (
          <AdminSalesProfit
            refreshNonce={refreshNonce}
            onOpenTijori={
              onSelectTab
                ? () => {
                    setKhataSubTab('tijori');
                    onSelectTab('expenses');
                  }
                : undefined
            }
          />
        )}

        {activeTab === 'riders' && (
          <AdminRiders
            riders={riders}
            orders={orders}
            refreshNonce={refreshNonce}
            onRefresh={async () => {
              await reloadRiders();
              await loadInitialOrdersAndRiders();
            }}
            onOpenOrders={onSelectTab ? () => onSelectTab('orders') : undefined}
          />
        )}

        {activeTab === 'reviews' && <AdminReviews refreshNonce={refreshNonce} />}

        {activeTab === 'customers' && <AdminCustomers refreshNonce={refreshNonce} />}

        {activeTab === 'watchdog' && (
          <AdminWatchdog
            refreshNonce={refreshNonce}
            onOpenSettings={onSelectTab ? () => onSelectTab('settings') : undefined}
          />
        )}

        {activeTab === 'settings' && (
          <AdminCustomersSettings
            settings={settings}
            onSettingsSaved={onSettingsUpdated}
            onDataReset={async () => {
              await loadInitialOrdersAndRiders();
              await onRefreshPublic();
            }}
          />
        )}
      </Suspense>

      {/* Initial Admin Recovery Codes Modal (shown after first-time setup so codes are never discarded) */}
      {initialAdminRecoveryCodes && initialAdminRecoveryCodes.length > 0 && (
        <div
          className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Save Admin Recovery Codes"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-900 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-gray-900">
                  Save Your 8 One-Time Recovery Codes
                </h2>
                <p className="text-xs text-gray-600 mt-0.5">
                  These codes are shown only once. Save them offline now so you can recover your Admin account if you forget your password.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 font-mono text-xs text-amber-950 bg-amber-50 border border-amber-200 rounded-xl p-3">
              {initialAdminRecoveryCodes.map((code) => (
                <div key={code} className="rounded-lg bg-white border border-amber-200 px-2.5 py-1.5 text-center">
                  {code}
                </div>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyInitialCodes()}
                className="flex-1 min-h-[42px] rounded-xl bg-amber-900 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-amber-950"
              >
                {copiedInitCodes ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedInitCodes ? 'Copied All Codes' : 'Copy All Codes'}</span>
              </button>
              <button
                type="button"
                onClick={dismissInitialAdminRecoveryCodes}
                className="min-h-[42px] px-4 rounded-xl bg-[#1B7F4B] text-white text-xs font-bold hover:bg-[#15663C]"
              >
                I Saved Them
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Graceful 401 Re-Login Modal (preserves unsaved form data without unmounting AdminPanel) */}
      {adminReloginRequired && (
        <div
          className="fixed inset-0 z-[80] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Session Expired — Re-authenticate"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-800 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-gray-900">Session Expired</h2>
                <p className="text-xs text-gray-600 mt-0.5">
                  Re-enter your admin password to continue. Your open forms and unsaved edits are preserved underneath.
                </p>
              </div>
            </div>

            <form onSubmit={handleAdminReloginSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Admin Username</label>
                <input
                  type="text"
                  readOnly
                  value={user?.username || ''}
                  className="w-full min-h-[42px] rounded-xl border border-gray-200 bg-gray-100 px-3 text-sm text-gray-700"
                />
              </div>
              <div>
                <label htmlFor="admin-relogin-pw" className="block text-xs font-semibold text-gray-600 mb-1">
                  Password
                </label>
                <input
                  id="admin-relogin-pw"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={reloginPassword}
                  onChange={(e) => setReloginPassword(e.target.value)}
                  placeholder="Enter admin password"
                  className="w-full min-h-[42px] rounded-xl border border-gray-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
                />
              </div>

              <TurnstileWidget
                onToken={setReloginTurnstile}
                resetKey={reloginTurnstileKey}
                className="flex justify-center"
              />

              {reloginError && (
                <div className="rounded-xl bg-red-50 border border-red-200 p-2.5 text-xs text-red-700 font-medium">
                  {reloginError}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={reloginBusy}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold disabled:opacity-60"
                >
                  {reloginBusy ? 'Signing in...' : 'Unlock & Continue'}
                </button>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="min-h-[44px] px-3 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50"
                >
                  Sign Out
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
