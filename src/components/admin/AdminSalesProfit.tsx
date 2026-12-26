// Flat zero-dabba Admin Sales & Profit Analytics (Pages 22-23)
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  ArrowRight,
  Banknote,
  Calendar,
  Landmark,
  Printer,
  RefreshCw,
  ShieldCheck,
  Store,
  TrendingDown,
  TrendingUp,
  Truck,
  Wheat,
} from 'lucide-react';
import type {
  AnalyticsChannelFilter,
  CategorySalesRow,
  ChannelComparisonRow,
  DailySummary,
  ItemProfitRow,
  SalesProfitOverview,
} from '../../types';
import { fetchAnalyticsRange } from '../../lib/apiService';
import {
  getTodayDateKey,
  resolveFridayWeekRange,
  shouldShowMarginPercent,
} from '../../utils/calculations';
import { formatRs, formatShortDate } from '../../utils/labels';

interface AdminSalesProfitProps {
  refreshNonce?: number;
  onOpenTijori?: () => void;
}

type DatePreset = 'today' | 'yesterday' | 'this_week' | 'this_month' | 'custom';
type ItemSortKey = 'netProfit' | 'revenue' | 'marginPercent' | 'quantitySold';

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

function getMonthStart(dateKey: string): string {
  return `${dateKey.slice(0, 7)}-01`;
}

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function formatWeekdayShort(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return dateKey.slice(8);
  }
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return SHORT_WEEKDAYS[dt.getUTCDay()] ?? dateKey.slice(8);
}

