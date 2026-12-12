// v5 - Flat modern Expenses & Complete Daily Hisab-Kitab (6 metrics + Customer Udhaar + Mandi & Supplier Udhaar) & Sales/Profit Analytics
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Camera,
  CheckCircle2,
  CreditCard,
  Loader2,
  Plus,
  Receipt,
  RefreshCw,
  ShoppingBag,
  Trash2,
  TrendingDown,
  TrendingUp,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import {
  addExpense,
  addPurchaseAndUpdateSupplier,
  deleteCustomerCredit,
  deleteExpense,
  fetchAnalyticsRange,
  fetchCustomerCredits,
  fetchExpenses,
  fetchOrdersPage,
  fetchPurchases,
  fetchSupplierPayments,
  fetchSuppliers,
  recomputeAndSaveDailySummary,
  recordSupplierPayment,
  saveCustomerCredit,
  saveSupplier,
} from '../../lib/apiService';
import type {
  CustomerCredit,
  DailySummary,
  Expense,
  ExpenseCategory,
  Order,
  Purchase,
  Supplier,
  SupplierPayment,
} from '../../types';
import {
  buildAnalyticsChartSeries,
  calculateRemainingUdhaar,
  calculateTodayHisabKitab,
  formatRs,
  getTodayDateKey,
  resolveAnalyticsDateRange,
  type AnalyticsChartPoint,
  type AnalyticsRangePreset,
} from '../../utils/calculations';
import { compressImageFile } from '../../utils/imageCompress';

interface AdminExpensesReportsProps {
  mode: 'expenses' | 'reports';
  orders?: Order[];
  todayKey?: string;
  onDataChanged?: () => Promise<void>;
}

type ExpenseFilter = 'all' | 'daily' | 'mandi' | 'udhaar';
type AddFormMode = 'mandi' | 'daily' | 'customer_udhaar';

const CATEGORY_OPTIONS: { value: ExpenseCategory; label: string }[] = [
  { value: 'petrol', label: 'Petrol / Fuel' },
  { value: 'rider_salary', label: 'Rider Salary' },
  { value: 'packing', label: 'Packing / Bags' },
  { value: 'mobile_load', label: 'Mobile Load' },
  { value: 'other', label: 'Other Expense' },
];

function getCategoryLabel(cat: ExpenseCategory): string {
  return CATEGORY_OPTIONS.find((c) => c.value === cat)?.label || 'Expense';
}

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
                <title>{`${pt.shortLabel} Expenses: ${formatRs(pt.totalExpenses)}`}</title>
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

