// v3 - Bilingual Admin Dashboard (English + Urdu)
import React, { useState } from 'react';
import { RefreshCw, ShoppingBag, TrendingUp, Wallet } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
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
  const { lang } = useLanguage();
  const [syncing, setSyncing] = useState(false);
  const today = getTodayDateKey();

  const activeTodayOrders = todayOrders.filter((o) => o.status !== 'cancelled');
  const sales = todaySummary?.totalSales ?? activeTodayOrders.reduce((s, o) => s + o.total, 0);
  const ordersCount = todaySummary?.ordersCount ?? activeTodayOrders.length;
  const mandiCost = todaySummary?.totalMandiPurchases ?? 0;
  const expenses = todaySummary?.totalOtherExpenses ?? 0;
  const netProfit = sales - mandiCost - expenses;
  const pendingOrders = activeTodayOrders.filter((o) => o.status !== 'delivered').length;
  const pendingConfirmation = activeTodayOrders.filter((o) => o.status === 'pending').length;
  const urgentActive = activeTodayOrders.filter((o) => o.isUrgent && o.status !== 'delivered').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[#1A201C]">
            {lang === 'ur' ? `آج کا خلاصہ (${today})` : `Today Overview (${today})`}
          </h2>
          <p className="text-xs text-[#5C665F]">
            {lang === 'ur'
              ? 'آج کی فروخت، منڈی خریداری اور خالص منافع کا لائیو خلاصہ۔'
              : 'Live daily sales, mandi cost, and net profit overview.'}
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
          <span>
            {syncing
              ? lang === 'ur'
                ? 'اپڈیٹ ہو رہا ہے...'
                : 'Syncing...'
              : lang === 'ur'
              ? 'آج کا خلاصہ تازہ کریں'
              : 'Sync Today Summary'}
          </span>
        </button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs text-[#5C665F]">
            <span>{lang === 'ur' ? 'آج کے آرڈرز' : 'Today Orders'}</span>
            <ShoppingBag className="w-4 h-4 text-[#15803d]" />
          </div>
          <div className="text-2xl font-extrabold text-[#1A201C] tabular-nums">{ordersCount}</div>
          <div className="text-xs text-[#5C665F] flex flex-wrap items-center gap-1.5">
            <span>
              {lang === 'ur'
                ? `${pendingOrders} فعال · ${pendingConfirmation} کنفرمیشن باقی`
                : `${pendingOrders} active · ${pendingConfirmation} pending confirm`}
            </span>
            {urgentActive > 0 && (
              <span className="inline-flex items-center rounded-md bg-red-100 text-red-700 px-1.5 py-0.5 text-[10px] font-extrabold">
                {lang === 'ur' ? `${urgentActive} فوری` : `${urgentActive} Urgent`}
              </span>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs text-[#5C665F]">
            <span>{lang === 'ur' ? 'آج کی فروخت' : 'Today Sales'}</span>
            <Wallet className="w-4 h-4 text-[#15803d]" />
          </div>
          <div className="text-2xl font-extrabold text-[#1A201C] tabular-nums">{formatRs(sales)}</div>
          <div className="text-xs text-[#5C665F]">
            {lang === 'ur' ? 'نقد اور آن لائن آرڈرز' : 'Cash & Online Orders'}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs text-[#5C665F]">
            <span>{lang === 'ur' ? 'منڈی + دیگر اخراجات' : 'Mandi + Expenses'}</span>
            <Wallet className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-extrabold text-[#1A201C] tabular-nums">
            {formatRs(mandiCost + expenses)}
          </div>
          <div className="text-xs text-[#5C665F]">
            {lang === 'ur'
              ? `منڈی ${formatRs(mandiCost)} · دیگر ${formatRs(expenses)}`
              : `Mandi ${formatRs(mandiCost)} · Other ${formatRs(expenses)}`}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs text-[#5C665F]">
            <span>{lang === 'ur' ? 'آج کا خالص منافع' : 'Today Net Profit'}</span>
            <TrendingUp className="w-4 h-4 text-[#15803d]" />
          </div>
          <div
            className={`text-2xl font-extrabold tabular-nums ${
              netProfit >= 0 ? 'text-[#15803d]' : 'text-red-600'
            }`}
          >
            {formatRs(netProfit)}
          </div>
          <div className="text-xs text-[#5C665F]">
            {lang === 'ur' ? 'فروخت - منڈی - اخراجات' : 'Sales - Mandi - Expenses'}
          </div>
        </div>
      </div>

      {/* Quick Workflow Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab('mandi')}
          className="text-start bg-white rounded-2xl border border-stone-200 p-5 hover:border-[#15803d] transition shadow-sm space-y-1"
        >
          <h3 className="text-sm font-bold text-[#1A201C]">
            {lang === 'ur' ? '1. صبح کی منڈی فہرست' : '1. Morning Mandi List'}
          </h3>
          <p className="text-xs text-[#5C665F]">
            {lang === 'ur'
              ? 'آج کے آرڈرز کے مطابق کل کلو مقدار دیکھیں اور منڈی خریداری درج کریں۔'
              : "View total kg needed across today's orders and enter mandi purchases."}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('orders')}
          className="text-start bg-white rounded-2xl border border-stone-200 p-5 hover:border-[#15803d] transition shadow-sm space-y-1"
        >
          <h3 className="text-sm font-bold text-[#1A201C]">
            {lang === 'ur' ? '2. آرڈرز کنفرم اور رائیڈر تفویض' : '2. Dispatch & Assign Riders'}
          </h3>
          <p className="text-xs text-[#5C665F]">
            {lang === 'ur'
              ? 'نئے آرڈرز کنفرم کریں، رائیڈر لگائیں اور ڈیلیوری اسٹیٹس اپڈیٹ کریں۔'
              : 'Confirm pending orders, assign riders, and update delivery status.'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('products')}
          className="text-start bg-white rounded-2xl border border-stone-200 p-5 hover:border-[#15803d] transition shadow-sm space-y-1"
        >
          <h3 className="text-sm font-bold text-[#1A201C]">
            {lang === 'ur' ? '3. روزانہ نرخ اور ہوم آئٹمز' : '3. Daily Rates & Home Showcase'}
          </h3>
          <p className="text-xs text-[#5C665F]">
            {lang === 'ur'
              ? 'سبزیوں اور پھلوں کے نرخ تبدیل کریں اور ہوم پیج پر دکھانے والے آئٹمز منتخب کریں۔'
              : 'Update vegetable & fruit rates and choose which items appear on Home.'}
          </p>
        </button>
      </div>
    </div>
  );
};