export const AdminSalesProfit: React.FC<AdminSalesProfitProps> = ({
  refreshNonce = 0,
  onOpenTijori,
}) => {
  const today = getTodayDateKey();
  const [datePreset, setDatePreset] = useState<DatePreset>('this_week');
  const [customStart, setCustomStart] = useState(() => resolveFridayWeekRange(today).start);
  const [customEnd, setCustomEnd] = useState(today);
  const [channelFilter, setChannelFilter] = useState<AnalyticsChannelFilter>('all');
  const [itemSort, setItemSort] = useState<ItemSortKey>('netProfit');

  const [days, setDays] = useState<DailySummary[]>([]);
  const [overview, setOverview] = useState<SalesProfitOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const dateRange = useMemo(() => {
    if (datePreset === 'today') return { start: today, end: today };
    if (datePreset === 'yesterday') {
      const y = shiftDateKey(today, -1);
      return { start: y, end: y };
    }
    if (datePreset === 'this_week') {
      return resolveFridayWeekRange(today);
    }
    if (datePreset === 'this_month') {
      return { start: getMonthStart(today), end: today };
    }
    const start = customStart <= customEnd ? customStart : customEnd;
    const end = customStart <= customEnd ? customEnd : customStart;
    return { start, end };
  }, [datePreset, today, customStart, customEnd]);

  const loadAnalytics = useCallback(
    async (isInitial = false) => {
      if (isInitial) setLoading(true);
      else setRefreshing(true);
      setLoadError(null);
      try {
        const res = await fetchAnalyticsRange(dateRange.start, dateRange.end);
        setDays(res.days ?? []);
        setOverview(res.overview ?? null);
      } catch (err) {
        setOverview(null);
        setLoadError(
          err instanceof Error ? err.message : 'Failed to load sales and profit analytics.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [dateRange.start, dateRange.end]
  );

  useEffect(() => {
    void loadAnalytics(true);
  }, [loadAnalytics, refreshNonce]);

  const channelComparison: ChannelComparisonRow[] = useMemo(() => {
    if (overview?.channelComparison && overview.channelComparison.length > 0) {
      return overview.channelComparison;
    }
    return [
      {
        channel: 'online',
        label: 'App & Online Orders',
        sales: 0,
        estimatedCogs: 0,
        estimatedExpenses: 0,
        estimatedNetProfit: 0,
        sharePercent: 0,
      },
      {
        channel: 'offline_shop',
        label: 'Offline Counter',
        sales: 0,
        estimatedCogs: 0,
        estimatedExpenses: 0,
        estimatedNetProfit: 0,
        sharePercent: 0,
      },
      {
        channel: 'mandi_stall',
        label: 'Mandi Stall',
        sales: 0,
        estimatedCogs: 0,
        estimatedExpenses: 0,
        estimatedNetProfit: 0,
        sharePercent: 0,
      },
    ];
  }, [overview]);

  const pnl = useMemo(() => {
    if (!overview) {
      return {
        sales: 0,
        cogs: 0,
        deliveryExpenses: 0,
        staffSalaries: 0,
        operatingExpenses: 0,
        expenses: 0,
        totalOutflow: 0,
        netProfit: 0,
        marginPercent: 0,
        reservePreview: 0,
        allahPreview: 0,
        partnersPoolPreview: 0,
      };
    }
    if (channelFilter === 'all') {
      const sales = overview.totalCombinedSales;
      const cogs = overview.mandiPurchasesTotal;
      const deliveryExpenses = overview.deliveryExpensesTotal ?? 0;
      const staffSalaries = overview.fixedStaffSalariesPaid ?? 0;
      const operatingExpenses =
        overview.operatingExpensesTotal !== undefined
          ? overview.operatingExpensesTotal
          : Math.max(0, overview.dailyExpensesTotal - deliveryExpenses);
      const expenses = overview.dailyExpensesTotal + staffSalaries;
      const netProfit = sales - cogs - expenses;
      const marginPercent = sales > 0 ? Math.round((netProfit / sales) * 1000) / 10 : 0;
      const reservePreview = netProfit > 0 ? Math.round(netProfit * 0.1) : 0;
      const allahPreview = netProfit > 0 ? Math.round(netProfit * 0.1) : 0;
      const partnersPoolPreview =
        netProfit > 0 ? Math.max(0, netProfit - reservePreview - allahPreview) : 0;
      return {
        sales,
        cogs,
        deliveryExpenses,
        staffSalaries,
        operatingExpenses,
        expenses,
        totalOutflow: cogs + expenses,
        netProfit,
        marginPercent,
        reservePreview,
        allahPreview,
        partnersPoolPreview,
      };
    }
    const ch = channelComparison.find((c) => c.channel === channelFilter);
    const sales = ch?.sales ?? 0;
    const cogs = ch?.estimatedCogs ?? 0;
    const expenses = ch?.estimatedExpenses ?? 0;
    const totalAllExp = overview.dailyExpensesTotal + overview.fixedStaffSalariesPaid;
    const ratio = totalAllExp > 0 ? expenses / totalAllExp : 0;
    const deliveryExpenses = Math.round((overview.deliveryExpensesTotal ?? 0) * ratio);
    const staffSalaries = Math.round((overview.fixedStaffSalariesPaid ?? 0) * ratio);
    const operatingExpenses = Math.max(0, expenses - deliveryExpenses - staffSalaries);
    const netProfit = ch?.estimatedNetProfit ?? 0;
    const marginPercent = sales > 0 ? Math.round((netProfit / sales) * 1000) / 10 : 0;
    const reservePreview = netProfit > 0 ? Math.round(netProfit * 0.1) : 0;
    const allahPreview = netProfit > 0 ? Math.round(netProfit * 0.1) : 0;
    const partnersPoolPreview =
      netProfit > 0 ? Math.max(0, netProfit - reservePreview - allahPreview) : 0;
    return {
      sales,
      cogs,
      deliveryExpenses,
      staffSalaries,
      operatingExpenses,
      expenses,
      totalOutflow: cogs + expenses,
      netProfit,
      marginPercent,
      reservePreview,
      allahPreview,
      partnersPoolPreview,
    };
  }, [overview, channelFilter, channelComparison]);

  const categorySales: CategorySalesRow[] = useMemo(() => {
    if (overview?.categorySales && overview.categorySales.length > 0) {
      return overview.categorySales;
    }
    return [
      { category: 'vegetable', label: 'Everyday Vegetables', sales: 0, sharePercent: 0 },
      { category: 'fruit', label: 'Fresh Fruits', sales: 0, sharePercent: 0 },
      { category: 'leafy', label: 'Leafy Greens', sales: 0, sharePercent: 0 },
    ];
  }, [overview]);

  const effectiveDaysCount = useMemo(() => {
    if (dateRange.start === dateRange.end) return 1;
    return Math.max(days.length, 2);
  }, [dateRange.start, dateRange.end, days.length]);

  const showOverallMargin = shouldShowMarginPercent(pnl.sales, pnl.netProfit, effectiveDaysCount);

  const sortedItems: ItemProfitRow[] = useMemo(() => {
    const raw = overview?.itemWiseProfit ?? [];
    return [...raw].sort((a, b) => {
      if (itemSort === 'revenue') return b.revenue - a.revenue;
      if (itemSort === 'marginPercent') return b.marginPercent - a.marginPercent;
      if (itemSort === 'quantitySold') return b.quantitySold - a.quantitySold;
      return b.netProfit - a.netProfit;
    });
  }, [overview, itemSort]);

  const maxChannelSales = useMemo(
    () => Math.max(1, ...channelComparison.map((c) => c.sales)),
    [channelComparison]
  );

  // Page 23: Minimalist 7-day trend bars
  const trendDays = useMemo(() => days.slice(-7), [days]);
  const maxAbsTrendProfit = useMemo(
    () => Math.max(1, ...trendDays.map((d) => Math.abs(d.netProfit))),
    [trendDays]
  );
  const dailyAvgProfit = useMemo(() => {
    if (trendDays.length === 0) return 0;
    return Math.round(trendDays.reduce((s, d) => s + d.netProfit, 0) / trendDays.length);
  }, [trendDays]);

  // Payment mode collection summary (Cash Galla vs Bank Account)
  const paymentSplit = useMemo(() => {
    const cashTotal = Math.max(
      0,
      (overview?.onlinePaidCash ?? 0) +
        (overview?.dukaanNaqad ?? 0) +
        (overview?.phadiNaqad ?? 0)
    );
    const bankTotal = Math.max(0, overview?.onlinePaidBank ?? 0);
    const combined = cashTotal + bankTotal;
    return {
      cashTotal,
      bankTotal,
      cashPct: combined > 0 ? Math.round((cashTotal / combined) * 100) : 0,
      bankPct: combined > 0 ? Math.round((bankTotal / combined) * 100) : 0,
    };
  }, [overview]);

  const channelIcon = (ch: ChannelComparisonRow['channel']) => {
    if (ch === 'online') return <Truck className="h-4 w-4 text-[#0D6E3E]" />;
    if (ch === 'offline_shop') return <Store className="h-4 w-4 text-gray-700" />;
    return <Wheat className="h-4 w-4 text-amber-600" />;
  };

  return (
    <div className="bg-white pb-12">
      {/* Flat Header + Export Report */}
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 sm:px-6 pt-4 pb-3 border-b border-[#E5E7EB]">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#0D6E3E]">
            Tokra Admin
          </p>
          <h2 className="text-xl font-extrabold tracking-tight text-gray-900 mt-0.5">
            Sales &amp; Profit
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            {formatShortDate(dateRange.start)} – {formatShortDate(dateRange.end)}
          </p>
        </div>

        <div className="flex items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#E5E7EB] hover:border-[#0D6E3E] px-3.5 py-1.5 text-xs font-bold text-gray-800"
          >
            <Printer className="h-3.5 w-3.5 text-[#0D6E3E]" />
            Export Report
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadAnalytics(false)}
            className="flex h-9 w-9 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100"
            aria-label="Refresh Analytics"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="mx-4 sm:mx-6 mt-3 flex items-center justify-between gap-2 border-l-2 border-[#C62828] pl-3 py-1.5 text-xs font-semibold text-[#C62828] print:hidden"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => setLoadError(null)}
            className="text-[11px] font-bold text-gray-500 hover:text-[#C62828]"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filter Bar: Date Presets + Channel Pills */}
      <div className="px-4 sm:px-6 py-3 space-y-2.5 border-b border-[#E5E7EB] print:hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: 'this_week', label: 'This Week' },
              { id: 'this_month', label: 'This Month' },
              { id: 'custom', label: 'Custom' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setDatePreset(p.id)}
              className={`min-h-[30px] rounded-full px-3 py-1 text-xs font-semibold transition ${
                datePreset === p.id
                  ? 'bg-[#0D6E3E] text-white'
                  : 'border border-[#E5E7EB] text-gray-600 hover:border-gray-400'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {datePreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <label className="inline-flex items-center gap-1.5 border-b border-[#E5E7EB] pb-1 text-xs">
              <Calendar className="h-3.5 w-3.5 text-[#0D6E3E]" />
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="bg-transparent text-xs font-semibold text-gray-800 focus:outline-none"
              />
            </label>
            <span className="text-xs text-gray-400">to</span>
            <label className="inline-flex items-center gap-1.5 border-b border-[#E5E7EB] pb-1 text-xs">
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="bg-transparent text-xs font-semibold text-gray-800 focus:outline-none"
              />
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#E5E7EB]">
          {(
            [
              { id: 'all', label: 'All Channels' },
              { id: 'online', label: 'Online Orders' },
              { id: 'offline_shop', label: 'Offline Counter' },
              { id: 'mandi_stall', label: 'Mandi Stall' },
            ] as const
          ).map((ch) => (
            <button
              key={ch.id}
              type="button"
              onClick={() => setChannelFilter(ch.id)}
              className={`min-h-[28px] rounded-full px-3 py-0.5 text-[11px] font-bold transition ${
                channelFilter === ch.id
                  ? 'bg-[#E8F5EE] text-[#0D6E3E]'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              {ch.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="px-4 sm:px-6 py-12 text-center text-sm text-gray-400">
          Calculating Sales &amp; Profit report...
        </div>
      ) : (
        <>
          {/* Page 22 Top 3-Column KPI Strip */}
          <div className="grid grid-cols-3 divide-x divide-[#E5E7EB] border-b border-[#E5E7EB]">
            <div className="px-3 sm:px-5 py-4">
              <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-gray-500">
                Gross Sales
              </p>
              <p className="mt-1 text-base sm:text-xl font-extrabold text-gray-900 tabular-nums">
                {formatRs(pnl.sales)}
              </p>
            </div>
            <div className="px-3 sm:px-5 py-4">
              <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-gray-500">
                Total Expenses
              </p>
              <p className="mt-1 text-base sm:text-xl font-extrabold text-[#C62828] tabular-nums">
                {formatRs(pnl.totalOutflow)}
              </p>
            </div>
            <div className="px-3 sm:px-5 py-4">
              <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-gray-500">
                Net Profit
              </p>
              <p
                className={`mt-1 text-base sm:text-xl font-extrabold tabular-nums ${
                  pnl.netProfit >= 0 ? 'text-[#0D6E3E]' : 'text-[#C62828]'
                }`}
              >
                {formatRs(pnl.netProfit)}
              </p>
              {showOverallMargin && (
                <p className="mt-0.5 text-[10px] font-semibold text-[#0D6E3E] tabular-nums">
                  {pnl.marginPercent}% margin
                </p>
              )}
            </div>
          </div>

          {/* Profit & Loss Statement (P&L) */}
          <section className="px-4 sm:px-6 py-5 border-b border-[#E5E7EB] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                Profit &amp; Loss Statement (P&amp;L)
              </h3>
              <span
                className={`inline-flex items-center gap-1 text-xs font-extrabold tabular-nums ${
                  pnl.netProfit >= 0 ? 'text-[#0D6E3E]' : 'text-[#C62828]'
                }`}
              >
                {pnl.netProfit >= 0 ? (
                  <TrendingUp className="h-3.5 w-3.5" />
                ) : (
                  <TrendingDown className="h-3.5 w-3.5" />
                )}
                {pnl.netProfit >= 0 ? 'Profitable' : 'Net Loss'}
              </span>
            </div>

            <div className="divide-y divide-[#E5E7EB] text-sm">
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-gray-800 font-medium">Gross Sales</span>
                <span className="font-bold text-gray-900 tabular-nums">{formatRs(pnl.sales)}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-gray-600">Cost of Goods Sold (COGS)</span>
                <span className="font-semibold text-gray-800 tabular-nums">
                  −{formatRs(pnl.cogs)}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-gray-600">Delivery &amp; Logistics Costs</span>
                <span className="font-semibold text-gray-800 tabular-nums">
                  −{formatRs(pnl.deliveryExpenses)}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-gray-600">Staff Salaries &amp; Advances</span>
                <span className="font-semibold text-gray-800 tabular-nums">
                  −{formatRs(pnl.staffSalaries)}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-gray-600">Operating &amp; Shop Expenses</span>
                <span className="font-semibold text-gray-800 tabular-nums">
                  −{formatRs(pnl.operatingExpenses)}
                </span>
              </div>
              <div className="pt-3 flex items-center justify-between">
                <span className="font-extrabold text-[#0D6E3E]">Net Profit (Earnings)</span>
                <span
                  className={`text-lg font-extrabold tabular-nums ${
                    pnl.netProfit >= 0 ? 'text-[#0D6E3E]' : 'text-[#C62828]'
                  }`}
                >
                  {formatRs(pnl.netProfit)}
                </span>
              </div>
            </div>
          </section>

          {/* Sales by Channel */}
          <section className="px-4 sm:px-6 py-5 border-b border-[#E5E7EB] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                Sales by Channel
              </h3>
              <span className="text-[11px] text-gray-400">Tap to filter</span>
            </div>

            <div className="divide-y divide-[#E5E7EB]">
              {channelComparison.map((ch) => {
                const widthPct = Math.max(3, Math.round((ch.sales / maxChannelSales) * 100));
                const isSelected = channelFilter === ch.channel;
                return (
                  <button
                    key={ch.channel}
                    type="button"
                    onClick={() =>
                      setChannelFilter((prev) => (prev === ch.channel ? 'all' : ch.channel))
                    }
                    className={`w-full py-3 text-left transition ${
                      isSelected ? 'border-l-2 border-[#0D6E3E] pl-2.5' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-2 font-bold text-gray-900">
                        {channelIcon(ch.channel)}
                        {ch.label}
                      </span>
                      <span className="font-extrabold text-gray-900 tabular-nums">
                        {formatRs(ch.sales)}{' '}
                        <span className="font-normal text-gray-400">({ch.sharePercent}%)</span>
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0D6E3E]"
                        style={{ width: `${ch.sales > 0 ? widthPct : 0}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-gray-500">
                      <span>Est. Net Profit</span>
                      <span
                        className={`font-bold tabular-nums ${
                          ch.estimatedNetProfit >= 0 ? 'text-[#0D6E3E]' : 'text-[#C62828]'
                        }`}
                      >
                        {formatRs(ch.estimatedNetProfit)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Page 22: Sales by Category (Everyday Vegetables, Fresh Fruits, Leafy Greens) */}
          <section className="px-4 sm:px-6 py-5 border-b border-[#E5E7EB] space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
              Sales by Category
            </h3>
            <div className="divide-y divide-[#E5E7EB] text-sm">
              {categorySales.map((cat) => (
                <div
                  key={cat.category}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <span className="text-gray-800 font-medium">
                    {cat.label}{' '}
                    <span className="text-gray-400 font-normal tabular-nums">
                      ({cat.sharePercent}%)
                    </span>
                  </span>
                  <span className="font-bold text-gray-900 tabular-nums">
                    {formatRs(cat.sales)}
                  </span>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-gray-400 pt-1">
              P&amp;L auto-synced from Orders, Mandi purchases, expenses, and Khata Book.
            </p>
          </section>

          {/* Page 23: Minimalist Flat 7-Day Vertical Bar Chart */}
          {trendDays.length > 0 && (
            <section className="px-4 sm:px-6 py-5 border-b border-[#E5E7EB] space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  Daily Profit Trend ({trendDays.length} Days)
                </h3>
                <span className="text-xs font-bold text-[#0D6E3E] tabular-nums">
                  Avg: {formatRs(dailyAvgProfit)}/day
                </span>
              </div>

              <div className="grid grid-cols-7 gap-2 items-end h-32 pt-4 border-b border-[#E5E7EB] pb-2">
                {trendDays.map((d) => {
                  const pct = Math.max(
                    10,
                    Math.round((Math.abs(d.netProfit) / maxAbsTrendProfit) * 100)
                  );
                  const isPos = d.netProfit >= 0;
                  return (
                    <div
                      key={d.dateKey}
                      className="flex flex-col items-center justify-end h-full gap-1.5"
                      title={`${formatShortDate(d.dateKey)}: ${formatRs(d.netProfit)}`}
                    >
                      <span className="text-[9px] font-bold text-gray-500 tabular-nums truncate max-w-full">
                        {d.netProfit >= 1000 || d.netProfit <= -1000
                          ? `${Math.round(d.netProfit / 100) / 10}k`
                          : d.netProfit}
                      </span>
                      <div className="w-full max-w-[28px] flex-1 flex items-end">
                        <div
                          className={`w-full rounded-t ${
                            isPos ? 'bg-[#0D6E3E]' : 'bg-[#C62828]'
                          }`}
                          style={{ height: `${d.netProfit === 0 ? 4 : pct}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-semibold text-gray-500">
                        {formatWeekdayShort(d.dateKey)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Page 23: Collection by Payment Mode (Cash Galla vs Bank Account) */}
          <section className="px-4 sm:px-6 py-5 border-b border-[#E5E7EB] space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
              Collection by Payment Mode
            </h3>
            <div className="grid grid-cols-2 divide-x divide-[#E5E7EB] border-y border-[#E5E7EB]">
              <div className="py-3.5 pr-3">
                <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-gray-500 uppercase">
                  <Banknote className="w-3.5 h-3.5 text-[#0D6E3E]" />
                  Cash Physical Galla
                </p>
                <p className="mt-1 text-lg font-extrabold text-gray-900 tabular-nums">
                  {formatRs(paymentSplit.cashTotal)}
                </p>
                <p className="text-[11px] text-[#0D6E3E] font-semibold tabular-nums">
                  {paymentSplit.cashPct}% of collections
                </p>
              </div>
              <div className="py-3.5 pl-4">
                <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-gray-500 uppercase">
                  <Landmark className="w-3.5 h-3.5 text-[#0D6E3E]" />
                  Bank Account
                </p>
                <p className="mt-1 text-lg font-extrabold text-gray-900 tabular-nums">
                  {formatRs(paymentSplit.bankTotal)}
                </p>
                <p className="text-[11px] text-gray-500 font-semibold tabular-nums">
                  {paymentSplit.bankPct}% of collections
                </p>
              </div>
            </div>
          </section>

          {/* Page 23: Net Profit Allocation Preview + Settle Profit in Tijori CTA */}
          <section className="px-4 sm:px-6 py-5 border-b border-[#E5E7EB] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#0D6E3E]" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  Net Profit Allocation Preview (100% Split)
                </h3>
              </div>
            </div>

            <div className="divide-y divide-[#E5E7EB] text-xs sm:text-sm">
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-gray-700 font-medium">10% Business Reserve (Tijori)</span>
                <span className="font-bold text-[#0D6E3E] tabular-nums">
                  {formatRs(pnl.reservePreview)}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-gray-700 font-medium">10% Allah&apos;s Share (Sadqah Fund)</span>
                <span className="font-bold text-[#0D6E3E] tabular-nums">
                  {formatRs(pnl.allahPreview)}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-gray-900 font-bold">80% Partners Pool</span>
                <span className="font-extrabold text-gray-900 tabular-nums">
                  {formatRs(pnl.partnersPoolPreview)}
                </span>
              </div>
            </div>

            {onOpenTijori && (
              <button
                type="button"
                onClick={onOpenTijori}
                className="w-full min-h-[42px] rounded-full bg-[#0D6E3E] hover:bg-[#0A5A32] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition print:hidden"
              >
                <span>Settle Profit in Tijori</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </section>

          {/* Item-Wise Profit Breakdown */}
          <section className="border-b border-[#E5E7EB]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] px-4 sm:px-6 py-3.5">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  Item-Wise Profit Breakdown
                </h3>
                <p className="text-[11px] text-gray-400">
                  Matched against Mandi purchase rates in this period
                </p>
              </div>

              <div className="flex items-center gap-1.5 print:hidden">
                <ArrowDownUp className="h-3.5 w-3.5 text-gray-400" />
                <select
                  value={itemSort}
                  onChange={(e) => setItemSort(e.target.value as ItemSortKey)}
                  className="border-b border-[#E5E7EB] bg-transparent py-1 text-xs font-bold text-gray-700 focus:outline-none focus:border-[#0D6E3E]"
                  aria-label="Sort items by"
                >
                  <option value="netProfit">Sort: Net Profit</option>
                  <option value="revenue">Sort: Revenue</option>
                  <option value="marginPercent">Sort: Margin %</option>
                  <option value="quantitySold">Sort: Qty Sold</option>
                </select>
              </div>
            </div>

            {sortedItems.length === 0 ? (
              <div className="px-4 sm:px-6 py-8 text-center text-xs text-gray-400">
                No itemized online orders recorded in this date range yet.
              </div>
            ) : (
              <div className="divide-y divide-[#E5E7EB]">
                {sortedItems.map((item) => {
                  const showItemMargin = shouldShowMarginPercent(
                    item.revenue,
                    item.netProfit,
                    effectiveDaysCount
                  );
                  return (
                    <div
                      key={item.key}
                      className="px-4 sm:px-6 py-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 truncate">{item.name}</p>
                        <p className="text-[11px] text-gray-500 tabular-nums mt-0.5">
                          {item.quantitySold} {item.unitLabel} · Rev {formatRs(item.revenue)} · Cost{' '}
                          {formatRs(item.cost)}
                          {item.costSource === 'estimated' || item.isEstimatedCost
                            ? ' (Est. 72%)'
                            : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p
                          className={`text-sm font-extrabold tabular-nums ${
                            item.netProfit >= 0 ? 'text-[#0D6E3E]' : 'text-[#C62828]'
                          }`}
                        >
                          {formatRs(item.netProfit)}
                        </p>
                        {showItemMargin && (
                          <p className="text-[10px] font-semibold text-gray-400 tabular-nums">
                            {item.marginPercent}%
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Daily Profit Breakdown */}
          {days.length > 0 && (
            <section>
              <div className="border-b border-[#E5E7EB] px-4 sm:px-6 py-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  Daily Profit Breakdown ({days.length} {days.length === 1 ? 'Day' : 'Days'})
                </h3>
              </div>
              <div className="divide-y divide-[#E5E7EB]">
                {[...days].reverse().map((d) => (
                  <div
                    key={d.dateKey}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-gray-900">{formatShortDate(d.dateKey)}</p>
                      <p className="text-[11px] text-gray-500 tabular-nums">
                        Sales {formatRs(d.totalSales)} · COGS {formatRs(d.totalMandiPurchases)} · Exp{' '}
                        {formatRs(d.totalOtherExpenses)}
                      </p>
                    </div>
                    <span
                      className={`text-sm font-extrabold tabular-nums ${
                        d.netProfit >= 0 ? 'text-[#0D6E3E]' : 'text-[#C62828]'
                      }`}
                    >
                      {d.netProfit >= 0 ? '+' : ''}
                      {formatRs(d.netProfit)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
