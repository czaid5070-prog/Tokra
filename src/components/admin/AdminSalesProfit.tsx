import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  BarChart3,
  Calendar,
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

export const AdminSalesProfit: React.FC = () => {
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
        setLoadError(err instanceof Error ? err.message : 'Failed to load sales and profit analytics.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [dateRange.start, dateRange.end]
  );

  useEffect(() => {
    void loadAnalytics(true);
  }, [loadAnalytics]);

  const channelComparison: ChannelComparisonRow[] = useMemo(() => {
    if (overview?.channelComparison && overview.channelComparison.length > 0) {
      return overview.channelComparison;
    }
    return [
      { channel: 'online', label: 'Online Delivery', sales: 0, estimatedCogs: 0, estimatedExpenses: 0, estimatedNetProfit: 0, sharePercent: 0 },
      { channel: 'offline_shop', label: 'Offline Shop', sales: 0, estimatedCogs: 0, estimatedExpenses: 0, estimatedNetProfit: 0, sharePercent: 0 },
      { channel: 'mandi_stall', label: 'Mandi Stall', sales: 0, estimatedCogs: 0, estimatedExpenses: 0, estimatedNetProfit: 0, sharePercent: 0 },
    ];
  }, [overview]);

  // Active P&L figures respect the Channel Filter cleanly
  const pnl = useMemo(() => {
    if (!overview) {
      return {
        sales: 0,
        cogs: 0,
        expenses: 0,
        netProfit: 0,
        marginPercent: 0,
        reservePreview: 0,
      };
    }
    if (channelFilter === 'all') {
      const sales = overview.totalCombinedSales;
      const cogs = overview.mandiPurchasesTotal;
      const expenses = overview.dailyExpensesTotal + overview.fixedStaffSalariesPaid;
      const netProfit = sales - cogs - expenses;
      const marginPercent = sales > 0 ? Math.round((netProfit / sales) * 1000) / 10 : 0;
      const reservePreview = netProfit > 0 ? Math.round(netProfit * 0.1) : 0;
      return { sales, cogs, expenses, netProfit, marginPercent, reservePreview };
    }
    const ch = channelComparison.find((c) => c.channel === channelFilter);
    const sales = ch?.sales ?? 0;
    const cogs = ch?.estimatedCogs ?? 0;
    const expenses = ch?.estimatedExpenses ?? 0;
    const netProfit = ch?.estimatedNetProfit ?? 0;
    const marginPercent = sales > 0 ? Math.round((netProfit / sales) * 1000) / 10 : 0;
    const reservePreview = netProfit > 0 ? Math.round(netProfit * 0.1) : 0;
    return { sales, cogs, expenses, netProfit, marginPercent, reservePreview };
  }, [overview, channelFilter, channelComparison]);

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

  const channelIcon = (ch: ChannelComparisonRow['channel']) => {
    if (ch === 'online') return <Truck className="h-4 w-4 text-[#16A34A]" />;
    if (ch === 'offline_shop') return <Store className="h-4 w-4 text-blue-600" />;
    return <Wheat className="h-4 w-4 text-amber-600" />;
  };

  return (
    <div className="mx-auto max-w-5xl bg-white pb-12">
      {/* Header + Export / Print PDF */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-gray-100">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900">
            Sales &amp; Profit Analytics
          </h2>
          <p className="text-xs text-slate-500">
            Read-only P&amp;L · {formatShortDate(dateRange.start)} – {formatShortDate(dateRange.end)}
          </p>
        </div>

        <div className="flex items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            <Printer className="h-4 w-4" />
            Export / Print PDF
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadAnalytics(false)}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-gray-100 text-slate-600 hover:bg-gray-200"
            aria-label="Refresh Analytics"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="mx-4 sm:mx-6 mt-3 flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 print:hidden"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => setLoadError(null)}
            className="rounded px-2 py-0.5 text-[11px] font-bold text-red-700 hover:bg-red-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Top Filter Bar: Channel Chips + Date Presets */}
      <div className="px-4 sm:px-6 py-3.5 space-y-3 border-b border-gray-100 print:hidden">
        {/* Channel Filter */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All Channels' },
              { id: 'online', label: 'Online Delivery' },
              { id: 'offline_shop', label: 'Offline Shop' },
              { id: 'mandi_stall', label: 'Mandi Stall' },
            ] as const
          ).map((ch) => (
            <button
              key={ch.id}
              type="button"
              onClick={() => setChannelFilter(ch.id)}
              className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                channelFilter === ch.id
                  ? 'bg-[#16A34A] text-white'
                  : 'bg-gray-100 text-slate-600 hover:bg-gray-200'
              }`}
            >
              {ch.label}
            </button>
          ))}
        </div>

        {/* Date Presets + Custom Date Range */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-gray-100">
          {(
            [
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: 'this_week', label: 'This Week (Fri–Fri)' },
              { id: 'this_month', label: 'This Month' },
              { id: 'custom', label: 'Custom' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setDatePreset(p.id)}
              className={`min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                datePreset === p.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-gray-100 text-slate-600 hover:bg-gray-200'
              }`}
            >
              {p.label}
            </button>
          ))}

          {datePreset === 'custom' && (
            <div className="flex flex-wrap items-center gap-1.5 ml-0 sm:ml-2">
              <label className="inline-flex items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1 text-xs">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-slate-700 focus:outline-none"
                />
              </label>
              <span className="text-xs text-slate-400">to</span>
              <label className="inline-flex items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1 text-xs">
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-slate-700 focus:outline-none"
                />
              </label>
            </div>
          )}
        </div>
      </div>

      {loading ? (
        <div className="px-4 sm:px-6 py-12 text-center text-sm text-slate-400">
          Calculating Sales &amp; Profit report...
        </div>
      ) : (
        <>
          {/* Profit & Loss Summary Section */}
          <section>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3.5 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-[#16A34A]" />
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                  Profit &amp; Loss Summary
                </h3>
              </div>
              <span
                className={`inline-flex items-center gap-1 text-xs font-extrabold tabular-nums ${
                  pnl.netProfit >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                }`}
              >
                {pnl.netProfit >= 0 ? (
                  <TrendingUp className="h-4 w-4" />
                ) : (
                  <TrendingDown className="h-4 w-4" />
                )}
                {showOverallMargin
                  ? `Margin ${pnl.marginPercent}%`
                  : pnl.netProfit >= 0
                  ? `Net ${formatRs(pnl.netProfit)}`
                  : `Loss ${formatRs(Math.abs(pnl.netProfit))}`}
              </span>
            </div>

            {/* 4-Step Flat Hairline Formula Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 divide-gray-100 border-b border-gray-100">
              <div className="px-4 sm:px-6 py-4">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Total Sales
                </p>
                <p className="mt-1 text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums">
                  {formatRs(pnl.sales)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {channelFilter === 'all'
                    ? `${overview?.onlineOrdersCount ?? 0} online orders + walk-in`
                    : 'Filtered channel'}
                </p>
              </div>

              <div className="px-4 sm:px-6 py-4">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  − Purchase Cost (COGS)
                </p>
                <p className="mt-1 text-lg sm:text-xl font-extrabold text-[#DC2626] tabular-nums">
                  {formatRs(pnl.cogs)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">Mandi stock bought</p>
              </div>

              <div className="px-4 sm:px-6 py-4">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  − Operating Expenses
                </p>
                <p className="mt-1 text-lg sm:text-xl font-extrabold text-[#DC2626] tabular-nums">
                  {formatRs(pnl.expenses)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">Daily expenses &amp; salaries</p>
              </div>

              <div
                className={`px-4 sm:px-6 py-4 ${
                  pnl.netProfit >= 0 ? 'bg-emerald-50/40' : 'bg-red-50/40'
                }`}
              >
                <p
                  className={`text-[11px] font-bold uppercase tracking-wide ${
                    pnl.netProfit >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                  }`}
                >
                  = Net Profit
                </p>
                <p
                  className={`mt-1 text-xl sm:text-2xl font-extrabold tabular-nums ${
                    pnl.netProfit >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                  }`}
                >
                  {formatRs(pnl.netProfit)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {pnl.netProfit >= 0 ? 'Net business gain' : 'Net loss in period'}
                </p>
              </div>
            </div>

            {/* Friday 10% Reserve + 10% Allah's Share Preview Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-gray-100 bg-emerald-50/30">
              <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3 text-xs">
                <div className="flex items-center gap-2 text-slate-700">
                  <ShieldCheck className="h-4 w-4 text-[#16A34A] shrink-0" />
                  <span className="font-semibold">10% Business Reserve Preview</span>
                </div>
                <span className="text-sm font-extrabold text-[#16A34A] tabular-nums">
                  {formatRs(pnl.reservePreview)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3 text-xs">
                <span className="font-semibold text-slate-700">
                  10% Allah&apos;s Share (Sadqah) Preview
                </span>
                <span className="text-sm font-extrabold text-emerald-700 tabular-nums">
                  {formatRs(pnl.reservePreview)}
                </span>
              </div>
            </div>
          </section>

          <div className="h-1.5 bg-gray-100" />

          {/* Channel Comparison Breakdown */}
          <section>
            <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-gray-100">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                Channel Comparison Breakdown
              </h3>
              <span className="text-[11px] text-slate-400">Online · Shop · Mandi</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-gray-100">
              {channelComparison.map((ch) => {
                const widthPct = Math.max(4, Math.round((ch.sales / maxChannelSales) * 100));
                const isSelected = channelFilter === ch.channel;
                return (
                  <button
                    key={ch.channel}
                    type="button"
                    onClick={() =>
                      setChannelFilter((prev) => (prev === ch.channel ? 'all' : ch.channel))
                    }
                    className={`px-4 sm:px-6 py-4 text-left transition ${
                      isSelected ? 'bg-emerald-50/40' : 'bg-white hover:bg-gray-50/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {channelIcon(ch.channel)}
                        <span className="text-xs font-bold text-slate-900">{ch.label}</span>
                      </div>
                      <span className="text-xs font-bold text-slate-500 tabular-nums">
                        {ch.sharePercent}%
                      </span>
                    </div>

                    <p className="mt-2 text-lg font-extrabold text-slate-900 tabular-nums">
                      {formatRs(ch.sales)}
                    </p>

                    <div className="mt-2.5 h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#16A34A] transition-all"
                        style={{ width: `${ch.sales > 0 ? widthPct : 0}%` }}
                      />
                    </div>

                    <div className="mt-2.5 flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">Est. Net Profit</span>
                      <span
                        className={`font-bold tabular-nums ${
                          ch.estimatedNetProfit >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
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

          <div className="h-1.5 bg-gray-100" />

          {/* Sortable Item-Wise Profit Breakdown */}
          <section>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 sm:px-6 py-3.5">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                  Item-Wise Profit Breakdown
                </h3>
                <p className="text-[11px] text-slate-500">
                  Matched against Mandi purchase rates in this period
                </p>
              </div>

              <div className="flex items-center gap-1.5 print:hidden">
                <ArrowDownUp className="h-3.5 w-3.5 text-slate-400" />
                <select
                  value={itemSort}
                  onChange={(e) => setItemSort(e.target.value as ItemSortKey)}
                  className="rounded-lg bg-gray-100 px-2.5 py-1.5 text-xs font-bold text-slate-700 focus:outline-none"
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
              <div className="px-4 sm:px-6 py-10 text-center text-xs text-slate-400">
                No itemized online orders recorded in this date range yet.
              </div>
            ) : (
              <>
                {/* Desktop Table (md+) */}
                <div className="hidden md:block">
                  <div className="grid grid-cols-12 gap-2 border-b border-gray-100 bg-gray-50/70 px-6 py-2.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    <div className="col-span-4">Item</div>
                    <div className="col-span-2 text-right">Qty Sold</div>
                    <div className="col-span-2 text-right">Revenue</div>
                    <div className="col-span-2 text-right">Est. Cost</div>
                    <div className="col-span-2 text-right">Net Profit &amp; Margin</div>
                  </div>
                  <div className="divide-y divide-gray-100">
                    {sortedItems.map((item) => {
                      const showItemMargin = shouldShowMarginPercent(item.revenue, item.netProfit, effectiveDaysCount);
                      const isLowMargin = showItemMargin && item.marginPercent < 10;
                      const isTopMargin = showItemMargin && item.marginPercent >= 25 && item.netProfit > 0;
                      return (
                        <div
                          key={item.key}
                          className="grid grid-cols-12 gap-2 items-center px-6 py-3 text-xs hover:bg-gray-50/60"
                        >
                          <div className="col-span-4 min-w-0">
                            <p className="truncate font-bold text-slate-900">{item.name}</p>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isTopMargin && (
                                <span className="text-[10px] font-bold text-[#16A34A]">
                                  Top Margin
                                </span>
                              )}
                              {isLowMargin && (
                                <span className="text-[10px] font-bold text-[#DC2626]">
                                  Low Margin
                                </span>
                              )}
                              {(item.costSource === 'estimated' || item.isEstimatedCost) && (
                                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                                  Est. Cost (72%)
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="col-span-2 text-right font-semibold text-slate-700 tabular-nums">
                            {item.quantitySold} {item.unitLabel}
                          </div>
                          <div className="col-span-2 text-right font-semibold text-slate-900 tabular-nums">
                            {formatRs(item.revenue)}
                          </div>
                          <div className="col-span-2 text-right font-medium text-slate-600 tabular-nums">
                            {formatRs(item.cost)}
                          </div>
                          <div className="col-span-2 text-right">
                            <p
                              className={`font-extrabold tabular-nums ${
                                item.netProfit >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                              }`}
                            >
                              {formatRs(item.netProfit)}
                            </p>
                            {showItemMargin && (
                              <p className="text-[10px] font-semibold text-slate-400 tabular-nums">
                                {item.marginPercent}%
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Mobile Stacked Rows (<md — Zero Horizontal Scroll) */}
                <div className="divide-y divide-gray-100 md:hidden">
                  {sortedItems.map((item) => {
                    const showItemMargin = shouldShowMarginPercent(item.revenue, item.netProfit, effectiveDaysCount);
                    const isLowMargin = showItemMargin && item.marginPercent < 10;
                    const isTopMargin = showItemMargin && item.marginPercent >= 25 && item.netProfit > 0;
                    return (
                      <div key={item.key} className="px-4 py-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-slate-900">{item.name}</p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              Sold: {item.quantitySold} {item.unitLabel}
                              {isTopMargin ? ' · Top Margin' : isLowMargin ? ' · Low Margin' : ''}
                              {item.costSource === 'estimated' || item.isEstimatedCost ? ' · Est. Cost (72%)' : ''}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p
                              className={`text-sm font-extrabold tabular-nums ${
                                item.netProfit >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                              }`}
                            >
                              {formatRs(item.netProfit)}
                            </p>
                            {showItemMargin && (
                              <p className="text-[11px] font-semibold text-slate-400 tabular-nums">
                                {item.marginPercent}% margin
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-xs text-slate-500 tabular-nums">
                          <span>
                            Revenue: <strong className="text-slate-900">{formatRs(item.revenue)}</strong>
                          </span>
                          <span>
                            Cost: <strong className="text-slate-700">{formatRs(item.cost)}</strong>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {/* Daily Trend Strip (Flat Hairline Rows) */}
          {days.length > 0 && (
            <>
              <div className="h-1.5 bg-gray-100" />
              <section>
                <div className="border-b border-gray-100 px-4 sm:px-6 py-3">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Day-by-Day P&amp;L Breakdown ({days.length} {days.length === 1 ? 'Day' : 'Days'})
                  </h3>
                </div>
                <div className="divide-y divide-gray-100">
                  {[...days].reverse().map((d) => (
                    <div
                      key={d.dateKey}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-slate-900">{formatShortDate(d.dateKey)}</p>
                        <p className="text-[11px] text-slate-400 tabular-nums">
                          Sales {formatRs(d.totalSales)} · COGS {formatRs(d.totalMandiPurchases)} · Exp{' '}
                          {formatRs(d.totalOtherExpenses)}
                        </p>
                      </div>
                      <span
                        className={`text-sm font-extrabold tabular-nums ${
                          d.netProfit >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                        }`}
                      >
                        {d.netProfit >= 0 ? '+' : ''}
                        {formatRs(d.netProfit)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
};
