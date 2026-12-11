// v4 - Tokra Phase 6: Unified Expenses + Mandi & Supplier Udhaar Ledger, and Sales & Profit Visual Analytics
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
  Wallet,
  X,
} from 'lucide-react';
import {
  addExpense,
  addPurchaseAndUpdateSupplier,
  deleteExpense,
  fetchAnalyticsRange,
  fetchExpenses,
  fetchPurchases,
  fetchSupplierPayments,
  fetchSuppliers,
  recomputeAndSaveDailySummary,
  recordSupplierPayment,
  saveSupplier,
} from '../../lib/apiService';
import type {
  DailySummary,
  Expense,
  ExpenseCategory,
  Purchase,
  Supplier,
  SupplierPayment,
} from '../../types';
import {
  buildAnalyticsChartSeries,
  calculateRemainingUdhaar,
  formatRs,
  getTodayDateKey,
  resolveAnalyticsDateRange,
  type AnalyticsChartPoint,
  type AnalyticsRangePreset,
} from '../../utils/calculations';
import { compressImageFile } from '../../utils/imageCompress';

interface AdminExpensesReportsProps {
  mode: 'expenses' | 'reports';
  onDataChanged?: () => Promise<void>;
}

type ExpenseFilter = 'all' | 'daily' | 'mandi';
type AddFormMode = 'mandi' | 'daily';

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
// Pure SVG Chart 1: Daily Sales vs Expenses Bar Chart (Zero External Libraries)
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

  const maxVal = Math.max(
    100,
    ...series.map((d) => Math.max(d.sales, d.totalExpenses))
  );
  // Round up nicely for clean gridlines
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
        {/* Horizontal gridlines + Y labels */}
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
                stroke={t === 0 ? '#CBD5E1' : '#F1F5F9'}
                strokeWidth={t === 0 ? 1.2 : 1}
              />
              <text
                x={padLeft - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="#64748B"
              >
                {formatCompactAxis(val)}
              </text>
            </g>
          );
        })}

        {/* Grouped Bars */}
        {series.map((pt, idx) => {
          const centerX = padLeft + idx * groupW + groupW / 2;
          const salesH = Math.max(pt.sales > 0 ? 3 : 0, (pt.sales / niceMax) * plotH);
          const expH = Math.max(pt.totalExpenses > 0 ? 3 : 0, (pt.totalExpenses / niceMax) * plotH);
          const salesX = centerX - barW - barGap / 2;
          const expX = centerX + barGap / 2;
          const isSelected = selectedIndex === idx;
          const showLabel = idx % labelEvery === 0 || idx === series.length - 1;

          return (
            <g
              key={pt.dateKey}
              onClick={() => onSelect(idx)}
              className="cursor-pointer"
            >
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
              {/* Invisible hit target */}
              <rect
                x={padLeft + idx * groupW}
                y={padTop}
                width={groupW}
                height={plotH + padBottom}
                fill="transparent"
              />
              {/* Sales bar */}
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
              {/* Expenses bar */}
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
                  fill={isSelected ? '#0F172A' : '#64748B'}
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
// Pure SVG Chart 2: Net Profit Trend Line / Area Chart (Handles +/- Profit)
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
                stroke="#F1F5F9"
                strokeWidth="1"
              />
              <text
                x={padLeft - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="#64748B"
              >
                {formatCompactAxis(val)}
              </text>
            </g>
          );
        })}

        {/* Zero baseline */}
        <line
          x1={padLeft}
          y1={zeroY}
          x2={width - padRight}
          y2={zeroY}
          stroke="#94A3B8"
          strokeWidth="1.2"
          strokeDasharray="4 3"
        />

        {/* Area & Trend Line */}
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

        {/* Single-point vertical bar fallback when preset is Today / single date */}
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

        {/* Dots & Labels */}
        {points.map((p) => {
          const isSelected = selectedIndex === p.idx;
          const showLabel = p.idx % labelEvery === 0 || p.idx === points.length - 1;
          const dotColor = p.netProfit >= 0 ? '#1B7F4B' : '#DC2626';
          return (
            <g
              key={p.dateKey}
              onClick={() => onSelect(p.idx)}
              className="cursor-pointer"
            >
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
                  fill={isSelected ? '#0F172A' : '#64748B'}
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
// Main Component: Unified Expenses + Mandi Ledger & Sales/Profit Analytics
// ============================================================================
export const AdminExpensesReports: React.FC<AdminExpensesReportsProps> = ({
  mode,
  onDataChanged,
}) => {
  const todayKey = useMemo(() => getTodayDateKey(), []);
  const currentMonthKey = useMemo(() => todayKey.slice(0, 7), [todayKey]);

  // ---------- Unified Expenses & Mandi State ----------
  const [filter, setFilter] = useState<ExpenseFilter>('all');
  const [addFormMode, setAddFormMode] = useState<AddFormMode>('mandi');
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<SupplierPayment[]>([]);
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

  // Quick Pay Udhaar State (inline per supplier)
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
      const [expList, purList, supList, payList] = await Promise.all([
        fetchExpenses(),
        fetchPurchases(),
        fetchSuppliers(),
        fetchSupplierPayments(),
      ]);
      setExpenses(expList);
      setPurchases(purList);
      setSuppliers(supList);
      setSupplierPayments(payList);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load expenses and mandi records.');
    } finally {
      setLedgerLoading(false);
    }
  }, []);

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

  // Keep form tab synced when filter switches specifically to daily or mandi
  const handleFilterChange = (next: ExpenseFilter) => {
    setFilter(next);
    if (next === 'daily') setAddFormMode('daily');
    if (next === 'mandi') setAddFormMode('mandi');
  };

  // Matched existing supplier (case-insensitive)
  const matchedExistingSupplier = useMemo(() => {
    const clean = supplierNameInput.trim().toLowerCase();
    if (!clean) return null;
    return suppliers.find((s) => s.name.trim().toLowerCase() === clean) ?? null;
  }, [supplierNameInput, suppliers]);

  const liveRemainingUdhaar = useMemo(
    () => calculateRemainingUdhaar(Number(totalBillInput) || 0, Number(paidNowInput) || 0),
    [totalBillInput, paidNowInput]
  );

  // Save Mandi Purchase (creates supplier automatically if new)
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
      setErrorMsg('Please enter produce / items note (e.g. Tomatoes, Potatoes, Apples).');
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
      let finalSupplierName = matchedExistingSupplier?.name || cleanSupplierName;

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

  // Open Quick Pay Udhaar inline form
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

  // Save Daily Operating Expense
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

  // Derived Totals for Expenses Tab
  const totalDailyExpenses = useMemo(
    () => expenses.reduce((s, e) => s + (e.amount || 0), 0),
    [expenses]
  );
  const totalMandiBills = useMemo(
    () => purchases.reduce((s, p) => s + (p.totalAmount || 0), 0),
    [purchases]
  );
  const totalSupplierUdhaar = useMemo(
    () => suppliers.reduce((s, sup) => s + Math.max(0, sup.balance || 0), 0),
    [suppliers]
  );

  const sortedSuppliers = useMemo(
    () => [...suppliers].sort((a, b) => (b.balance || 0) - (a.balance || 0)),
    [suppliers]
  );

  const supplierById = useMemo(() => {
    const map = new Map<string, Supplier>();
    for (const s of suppliers) map.set(s.id, s);
    return map;
  }, [suppliers]);

  // Unified chronological ledger rows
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

  // Derived Totals & Chart Series for Sales & Profit Tab
  const chartSeries = useMemo(
    () => buildAnalyticsChartSeries(activeRange.startDate, activeRange.endDate, analyticsDays),
    [activeRange.startDate, activeRange.endDate, analyticsDays]
  );

  const reportTotals = useMemo(() => {
    return chartSeries.reduce(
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
    );
  }, [chartSeries]);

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
  // RENDER MODE 1: UNIFIED EXPENSES & MANDI LEDGER
  // ============================================================================
  if (mode === 'expenses') {
    return (
      <div className="space-y-4">
        {/* Header & Filter Pills */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">Expenses & Mandi</h2>
              <p className="text-xs text-slate-500">
                Daily expenses, wholesale mandi bills & supplier udhaar
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadUnifiedExpenses()}
              aria-label="Refresh expenses"
              className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${ledgerLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Expense filter">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'daily', label: 'Daily Expenses' },
                { id: 'mandi', label: 'Mandi & Suppliers' },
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
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                    active
                      ? 'bg-[#1B7F4B] text-white shadow-sm'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          {/* Compact Summary Strip */}
          <div className="grid grid-cols-3 gap-2 mt-3.5">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
              <p className="text-[11px] font-semibold text-slate-500 truncate">Daily Expenses</p>
              <p className="text-sm sm:text-base font-extrabold text-slate-900 mt-0.5">
                {formatRs(totalDailyExpenses)}
              </p>
            </div>
            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-2.5">
              <p className="text-[11px] font-semibold text-emerald-800 truncate">Mandi Bills</p>
              <p className="text-sm sm:text-base font-extrabold text-[#1B7F4B] mt-0.5">
                {formatRs(totalMandiBills)}
              </p>
            </div>
            <div
              className={`rounded-xl border p-2.5 ${
                totalSupplierUdhaar > 0
                  ? 'bg-amber-50 border-amber-200'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <p className="text-[11px] font-semibold text-amber-800 truncate">Pending Udhaar</p>
              <p
                className={`text-sm sm:text-base font-extrabold mt-0.5 ${
                  totalSupplierUdhaar > 0 ? 'text-amber-700' : 'text-slate-700'
                }`}
              >
                {formatRs(totalSupplierUdhaar)}
              </p>
            </div>
          </div>
        </div>

        {/* Inline feedback messages */}
        {errorMsg && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2">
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
          <div className="bg-emerald-50 border border-emerald-200 text-[#1B7F4B] rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2">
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

        {/* Add Entry Card with Clean Mode Toggle */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="grid grid-cols-2 gap-2 mb-4">
            <button
              type="button"
              onClick={() => setAddFormMode('mandi')}
              className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors ${
                addFormMode === 'mandi'
                  ? 'bg-[#1B7F4B] text-white border-[#1B7F4B]'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              + Mandi Purchase
            </button>
            <button
              type="button"
              onClick={() => setAddFormMode('daily')}
              className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors ${
                addFormMode === 'daily'
                  ? 'bg-[#1B7F4B] text-white border-[#1B7F4B]'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              + Daily Expense
            </button>
          </div>

          {addFormMode === 'mandi' ? (
            <form onSubmit={handleAddMandiPurchase} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="mandi-supplier-name"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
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
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30 focus:border-[#1B7F4B]"
                  />
                  <datalist id="tokra-suppliers-datalist">
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                  {matchedExistingSupplier ? (
                    <p className="text-[11px] text-[#1B7F4B] font-semibold mt-1">
                      Existing supplier • Current udhaar: {formatRs(Math.max(0, matchedExistingSupplier.balance))}
                    </p>
                  ) : supplierNameInput.trim() ? (
                    <p className="text-[11px] text-slate-500 mt-1">
                      New supplier will be added automatically
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor="mandi-date"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Purchase Date
                  </label>
                  <input
                    id="mandi-date"
                    type="date"
                    value={mandiDate}
                    onChange={(e) => setMandiDate(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
                  />
                </div>
              </div>

              {!matchedExistingSupplier && supplierNameInput.trim().length > 0 && (
                <div>
                  <label
                    htmlFor="mandi-supplier-phone"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Supplier Phone (optional)
                  </label>
                  <input
                    id="mandi-supplier-phone"
                    type="tel"
                    value={supplierPhoneInput}
                    onChange={(e) => setSupplierPhoneInput(e.target.value)}
                    placeholder="0300-1234567"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="mandi-produce-note"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Produce / Items Note *
                </label>
                <input
                  id="mandi-produce-note"
                  type="text"
                  required
                  value={produceNote}
                  onChange={(e) => setProduceNote(e.target.value)}
                  placeholder="e.g. Tomatoes 2 crates, Potatoes 50kg, Apples 15kg"
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30 focus:border-[#1B7F4B]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="mandi-total-bill"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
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
                    placeholder="e.g. 12000"
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30 focus:border-[#1B7F4B]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="mandi-paid-now"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Paid Amount (Rs.)
                  </label>
                  <input
                    id="mandi-paid-now"
                    type="number"
                    min="0"
                    step="1"
                    value={paidNowInput}
                    onChange={(e) => setPaidNowInput(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30 focus:border-[#1B7F4B]"
                  />
                </div>
              </div>

              {/* Automatically Calculated Remaining Udhaar */}
              <div
                className={`rounded-xl px-3.5 py-2.5 border flex items-center justify-between text-xs font-bold ${
                  liveRemainingUdhaar > 0
                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                    : 'bg-emerald-50 border-emerald-200 text-[#1B7F4B]'
                }`}
              >
                <span>Remaining Udhaar (Credit)</span>
                <span className="text-sm font-extrabold">{formatRs(liveRemainingUdhaar)}</span>
              </div>

              <button
                type="submit"
                disabled={savingMandi}
                className="w-full py-3 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {savingMandi ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                Save Mandi Purchase
              </button>
            </form>
          ) : (
            <form onSubmit={handleAddDailyExpense} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="daily-exp-date"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Date
                  </label>
                  <input
                    id="daily-exp-date"
                    type="date"
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
                  />
                </div>
                <div>
                  <label
                    htmlFor="daily-exp-category"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Category
                  </label>
                  <select
                    id="daily-exp-category"
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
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
                  <label
                    htmlFor="daily-exp-amount"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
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
                    placeholder="e.g. 500"
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30 focus:border-[#1B7F4B]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="daily-exp-note"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Note / Description
                  </label>
                  <input
                    id="daily-exp-note"
                    type="text"
                    value={expNote}
                    onChange={(e) => setExpNote(e.target.value)}
                    placeholder="e.g. Rider bike petrol, shopping bags"
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer">
                  <Camera className="w-3.5 h-3.5" />
                  Receipt Photo (optional)
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleReceiptUpload}
                    className="hidden"
                  />
                </label>
                {expReceipt && (
                  <div className="flex items-center gap-2">
                    <img
                      src={expReceipt}
                      alt="Receipt preview"
                      className="w-9 h-9 rounded-lg object-cover border border-slate-200"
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
                className="w-full py-3 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {savingDaily ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                Save Daily Expense
              </button>
            </form>
          )}
        </div>

        {/* Suppliers & Udhaar Balances (visible on All & Mandi filters) */}
        {(filter === 'all' || filter === 'mandi') && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Mandi Suppliers & Udhaar ({sortedSuppliers.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Track credit balances and pay partial or full udhaar
                </p>
              </div>
              {totalSupplierUdhaar > 0 && (
                <span className="px-2.5 py-1 rounded-full text-xs font-extrabold bg-amber-100 text-amber-800">
                  Due: {formatRs(totalSupplierUdhaar)}
                </span>
              )}
            </div>

            {ledgerLoading ? (
              <div className="py-6 flex items-center justify-center text-slate-500 text-xs gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading suppliers...
              </div>
            ) : sortedSuppliers.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
                No mandi suppliers yet. Add a Mandi Purchase above to start tracking supplier udhaar.
              </p>
            ) : (
              <div className="space-y-2.5">
                {sortedSuppliers.map((sup) => {
                  const remaining = Math.max(0, Math.round(sup.balance || 0));
                  const isPaying = payingSupplierId === sup.id;

                  return (
                    <div
                      key={sup.id}
                      className={`rounded-xl border p-3 transition-colors ${
                        remaining > 0
                          ? 'border-amber-200 bg-amber-50/30'
                          : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold text-slate-900 truncate">
                            {sup.name}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Bought: {formatRs(sup.totalBought)} • Paid: {formatRs(sup.totalPaid)}
                            {sup.phone ? ` • ${sup.phone}` : ''}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          {remaining > 0 ? (
                            <span className="inline-block px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-xs font-extrabold">
                              Udhaar: {formatRs(remaining)}
                            </span>
                          ) : (
                            <span className="inline-block px-2.5 py-1 rounded-lg bg-emerald-100 text-[#1B7F4B] text-xs font-bold">
                              Settled
                            </span>
                          )}
                        </div>
                      </div>

                      {remaining > 0 && !isPaying && (
                        <div className="mt-2.5 flex justify-end">
                          <button
                            type="button"
                            onClick={() => openPayUdhaar(sup)}
                            className="px-3.5 py-2 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            Pay Udhaar
                          </button>
                        </div>
                      )}

                      {isPaying && (
                        <div className="mt-3 pt-3 border-t border-amber-200 space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label
                                htmlFor={`pay-amount-${sup.id}`}
                                className="block text-[11px] font-bold text-slate-700 mb-1"
                              >
                                Payment Amount (Rs.)
                              </label>
                              <input
                                id={`pay-amount-${sup.id}`}
                                type="number"
                                min="1"
                                step="1"
                                value={payAmountInput}
                                onChange={(e) => setPayAmountInput(e.target.value)}
                                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold bg-white"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`pay-note-${sup.id}`}
                                className="block text-[11px] font-bold text-slate-700 mb-1"
                              >
                                Note (optional)
                              </label>
                              <input
                                id={`pay-note-${sup.id}`}
                                type="text"
                                value={payNoteInput}
                                onChange={(e) => setPayNoteInput(e.target.value)}
                                placeholder="Cash / JazzCash"
                                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                              />
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={submittingPayment}
                              onClick={() => void handleSubmitUdhaarPayment(sup)}
                              className="px-4 py-2 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
                            >
                              {submittingPayment && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              Confirm Payment
                            </button>
                            <button
                              type="button"
                              onClick={() => setPayAmountInput(String(remaining))}
                              className="px-3 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold"
                            >
                              Full ({formatRs(remaining)})
                            </button>
                            <button
                              type="button"
                              onClick={() => setPayingSupplierId(null)}
                              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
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
          </div>
        )}

        {/* Unified Ledger History */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-extrabold text-slate-900">
              {filter === 'daily'
                ? 'Daily Expenses Ledger'
                : filter === 'mandi'
                ? 'Mandi Purchases & Payments'
                : 'All Expenses & Mandi Ledger'}{' '}
              ({filteredLedger.length})
            </h3>
          </div>

          {ledgerLoading ? (
            <div className="py-8 flex items-center justify-center text-slate-500 text-xs gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading entries...
            </div>
          ) : filteredLedger.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
              No records found for this filter yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {filteredLedger.map((entry) => {
                if (entry.kind === 'daily') {
                  const exp = entry.data;
                  const isConfirming = confirmDeleteExpId === exp.id;
                  return (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-slate-200 p-3 bg-white flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold uppercase tracking-wide">
                            Daily Expense
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[10px] font-bold">
                            {getCategoryLabel(exp.category)}
                          </span>
                          <span className="text-[11px] text-slate-400 font-medium">
                            {exp.dateKey}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-slate-900 break-words">
                          {exp.note || getCategoryLabel(exp.category)}
                        </p>
                        {exp.receiptImage && (
                          <img
                            src={exp.receiptImage}
                            alt="Expense receipt"
                            className="mt-2 w-16 h-16 rounded-lg object-cover border border-slate-200"
                          />
                        )}
                      </div>

                      <div className="text-right shrink-0 flex flex-col items-end gap-2">
                        <p className="text-sm font-extrabold text-slate-900">
                          {formatRs(exp.amount)}
                        </p>
                        {!isConfirming ? (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteExpId(exp.id)}
                            aria-label={`Delete expense ${exp.note || exp.category}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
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
                              className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold"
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
                    <div
                      key={entry.id}
                      className="rounded-xl border border-emerald-200/80 bg-emerald-50/20 p-3 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-[#1B7F4B] text-[10px] font-bold uppercase tracking-wide">
                            Mandi Purchase
                          </span>
                          <span className="text-[11px] text-slate-400 font-medium">
                            {p.dateKey}
                          </span>
                        </div>
                        <p className="text-sm font-extrabold text-slate-900">
                          {p.supplierName || 'Mandi Supplier'}
                        </p>
                        <p className="text-xs text-slate-600 mt-0.5 break-words">
                          {p.note || p.vegetableName}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px]">
                          <span className="font-semibold text-slate-600">
                            Paid: {formatRs(p.amountPaidNow)}
                          </span>
                          {entryUdhaar > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold">
                              Udhaar on Bill: {formatRs(entryUdhaar)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0 flex flex-col items-end gap-1.5">
                        <p className="text-sm font-extrabold text-slate-900">
                          {formatRs(p.totalAmount)}
                        </p>
                        {linkedSupplier && linkedSupplier.balance > 0 && (
                          <button
                            type="button"
                            onClick={() => openPayUdhaar(linkedSupplier)}
                            className="px-2.5 py-1 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-[11px] font-bold"
                          >
                            Pay Udhaar
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }

                // Supplier Udhaar Payment record
                const pay = entry.data;
                return (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-amber-200/80 bg-amber-50/30 p-3 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-bold uppercase tracking-wide">
                          Udhaar Paid
                        </span>
                        <span className="text-[11px] text-slate-400 font-medium">
                          {pay.dateKey}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-slate-900">{pay.supplierName}</p>
                      {pay.note && <p className="text-xs text-slate-600 mt-0.5">{pay.note}</p>}
                    </div>
                    <p className="text-sm font-extrabold text-[#1B7F4B] shrink-0">
                      -{formatRs(pay.amount)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // RENDER MODE 2: SALES & PROFIT ANALYTICS + VISUAL CHARTS
  // ============================================================================
  const isCustomActive = rangePreset === 'custom_month' || rangePreset === 'custom_date';

  return (
    <div className="space-y-4">
      {/* Header + Date Range Filter Pills */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Sales & Profit</h2>
            <p className="text-xs text-slate-500">
              {activeRange.startDate === activeRange.endDate
                ? activeRange.startDate
                : `${activeRange.startDate} to ${activeRange.endDate}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            aria-label="Refresh analytics"
            className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${analyticsLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Date Range Pills */}
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Date range">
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
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                  active
                    ? 'bg-[#1B7F4B] text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        {/* Custom Month / Single Date Picker */}
        {isCustomActive && (
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setCustomMode('month');
                  setRangePreset('custom_month');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                  customMode === 'month' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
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
                className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                  customMode === 'date' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Date
              </button>
            </div>

            {customMode === 'month' ? (
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <input
                  type="month"
                  aria-label="Select month"
                  value={customMonth}
                  onChange={(e) => setCustomMonth(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-xl text-xs bg-white"
                />
              </label>
            ) : (
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <input
                  type="date"
                  aria-label="Select date"
                  value={customDate}
                  onChange={(e) => setCustomDate(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-xl text-xs bg-white"
                />
              </label>
            )}
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-3.5 py-2.5 text-xs font-semibold">
          {errorMsg}
        </div>
      )}

      {/* Top 4 Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-white rounded-2xl border border-emerald-200 p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-emerald-700 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wide">Total Sales</span>
            <TrendingUp className="w-4 h-4" />
          </div>
          <p className="text-lg sm:text-xl font-extrabold text-slate-900">
            {formatRs(reportTotals.totalSales)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {reportTotals.ordersCount} {reportTotals.ordersCount === 1 ? 'order' : 'orders'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-amber-200 p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-amber-700 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wide">Total Expenses</span>
            <Receipt className="w-4 h-4" />
          </div>
          <p className="text-lg sm:text-xl font-extrabold text-slate-900">
            {formatRs(reportTotals.totalExpenses)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 truncate">
            Mandi {formatRs(reportTotals.mandiExpenses)} + Ops {formatRs(reportTotals.operatingExpenses)}
          </p>
        </div>

        <div
          className={`bg-white rounded-2xl border p-3.5 shadow-sm ${
            reportTotals.netProfit >= 0 ? 'border-emerald-200' : 'border-red-200'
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
            className={`text-lg sm:text-xl font-extrabold ${
              reportTotals.netProfit >= 0 ? 'text-[#1B7F4B]' : 'text-red-600'
            }`}
          >
            {formatRs(reportTotals.netProfit)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {reportTotals.totalSales > 0
              ? `${Math.round((reportTotals.netProfit / reportTotals.totalSales) * 100)}% margin`
              : 'Sales - Expenses'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-rose-200 p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-rose-700 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wide">Supplier Udhaar</span>
            <Wallet className="w-4 h-4" />
          </div>
          <p className="text-lg sm:text-xl font-extrabold text-rose-700">
            {formatRs(pendingSupplierUdhaar)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Pending balance due</p>
        </div>
      </div>

      {/* Selected Day Inspector Pill (when user taps a bar/point) */}
      {selectedPoint && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-bold text-slate-900">
            {selectedPoint.dateKey} ({selectedPoint.ordersCount} orders)
          </div>
          <div className="flex flex-wrap items-center gap-3 font-bold">
            <span className="text-[#1B7F4B]">Sales: {formatRs(selectedPoint.sales)}</span>
            <span className="text-amber-700">Expenses: {formatRs(selectedPoint.totalExpenses)}</span>
            <span
              className={selectedPoint.netProfit >= 0 ? 'text-[#1B7F4B]' : 'text-red-600'}
            >
              Profit: {formatRs(selectedPoint.netProfit)}
            </span>
          </div>
        </div>
      )}

      {/* Chart 1: Sales vs Expenses Bar Chart */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">Sales vs. Expenses</h3>
            <p className="text-[11px] text-slate-500">Tap any day bar to inspect exact figures</p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-bold">
            <span className="inline-flex items-center gap-1.5 text-slate-700">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#1B7F4B]" />
              Sales
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-700">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" />
              Expenses
            </span>
          </div>
        </div>

        {analyticsLoading ? (
          <div className="h-44 flex items-center justify-center text-slate-500 text-xs gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading chart...
          </div>
        ) : (
          <SalesVsExpensesChart
            series={chartSeries}
            selectedIndex={selectedChartIdx}
            onSelect={setSelectedChartIdx}
          />
        )}
      </div>

      {/* Chart 2: Net Profit Trend Line Chart */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">Net Profit Trend</h3>
            <p className="text-[11px] text-slate-500">
              Daily profit after mandi purchases and operating expenses
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-bold">
            <span className="inline-flex items-center gap-1.5 text-slate-700">
              <span className="w-2.5 h-2.5 rounded-full bg-[#1B7F4B]" />
              Profit
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-700">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
              Loss
            </span>
          </div>
        </div>

        {analyticsLoading ? (
          <div className="h-40 flex items-center justify-center text-slate-500 text-xs gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading trend...
          </div>
        ) : (
          <NetProfitTrendChart
            series={chartSeries}
            selectedIndex={selectedChartIdx}
            onSelect={setSelectedChartIdx}
          />
        )}
      </div>

      {/* Mobile-Friendly Daily Breakdown Cards */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <h3 className="text-sm font-extrabold text-slate-900 mb-3">Daily Breakdown</h3>
        {activeDailyBreakdown.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">No activity in this date range.</p>
        ) : (
          <div className="space-y-2">
            {activeDailyBreakdown.map((day) => (
              <div
                key={day.dateKey}
                className="rounded-xl border border-slate-200 p-3 bg-slate-50/50 flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900">
                    {day.dateKey}{' '}
                    <span className="font-semibold text-slate-500">
                      ({day.ordersCount} {day.ordersCount === 1 ? 'order' : 'orders'})
                    </span>
                  </span>
                  <span
                    className={`text-xs font-extrabold ${
                      day.netProfit >= 0 ? 'text-[#1B7F4B]' : 'text-red-600'
                    }`}
                  >
                    Net: {formatRs(day.netProfit)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  <div className="bg-white rounded-lg px-2 py-1 border border-slate-100">
                    <span className="text-slate-400 block">Sales</span>
                    <span className="font-bold text-slate-900">{formatRs(day.sales)}</span>
                  </div>
                  <div className="bg-white rounded-lg px-2 py-1 border border-slate-100">
                    <span className="text-slate-400 block">Mandi</span>
                    <span className="font-bold text-amber-800">{formatRs(day.mandiExpenses)}</span>
                  </div>
                  <div className="bg-white rounded-lg px-2 py-1 border border-slate-100">
                    <span className="text-slate-400 block">Operating</span>
                    <span className="font-bold text-slate-700">
                      {formatRs(day.operatingExpenses)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
