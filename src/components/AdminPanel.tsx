// v6 - Tokra Admin Shell: Lazy-loaded tabs, KhataBook + read-only AdminSalesProfit, silent 35s refresh
import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
  ApiError,
  fetchOrdersPage,
  fetchRiders,
  triggerOrdersArchive,
} from '../lib/apiService';
import type { BusinessSettings, Order, Product, Rider } from '../types';
import { getTodayDateKey, getYesterdayDateKey } from '../utils/calculations';
import {
  playOrderAlertSound,
  triggerOrderBrowserNotification,
  unlockOrderAlertAudio,
} from '../utils/notifications';
import { useLanguage } from '../contexts/LanguageContext';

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

export type AdminTab = 'orders' | 'items' | 'expenses' | 'reports' | 'riders' | 'reviews' | 'settings';

interface AdminPanelProps {
  activeTab: AdminTab;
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

const TabLoadingFallback: React.FC = () => (
  <div className="mx-auto max-w-4xl px-4 py-12 text-center text-sm text-slate-400">
    Loading section...
  </div>
);

export const AdminPanel: React.FC<AdminPanelProps> = ({
  activeTab,
  products,
  settings,
  onRefreshPublic,
  onSettingsUpdated,
}) => {
  const { lang } = useLanguage();
  const { role, refreshAuthRole } = useAuth();

  const [orders, setOrders] = useState<Order[]>([]);
  const [riders, setRiders] = useState<Rider[]>([]);
  const [ordersLoading, setOrdersLoading] = useState<boolean>(true);
  const [todayKey, setTodayKey] = useState<string>(() => getTodayDateKey());
  const [yesterdayKey, setYesterdayKey] = useState<string>(() => getYesterdayDateKey());

  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef<boolean>(false);
  const lastSinceRef = useRef<string | null>(null);
  const pollingBusyRef = useRef<boolean>(false);
  const langRef = useRef(lang);
  langRef.current = lang;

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

  // Load initial active orders (Today + Yesterday) + Riders, and trigger background archive compression once
  const loadInitialOrdersAndRiders = useCallback(async () => {
    try {
      const currentToday = getTodayDateKey();
      const currentYesterday = getYesterdayDateKey();
      setTodayKey(currentToday);
      setYesterdayKey(currentYesterday);

      const [ordersPage, ridersList] = await Promise.all([
        fetchOrdersPage({ pageSize: 100, offset: 0 }),
        fetchRiders(),
      ]);

      const activeTwoDayOrders = ordersPage.orders.filter(
        (o) => o.dateKey === currentToday || o.dateKey === currentYesterday
      );

      setOrders(activeTwoDayOrders);
      setRiders(ridersList);

      for (const o of ordersPage.orders) {
        knownOrderIdsRef.current.add(o.id);
      }
      lastSinceRef.current = ordersPage.serverTime || new Date().toISOString();
      initializedRef.current = true;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        await refreshAuthRole();
      }
    } finally {
      setOrdersLoading(false);
    }
  }, [refreshAuthRole]);

  // Silent incremental background refresh every 35s (?since=<iso_timestamp>)
  const runSilentIncrementalRefresh = useCallback(async () => {
    if (pollingBusyRef.current) return;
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
          return merged.filter((o) => o.dateKey === currentToday || o.dateKey === currentYesterday);
        });

        // Always-on alert sound whenever new order(s) arrive (no popup banners)
        if (newlyArrived.length > 0) {
          const hasUrgent = newlyArrived.some((o) => o.isUrgent);
          void playOrderAlertSound(hasUrgent, true);
          for (const ord of newlyArrived) {
            triggerOrderBrowserNotification(ord, langRef.current);
          }
        }
      }
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        await refreshAuthRole();
      }
    } finally {
      pollingBusyRef.current = false;
    }
  }, [refreshAuthRole]);

  useEffect(() => {
    if (role !== 'admin') return;

    void loadInitialOrdersAndRiders();
    void triggerOrdersArchive().catch(() => {});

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
    } catch {
      // silent
    }
  }, []);

  const ADMIN_TAB_TITLES: Record<AdminTab, string> = {
    orders: 'Orders',
    items: 'Items',
    expenses: 'Khata Book',
    reports: 'Sales & Profit',
    riders: 'Riders',
    reviews: 'Customer Reviews',
    settings: 'Settings',
  };

  return (
    <div className="w-full max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-3 px-4 sm:px-6 pb-3 mb-2 border-b border-gray-100">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/tokra-icon.png"
            alt={settings.businessNameEn || 'Tokra'}
            width={34}
            height={34}
            className="w-8 h-8 object-contain shrink-0 select-none"
          />
          <div className="min-w-0">
            <p className="text-sm sm:text-base font-extrabold text-gray-900 tracking-tight leading-none truncate">
              {settings.businessNameEn || 'Tokra'} Admin
            </p>
            <p className="text-[11px] font-medium text-gray-500 mt-0.5 leading-none">
              {ADMIN_TAB_TITLES[activeTab]}
            </p>
          </div>
        </div>
      </div>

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
          <div className="px-3 sm:px-6 py-2">
            <KhataBook />
          </div>
        )}

        {activeTab === 'reports' && (
          <div className="px-3 sm:px-6 py-2">
            <AdminSalesProfit />
          </div>
        )}

        {activeTab === 'riders' && (
          <AdminRiders riders={riders} onRefresh={reloadRiders} />
        )}

        {activeTab === 'reviews' && <AdminReviews />}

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
    </div>
  );
};
