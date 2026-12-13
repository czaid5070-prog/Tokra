// v1 - Unified Sales & Profit Summary Dashboard (ONLY summary dashboard: Combined Sales, Exact Galla Check, Net Profit, Partner Share Calculator, Capital & Lenders, Udhaar & SVG Charts)
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  HeartHandshake,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { fetchAnalyticsRange } from '../../lib/apiService';
import type { DailySummary, SalesProfitOverview } from '../../types';
import {
  buildAnalyticsChartSeries,
  formatRs,
  getTodayDateKey,
  resolveAnalyticsDateRange,
  type AnalyticsChartPoint,
  type AnalyticsRangePreset,
} from '../../utils/calculations';

// ============================================================================
// Shared Visible Date/Month Picker Field (never shows a blank empty box on mobile)
// ============================================================================
export const VisibleDateField: React.FC<{
  id?: string;
  ariaLabel: string;
  type?: 'date' | 'month';
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  className?: string;
}> = ({ id, ariaLabel, type = 'date', value, placeholder, onChange, className = '' }) => (
  <div
    className={`relative flex items-center min-h-[42px] px-3 rounded-xl bg-white border border-gray-200 hover:bg-gray-50/70 transition-colors ${className}`}
  >
    <Calendar className="w-4 h-4 text-[#1B7F4B] shrink-0 me-2 pointer-events-none" />
    <span
      className={`text-xs sm:text-sm font-semibold truncate pointer-events-none ${
        value ? 'text-gray-900 tabular-nums' : 'text-gray-500'
      }`}
    >
      {value || placeholder}
    </span>
    <input
      id={id}
      type={type}
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
    />
  </div>
);