// ============================================================================
// Visible Date/Month Picker Field (never shows a blank empty box on mobile)
// ============================================================================
const VisibleDateField: React.FC<{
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

// ============================================================================
// Main Component: Flat Expenses + Complete Daily Hisab-Kitab & Sales/Profit
// ============================================================================
export const AdminExpensesReports: React.FC<AdminExpensesReportsProps> = ({
  mode,
  orders: propOrders,
  todayKey: propTodayKey,
  onDataChanged,
}) => {
  const todayKey = useMemo(() => propTodayKey || getTodayDateKey(), [propTodayKey]);
  const currentMonthKey = useMemo(() => todayKey.slice(0, 7), [todayKey]);

  // ---------- Unified Expenses, Mandi & Customer Udhaar State ----------
  const [filter, setFilter] = useState<ExpenseFilter>('all');
  const [addFormMode, setAddFormMode] = useState<AddFormMode>('mandi');
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<SupplierPayment[]>([]);
  const [customerCredits, setCustomerCredits] = useState<CustomerCredit[]>([]);
  const [fallbackTodayOrders, setFallbackTodayOrders] = useState<Order[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState<boolean>(true);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Daily Expense Form State
  const [expDate, setExpDate] = useState<string>(todayKey);
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('petrol');
  const [expAmount, setExpAmount] = useState<string>('');
  const [expNote, setExpNote] = useState<string>('');
  const [expReceipt, setExpReceipt] = useState<string>('');
  const [savingDaily, setSavingDaily] = useState<boolean>(false);
  const [confirmDeleteExpId, setConfirmDeleteExpId] = useState<string | null>(null);
  const [deletingExpId, setDeletingExpId] = useState<string | null>(null);

  // Mandi Purchase Form State
  const [mandiDate, setMandiDate] = useState<string>(todayKey);
  const [supplierNameInput, setSupplierNameInput] = useState<string>('');
  const [supplierPhoneInput, setSupplierPhoneInput] = useState<string>('');
  const [produceNote, setProduceNote] = useState<string>('');
  const [totalBillInput, setTotalBillInput] = useState<string>('');
  const [paidNowInput, setPaidNowInput] = useState<string>('');
  const [savingMandi, setSavingMandi] = useState<boolean>(false);

  // Customer Udhaar Form State ("Aaj Udhaar Diya")
  const [udhaarDate, setUdhaarDate] = useState<string>(todayKey);
  const [udhaarCustomerName, setUdhaarCustomerName] = useState<string>('');
  const [udhaarCustomerPhone, setUdhaarCustomerPhone] = useState<string>('');
  const [udhaarAmount, setUdhaarAmount] = useState<string>('');
  const [udhaarPaidNow, setUdhaarPaidNow] = useState<string>('');
  const [udhaarNote, setUdhaarNote] = useState<string>('');
  const [savingUdhaar, setSavingUdhaar] = useState<boolean>(false);
  const [busyCreditId, setBusyCreditId] = useState<string | null>(null);
  const [collectingCreditId, setCollectingCreditId] = useState<string | null>(null);
  const [collectCreditAmount, setCollectCreditAmount] = useState<string>('');

  // Quick Pay Supplier Udhaar State
  const [payingSupplierId, setPayingSupplierId] = useState<string | null>(null);
  const [payAmountInput, setPayAmountInput] = useState<string>('');
  const [payNoteInput, setPayNoteInput] = useState<string>('');
  const [submittingPayment, setSubmittingPayment] = useState<boolean>(false);

  // ---------- Sales & Profit Analytics State ----------
  const [rangePreset, setRangePreset] = useState<AnalyticsRangePreset>('7d');
  const [customMode, setCustomMode] = useState<'month' | 'date'>('month');
  const [customMonth, setCustomMonth] = useState<string>(currentMonthKey);
  const [customDate, setCustomDate] = useState<string>(todayKey);
  const [analyticsDays, setAnalyticsDays] = useState<DailySummary[]>([]);
  const [pendingSupplierUdhaar, setPendingSupplierUdhaar] = useState<number>(0);
  const [analyticsLoading, setAnalyticsLoading] = useState<boolean>(true);
  const [selectedChartIdx, setSelectedChartIdx] = useState<number | null>(null);

  const loadUnifiedExpenses = useCallback(async () => {
    setLedgerLoading(true);
    setErrorMsg('');
    try {
      const [expList, purList, supList, payList, creditList, todayOrdersPage] = await Promise.all([
        fetchExpenses(),
        fetchPurchases(),
        fetchSuppliers(),
        fetchSupplierPayments(),
        fetchCustomerCredits(),
        propOrders && propOrders.length > 0
          ? Promise.resolve({ orders: propOrders })
          : fetchOrdersPage({ dateKey: todayKey, pageSize: 200, offset: 0 }).catch(() => ({
              orders: [] as Order[],
            })),
      ]);
      setExpenses(expList);
      setPurchases(purList);
      setSuppliers(supList);
      setSupplierPayments(payList);
      setCustomerCredits(creditList);
      setFallbackTodayOrders(todayOrdersPage.orders);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to load expenses and mandi records.'
      );
    } finally {
      setLedgerLoading(false);
    }
  }, [propOrders, todayKey]);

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
    setAnalyticsLoading(true);
    setErrorMsg('');
    try {
      const res = await fetchAnalyticsRange(activeRange.startDate, activeRange.endDate);
      setAnalyticsDays(res.days);
      setPendingSupplierUdhaar(res.pendingSupplierUdhaar);
      setSelectedChartIdx(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load sales & profit analytics.');
    } finally {
      setAnalyticsLoading(false);
    }
  }, [activeRange.startDate, activeRange.endDate]);

  useEffect(() => {
    if (mode === 'expenses') {
      void loadUnifiedExpenses();
    } else {
      void loadAnalytics();
    }
  }, [mode, loadUnifiedExpenses, loadAnalytics]);

  const handleFilterChange = (next: ExpenseFilter) => {
    setFilter(next);
    if (next === 'daily') setAddFormMode('daily');
    if (next === 'mandi') setAddFormMode('mandi');
    if (next === 'udhaar') setAddFormMode('customer_udhaar');
  };

  const matchedExistingSupplier = useMemo(() => {
    const clean = supplierNameInput.trim().toLowerCase();
    if (!clean) return null;
    return suppliers.find((s) => s.name.trim().toLowerCase() === clean) ?? null;
  }, [supplierNameInput, suppliers]);

  const liveRemainingUdhaar = useMemo(
    () => calculateRemainingUdhaar(Number(totalBillInput) || 0, Number(paidNowInput) || 0),
    [totalBillInput, paidNowInput]
  );

  // ---------- Today's Complete 6-Metric Hisab-Kitab ----------
  const effectiveOrders = propOrders && propOrders.length > 0 ? propOrders : fallbackTodayOrders;
  const hisab = useMemo(
    () =>
      calculateTodayHisabKitab({
        todayKey,
        orders: effectiveOrders,
        customerCredits,
        purchases,
        suppliers,
        supplierPayments,
        expenses,
      }),
    [todayKey, effectiveOrders, customerCredits, purchases, suppliers, supplierPayments, expenses]
  );

  const handleAddMandiPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');

    const cleanSupplierName = supplierNameInput.trim();
    const cleanProduceNote = produceNote.trim();
    const totalBill = Number(totalBillInput);
    const paidNow = paidNowInput.trim() === '' ? 0 : Number(paidNowInput);

    if (!cleanSupplierName) {
      setErrorMsg('Please enter or select a supplier name.');
      return;
    }
    if (!cleanProduceNote) {
      setErrorMsg('Please enter produce / items note.');
      return;
    }
    if (!Number.isFinite(totalBill) || totalBill <= 0) {
      setErrorMsg('Please enter a valid Total Bill Amount greater than 0.');
      return;
    }
    if (!Number.isFinite(paidNow) || paidNow < 0) {
      setErrorMsg('Paid Amount must be 0 or greater.');
      return;
    }

    setSavingMandi(true);
    try {
      let supplierId = matchedExistingSupplier?.id;
      const finalSupplierName = matchedExistingSupplier?.name || cleanSupplierName;

      if (!supplierId) {
        supplierId = `sup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await saveSupplier(supplierId, {
          name: cleanSupplierName,
          phone: supplierPhoneInput.trim(),
          mandiLocation: 'Sabzi Mandi Arifwala',
          totalBought: 0,
          totalPaid: 0,
          balance: 0,
        });
      }

      const purchaseId = `pur_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await addPurchaseAndUpdateSupplier(purchaseId, {
        dateKey: mandiDate || todayKey,
        vegetableName: cleanProduceNote.slice(0, 120),
        productId: '',
        kgBought: 1,
        ratePerKg: totalBill,
        totalAmount: totalBill,
        supplierId,
        supplierName: finalSupplierName,
        amountPaidNow: paidNow,
        note: cleanProduceNote,
      });

      await recomputeAndSaveDailySummary(mandiDate || todayKey).catch(() => {});

      setSupplierNameInput('');
      setSupplierPhoneInput('');
      setProduceNote('');
      setTotalBillInput('');
      setPaidNowInput('');
      setStatusMsg(
        liveRemainingUdhaar > 0
          ? `Mandi purchase saved for ${finalSupplierName}. Remaining udhaar: ${formatRs(liveRemainingUdhaar)}.`
          : `Mandi purchase saved & fully paid for ${finalSupplierName}.`
      );

      await loadUnifiedExpenses();
      if (onDataChanged) await onDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save mandi purchase.');
    } finally {
      setSavingMandi(false);
    }
  };

  const openPayUdhaar = (supplier: Supplier) => {
    setErrorMsg('');
    setStatusMsg('');
    setPayingSupplierId(supplier.id);
    setPayAmountInput(String(Math.max(0, Math.round(supplier.balance))));
    setPayNoteInput('');
  };

  const handleSubmitUdhaarPayment = async (supplier: Supplier) => {
    setErrorMsg('');
    setStatusMsg('');
    const amt = Number(payAmountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg('Enter a valid payment amount greater than 0.');
      return;
    }

    setSubmittingPayment(true);
    try {
      const paymentId = `spay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await recordSupplierPayment(paymentId, {
        supplierId: supplier.id,
        supplierName: supplier.name,
        dateKey: todayKey,
        amount: amt,
        note: payNoteInput.trim() || 'Udhaar payment',
      });
      await recomputeAndSaveDailySummary(todayKey).catch(() => {});

      const updatedBalance = Math.max(0, Math.round(supplier.balance - amt));
      setPayingSupplierId(null);
      setPayAmountInput('');
      setPayNoteInput('');
      setStatusMsg(
        `Paid ${formatRs(amt)} to ${supplier.name}. Remaining udhaar: ${formatRs(updatedBalance)}.`
      );

      await loadUnifiedExpenses();
      if (onDataChanged) await onDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to record udhaar payment.');
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handleReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 600);
      setExpReceipt(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Receipt compression failed.');
    }
  };

  const handleAddDailyExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    const amt = Number(expAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg('Please enter a valid expense amount greater than 0.');
      return;
    }

    setSavingDaily(true);
    try {
      const id = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await addExpense(id, {
        dateKey: expDate || todayKey,
        category: expCategory,
        amount: amt,
        note: expNote.trim() || getCategoryLabel(expCategory),
        receiptImage: expReceipt,
      });
      await recomputeAndSaveDailySummary(expDate || todayKey).catch(() => {});

      setExpAmount('');
      setExpNote('');
      setExpReceipt('');
      setStatusMsg(`Daily expense (${formatRs(amt)}) saved.`);
      await loadUnifiedExpenses();
      if (onDataChanged) await onDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save daily expense.');
    } finally {
      setSavingDaily(false);
    }
  };

  const handleDeleteExpense = async (exp: Expense) => {
    setDeletingExpId(exp.id);
    setErrorMsg('');
    try {
      await deleteExpense(exp.id);
      await recomputeAndSaveDailySummary(exp.dateKey).catch(() => {});
      setConfirmDeleteExpId(null);
      setStatusMsg('Expense deleted.');
      await loadUnifiedExpenses();
      if (onDataChanged) await onDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete expense.');
    } finally {
      setDeletingExpId(null);
    }
  };

  // ---------- Customer Udhaar Handlers ("Aaj Udhaar Diya") ----------
  const handleAddCustomerUdhaar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');

    const cleanName = udhaarCustomerName.trim();
    const totalDue = Number(udhaarAmount);
    const paidNow = udhaarPaidNow.trim() === '' ? 0 : Number(udhaarPaidNow);

    if (!cleanName) {
      setErrorMsg('Please enter customer name for udhaar entry.');
      return;
    }
    if (!Number.isFinite(totalDue) || totalDue <= 0) {
      setErrorMsg('Please enter a valid udhaar amount greater than 0.');
      return;
    }
    if (!Number.isFinite(paidNow) || paidNow < 0) {
      setErrorMsg('Paid amount must be 0 or greater.');
      return;
    }

    const balance = Math.max(0, Math.round(totalDue - paidNow));
    setSavingUdhaar(true);
    try {
      const id = `cc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await saveCustomerCredit(id, {
        customerName: cleanName,
        customerPhone: udhaarCustomerPhone.trim(),
        amountDue: totalDue,
        amountPaid: paidNow,
        balance,
        note: udhaarNote.trim() || 'Produce on udhaar',
        dateKey: udhaarDate || todayKey,
      });

      setUdhaarCustomerName('');
      setUdhaarCustomerPhone('');
      setUdhaarAmount('');
      setUdhaarPaidNow('');
      setUdhaarNote('');
      setStatusMsg(`Customer udhaar recorded for ${cleanName} (${formatRs(balance)} remaining).`);
      await loadUnifiedExpenses();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save customer udhaar.');
    } finally {
      setSavingUdhaar(false);
    }
  };

  const handleCollectCustomerUdhaar = async (credit: CustomerCredit, amountToCollect: number) => {
    if (!Number.isFinite(amountToCollect) || amountToCollect <= 0) {
      setErrorMsg('Enter a valid recovery amount.');
      return;
    }
    setBusyCreditId(credit.id);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const nextPaid = Math.round((credit.amountPaid || 0) + amountToCollect);
      const nextBalance = Math.max(0, Math.round((credit.amountDue || 0) - nextPaid));
      await saveCustomerCredit(credit.id, {
        customerName: credit.customerName,
        customerPhone: credit.customerPhone,
        amountDue: credit.amountDue,
        amountPaid: nextPaid,
        balance: nextBalance,
        note: credit.note,
        dateKey: credit.dateKey,
      });
      setCollectingCreditId(null);
      setCollectCreditAmount('');
      setStatusMsg(
        nextBalance === 0
          ? `${credit.customerName}'s udhaar settled in full.`
          : `Collected ${formatRs(amountToCollect)} from ${credit.customerName}. Balance: ${formatRs(nextBalance)}.`
      );
      await loadUnifiedExpenses();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update customer udhaar.');
    } finally {
      setBusyCreditId(null);
    }
  };

  const handleDeleteCustomerUdhaar = async (credit: CustomerCredit) => {
    setBusyCreditId(credit.id);
    setErrorMsg('');
    try {
      await deleteCustomerCredit(credit.id);
      setStatusMsg(`Removed udhaar entry for ${credit.customerName}.`);
      await loadUnifiedExpenses();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove customer udhaar.');
    } finally {
      setBusyCreditId(null);
    }
  };

  const sortedSuppliers = useMemo(
    () => [...suppliers].sort((a, b) => (b.balance || 0) - (a.balance || 0)),
    [suppliers]
  );

  const sortedCustomerCredits = useMemo(
    () =>
      [...customerCredits].sort(
        (a, b) => (b.balance || 0) - (a.balance || 0) || b.dateKey.localeCompare(a.dateKey)
      ),
    [customerCredits]
  );

  const supplierById = useMemo(() => {
    const map = new Map<string, Supplier>();
    for (const s of suppliers) map.set(s.id, s);
    return map;
  }, [suppliers]);

  type LedgerEntry =
    | { kind: 'daily'; id: string; dateKey: string; sortKey: string; data: Expense }
    | { kind: 'mandi'; id: string; dateKey: string; sortKey: string; data: Purchase }
    | { kind: 'payment'; id: string; dateKey: string; sortKey: string; data: SupplierPayment };

  const filteredLedger = useMemo<LedgerEntry[]>(() => {
    const entries: LedgerEntry[] = [];
    if (filter === 'all' || filter === 'daily') {
      for (const e of expenses) {
        entries.push({
          kind: 'daily',
          id: `d_${e.id}`,
          dateKey: e.dateKey,
          sortKey: `${e.dateKey}_${typeof e.createdAt === 'string' ? e.createdAt : ''}`,
          data: e,
        });
      }
    }
    if (filter === 'all' || filter === 'mandi') {
      for (const p of purchases) {
        entries.push({
          kind: 'mandi',
          id: `m_${p.id}`,
          dateKey: p.dateKey,
          sortKey: `${p.dateKey}_${typeof p.createdAt === 'string' ? p.createdAt : ''}`,
          data: p,
        });
      }
      for (const pay of supplierPayments) {
        entries.push({
          kind: 'payment',
          id: `p_${pay.id}`,
          dateKey: pay.dateKey,
          sortKey: `${pay.dateKey}_${typeof pay.createdAt === 'string' ? pay.createdAt : ''}`,
          data: pay,
        });
      }
    }
    return entries.sort((a, b) => b.sortKey.localeCompare(a.sortKey));
  }, [expenses, purchases, supplierPayments, filter]);

  const chartSeries = useMemo(
    () => buildAnalyticsChartSeries(activeRange.startDate, activeRange.endDate, analyticsDays),
    [activeRange.startDate, activeRange.endDate, analyticsDays]
  );

  const reportTotals = useMemo(
    () =>
      chartSeries.reduce(
        (acc, d) => ({
          ordersCount: acc.ordersCount + d.ordersCount,
          totalSales: acc.totalSales + d.sales,
          mandiExpenses: acc.mandiExpenses + d.mandiExpenses,
          operatingExpenses: acc.operatingExpenses + d.operatingExpenses,
          totalExpenses: acc.totalExpenses + d.totalExpenses,
          netProfit: acc.netProfit + d.netProfit,
        }),
        {
          ordersCount: 0,
          totalSales: 0,
          mandiExpenses: 0,
          operatingExpenses: 0,
          totalExpenses: 0,
          netProfit: 0,
        }
      ),
    [chartSeries]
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

  // ============================================================================
  // RENDER MODE 1: UNIFIED EXPENSES + COMPLETE DAILY HISAB-KITAB
  // ============================================================================
  if (mode === 'expenses') {
    return (
      <div className="bg-white px-4 sm:px-6 py-4 space-y-6">
        {/* Header & Refresh */}
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-gray-100">
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold text-gray-900">
              Hisab-Kitab & Expenses
            </h2>
            <p className="text-xs text-gray-500">
              Today&apos;s cash, customer udhaar, mandi purchases & daily operating expenses ({todayKey})
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadUnifiedExpenses()}
            aria-label="Refresh expenses"
            className="w-9 h-9 rounded-xl bg-gray-100 hover:bg-gray-200/70 text-gray-600 flex items-center justify-center shrink-0 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${ledgerLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Today's Complete Hisab-Kitab — 6 Clean Flat Metric Tiles */}
        <section aria-label="Today's Complete Hisab-Kitab" data-testid="hisab-kitab-summary" className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Today&apos;s Complete Hisab-Kitab
            </h3>
            <span className="text-[11px] font-mono text-gray-400">{todayKey}</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {/* 1. Aaj Naqad Bika */}
            <div className="rounded-xl bg-emerald-50/60 p-3">
              <p className="text-[11px] font-bold text-[#1B7F4B]">Aaj Naqad Bika</p>
              <p className="text-base sm:text-lg font-extrabold text-gray-900 tabular-nums mt-0.5">
                {formatRs(hisab.cashSalesToday)}
              </p>
              <p className="text-[10px] text-gray-500 mt-0.5">Today&apos;s Paid / Cash Sales</p>
            </div>

            {/* 2. Aaj Udhaar Diya */}
            <div className="rounded-xl bg-amber-50/70 p-3">
              <p className="text-[11px] font-bold text-amber-800">Aaj Udhaar Diya</p>
              <p className="text-base sm:text-lg font-extrabold text-amber-900 tabular-nums mt-0.5">
                {formatRs(hisab.customerUdhaarToday)}
              </p>
              <p className="text-[10px] text-amber-700/80 mt-0.5">
                Total customer due: {formatRs(hisab.totalCustomerUdhaarDue)}
              </p>
            </div>

            {/* 3. Aaj Maal Liya */}
            <div className="rounded-xl bg-gray-50 p-3">
              <p className="text-[11px] font-bold text-gray-700">Aaj Maal Liya</p>
              <p className="text-base sm:text-lg font-extrabold text-gray-900 tabular-nums mt-0.5">
                {formatRs(hisab.mandiBoughtToday)}
              </p>
              <p className="text-[10px] text-gray-500 mt-0.5">Today&apos;s Mandi Purchases</p>
            </div>

            {/* 4. Supplier Ko Diya */}
            <div className="rounded-xl bg-sky-50/70 p-3">
              <p className="text-[11px] font-bold text-sky-800">Supplier Ko Diya</p>
              <p className="text-base sm:text-lg font-extrabold text-gray-900 tabular-nums mt-0.5">
                {formatRs(hisab.paidToSuppliersToday)}
              </p>
              <p className="text-[10px] text-gray-500 mt-0.5">Paid to Suppliers Today</p>
            </div>

            {/* 5. Supplier Ka Baqi Udhaar */}
            <div
              className={`rounded-xl p-3 ${
                hisab.supplierRemainingUdhaar > 0 ? 'bg-rose-50/70' : 'bg-gray-50'
              }`}
            >
              <p className="text-[11px] font-bold text-rose-800">Supplier Ka Baqi Udhaar</p>
              <p
                className={`text-base sm:text-lg font-extrabold tabular-nums mt-0.5 ${
                  hisab.supplierRemainingUdhaar > 0 ? 'text-rose-700' : 'text-gray-900'
                }`}
              >
                {formatRs(hisab.supplierRemainingUdhaar)}
              </p>
              <p className="text-[10px] text-gray-500 mt-0.5">Remaining Supplier Credit</p>
            </div>

            {/* 6. Daily Operating Expenses */}
            <div className="rounded-xl bg-gray-50 p-3">
              <p className="text-[11px] font-bold text-gray-700">Daily Operating Expenses</p>
              <p className="text-base sm:text-lg font-extrabold text-gray-900 tabular-nums mt-0.5">
                {formatRs(hisab.dailyExpensesToday)}
              </p>
              <p className="text-[10px] text-gray-500 mt-0.5">Petrol, packing, load & more</p>
            </div>
          </div>
        </section>

        {/* Inline feedback messages */}
        {errorMsg && (
          <div className="bg-red-50 text-red-700 rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg('')}
              aria-label="Dismiss error"
              className="text-red-500 hover:text-red-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {statusMsg && (
          <div className="bg-emerald-50 text-[#1B7F4B] rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {statusMsg}
            </span>
            <button
              type="button"
              onClick={() => setStatusMsg('')}
              aria-label="Dismiss notice"
              className="text-emerald-700 hover:text-emerald-900"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Filter Bar */}
        <div className="flex flex-wrap gap-1.5 pb-4 border-b border-gray-100" role="tablist" aria-label="Expense filter">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'mandi', label: 'Mandi & Suppliers' },
              { id: 'udhaar', label: 'Customer Udhaar' },
              { id: 'daily', label: 'Daily Expenses' },
            ] as { id: ExpenseFilter; label: string }[]
          ).map((pill) => {
            const active = filter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleFilterChange(pill.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#1B7F4B] text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200/70'
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        {/* Flat Quick-Add Entry Panel (3 Modes) */}
        <section className="rounded-2xl bg-gray-50/70 p-4 space-y-4">
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => setAddFormMode('mandi')}
              className={`py-2.5 px-2 rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-colors ${
                addFormMode === 'mandi'
                  ? 'bg-[#1B7F4B] text-white'
                  : 'bg-white text-gray-700 hover:bg-gray-100'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">+ Mandi</span>
            </button>
            <button
              type="button"
              onClick={() => setAddFormMode('customer_udhaar')}
              className={`py-2.5 px-2 rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-colors ${
                addFormMode === 'customer_udhaar'
                  ? 'bg-[#1B7F4B] text-white'
                  : 'bg-white text-gray-700 hover:bg-gray-100'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">+ Udhaar</span>
            </button>
            <button
              type="button"
              onClick={() => setAddFormMode('daily')}
              className={`py-2.5 px-2 rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-colors ${
                addFormMode === 'daily'
                  ? 'bg-[#1B7F4B] text-white'
                  : 'bg-white text-gray-700 hover:bg-gray-100'
              }`}
            >
              <Receipt className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">+ Expense</span>
            </button>
          </div>

          {addFormMode === 'mandi' && (
            <form onSubmit={handleAddMandiPurchase} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="mandi-supplier-name" className="block text-xs font-semibold text-gray-700 mb-1">
                    Supplier Name *
                  </label>
                  <input
                    id="mandi-supplier-name"
                    list="tokra-suppliers-datalist"
                    type="text"
                    required
                    value={supplierNameInput}
                    onChange={(e) => setSupplierNameInput(e.target.value)}
                    placeholder="e.g. Haji Ashraf Mandi"
                    className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30"
                  />
                  <datalist id="tokra-suppliers-datalist">
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                  {matchedExistingSupplier ? (
                    <p className="text-[11px] text-[#1B7F4B] font-semibold mt-1">
                      Existing supplier · Current udhaar: {formatRs(Math.max(0, matchedExistingSupplier.balance))}
                    </p>
                  ) : supplierNameInput.trim() ? (
                    <p className="text-[11px] text-gray-500 mt-1">
                      New supplier will be added automatically
                    </p>
                  ) : null}
                </div>

                <div>
                  <label htmlFor="mandi-date" className="block text-xs font-semibold text-gray-700 mb-1">
                    Purchase Date
                  </label>
                  <VisibleDateField
                    id="mandi-date"
                    ariaLabel="Purchase Date"
                    value={mandiDate}
                    placeholder="Select Date"
                    onChange={(v) => setMandiDate(v || todayKey)}
                  />
                </div>
              </div>

              {!matchedExistingSupplier && supplierNameInput.trim().length > 0 && (
                <div>
                  <label htmlFor="mandi-supplier-phone" className="block text-xs font-semibold text-gray-700 mb-1">
                    Supplier Phone (optional)
                  </label>
                  <input
                    id="mandi-supplier-phone"
                    type="tel"
                    value={supplierPhoneInput}
                    onChange={(e) => setSupplierPhoneInput(e.target.value)}
                    placeholder="0300-1234567"
                    className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm"
                  />
                </div>
              )}

              <div>
                <label htmlFor="mandi-produce-note" className="block text-xs font-semibold text-gray-700 mb-1">
                  Produce / Items Note *
                </label>
                <input
                  id="mandi-produce-note"
                  type="text"
                  required
                  value={produceNote}
                  onChange={(e) => setProduceNote(e.target.value)}
                  placeholder="e.g. Tomatoes 2 crates, Potatoes 50kg, Apples 15kg"
                  className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="mandi-total-bill" className="block text-xs font-semibold text-gray-700 mb-1">
                    Total Bill (Rs.) *
                  </label>
                  <input
                    id="mandi-total-bill"
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={totalBillInput}
                    onChange={(e) => setTotalBillInput(e.target.value)}
                    placeholder="12000"
                    className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30"
                  />
                </div>
                <div>
                  <label htmlFor="mandi-paid-now" className="block text-xs font-semibold text-gray-700 mb-1">
                    Paid Now (Rs.)
                  </label>
                  <input
                    id="mandi-paid-now"
                    type="number"
                    min="0"
                    step="1"
                    value={paidNowInput}
                    onChange={(e) => setPaidNowInput(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30"
                  />
                </div>
              </div>

              <div
                className={`rounded-xl px-3.5 py-2.5 flex items-center justify-between text-xs font-bold ${
                  liveRemainingUdhaar > 0
                    ? 'bg-amber-100/70 text-amber-900'
                    : 'bg-emerald-100/60 text-[#1B7F4B]'
                }`}
              >
                <span>Remaining Udhaar (Credit)</span>
                <span className="text-sm font-extrabold tabular-nums">{formatRs(liveRemainingUdhaar)}</span>
              </div>

              <button
                type="submit"
                disabled={savingMandi}
                className="w-full min-h-[44px] rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {savingMandi ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                Save Mandi Purchase
              </button>
            </form>
          )}

          {addFormMode === 'customer_udhaar' && (
            <form onSubmit={handleAddCustomerUdhaar} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="udhaar-customer-name" className="block text-xs font-semibold text-gray-700 mb-1">
                    Customer Name *
                  </label>
                  <input
                    id="udhaar-customer-name"
                    type="text"
                    required
                    value={udhaarCustomerName}
                    onChange={(e) => setUdhaarCustomerName(e.target.value)}
                    placeholder="e.g. Bilal Ahmed"
                    className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30"
                  />
                </div>
                <div>
                  <label htmlFor="udhaar-date" className="block text-xs font-semibold text-gray-700 mb-1">
                    Date
                  </label>
                  <VisibleDateField
                    id="udhaar-date"
                    ariaLabel="Customer Udhaar Date"
                    value={udhaarDate}
                    placeholder="Select Date"
                    onChange={(v) => setUdhaarDate(v || todayKey)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="udhaar-amount" className="block text-xs font-semibold text-gray-700 mb-1">
                    Udhaar Amount (Rs.) *
                  </label>
                  <input
                    id="udhaar-amount"
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={udhaarAmount}
                    onChange={(e) => setUdhaarAmount(e.target.value)}
                    placeholder="500"
                    className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm font-semibold tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="udhaar-paid-now" className="block text-xs font-semibold text-gray-700 mb-1">
                    Received Now (Rs.)
                  </label>
                  <input
                    id="udhaar-paid-now"
                    type="number"
                    min="0"
                    step="1"
                    value={udhaarPaidNow}
                    onChange={(e) => setUdhaarPaidNow(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm font-semibold tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="udhaar-phone" className="block text-xs font-semibold text-gray-700 mb-1">
                    Phone (optional)
                  </label>
                  <input
                    id="udhaar-phone"
                    type="tel"
                    value={udhaarCustomerPhone}
                    onChange={(e) => setUdhaarCustomerPhone(e.target.value)}
                    placeholder="0300-1234567"
                    className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="udhaar-note" className="block text-xs font-semibold text-gray-700 mb-1">
                    Note (optional)
                  </label>
                  <input
                    id="udhaar-note"
                    type="text"
                    value={udhaarNote}
                    onChange={(e) => setUdhaarNote(e.target.value)}
                    placeholder="e.g. Morning delivery credit"
                    className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingUdhaar}
                className="w-full min-h-[44px] rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {savingUdhaar ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                Save Customer Udhaar
              </button>
            </form>
          )}

          {addFormMode === 'daily' && (
            <form onSubmit={handleAddDailyExpense} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="daily-exp-date" className="block text-xs font-semibold text-gray-700 mb-1">
                    Date
                  </label>
                  <VisibleDateField
                    id="daily-exp-date"
                    ariaLabel="Expense Date"
                    value={expDate}
                    placeholder="Select Date"
                    onChange={(v) => setExpDate(v || todayKey)}
                  />
                </div>
                <div>
                  <label htmlFor="daily-exp-category" className="block text-xs font-semibold text-gray-700 mb-1">
                    Category
                  </label>
                  <select
                    id="daily-exp-category"
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                    className="w-full min-h-[42px] px-3 bg-white border border-gray-200 rounded-xl text-sm"
                  >
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="daily-exp-amount" className="block text-xs font-semibold text-gray-700 mb-1">
                    Amount (Rs.) *
                  </label>
                  <input
                    id="daily-exp-amount"
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    placeholder="500"
                    className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm font-semibold tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="daily-exp-note" className="block text-xs font-semibold text-gray-700 mb-1">
                    Note / Description
                  </label>
                  <input
                    id="daily-exp-note"
                    type="text"
                    value={expNote}
                    onChange={(e) => setExpNote(e.target.value)}
                    placeholder="e.g. Rider bike petrol, shopping bags"
                    className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-gray-200 hover:bg-gray-100 text-xs font-semibold text-gray-700 cursor-pointer">
                  <Camera className="w-3.5 h-3.5 text-[#1B7F4B]" />
                  Receipt Photo (optional)
                  <input type="file" accept="image/*" onChange={handleReceiptUpload} className="hidden" />
                </label>
                {expReceipt && (
                  <div className="flex items-center gap-2">
                    <img
                      src={expReceipt}
                      alt="Receipt preview"
                      className="w-9 h-9 rounded-lg object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setExpReceipt('')}
                      className="text-xs font-semibold text-red-600 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={savingDaily}
                className="w-full min-h-[44px] rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {savingDaily ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                Save Daily Expense
              </button>
            </form>
          )}
        </section>

        {/* Customer Udhaar Section ("Aaj Udhaar Diya") */}
        {(filter === 'all' || filter === 'udhaar') && (
          <section className="space-y-2.5 pt-2 border-t border-gray-100">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-gray-900">
                  Customer Udhaar ({sortedCustomerCredits.length})
                </h3>
                <p className="text-xs text-gray-500">
                  Track credit given to customers and record recoveries
                </p>
              </div>
              {hisab.totalCustomerUdhaarDue > 0 && (
                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 tabular-nums">
                  Due: {formatRs(hisab.totalCustomerUdhaarDue)}
                </span>
              )}
            </div>

            {ledgerLoading ? (
              <div className="py-5 flex items-center justify-center text-gray-400 text-xs gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading customer udhaar...
              </div>
            ) : sortedCustomerCredits.length === 0 ? (
              <p className="text-xs text-gray-400 py-4 text-center">
                No customer udhaar entries yet. Use &quot;+ Udhaar&quot; above to record credit given.
              </p>
            ) : (
              <div className="divide-y divide-gray-100">
                {sortedCustomerCredits.map((credit) => {
                  const balance = Math.max(0, Math.round(credit.balance || 0));
                  const isCollecting = collectingCreditId === credit.id;
                  const isBusy = busyCreditId === credit.id;

                  return (
                    <div key={credit.id} className="py-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-gray-900 truncate">
                            {credit.customerName}
                          </p>
                          <p className="text-[11px] text-gray-500">
                            {credit.dateKey} · Total {formatRs(credit.amountDue)} · Paid {formatRs(credit.amountPaid)}
                            {credit.customerPhone ? ` · ${credit.customerPhone}` : ''}
                          </p>
                          {credit.note && (
                            <p className="text-xs text-gray-600 mt-0.5">{credit.note}</p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {balance > 0 ? (
                            <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 text-xs font-bold tabular-nums">
                              {formatRs(balance)}
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-[#1B7F4B] text-xs font-semibold">
                              Paid
                            </span>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeleteCustomerUdhaar(credit)}
                            aria-label={`Delete udhaar for ${credit.customerName}`}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {balance > 0 && !isCollecting && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setCollectingCreditId(credit.id);
                              setCollectCreditAmount(String(balance));
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#1B7F4B] text-xs font-semibold"
                          >
                            Collect Payment
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleCollectCustomerUdhaar(credit, balance)}
                            className="px-3 py-1.5 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-semibold"
                          >
                            Mark Paid
                          </button>
                        </div>
                      )}

                      {isCollecting && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={collectCreditAmount}
                            onChange={(e) => setCollectCreditAmount(e.target.value)}
                            aria-label={`Recovery amount for ${credit.customerName}`}
                            className="w-28 px-2.5 py-1.5 rounded-lg bg-gray-50 border border-gray-200 text-xs font-bold tabular-nums"
                          />
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void handleCollectCustomerUdhaar(credit, Number(collectCreditAmount))
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#1B7F4B] text-white text-xs font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setCollectingCreditId(null)}
                            className="px-2.5 py-1.5 rounded-lg bg-gray-100 text-gray-600 text-xs font-semibold"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Mandi Suppliers & Udhaar Balances */}
        {(filter === 'all' || filter === 'mandi') && (
          <section className="space-y-2.5 pt-2 border-t border-gray-100">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-gray-900">
                  Mandi Suppliers & Udhaar ({sortedSuppliers.length})
                </h3>
                <p className="text-xs text-gray-500">
                  Track credit balances and pay partial or full udhaar
                </p>
              </div>
              {hisab.supplierRemainingUdhaar > 0 && (
                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 tabular-nums">
                  Due: {formatRs(hisab.supplierRemainingUdhaar)}
                </span>
              )}
            </div>

            {ledgerLoading ? (
              <div className="py-5 flex items-center justify-center text-gray-400 text-xs gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading suppliers...
              </div>
            ) : sortedSuppliers.length === 0 ? (
              <p className="text-xs text-gray-400 py-4 text-center">
                No mandi suppliers yet. Add a Mandi Purchase above to track supplier udhaar.
              </p>
            ) : (
              <div className="divide-y divide-gray-100">
                {sortedSuppliers.map((sup) => {
                  const remaining = Math.max(0, Math.round(sup.balance || 0));
                  const isPaying = payingSupplierId === sup.id;

                  return (
                    <div key={sup.id} className="py-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-gray-900 truncate">{sup.name}</p>
                          <p className="text-[11px] text-gray-500 mt-0.5">
                            Bought: {formatRs(sup.totalBought)} · Paid: {formatRs(sup.totalPaid)}
                            {sup.phone ? ` · ${sup.phone}` : ''}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          {remaining > 0 ? (
                            <span className="inline-block px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 text-xs font-bold tabular-nums">
                              Udhaar: {formatRs(remaining)}
                            </span>
                          ) : (
                            <span className="inline-block px-2.5 py-0.5 rounded-full bg-emerald-50 text-[#1B7F4B] text-xs font-semibold">
                              Settled
                            </span>
                          )}
                        </div>
                      </div>

                      {remaining > 0 && !isPaying && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => openPayUdhaar(sup)}
                            className="px-3.5 py-1.5 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            Pay Udhaar
                          </button>
                        </div>
                      )}

                      {isPaying && (
                        <div className="rounded-xl bg-gray-50 p-3 space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label htmlFor={`pay-amount-${sup.id}`} className="block text-[11px] font-semibold text-gray-700 mb-1">
                                Payment Amount (Rs.)
                              </label>
                              <input
                                id={`pay-amount-${sup.id}`}
                                type="number"
                                min="1"
                                step="1"
                                value={payAmountInput}
                                onChange={(e) => setPayAmountInput(e.target.value)}
                                className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm font-bold tabular-nums"
                              />
                            </div>
                            <div>
                              <label htmlFor={`pay-note-${sup.id}`} className="block text-[11px] font-semibold text-gray-700 mb-1">
                                Note (optional)
                              </label>
                              <input
                                id={`pay-note-${sup.id}`}
                                type="text"
                                value={payNoteInput}
                                onChange={(e) => setPayNoteInput(e.target.value)}
                                placeholder="Cash / JazzCash"
                                className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm"
                              />
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={submittingPayment}
                              onClick={() => void handleSubmitUdhaarPayment(sup)}
                              className="px-3.5 py-2 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                            >
                              {submittingPayment && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              Confirm Payment
                            </button>
                            <button
                              type="button"
                              onClick={() => setPayAmountInput(String(remaining))}
                              className="px-3 py-2 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-semibold"
                            >
                              Full ({formatRs(remaining)})
                            </button>
                            <button
                              type="button"
                              onClick={() => setPayingSupplierId(null)}
                              className="px-3 py-2 rounded-lg bg-white text-gray-600 text-xs font-semibold"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Unified Chronological Ledger History */}
        {filter !== 'udhaar' && (
          <section className="space-y-2.5 pt-2 border-t border-gray-100">
            <h3 className="text-sm font-extrabold text-gray-900">
              {filter === 'daily'
                ? 'Daily Expenses Ledger'
                : filter === 'mandi'
                ? 'Mandi Purchases & Payments'
                : 'All Expenses & Mandi Ledger'}{' '}
              ({filteredLedger.length})
            </h3>

            {ledgerLoading ? (
              <div className="py-6 flex items-center justify-center text-gray-400 text-xs gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading entries...
              </div>
            ) : filteredLedger.length === 0 ? (
              <p className="text-xs text-gray-400 py-6 text-center">
                No records found for this filter yet.
              </p>
            ) : (
              <div className="divide-y divide-gray-100">
                {filteredLedger.map((entry) => {
                  if (entry.kind === 'daily') {
                    const exp = entry.data;
                    const isConfirming = confirmDeleteExpId === exp.id;
                    return (
                      <div key={entry.id} className="py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 text-[10px] font-semibold">
                              {getCategoryLabel(exp.category)}
                            </span>
                            <span className="text-[11px] text-gray-400">{exp.dateKey}</span>
                          </div>
                          <p className="text-sm font-semibold text-gray-900 break-words">
                            {exp.note || getCategoryLabel(exp.category)}
                          </p>
                          {exp.receiptImage && (
                            <img
                              src={exp.receiptImage}
                              alt="Expense receipt"
                              className="mt-2 w-14 h-14 rounded-lg object-cover"
                            />
                          )}
                        </div>

                        <div className="text-right shrink-0 flex flex-col items-end gap-1.5">
                          <p className="text-sm font-bold text-gray-900 tabular-nums">
                            {formatRs(exp.amount)}
                          </p>
                          {!isConfirming ? (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteExpId(exp.id)}
                              aria-label={`Delete expense ${exp.note || exp.category}`}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingExpId === exp.id}
                                onClick={() => void handleDeleteExpense(exp)}
                                className="px-2 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold"
                              >
                                {deletingExpId === exp.id ? '...' : 'Delete'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteExpId(null)}
                                className="px-2 py-1 rounded-lg bg-gray-100 text-gray-600 text-[11px] font-semibold"
                              >
                                No
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  }

                  if (entry.kind === 'mandi') {
                    const p = entry.data;
                    const entryUdhaar = calculateRemainingUdhaar(p.totalAmount, p.amountPaidNow);
                    const linkedSupplier = supplierById.get(p.supplierId);
                    return (
                      <div key={entry.id} className="py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-[#1B7F4B] text-[10px] font-semibold">
                              Mandi Purchase
                            </span>
                            <span className="text-[11px] text-gray-400">{p.dateKey}</span>
                          </div>
                          <p className="text-sm font-bold text-gray-900">
                            {p.supplierName || 'Mandi Supplier'}
                          </p>
                          <p className="text-xs text-gray-600 mt-0.5 break-words">
                            {p.note || p.vegetableName}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px]">
                            <span className="text-gray-500">Paid: {formatRs(p.amountPaidNow)}</span>
                            {entryUdhaar > 0 && (
                              <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 font-semibold">
                                Udhaar: {formatRs(entryUdhaar)}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="text-right shrink-0 flex flex-col items-end gap-1.5">
                          <p className="text-sm font-bold text-gray-900 tabular-nums">
                            {formatRs(p.totalAmount)}
                          </p>
                          {linkedSupplier && linkedSupplier.balance > 0 && (
                            <button
                              type="button"
                              onClick={() => openPayUdhaar(linkedSupplier)}
                              className="px-2.5 py-1 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-[11px] font-semibold"
                            >
                              Pay Udhaar
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  }

                  const pay = entry.data;
                  return (
                    <div key={entry.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 text-[10px] font-semibold">
                            Supplier Paid
                          </span>
                          <span className="text-[11px] text-gray-400">{pay.dateKey}</span>
                        </div>
                        <p className="text-sm font-bold text-gray-900">{pay.supplierName}</p>
                        {pay.note && <p className="text-xs text-gray-600 mt-0.5">{pay.note}</p>}
                      </div>
                      <p className="text-sm font-bold text-[#1B7F4B] tabular-nums shrink-0">
                        -{formatRs(pay.amount)}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    );
  }

  // ============================================================================
  // RENDER MODE 2: FLAT SALES & PROFIT ANALYTICS + VISUAL CHARTS
  // ============================================================================
  const isCustomActive = rangePreset === 'custom_month' || rangePreset === 'custom_date';

  return (
    <div className="bg-white px-4 sm:px-6 py-4 space-y-6">
      {/* Header + Date Range Filter Pills */}
      <div className="space-y-3 pb-4 border-b border-gray-100">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold text-gray-900">Sales & Profit</h2>
            <p className="text-xs text-gray-500">
              {activeRange.startDate === activeRange.endDate
                ? activeRange.startDate
                : `${activeRange.startDate} to ${activeRange.endDate}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            aria-label="Refresh analytics"
            className="w-9 h-9 rounded-xl bg-gray-100 hover:bg-gray-200/70 text-gray-600 flex items-center justify-center shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${analyticsLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Date range">
          {(
            [
              { id: 'today', label: 'Today' },
              { id: '7d', label: 'Last 7 Days' },
              { id: '30d', label: 'Last 30 Days' },
              { id: 'custom_month', label: 'Custom' },
            ] as { id: AnalyticsRangePreset; label: string }[]
          ).map((pill) => {
            const active =
              pill.id === 'custom_month' ? isCustomActive : rangePreset === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  if (pill.id === 'custom_month') {
                    setRangePreset(customMode === 'month' ? 'custom_month' : 'custom_date');
                  } else {
                    setRangePreset(pill.id);
                  }
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#1B7F4B] text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200/70'
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        {/* Custom Month / Date Selector (Always visible label) */}
        {isCustomActive && (
          <div className="pt-2 flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-gray-100 p-1">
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
                Date
              </button>
            </div>

            {customMode === 'month' ? (
              <VisibleDateField
                ariaLabel="Select month"
                type="month"
                value={customMonth}
                placeholder="Select Month"
                onChange={(v) => setCustomMonth(v || currentMonthKey)}
                className="min-w-[160px]"
              />
            ) : (
              <VisibleDateField
                ariaLabel="Select date"
                type="date"
                value={customDate}
                placeholder="Filter by Date"
                onChange={(v) => setCustomDate(v || todayKey)}
                className="min-w-[160px]"
              />
            )}
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="bg-red-50 text-red-700 rounded-xl px-3.5 py-2.5 text-xs font-semibold">
          {errorMsg}
        </div>
      )}

      {/* Flat 4-Metric KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="rounded-xl bg-emerald-50/60 p-3.5">
          <div className="flex items-center justify-between text-[#1B7F4B] mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wide">Total Sales</span>
            <TrendingUp className="w-4 h-4" />
          </div>
          <p className="text-lg sm:text-xl font-extrabold text-gray-900 tabular-nums">
            {formatRs(reportTotals.totalSales)}
          </p>
          <p className="text-[11px] text-gray-500 mt-0.5">
            {reportTotals.ordersCount} {reportTotals.ordersCount === 1 ? 'order' : 'orders'}
          </p>
        </div>

        <div className="rounded-xl bg-amber-50/60 p-3.5">
          <div className="flex items-center justify-between text-amber-700 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wide">Total Expenses</span>
            <Receipt className="w-4 h-4" />
          </div>
          <p className="text-lg sm:text-xl font-extrabold text-gray-900 tabular-nums">
            {formatRs(reportTotals.totalExpenses)}
          </p>
          <p className="text-[11px] text-gray-500 mt-0.5 truncate">
            Mandi {formatRs(reportTotals.mandiExpenses)} + Ops {formatRs(reportTotals.operatingExpenses)}
          </p>
        </div>

        <div
          className={`rounded-xl p-3.5 ${
            reportTotals.netProfit >= 0 ? 'bg-gray-50' : 'bg-red-50/70'
          }`}
        >
          <div
            className={`flex items-center justify-between mb-1 ${
              reportTotals.netProfit >= 0 ? 'text-[#1B7F4B]' : 'text-red-600'
            }`}
          >
            <span className="text-[11px] font-bold uppercase tracking-wide">Net Profit</span>
            {reportTotals.netProfit >= 0 ? (
              <TrendingUp className="w-4 h-4" />
            ) : (
              <TrendingDown className="w-4 h-4" />
            )}
          </div>
          <p
            className={`text-lg sm:text-xl font-extrabold tabular-nums ${
              reportTotals.netProfit >= 0 ? 'text-[#1B7F4B]' : 'text-red-600'
            }`}
          >
            {formatRs(reportTotals.netProfit)}
          </p>
          <p className="text-[11px] text-gray-500 mt-0.5">
            {reportTotals.totalSales > 0
              ? `${Math.round((reportTotals.netProfit / reportTotals.totalSales) * 100)}% margin`
              : 'Sales - Expenses'}
          </p>
        </div>

        <div className="rounded-xl bg-rose-50/60 p-3.5">
          <div className="flex items-center justify-between text-rose-700 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wide">Supplier Udhaar</span>
            <Wallet className="w-4 h-4" />
          </div>
          <p className="text-lg sm:text-xl font-extrabold text-rose-700 tabular-nums">
            {formatRs(pendingSupplierUdhaar)}
          </p>
          <p className="text-[11px] text-gray-500 mt-0.5">Pending balance due</p>
        </div>
      </div>

      {selectedPoint && (
        <div className="bg-emerald-50 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-bold text-gray-900">
            {selectedPoint.dateKey} ({selectedPoint.ordersCount} orders)
          </div>
          <div className="flex flex-wrap items-center gap-3 font-bold tabular-nums">
            <span className="text-[#1B7F4B]">Sales: {formatRs(selectedPoint.sales)}</span>
            <span className="text-amber-700">Expenses: {formatRs(selectedPoint.totalExpenses)}</span>
            <span className={selectedPoint.netProfit >= 0 ? 'text-[#1B7F4B]' : 'text-red-600'}>
              Profit: {formatRs(selectedPoint.netProfit)}
            </span>
          </div>
        </div>
      )}

      {/* Chart 1: Sales vs Expenses */}
      <section className="pt-2 border-t border-gray-100 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-gray-900">Sales vs. Expenses</h3>
            <p className="text-[11px] text-gray-500">Tap any day bar to inspect exact figures</p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-semibold">
            <span className="inline-flex items-center gap-1.5 text-gray-700">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#1B7F4B]" />
              Sales
            </span>
            <span className="inline-flex items-center gap-1.5 text-gray-700">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" />
              Expenses
            </span>
          </div>
        </div>

        {analyticsLoading ? (
          <div className="h-44 flex items-center justify-center text-gray-400 text-xs gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading chart...
          </div>
        ) : (
          <SalesVsExpensesChart
            series={chartSeries}
            selectedIndex={selectedChartIdx}
            onSelect={setSelectedChartIdx}
          />
        )}
      </section>

      {/* Chart 2: Net Profit Trend */}
      <section className="pt-4 border-t border-gray-100 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-gray-900">Net Profit Trend</h3>
            <p className="text-[11px] text-gray-500">
              Daily profit after mandi purchases and operating expenses
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-semibold">
            <span className="inline-flex items-center gap-1.5 text-gray-700">
              <span className="w-2.5 h-2.5 rounded-full bg-[#1B7F4B]" />
              Profit
            </span>
            <span className="inline-flex items-center gap-1.5 text-gray-700">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
              Loss
            </span>
          </div>
        </div>

        {analyticsLoading ? (
          <div className="h-40 flex items-center justify-center text-gray-400 text-xs gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading trend...
          </div>
        ) : (
          <NetProfitTrendChart
            series={chartSeries}
            selectedIndex={selectedChartIdx}
            onSelect={setSelectedChartIdx}
          />
        )}
      </section>

      {/* Flat Hairline-Divided Daily Breakdown */}
      <section className="pt-4 border-t border-gray-100 space-y-2">
        <h3 className="text-sm font-extrabold text-gray-900">Daily Breakdown</h3>
        {activeDailyBreakdown.length === 0 ? (
          <p className="text-xs text-gray-400 py-4 text-center">No activity in this date range.</p>
        ) : (
          <div className="divide-y divide-gray-100">
            {activeDailyBreakdown.map((day) => (
              <div key={day.dateKey} className="py-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-gray-900">
                    {day.dateKey}{' '}
                    <span className="font-normal text-gray-500">
                      ({day.ordersCount} {day.ordersCount === 1 ? 'order' : 'orders'})
                    </span>
                  </span>
                  <span
                    className={`text-xs font-extrabold tabular-nums ${
                      day.netProfit >= 0 ? 'text-[#1B7F4B]' : 'text-red-600'
                    }`}
                  >
                    Net: {formatRs(day.netProfit)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px] tabular-nums">
                  <div className="bg-gray-50/80 rounded-lg px-2.5 py-1.5">
                    <span className="text-gray-400 block">Sales</span>
                    <span className="font-bold text-gray-900">{formatRs(day.sales)}</span>
                  </div>
                  <div className="bg-gray-50/80 rounded-lg px-2.5 py-1.5">
                    <span className="text-gray-400 block">Mandi</span>
                    <span className="font-bold text-amber-800">{formatRs(day.mandiExpenses)}</span>
                  </div>
                  <div className="bg-gray-50/80 rounded-lg px-2.5 py-1.5">
                    <span className="text-gray-400 block">Operating</span>
                    <span className="font-bold text-gray-700">
                      {formatRs(day.operatingExpenses)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
