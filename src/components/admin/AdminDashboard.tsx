// v2
import React, { useState } from 'react';
import { RefreshCw, ShoppingBag, TrendingUp, Wallet } from 'lucide-react';
import type { DailySummary, Order } from '../../types';
import { formatRs, getTodayDateKey } from '../../utils/calculations';

interface AdminDashboardProps {
  todaySummary: DailySummary | null;
  todayOrders: Order[];
  onRefreshSync: () => Promise<void>;
  onNavigateTab: (tab: string) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  todaySummary,
  todayOrders,
  onRefreshSync,
  onNavigateTab,
}) => {
  const [syncing, setSyncing] = useState(false);
  const today = getTodayDateKey();

  const activeTodayOrders = todayOrders.filter((o) => o.status !== 'cancelled');
  const sales = todaySummary?.totalSales ?? activeTodayOrders.reduce((s, o) => s + o.total, 0);
  const ordersCount = todaySummary?.ordersCount ?? activeTodayOrders.length;
  const mandiCost = todaySummary?.totalMandiPurchases ?? 0;
  const expenses = todaySummary?.totalOtherExpenses ?? 0;
  const netProfit = sales - mandiCost - expenses;
  const pendingOrders = activeTodayOrders.filter((o) => o.status !== 'delivered').length;
  const pendingConfirmation = activeTodayOrders.filter((o) => o.status === 'new').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[#1A201C]">Today Overview ({today})</h2>
          <p className="text-xs text-[#5C665F]">
            Live summary stored in D1 daily_summary table for fast reporting.
          </p>
        </div>
        <button
          type="button"
          disabled={syncing}
          onClick={async () => {
            setSyncing(true);
            try {
              await onRefreshSync();
            } finally {
              setSyncing(false);
            }
          }}
          className="min-h-[42px] px-4 rounded-xl bg-white border border-stone-200 text-xs font-semibold text-[#1A201C] flex items-center gap-2 hover:bg-stone-50"
        >
          <RefreshCw className={`w-4 h-4 text-[#15803d] ${syncing ? 'animate-spin' : ''}`} />
          <span>{syncing ? 'Syncing...' : 'Sync Today Summary'}</span>
        </button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs text-[#5C665F]">
            <span>Today Orders</span>
            <ShoppingBag className="w-4 h-4 text-[#15803d]" />
          </div>
          <div className="text-2xl font-extrabold text-[#1A201C] tabular-nums">{ordersCount}</div>
          <div className="text-xs text-[#5C665F]">
            {pendingOrders} active · {pendingConfirmation} pending confirm
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs text-[#5C665F]">
            <span>Today Sales</span>
            <Wallet className="w-4 h-4 text-[#15803d]" />
          </div>
          <div className="text-2xl font-extrabold text-[#1A201C] tabular-nums">{formatRs(sales)}</div>
          <div className="text-xs text-[#5C665F]">Cash on Delivery</div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs text-[#5C665F]">
            <span>Mandi + Expenses</span>
            <Wallet className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-extrabold text-[#1A201C] tabular-nums">
            {formatRs(mandiCost + expenses)}
          </div>
          <div className="text-xs text-[#5C665F]">
            Mandi {formatRs(mandiCost)} · Other {formatRs(expenses)}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs text-[#5C665F]">
            <span>Today Net Profit</span>
            <TrendingUp className="w-4 h-4 text-[#15803d]" />
          </div>
          <div
            className={`text-2xl font-extrabold tabular-nums ${
              netProfit >= 0 ? 'text-[#15803d]' : 'text-red-600'
            }`}
          >
            {formatRs(netProfit)}
          </div>
          <div className="text-xs text-[#5C665F]">Sales - Mandi - Expenses</div>
        </div>
      </div>

      {/* Quick Workflow Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab('mandi')}
          className="text-start bg-white rounded-2xl border border-stone-200 p-5 hover:border-[#15803d] transition shadow-sm space-y-1"
        >
          <h3 className="text-sm font-bold text-[#1A201C]">1. Morning Mandi List</h3>
          <p className="text-xs text-[#5C665F]">View total kg needed across today&apos;s orders and enter mandi purchases.</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('orders')}
          className="text-start bg-white rounded-2xl border border-stone-200 p-5 hover:border-[#15803d] transition shadow-sm space-y-1"
        >
          <h3 className="text-sm font-bold text-[#1A201C]">2. Dispatch & Assign Riders</h3>
          <p className="text-xs text-[#5C665F]">Filter colony orders, assign riders, and update delivery status.</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('colonies')}
          className="text-start bg-white rounded-2xl border border-stone-200 p-5 hover:border-[#15803d] transition shadow-sm space-y-1"
        >
          <h3 className="text-sm font-bold text-[#1A201C]">3. Print Colony QR Codes</h3>
          <p className="text-xs text-[#5C665F]">Add housing societies and download/print QR posters for gates.</p>
        </button>
      </div>
    </div>
  );
};
