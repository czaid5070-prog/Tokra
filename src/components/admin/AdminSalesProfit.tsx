// Flat zero-dabba Admin Sales & Profit Analytics (Pages 22-23)
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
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
  SalesProfitOverview,
} from '../../types';
import { fetchAnalyticsRange } from '../../lib/apiService';
import {
  getTodayDateKey,
  resolveFridayWeekRange,
  shouldShowMarginPercent,
} from '../../utils/calculations';
import { formatRs, formatShortDate } from '../../utils/labels';
import { FlatPanelSkeleton } from '../ui/FlatSkeleton';

interface AdminSalesProfitProps {
  refreshNonce?: number;
  onOpenTijori?: () => void;
}

type DatePreset = 'today' | 'yesterday' | 'this_week' | 'this_month' | 'custom';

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
        refunds: 0,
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
      const refunds = overview.refundsTotal ?? 0;
      const expenses = overview.dailyExpensesTotal + staffSalaries;
      const totalOutflow = cogs + expenses + refunds;
      const netProfit = sales - totalOutflow;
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
        refunds,
        expenses,
        totalOutflow,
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
    const allocatedNonCogs = ch?.estimatedExpenses ?? 0;
    const totalAllNonCogs =
      overview.dailyExpensesTotal + overview.fixedStaffSalariesPaid + (overview.refundsTotal ?? 0);
    const ratio = totalAllNonCogs > 0 ? allocatedNonCogs / totalAllNonCogs : 0;
    const deliveryExpenses = Math.round((overview.deliveryExpensesTotal ?? 0) * ratio);
    const staffSalaries = Math.round((overview.fixedStaffSalariesPaid ?? 0) * ratio);
    const refunds = Math.round((overview.refundsTotal ?? 0) * ratio);
    const operatingExpenses = Math.max(0, allocatedNonCogs - deliveryExpenses - staffSalaries - refunds);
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
      refunds,
      expenses: Math.max(0, allocatedNonCogs - refunds),
      totalOutflow: cogs + allocatedNonCogs,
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
    if (ch === 'online') return <Truck className="h-4 w-4 text-[#2E7D32]" />;
    if (ch === 'offline_shop') return <Store className="h-4 w-4 text-[#5B635D]" />;
    return <Wheat className="h-4 w-4 text-[#1E2420]" />;
  };

  return (
    <div className="bg-[#F8F6F0] pb-12">
      {/* Flat Header + Export Report */}
      <div className="flex flex-wrap items-end justify-between gap-3 pt-4 pb-3 border-b border-[#E4DFD3]">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#2E7D32]">
            Tokra Admin
          </p>
          <h2 className="text-[20px] sm:text-2xl font-extrabold tracking-tight text-[#1E2420] mt-0.5">
            Sales &amp; Profit
          </h2>
          <p className="text-xs text-[#5B635D] mt-0.5">
            {formatShortDate(dateRange.start)} – {formatShortDate(dateRange.end)}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#E4DFD3] hover:border-[#2E7D32] px-3.5 py-1.5 text-xs font-bold text-[#1E2420] whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5 text-[#2E7D32]" />
            Export Report
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadAnalytics(false)}
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#5B635D] hover:bg-[#F1EDE4] shrink-0"
            aria-label="Refresh Analytics"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="mt-3 flex items-center justify-between gap-2 border-l-2 border-[#A63A3A] pl-3 py-1.5 text-xs font-semibold text-[#A63A3A] print:hidden"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => setLoadError(null)}
            className="text-[11px] font-bold text-[#5B635D] hover:text-[#A63A3A] shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filter Bar: Horizontally Scrollable Date Presets + Channel Pills */}
      <div className="py-3 space-y-2.5 border-b border-[#E4DFD3] print:hidden">
        <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap no-scrollbar">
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
              className={`min-h-[30px] shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold transition ${
                datePreset === p.id
                  ? 'bg-[#2E7D32] text-[#F8F6F0]'
                  : 'border border-[#E4DFD3] text-[#5B635D] hover:border-[#CFC8B8]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {datePreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <label className="inline-flex items-center gap-1.5 border-b border-[#E4DFD3] pb-1 text-xs">
              <Calendar className="h-3.5 w-3.5 text-[#2E7D32]" />
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="bg-transparent text-xs font-semibold text-[#1E2420] focus:outline-none"
              />
            </label>
            <span className="text-xs text-[#5B635D]">to</span>
            <label className="inline-flex items-center gap-1.5 border-b border-[#E4DFD3] pb-1 text-xs">
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="bg-transparent text-xs font-semibold text-[#1E2420] focus:outline-none"
              />
            </label>
          </div>
        )}

        <div className="flex items-center gap-1.5 pt-2 border-t border-[#E4DFD3] overflow-x-auto whitespace-nowrap no-scrollbar">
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
              className={`min-h-[28px] shrink-0 whitespace-nowrap rounded-full px-3 py-0.5 text-[11px] font-bold transition ${
                channelFilter === ch.id
                  ? 'bg-[#EBF2EC] text-[#2E7D32]'
                  : 'text-[#5B635D] hover:text-[#1E2420]'
              }`}
            >
              {ch.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <FlatPanelSkeleton withKpis rows={5} />
      ) : (
        <div key={`${dateRange.start}:${dateRange.end}:${channelFilter}`} className="tokra-tab-panel">
          {/* Page 22 Top 3-Column KPI Strip */}
          <div className="grid grid-cols-3 divide-x divide-[#E4DFD3] border-b border-[#E4DFD3]">
            <div className="min-w-0 pr-2 sm:pr-5 py-3.5 sm:py-4 tokra-kpi-in">
              <p className="kpi-label">Gross Sales</p>
              <p className="kpi-value text-[#1E2420]">{formatRs(pnl.sales)}</p>
            </div>
            <div className="min-w-0 px-2 sm:px-5 py-3.5 sm:py-4 tokra-kpi-in">
              <p className="kpi-label">Total Costs</p>
              <p className="kpi-value text-[#A63A3A]">{formatRs(pnl.totalOutflow)}</p>
            </div>
            <div className="min-w-0 pl-2 sm:pl-5 py-3.5 sm:py-4 tokra-kpi-in">
              <p className="kpi-label">Net Profit</p>
              <p
                className={`kpi-value ${
                  pnl.netProfit >= 0 ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
                }`}
              >
                {formatRs(pnl.netProfit)}
              </p>
              {showOverallMargin && (
                <p className="mt-0.5 text-[10px] font-semibold text-[#2E7D32] tabular-nums truncate">
                  {pnl.marginPercent}% margin
                </p>
              )}
            </div>
          </div>

          {/* Desktop 2-Col Split 1: P&L Statement (Left) + Trend & Payment Split (Right) */}
          <div className="border-b border-[#E4DFD3] lg:grid lg:grid-cols-2 lg:divide-x lg:divide-[#E4DFD3]">
            {/* Profit & Loss Statement (P&L) */}
            <section className="py-5 lg:pr-7 border-b lg:border-b-0 border-[#E4DFD3] space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B635D]">
                  Profit &amp; Loss Statement (P&amp;L)
                </h3>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-extrabold tabular-nums shrink-0 ${
                    pnl.netProfit >= 0 ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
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

              <div className="divide-y divide-[#E4DFD3] text-sm">
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#1E2420] font-medium truncate">
                    Gross Sales (Delivered + Offline)
                  </span>
                  <span className="font-bold text-[#1E2420] tabular-nums shrink-0">
                    {formatRs(pnl.sales)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#5B635D] truncate">
                    Mandi Purchases (Cash &amp; Udhaar)
                  </span>
                  <span className="font-semibold text-[#1E2420] tabular-nums shrink-0">
                    −{formatRs(pnl.cogs)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#5B635D] truncate">Delivery &amp; Logistics Costs</span>
                  <span className="font-semibold text-[#1E2420] tabular-nums shrink-0">
                    −{formatRs(pnl.deliveryExpenses)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#5B635D] truncate">Staff Salaries (Fixed Wages)</span>
                  <span className="font-semibold text-[#1E2420] tabular-nums shrink-0">
                    −{formatRs(pnl.staffSalaries)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#5B635D] truncate">Operating &amp; Shop Expenses</span>
                  <span className="font-semibold text-[#1E2420] tabular-nums shrink-0">
                    −{formatRs(pnl.operatingExpenses)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#5B635D] truncate">Customer Refunds / Returns</span>
                  <span className="font-semibold text-[#1E2420] tabular-nums shrink-0">
                    −{formatRs(pnl.refunds)}
                  </span>
                </div>
                <div className="pt-3 flex items-center justify-between gap-3">
                  <span className="font-extrabold text-[#2E7D32]">
                    Net Profit (Weekly Mandi Basis)
                  </span>
                  <span
                    className={`text-lg font-extrabold tabular-nums shrink-0 ${
                      pnl.netProfit >= 0 ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
                    }`}
                  >
                    {formatRs(pnl.netProfit)}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-[#5B635D]">
                Zero-inventory Mandi cash/bill-flow model · Supplier udhaar payments, rider COD
                transfers, partner advances, Tijori capital &amp; Sadqah are excluded from profit.
              </p>
            </section>

            {/* Right Column: 7-Day Profit Trend + Payment Mode Collection */}
            <div className="divide-y divide-[#E4DFD3] lg:pl-7 min-w-0">
              {trendDays.length > 0 && (
                <section className="py-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B635D]">
                      Daily Profit Trend ({trendDays.length}{' '}
                      {trendDays.length === 1 ? 'Day' : 'Days'})
                    </h3>
                    <span className="text-xs font-bold text-[#2E7D32] tabular-nums shrink-0">
                      Avg: {formatRs(dailyAvgProfit)}/day
                    </span>
                  </div>

                  <div className="grid grid-cols-7 gap-2 items-end h-32 pt-4 border-b border-[#E4DFD3] pb-2">
                    {trendDays.map((d, idx) => {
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
                          <span className="text-[9px] font-bold text-[#5B635D] tabular-nums truncate max-w-full">
                            {d.netProfit >= 1000 || d.netProfit <= -1000
                              ? `${Math.round(d.netProfit / 100) / 10}k`
                              : d.netProfit}
                          </span>
                          <div className="w-full max-w-[28px] flex-1 flex items-end">
                            <div
                              className={`w-full rounded-t tokra-bar-grow ${
                                isPos ? 'bg-[#2E7D32]' : 'bg-[#A63A3A]'
                              }`}
                              style={
                                {
                                  height: `${d.netProfit === 0 ? 4 : pct}%`,
                                  '--bar-delay': `${idx * 32}ms`,
                                } as React.CSSProperties
                              }
                            />
                          </div>
                          <span className="text-[10px] font-semibold text-[#5B635D]">
                            {formatWeekdayShort(d.dateKey)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Collection by Payment Mode */}
              <section className="py-5 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B635D]">
                  Collection by Payment Mode
                </h3>
                <div className="grid grid-cols-2 divide-x divide-[#E4DFD3] border-y border-[#E4DFD3]">
                  <div className="min-w-0 py-3.5 pr-3">
                    <p className="inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] font-bold text-[#5B635D] uppercase truncate max-w-full">
                      <Banknote className="w-3.5 h-3.5 text-[#2E7D32] shrink-0" />
                      <span className="truncate">Cash Galla</span>
                    </p>
                    <p className="mt-1 text-base sm:text-lg font-extrabold text-[#1E2420] tabular-nums truncate">
                      {formatRs(paymentSplit.cashTotal)}
                    </p>
                    <p className="text-[11px] text-[#2E7D32] font-semibold tabular-nums">
                      {paymentSplit.cashPct}% of collections
                    </p>
                  </div>
                  <div className="min-w-0 py-3.5 pl-4">
                    <p className="inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] font-bold text-[#5B635D] uppercase truncate max-w-full">
                      <Landmark className="w-3.5 h-3.5 text-[#2E7D32] shrink-0" />
                      <span className="truncate">Bank Account</span>
                    </p>
                    <p className="mt-1 text-base sm:text-lg font-extrabold text-[#1E2420] tabular-nums truncate">
                      {formatRs(paymentSplit.bankTotal)}
                    </p>
                    <p className="text-[11px] text-[#5B635D] font-semibold tabular-nums">
                      {paymentSplit.bankPct}% of collections
                    </p>
                  </div>
                </div>
              </section>
            </div>
          </div>

          {/* Desktop 2-Col Split 2: Sales by Channel (Left) + Sales by Category (Right) */}
          <div className="border-b border-[#E4DFD3] lg:grid lg:grid-cols-2 lg:divide-x lg:divide-[#E4DFD3]">
            {/* Sales by Channel */}
            <section className="py-5 lg:pr-7 border-b lg:border-b-0 border-[#E4DFD3] space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B635D]">
                  Sales by Channel
                </h3>
                <span className="text-[11px] text-[#5B635D]">Tap to filter</span>
              </div>

              <div className="divide-y divide-[#E4DFD3]">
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
                        isSelected ? 'border-l-2 border-[#2E7D32] pl-2.5' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-2 font-bold text-[#1E2420] min-w-0">
                          {channelIcon(ch.channel)}
                          <span className="truncate">{ch.label}</span>
                        </span>
                        <span className="font-extrabold text-[#1E2420] tabular-nums shrink-0 whitespace-nowrap">
                          {formatRs(ch.sales)}{' '}
                          <span className="font-normal text-[#5B635D]">({ch.sharePercent}%)</span>
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full rounded-full bg-[#F1EDE4] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#2E7D32]"
                          style={{ width: `${ch.sales > 0 ? widthPct : 0}%` }}
                        />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#5B635D]">
                        <span>Est. Net Profit</span>
                        <span
                          className={`font-bold tabular-nums ${
                            ch.estimatedNetProfit >= 0 ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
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

            {/* Sales by Category */}
            <section className="py-5 lg:pl-7 space-y-2.5 min-w-0">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B635D]">
                Sales by Category
              </h3>
              <div className="divide-y divide-[#E4DFD3] text-sm">
                {categorySales.map((cat) => (
                  <div
                    key={cat.category}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <span className="text-[#1E2420] font-medium truncate">
                      {cat.label}{' '}
                      <span className="text-[#5B635D] font-normal tabular-nums">
                        ({cat.sharePercent}%)
                      </span>
                    </span>
                    <span className="font-bold text-[#1E2420] tabular-nums shrink-0">
                      {formatRs(cat.sales)}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-[#5B635D] pt-1">
                P&amp;L auto-synced from Orders, Mandi purchases, expenses, and Khata Book.
              </p>
            </section>
          </div>

          {/* Desktop 2-Col Split 3: Allocation Preview (Left) + Daily Profit Breakdown (Right) */}
          <div className={days.length > 0 ? 'lg:grid lg:grid-cols-2 lg:divide-x lg:divide-[#E4DFD3]' : ''}>
            {/* Net Profit Allocation Preview + Settle Profit in Tijori CTA */}
            <section
              className={`py-5 space-y-3 min-w-0 ${
                days.length > 0 ? 'border-b lg:border-b-0 border-[#E4DFD3] lg:pr-7' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#2E7D32] shrink-0" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B635D]">
                    Net Profit Allocation Preview (100% Split)
                  </h3>
                </div>
              </div>

              <div className="divide-y divide-[#E4DFD3] text-xs sm:text-sm">
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#5B635D] font-medium">10% Business Reserve (Tijori)</span>
                  <span className="font-bold text-[#2E7D32] tabular-nums shrink-0">
                    {formatRs(pnl.reservePreview)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#5B635D] font-medium">
                    10% Allah&apos;s Share (Sadqah Fund)
                  </span>
                  <span className="font-bold text-[#2E7D32] tabular-nums shrink-0">
                    {formatRs(pnl.allahPreview)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#1E2420] font-bold">80% Partners Pool</span>
                  <span className="font-extrabold text-[#1E2420] tabular-nums shrink-0">
                    {formatRs(pnl.partnersPoolPreview)}
                  </span>
                </div>
              </div>

              {onOpenTijori && (
                <button
                  type="button"
                  onClick={onOpenTijori}
                  className="w-full min-h-[42px] rounded-full bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition print:hidden"
                >
                  <span>Settle Profit in Tijori</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </section>

            {/* Daily Profit Breakdown (Weekly Mandi Cash/Bill-Flow Basis) */}
            {days.length > 0 && (
              <section className="py-5 lg:pl-7 min-w-0">
                <div className="pb-2.5 border-b border-[#E4DFD3]">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B635D]">
                    Daily Profit Breakdown ({days.length} {days.length === 1 ? 'Day' : 'Days'})
                  </h3>
                </div>
                <div className="divide-y divide-[#E4DFD3]">
                  {[...days].reverse().map((d) => (
                    <div
                      key={d.dateKey}
                      className="flex items-center justify-between gap-3 py-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-[#1E2420]">{formatShortDate(d.dateKey)}</p>
                        <p className="text-[11px] text-[#5B635D] tabular-nums truncate">
                          Sales {formatRs(d.totalSales)} · Mandi {formatRs(d.totalMandiPurchases)} ·
                          Exp {formatRs(d.totalOtherExpenses)}
                          {(d.totalRefunds ?? 0) > 0
                            ? ` · Refunds ${formatRs(d.totalRefunds ?? 0)}`
                            : ''}
                        </p>
                      </div>
                      <span
                        className={`text-sm font-extrabold tabular-nums shrink-0 whitespace-nowrap ${
                          d.netProfit >= 0 ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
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
          </div>
        </div>
      )}
    </div>
  );
};