function formatCompactAxis(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 100) / 10}k`;
  return `${sign}${Math.round(abs)}`;
}

// ============================================================================
// Pure SVG Chart 1: Daily Sales vs Expenses Bar Chart
// ============================================================================
const SalesVsExpensesChart: React.FC<{
  series: AnalyticsChartPoint[];
  selectedIndex: number | null;
  onSelect: (idx: number) => void;
}> = ({ series, selectedIndex, onSelect }) => {
  const width = 560;
  const height = 210;
  const padLeft = 46;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(100, ...series.map((d) => Math.max(d.sales, d.totalExpenses)));
  const niceMax = Math.ceil(maxVal / 100) * 100;
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  const count = Math.max(1, series.length);
  const groupW = plotW / count;
  const barGap = count > 14 ? 1 : 3;
  const barW = Math.max(3, Math.min(20, (groupW - barGap * 3) / 2));
  const labelEvery = count <= 7 ? 1 : count <= 14 ? 2 : Math.ceil(count / 6);

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block select-none"
        role="img"
        aria-label="Daily Sales versus Expenses bar chart"
      >
        {ticks.map((t) => {
          const y = padTop + plotH - t * plotH;
          const val = Math.round(niceMax * t);
          return (
            <g key={t}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke={t === 0 ? '#CBD5E1' : '#F3F4F6'}
                strokeWidth={t === 0 ? 1.2 : 1}
              />
              <text x={padLeft - 6} y={y + 3.5} textAnchor="end" fontSize="10" fill="#6B7280">
                {formatCompactAxis(val)}
              </text>
            </g>
          );
        })}

        {series.map((pt, idx) => {
          const centerX = padLeft + idx * groupW + groupW / 2;
          const salesH = Math.max(pt.sales > 0 ? 3 : 0, (pt.sales / niceMax) * plotH);
          const expH = Math.max(
            pt.totalExpenses > 0 ? 3 : 0,
            (pt.totalExpenses / niceMax) * plotH
          );
          const salesX = centerX - barW - barGap / 2;
          const expX = centerX + barGap / 2;
          const isSelected = selectedIndex === idx;
          const showLabel = idx % labelEvery === 0 || idx === series.length - 1;

          return (
            <g key={pt.dateKey} onClick={() => onSelect(idx)} className="cursor-pointer">
              {isSelected && (
                <rect
                  x={padLeft + idx * groupW + 1}
                  y={padTop}
                  width={Math.max(4, groupW - 2)}
                  height={plotH}
                  rx="4"
                  fill="#ECFDF5"
                />
              )}
              <rect
                x={padLeft + idx * groupW}
                y={padTop}
                width={groupW}
                height={plotH + padBottom}
                fill="transparent"
              />
              <rect
                x={salesX}
                y={padTop + plotH - salesH}
                width={barW}
                height={salesH}
                rx={Math.min(3, barW / 2)}
                fill="#1B7F4B"
                opacity={selectedIndex === null || isSelected ? 1 : 0.72}
              >
                <title>{`${pt.shortLabel} Sales: ${formatRs(pt.sales)}`}</title>
              </rect>
              <rect
                x={expX}
                y={padTop + plotH - expH}
                width={barW}
                height={expH}
                rx={Math.min(3, barW / 2)}
                fill="#F59E0B"
                opacity={selectedIndex === null || isSelected ? 1 : 0.72}
              >
                <title>{`${pt.shortLabel} Mandi + Operating: ${formatRs(pt.totalExpenses)}`}</title>
              </rect>
              {showLabel && (
                <text
                  x={centerX}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="9.5"
                  fill={isSelected ? '#111827' : '#6B7280'}
                  fontWeight={isSelected ? 700 : 500}
                >
                  {pt.shortLabel}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

// ============================================================================
// Pure SVG Chart 2: Net Profit Trend Line / Area Chart
// ============================================================================
const NetProfitTrendChart: React.FC<{
  series: AnalyticsChartPoint[];
  selectedIndex: number | null;
  onSelect: (idx: number) => void;
}> = ({ series, selectedIndex, onSelect }) => {
  const width = 560;
  const height = 190;
  const padLeft = 46;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 32;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const profits = series.map((s) => s.netProfit);
  const rawMax = Math.max(0, ...profits);
  const rawMin = Math.min(0, ...profits);
  const spread = Math.max(100, rawMax - rawMin);
  const topVal = rawMax === 0 && rawMin === 0 ? 100 : rawMax + spread * 0.12;
  const bottomVal = rawMin < 0 ? rawMin - spread * 0.12 : 0;
  const totalRange = Math.max(1, topVal - bottomVal);

  const yFor = (val: number) => padTop + ((topVal - val) / totalRange) * plotH;
  const zeroY = yFor(0);

  const count = Math.max(1, series.length);
  const xFor = (idx: number) =>
    count === 1 ? padLeft + plotW / 2 : padLeft + (idx / (count - 1)) * plotW;

  const points = series.map((pt, idx) => ({
    ...pt,
    idx,
    x: xFor(idx),
    y: yFor(pt.netProfit),
  }));

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.length > 1
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${points[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`
      : '';

  const labelEvery = count <= 7 ? 1 : count <= 14 ? 2 : Math.ceil(count / 6);
  const yTicks = [topVal, (topVal + bottomVal) / 2, bottomVal];

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block select-none"
        role="img"
        aria-label="Daily Net Profit trend chart"
      >
        <defs>
          <linearGradient id="tokraProfitArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1B7F4B" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#1B7F4B" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {yTicks.map((val, i) => {
          const y = yFor(val);
          return (
            <g key={i}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#F3F4F6"
                strokeWidth="1"
              />
              <text x={padLeft - 6} y={y + 3.5} textAnchor="end" fontSize="10" fill="#6B7280">
                {formatCompactAxis(val)}
              </text>
            </g>
          );
        })}

        <line
          x1={padLeft}
          y1={zeroY}
          x2={width - padRight}
          y2={zeroY}
          stroke="#9CA3AF"
          strokeWidth="1.2"
          strokeDasharray="4 3"
        />

        {areaPath && <path d={areaPath} fill="url(#tokraProfitArea)" />}
        {points.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke="#1B7F4B"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {points.length === 1 && (
          <line
            x1={points[0].x}
            y1={zeroY}
            x2={points[0].x}
            y2={points[0].y}
            stroke={points[0].netProfit >= 0 ? '#1B7F4B' : '#DC2626'}
            strokeWidth="10"
            strokeLinecap="round"
          />
        )}

        {points.map((p) => {
          const isSelected = selectedIndex === p.idx;
          const showLabel = p.idx % labelEvery === 0 || p.idx === points.length - 1;
          const dotColor = p.netProfit >= 0 ? '#1B7F4B' : '#DC2626';
          return (
            <g key={p.dateKey} onClick={() => onSelect(p.idx)} className="cursor-pointer">
              <circle
                cx={p.x}
                cy={p.y}
                r={isSelected ? 6 : count <= 14 ? 4 : 3}
                fill={dotColor}
                stroke="#FFFFFF"
                strokeWidth="2"
              >
                <title>{`${p.shortLabel} Net Profit: ${formatRs(p.netProfit)}`}</title>
              </circle>
              {showLabel && (
                <text
                  x={p.x}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="9.5"
                  fill={isSelected ? '#111827' : '#6B7280'}
                  fontWeight={isSelected ? 700 : 500}
                >
                  {p.shortLabel}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

interface AdminSalesProfitProps {
  todayKey?: string;
  embedded?: boolean;
}

const EMPTY_OVERVIEW: SalesProfitOverview = {
  onlineOrdersCount: 0,
  onlineOrdersTotal: 0,
  onlinePaidCash: 0,
  onlinePaidBank: 0,
  onlineCreditTotal: 0,
  dukaanNaqad: 0,
  phadiNaqad: 0,
  manualUdhaarSales: 0,
  totalCombinedSales: 0,
  customerUdhaarVasooli: 0,
  customerUdhaarRemaining: 0,
  mandiPurchasesTotal: 0,
  mandiCashPaid: 0,
  supplierPaymentsPaid: 0,
  supplierRemainingUdhaar: 0,
  dailyExpensesTotal: 0,
  fixedStaffSalariesPaid: 0,
  totalOperatingExpenses: 0,
  grossProfit: 0,
  netBusinessProfit: 0,
  ownerDrawingsPaid: 0,
  profitSharePayoutsPaid: 0,
  capitalReceivedInPeriod: 0,
  loanRepaymentsInPeriod: 0,
  bankTransfersInPeriod: 0,
  peshgiAdvancesInPeriod: 0,
  gallaCashInHand: 0,
  investmentFundBalance: 0,
  cashFlowBankBalance: 0,
  totalBankBalance: 0,
  allahFundBalance: 0,
  ownerPersonalProfitBalance: 0,
  totalOwnCapitalAllTime: 0,
  totalBorrowedLoansAllTime: 0,
  totalCapitalAndLoansAllTime: 0,
  totalLoansRepaidAllTime: 0,
  remainingLoansPayableAllTime: 0,
  partnerShareSplits: [],
  fridaySplitPreview: {
    netProfit: 0,
    distributableProfit: 0,
    partner1Name: 'Salman',
    partner1Active: true,
    partner1Percent: 20,
    partner1Gross: 0,
    partner1Peshgi: 0,
    partner1NetPayable: 0,
    partner1CarryForward: 0,
    partner2Name: 'Hafiz Akraam',
    partner2Active: true,
    partner2Percent: 20,
    partner2Gross: 0,
    partner2Peshgi: 0,
    partner2NetPayable: 0,
    partner2CarryForward: 0,
    investmentFundPercent: 10,
    investmentFundShare: 0,
    allahFundPercent: 10,
    allahFundShare: 0,
    ownerPercent: 40,
    ownerGross: 0,
    ownerPeshgi: 0,
    ownerQarzRepayment: 0,
    ownerNetAvailable: 0,
  },
};

export const AdminSalesProfit: React.FC<AdminSalesProfitProps> = ({
  todayKey: propTodayKey,
  embedded = false,
}) => {
  const todayKey = useMemo(() => propTodayKey || getTodayDateKey(), [propTodayKey]);
  const currentMonthKey = useMemo(() => todayKey.slice(0, 7), [todayKey]);

  const [rangePreset, setRangePreset] = useState<AnalyticsRangePreset>('today');
  const [customMode, setCustomMode] = useState<'month' | 'date'>('month');
  const [customMonth, setCustomMonth] = useState<string>(currentMonthKey);
  const [customDate, setCustomDate] = useState<string>(todayKey);
  const [analyticsDays, setAnalyticsDays] = useState<DailySummary[]>([]);
  const [overview, setOverview] = useState<SalesProfitOverview>(EMPTY_OVERVIEW);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [selectedChartIdx, setSelectedChartIdx] = useState<number | null>(null);
  const [showGallaBreakdown, setShowGallaBreakdown] = useState<boolean>(true);

  const activeRange = useMemo(() => {
    const preset: AnalyticsRangePreset =
      rangePreset === 'custom_month' || rangePreset === 'custom_date'
        ? customMode === 'month'
          ? 'custom_month'
          : 'custom_date'
        : rangePreset;
    return resolveAnalyticsDateRange(preset, customMonth, customDate);
  }, [rangePreset, customMode, customMonth, customDate]);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetchAnalyticsRange(activeRange.startDate, activeRange.endDate);
      setAnalyticsDays(res.days ?? []);
      setOverview(res.overview ?? EMPTY_OVERVIEW);
      setSelectedChartIdx(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load sales & profit summary.');
    } finally {
      setLoading(false);
    }
  }, [activeRange.startDate, activeRange.endDate]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const chartSeries = useMemo(
    () => buildAnalyticsChartSeries(activeRange.startDate, activeRange.endDate, analyticsDays),
    [activeRange.startDate, activeRange.endDate, analyticsDays]
  );

  const selectedPoint =
    selectedChartIdx !== null && chartSeries[selectedChartIdx]
      ? chartSeries[selectedChartIdx]
      : null;

  const activeDailyBreakdown = useMemo(() => {
    const nonEmpty = chartSeries.filter(
      (d) => d.ordersCount > 0 || d.sales > 0 || d.totalExpenses > 0
    );
    return (nonEmpty.length > 0 ? nonEmpty : chartSeries.slice(-7)).slice().reverse();
  }, [chartSeries]);

  const totalCashIn =
    overview.capitalReceivedInPeriod +
    overview.onlinePaidCash +
    overview.dukaanNaqad +
    overview.phadiNaqad +
    overview.customerUdhaarVasooli;

  const totalCashOut =
    overview.mandiCashPaid +
    overview.supplierPaymentsPaid +
    overview.dailyExpensesTotal +
    overview.fixedStaffSalariesPaid +
    overview.ownerDrawingsPaid +
    overview.profitSharePayoutsPaid +
    overview.loanRepaymentsInPeriod +
    overview.bankTransfersInPeriod +
    overview.peshgiAdvancesInPeriod;

  const isCustomActive = rangePreset === 'custom_month' || rangePreset === 'custom_date';

  return (
    <div
      className={embedded ? 'bg-white space-y-6' : 'bg-white px-4 sm:px-6 py-4 space-y-6'}
      data-testid="sales-profit-dashboard"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-4 border-b border-gray-100">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-gray-900">Sales &amp; Profit</h2>
          <p className="text-xs text-gray-500">
            Unified 3-channel sales, exact Galla Check, net profit, capital &amp; partner shares (
            {activeRange.startDate === activeRange.endDate
              ? activeRange.startDate
              : `${activeRange.startDate} to ${activeRange.endDate}`}
            )
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAnalytics()}
          aria-label="Refresh sales and profit summary"
          className="w-9 h-9 rounded-xl bg-gray-100 hover:bg-gray-200/70 text-gray-600 flex items-center justify-center shrink-0 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Date Range Preset Pills */}
      <div className="space-y-2.5 pb-4 border-b border-gray-100">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Sales and profit date range">
          {(
            [
              { id: 'today', label: 'Today' },
              { id: '7d', label: 'Last 7 Days' },
              { id: '30d', label: 'Last 30 Days' },
              { id: 'custom_month', label: 'Custom' },
            ] as { id: AnalyticsRangePreset; label: string }[]
          ).map((p) => {
            const active =
              p.id === 'custom_month' ? isCustomActive : rangePreset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() =>
                  setRangePreset(
                    p.id === 'custom_month'
                      ? customMode === 'month'
                        ? 'custom_month'
                        : 'custom_date'
                      : p.id
                  )
                }
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#1B7F4B] text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200/70'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {isCustomActive && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <div className="inline-flex rounded-xl bg-gray-100 p-0.5">
              <button
                type="button"
                onClick={() => {
                  setCustomMode('month');
                  setRangePreset('custom_month');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  customMode === 'month' ? 'bg-white text-gray-900' : 'text-gray-600'
                }`}
              >
                Month
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomMode('date');
                  setRangePreset('custom_date');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  customMode === 'date' ? 'bg-white text-gray-900' : 'text-gray-600'
                }`}
              >
                Single Date
              </button>
            </div>
            <div className="w-48">
              {customMode === 'month' ? (
                <VisibleDateField
                  ariaLabel="Filter by Month"
                  type="month"
                  value={customMonth}
                  placeholder="Select Month"
                  onChange={(v) => v && setCustomMonth(v)}
                />
              ) : (
                <VisibleDateField
                  ariaLabel="Filter by Date"
                  type="date"
                  value={customDate}
                  placeholder="Filter by Date"
                  onChange={(v) => v && setCustomDate(v)}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 animate-pulse">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 rounded-2xl bg-gray-100" />
          ))}
        </div>
      ) : (
        <>
          {/* 1. Primary Executive Row: Combined Total Sales & Net Business Profit */}
          <section aria-label="Combined Sales and Net Profit" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Combined Total Sales */}
            <div className="rounded-2xl bg-emerald-50/70 p-4 space-y-2.5" data-testid="kpi-combined-sales">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#1B7F4B]">Combined Total Sales</p>
                <span className="text-[11px] font-semibold text-emerald-800 bg-white/80 px-2 py-0.5 rounded-md tabular-nums">
                  {overview.onlineOrdersCount} online orders
                </span>
              </div>
              <p className="text-2xl font-extrabold text-gray-900 tabular-nums">
                {formatRs(overview.totalCombinedSales)}
              </p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-2 border-t border-emerald-200/50 text-[11px] text-gray-700">
                <div className="flex justify-between">
                  <span>Online Orders</span>
                  <span className="font-bold tabular-nums">{formatRs(overview.onlineOrdersTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Dukaan Naqad</span>
                  <span className="font-bold tabular-nums">{formatRs(overview.dukaanNaqad)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Phadi Naqad</span>
                  <span className="font-bold tabular-nums">{formatRs(overview.phadiNaqad)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Customer Udhaar</span>
                  <span className="font-bold tabular-nums">{formatRs(overview.manualUdhaarSales)}</span>
                </div>
              </div>
            </div>

            {/* Net Business Profit */}
            <div
              className={`rounded-2xl p-4 space-y-2.5 ${
                overview.netBusinessProfit >= 0 ? 'bg-emerald-50/45' : 'bg-rose-50/70'
              }`}
              data-testid="kpi-net-profit"
            >
              <div className="flex items-center justify-between gap-2">
                <p
                  className={`text-xs font-bold ${
                    overview.netBusinessProfit >= 0 ? 'text-[#1B7F4B]' : 'text-rose-700'
                  }`}
                >
                  Net Business Profit
                </p>
                {overview.netBusinessProfit >= 0 ? (
                  <TrendingUp className="w-4 h-4 text-[#1B7F4B]" />
                ) : (
                  <TrendingDown className="w-4 h-4 text-rose-600" />
                )}
              </div>
              <p
                className={`text-2xl font-extrabold tabular-nums ${
                  overview.netBusinessProfit >= 0 ? 'text-gray-900' : 'text-rose-700'
                }`}
              >
                {formatRs(overview.netBusinessProfit)}
              </p>
              <div className="space-y-1 pt-2 border-t border-gray-200/60 text-[11px] text-gray-600">
                <div className="flex justify-between">
                  <span>Mandi Purchases</span>
                  <span className="font-semibold text-gray-900 tabular-nums">
                    −{formatRs(overview.mandiPurchasesTotal)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Daily Expenses ({formatRs(overview.dailyExpensesTotal)}) + Staff Salaries ({formatRs(overview.fixedStaffSalariesPaid)})</span>
                  <span className="font-semibold text-gray-900 tabular-nums">
                    −{formatRs(overview.totalOperatingExpenses)}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* 2. Friday 5-Way Split Preview */}
          <section
            aria-label="Friday 5-Way Profit Split Preview"
            data-testid="friday-split-preview"
            className="rounded-2xl bg-gray-50/80 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-200/70">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#1B7F4B]" />
                <h3 className="text-sm font-extrabold text-gray-900">
                  Friday 5-Way Split Preview (100%)
                </h3>
              </div>
              <span className="text-[11px] font-semibold text-gray-500">
                Based on selected period Net Profit
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs tabular-nums">
              <div className="rounded-xl bg-white p-2.5">
                <p className="text-[10px] font-bold text-gray-500 truncate">
                  {overview.fridaySplitPreview.partner1Name} ({overview.fridaySplitPreview.partner1Percent}%)
                </p>
                <p className="text-sm font-extrabold text-gray-900 mt-0.5">
                  {formatRs(overview.fridaySplitPreview.partner1Gross)}
                </p>
              </div>
              <div className="rounded-xl bg-white p-2.5">
                <p className="text-[10px] font-bold text-gray-500 truncate">
                  {overview.fridaySplitPreview.partner2Name} ({overview.fridaySplitPreview.partner2Percent}%)
                </p>
                <p className="text-sm font-extrabold text-gray-900 mt-0.5">
                  {formatRs(overview.fridaySplitPreview.partner2Gross)}
                </p>
              </div>
              <div className="rounded-xl bg-emerald-50/70 p-2.5">
                <p className="text-[10px] font-bold text-[#1B7F4B] truncate">
                  Investment Fund ({overview.fridaySplitPreview.investmentFundPercent}%)
                </p>
                <p className="text-sm font-extrabold text-[#1B7F4B] mt-0.5">
                  {formatRs(overview.fridaySplitPreview.investmentFundShare)}
                </p>
              </div>
              <div className="rounded-xl bg-emerald-50/70 p-2.5">
                <p className="text-[10px] font-bold text-[#1B7F4B] truncate">
                  Allah Fund ({overview.fridaySplitPreview.allahFundPercent}%)
                </p>
                <p className="text-sm font-extrabold text-[#1B7F4B] mt-0.5">
                  {formatRs(overview.fridaySplitPreview.allahFundShare)}
                </p>
              </div>
              <div className="rounded-xl bg-emerald-100/70 p-2.5 col-span-2 sm:col-span-1">
                <p className="text-[10px] font-bold text-[#1B7F4B] truncate">
                  Me / Bhai ({overview.fridaySplitPreview.ownerPercent}%)
                </p>
                <p className="text-sm font-extrabold text-gray-900 mt-0.5">
                  {formatRs(overview.fridaySplitPreview.ownerGross)}
                </p>
              </div>
            </div>
          </section>

          {/* 3. Live Balances: Physical Galla Cash, Owner Business Investment Fund, Allah Fund */}
          <section aria-label="Live Cash and Fund Balances" className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Live Balances
            </h3>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              {/* Physical Galla Cash in Hand */}
              <div className="rounded-2xl bg-sky-50/70 p-4 space-y-2.5" data-testid="kpi-galla-check">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-sky-700" />
                    <p className="text-xs font-bold text-sky-900">Physical Galla Cash in Hand</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowGallaBreakdown((v) => !v)}
                    className="text-[11px] font-semibold text-sky-800 inline-flex items-center gap-0.5 hover:underline"
                  >
                    <span>{showGallaBreakdown ? 'Hide' : 'Details'}</span>
                    {showGallaBreakdown ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
                <p
                  className={`text-2xl font-extrabold tabular-nums ${
                    overview.gallaCashInHand >= 0 ? 'text-gray-900' : 'text-rose-700'
                  }`}
                >
                  {formatRs(overview.gallaCashInHand)}
                </p>
                {showGallaBreakdown && (
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-sky-200/60 text-[11px]">
                    <div className="space-y-0.5 text-gray-700">
                      <p className="font-bold text-emerald-800">In: {formatRs(totalCashIn)}</p>
                      <p>Online Cash: {formatRs(overview.onlinePaidCash)}</p>
                      {(overview.onlinePaidBank ?? 0) > 0 && (
                        <p className="text-sky-800 font-semibold">
                          Online Bank: {formatRs(overview.onlinePaidBank ?? 0)}
                        </p>
                      )}
                      <p>Dukaan + Phadi: {formatRs(overview.dukaanNaqad + overview.phadiNaqad)}</p>
                      <p>Vasooli: {formatRs(overview.customerUdhaarVasooli)}</p>
                      <p>Capital/Loans: {formatRs(overview.capitalReceivedInPeriod)}</p>
                    </div>
                    <div className="space-y-0.5 text-gray-700">
                      <p className="font-bold text-rose-800">Out: {formatRs(totalCashOut)}</p>
                      <p>Mandi/Sup: {formatRs(overview.mandiCashPaid + overview.supplierPaymentsPaid)}</p>
                      <p>Exp/Salary: {formatRs(overview.totalOperatingExpenses)}</p>
                      <p>Bank Trf: {formatRs(overview.bankTransfersInPeriod)}</p>
                      <p>Peshgi/Other: {formatRs(overview.peshgiAdvancesInPeriod + overview.ownerDrawingsPaid + overview.profitSharePayoutsPaid + overview.loanRepaymentsInPeriod)}</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Total Business Bank Account (Two-Bucket: Investment + Daily Cash Flow) */}
              <div className="rounded-2xl bg-emerald-50/70 p-4 space-y-2" data-testid="kpi-investment-fund">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#1B7F4B]" />
                  <p className="text-xs font-bold text-[#1B7F4B]">Total Business Bank Account</p>
                </div>
                <p className="text-2xl font-extrabold text-gray-900 tabular-nums">
                  {formatRs(overview.totalBankBalance ?? overview.investmentFundBalance)}
                </p>
                <div className="pt-2 border-t border-emerald-200/60 text-[11px] text-gray-700 space-y-0.5 tabular-nums">
                  <p>
                    Investment Ka Hissa:{' '}
                    <strong className="text-[#1B7F4B]">{formatRs(overview.investmentFundBalance)}</strong>
                  </p>
                  <p>
                    Daily Cash Flow Bank:{' '}
                    <strong className="text-sky-800">{formatRs(overview.cashFlowBankBalance ?? 0)}</strong>
                  </p>
                  <p>
                    Owner Personal Profit:{' '}
                    <strong className="text-gray-900">{formatRs(overview.ownerPersonalProfitBalance)}</strong>
                  </p>
                </div>
              </div>

              {/* Allah Fund Balance */}
              <div className="rounded-2xl bg-teal-50/70 p-4 space-y-2" data-testid="kpi-allah-fund">
                <div className="flex items-center gap-1.5">
                  <HeartHandshake className="w-4 h-4 text-teal-700" />
                  <p className="text-xs font-bold text-teal-900">Allah Fund Balance (10% Sadqah)</p>
                </div>
                <p className="text-2xl font-extrabold text-teal-950 tabular-nums">
                  {formatRs(overview.allahFundBalance)}
                </p>
                <div className="pt-2 border-t border-teal-200/60 text-[11px] text-teal-900/85">
                  <p>Amanat reserved from weekly Friday Hisab settlements</p>
                </div>
              </div>
            </div>
          </section>

          {/* 4. Pending Totals: Customer Udhaar, Supplier Udhaar, Owner Qarz */}
          <section aria-label="Pending Udhaar and Qarz Totals" className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Pending Totals
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Customer Udhaar (Lena Hai) */}
              <div className="rounded-2xl bg-amber-50/70 p-4 space-y-1.5" data-testid="kpi-customer-udhaar">
                <p className="text-xs font-bold text-amber-900">Customer Udhaar (Lena Hai)</p>
                <p className="text-xl font-extrabold text-amber-950 tabular-nums">
                  {formatRs(overview.customerUdhaarRemaining)}
                </p>
                <div className="pt-1.5 border-t border-amber-200/60 text-[11px] text-amber-900/90 space-y-0.5">
                  <p>
                    Vasooli Recovered:{' '}
                    <span className="font-bold tabular-nums">{formatRs(overview.customerUdhaarVasooli)}</span>
                  </p>
                  {overview.onlineCreditTotal > 0 && (
                    <p>
                      Rider Online Credit:{' '}
                      <span className="font-bold tabular-nums">{formatRs(overview.onlineCreditTotal)}</span>
                    </p>
                  )}
                </div>
              </div>

              {/* Supplier Udhaar (Dena Hai) */}
              <div className="rounded-2xl bg-rose-50/60 p-4 space-y-1.5" data-testid="kpi-supplier-udhaar">
                <p className="text-xs font-bold text-rose-900">Supplier Udhaar (Dena Hai)</p>
                <p className="text-xl font-extrabold text-rose-800 tabular-nums">
                  {formatRs(overview.supplierRemainingUdhaar)}
                </p>
                <div className="pt-1.5 border-t border-rose-200/60 text-[11px] text-rose-900/85 space-y-0.5">
                  <p>
                    Mandi Maal Bought:{' '}
                    <span className="font-bold tabular-nums">{formatRs(overview.mandiPurchasesTotal)}</span>
                  </p>
                  <p>
                    Paid to Suppliers:{' '}
                    <span className="font-bold tabular-nums">
                      {formatRs(overview.mandiCashPaid + overview.supplierPaymentsPaid)}
                    </span>
                  </p>
                </div>
              </div>

              {/* Owner Qarz (Dena Hai) */}
              <div className="rounded-2xl bg-indigo-50/60 p-4 space-y-1.5" data-testid="kpi-capital-lenders">
                <p className="text-xs font-bold text-indigo-900">Owner Qarz (Dena Hai)</p>
                <p className="text-xl font-extrabold text-rose-700 tabular-nums">
                  {formatRs(overview.remainingLoansPayableAllTime)}
                </p>
                <div className="pt-1.5 border-t border-indigo-200/60 text-[11px] text-indigo-950/85 space-y-0.5 tabular-nums">
                  <p>
                    Borrowed: <span className="font-bold">{formatRs(overview.totalBorrowedLoansAllTime)}</span> · Repaid:{' '}
                    <span className="font-bold">{formatRs(overview.totalLoansRepaidAllTime)}</span>
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* 4. Visual Charts */}
          <section aria-label="Sales and Profit Charts" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-gray-50/70 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-gray-900">Sales vs. Expenses</h3>
                <div className="flex items-center gap-3 text-[11px] font-semibold text-gray-600">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#1B7F4B]" />
                    Sales
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
                    Mandi + Operating
                  </span>
                </div>
              </div>
              <SalesVsExpensesChart
                series={chartSeries}
                selectedIndex={selectedChartIdx}
                onSelect={(idx) => setSelectedChartIdx((prev) => (prev === idx ? null : idx))}
              />
            </div>

            <div className="rounded-2xl bg-gray-50/70 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-gray-900">Net Profit Trend</h3>
                <span className="text-[11px] font-medium text-gray-500">Tap any day for details</span>
              </div>
              <NetProfitTrendChart
                series={chartSeries}
                selectedIndex={selectedChartIdx}
                onSelect={(idx) => setSelectedChartIdx((prev) => (prev === idx ? null : idx))}
              />
            </div>
          </section>

          {selectedPoint && (
            <div className="rounded-xl bg-emerald-50/70 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-gray-900">{selectedPoint.dateKey}</span>
              <div className="flex flex-wrap items-center gap-3 tabular-nums">
                <span>Sales: <strong>{formatRs(selectedPoint.sales)}</strong></span>
                <span>Mandi: <strong>{formatRs(selectedPoint.mandiExpenses)}</strong></span>
                <span>Operating: <strong>{formatRs(selectedPoint.operatingExpenses)}</strong></span>
                <span className={selectedPoint.netProfit >= 0 ? 'text-[#1B7F4B] font-extrabold' : 'text-rose-700 font-extrabold'}>
                  Net: {formatRs(selectedPoint.netProfit)}
                </span>
              </div>
            </div>
          )}

          {/* 5. Daily Breakdown Table */}
          <section aria-label="Daily Breakdown" className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Daily Breakdown
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead>
                  <tr className="border-b border-gray-200 text-gray-500 font-semibold">
                    <th className="py-2 pe-3 text-start">Date</th>
                    <th className="py-2 px-2 text-end">Sales</th>
                    <th className="py-2 px-2 text-end">Mandi</th>
                    <th className="py-2 px-2 text-end">Operating</th>
                    <th className="py-2 ps-2 text-end">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 tabular-nums">
                  {activeDailyBreakdown.map((day) => (
                    <tr key={day.dateKey} className="hover:bg-gray-50/60">
                      <td className="py-2.5 pe-3 font-semibold text-gray-900">{day.dateKey}</td>
                      <td className="py-2.5 px-2 text-end font-semibold text-gray-900">
                        {formatRs(day.sales)}
                      </td>
                      <td className="py-2.5 px-2 text-end text-gray-600">
                        {formatRs(day.mandiExpenses)}
                      </td>
                      <td className="py-2.5 px-2 text-end text-gray-600">
                        {formatRs(day.operatingExpenses)}
                      </td>
                      <td
                        className={`py-2.5 ps-2 text-end font-extrabold ${
                          day.netProfit >= 0 ? 'text-[#1B7F4B]' : 'text-rose-700'
                        }`}
                      >
                        {formatRs(day.netProfit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
