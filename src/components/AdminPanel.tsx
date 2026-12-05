// v2
import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  MapPin,
  Package,
  RefreshCw,
  Settings,
  ShoppingBasket,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  fetchOrdersByDate,
  fetchRiders,
  recomputeAndSaveDailySummary,
  syncCustomersFromOrders,
} from '../lib/apiService';
import type { BusinessSettings, Colony, DailySummary, Order, Product, Rider } from '../types';
import { getTodayDateKey } from '../utils/calculations';
import { AdminColonies } from './admin/AdminColonies';
import { AdminCustomersSettings } from './admin/AdminCustomersSettings';
import { AdminDashboard } from './admin/AdminDashboard';
import { AdminExpensesReports } from './admin/AdminExpensesReports';
import { AdminMandiAccount } from './admin/AdminMandiAccount';
import { AdminOrders } from './admin/AdminOrders';
import { AdminProducts } from './admin/AdminProducts';
import { AdminRiders } from './admin/AdminRiders';

interface AdminPanelProps {
  products: Product[];
  colonies: Colony[];
  settings: BusinessSettings;
  onRefreshPublic: () => Promise<void>;
  onSettingsUpdated: (next: BusinessSettings) => void;
}

type AdminTab = 'dashboard' | 'orders' | 'products' | 'colonies' | 'mandi' | 'expenses' | 'riders' | 'settings';

const TABS: { id: AdminTab; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'orders', label: 'Orders', icon: ClipboardList },
  { id: 'products', label: 'Vegetables', icon: Package },
  { id: 'colonies', label: 'Colonies & QR', icon: MapPin },
  { id: 'mandi', label: 'Mandi Account', icon: ShoppingBasket },
  { id: 'expenses', label: 'Expenses & P&L', icon: BarChart3 },
  { id: 'riders', label: 'Riders', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const AdminPanel: React.FC<AdminPanelProps> = ({
  products,
  colonies,
  settings,
  onRefreshPublic,
  onSettingsUpdated,
}) => {
  const { user, signOut, refreshAuthRole } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [riders, setRiders] = useState<Rider[]>([]);
  const [todayOrders, setTodayOrders] = useState<Order[]>([]);
  const [todaySummary, setTodaySummary] = useState<DailySummary | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSynced, setLastSynced] = useState<Date>(new Date());

  const syncTodayAndLoad = useCallback(async () => {
    setSyncError(null);
    setIsRefreshing(true);
    try {
      const today = getTodayDateKey();
      const [riderList, ordList] = await Promise.all([fetchRiders(), fetchOrdersByDate(today)]);
      setRiders(riderList);
      setTodayOrders(ordList);
      if (ordList.length > 0) {
        await syncCustomersFromOrders(ordList);
      }
      const sum = await recomputeAndSaveDailySummary(today);
      setTodaySummary(sum);
      setLastSynced(new Date());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to sync admin data.';
      setSyncError(msg);
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  // 35-second interval auto-refresh with page visibility pause/resume
  useEffect(() => {
    void syncTodayAndLoad();

    let timer: number | null = null;

    const scheduleNext = () => {
      if (timer) window.clearInterval(timer);
      timer = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          void syncTodayAndLoad();
        }
      }, 35_000);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void syncTodayAndLoad();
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
        {/* Desktop Sidebar */}
        <aside className="w-full lg:w-60 shrink-0 bg-white rounded-2xl border border-stone-200 p-3 shadow-sm no-print">
          <div className="px-3 py-2 border-b border-stone-100 mb-2 flex items-center justify-between lg:block">
            <div>
              <div className="text-sm font-extrabold text-[#1A201C]">Admin Panel</div>
              <div className="text-xs text-[#5C665F] truncate">{user?.email}</div>
            </div>
            <button
              type="button"
              onClick={signOut}
              className="lg:hidden min-h-[38px] px-3 rounded-xl bg-stone-100 text-xs font-semibold text-[#1A201C] flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>

          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2.5 transition whitespace-nowrap shrink-0 ${
                    active ? 'bg-[#15803d] text-white' : 'text-[#5C665F] hover:bg-stone-100 hover:text-[#1A201C]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{tab.label}</span>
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
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        {/* Active Admin Workspace */}
        <div className="flex-1 min-w-0 w-full space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-stone-200 p-3.5 shadow-sm no-print">
            <div className="text-xs text-[#5C665F]">
              Auto-refresh active (every 35s) · Last updated:{' '}
              <span className="font-semibold text-[#1A201C]">
                {lastSynced.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            </div>
            <button
              type="button"
              disabled={isRefreshing}
              onClick={syncTodayAndLoad}
              className="min-h-[38px] px-3.5 rounded-xl border border-stone-300 bg-white text-xs font-semibold text-[#1A201C] flex items-center gap-1.5 hover:bg-stone-50 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#15803d] ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{isRefreshing ? 'Refreshing...' : 'Manual Refresh'}</span>
            </button>
          </div>

          {syncError && (
            <div className="rounded-2xl bg-red-50 border border-red-200 p-4 flex flex-wrap items-center justify-between gap-3 no-print">
              <p className="text-xs font-medium text-red-800">{syncError}</p>
              <button
                type="button"
                onClick={async () => {
                  await refreshAuthRole();
                  await syncTodayAndLoad();
                }}
                className="min-h-[36px] px-3.5 rounded-xl bg-red-700 text-white text-xs font-bold hover:bg-red-800"
              >
                Refresh Session &amp; Retry
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <AdminDashboard
              todaySummary={todaySummary}
              todayOrders={todayOrders}
              onRefreshSync={syncTodayAndLoad}
              onNavigateTab={(t) => setActiveTab(t as AdminTab)}
            />
          )}
          {activeTab === 'orders' && (
            <AdminOrders colonies={colonies} riders={riders} onOrderUpdated={syncTodayAndLoad} />
          )}
          {activeTab === 'products' && (
            <AdminProducts products={products} onRefresh={onRefreshPublic} />
          )}
          {activeTab === 'colonies' && (
            <AdminColonies colonies={colonies} onRefresh={onRefreshPublic} />
          )}
          {activeTab === 'mandi' && (
            <AdminMandiAccount products={products} onDataChanged={syncTodayAndLoad} />
          )}
          {activeTab === 'expenses' && (
            <AdminExpensesReports onDataChanged={syncTodayAndLoad} />
          )}
          {activeTab === 'riders' && (
            <AdminRiders
              riders={riders}
              onRefresh={async () => {
                setRiders(await fetchRiders());
              }}
            />
          )}
          {activeTab === 'settings' && (
            <AdminCustomersSettings
              settings={settings}
              onSettingsSaved={onSettingsUpdated}
              onDataReset={async () => {
                await onRefreshPublic();
                await syncTodayAndLoad();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
