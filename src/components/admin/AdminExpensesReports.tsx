// v2
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import {
  addExpense,
  deleteCustomerCredit,
  deleteExpense,
  fetchCustomerCredits,
  fetchDailySummaries,
  fetchExpenses,
  saveCustomerCredit,
} from '../../lib/apiService';
import type { CustomerCredit, DailySummary, Expense, ExpenseCategory } from '../../types';
import { aggregateSummaryTotals, downloadCsv, formatRs, getTodayDateKey } from '../../utils/calculations';
import { compressImageFile } from '../../utils/imageCompress';

interface AdminExpensesReportsProps {
  onDataChanged: () => Promise<void>;
}

const EXP_CATEGORIES: { value: ExpenseCategory; label: string }[] = [
  { value: 'petrol', label: 'Petrol / Fuel' },
  { value: 'rider_salary', label: 'Rider Salary' },
  { value: 'packing', label: 'Packing & Bags' },
  { value: 'mobile_load', label: 'Mobile Load' },
  { value: 'other', label: 'Other' },
];

export const AdminExpensesReports: React.FC<AdminExpensesReportsProps> = ({ onDataChanged }) => {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [credits, setCredits] = useState<CustomerCredit[]>([]);
  const [summaries, setSummaries] = useState<DailySummary[]>([]);
  const [reportRange, setReportRange] = useState<'daily' | 'weekly' | 'monthly'>('weekly');

  // Expense form
  const [expDate, setExpDate] = useState(getTodayDateKey());
  const [expCat, setExpCat] = useState<ExpenseCategory>('petrol');
  const [expAmount, setExpAmount] = useState('');
  const [expNote, setExpNote] = useState('');
  const [receiptImage, setReceiptImage] = useState('');

  // Udhaar form
  const [udName, setUdName] = useState('');
  const [udPhone, setUdPhone] = useState('');
  const [udDue, setUdDue] = useState('');
  const [udPaid, setUdPaid] = useState('0');
  const [udNote, setUdNote] = useState('');

  const loadAll = useCallback(async () => {
    const [expList, credList, sumList] = await Promise.all([
      fetchExpenses(),
      fetchCustomerCredits(),
      fetchDailySummaries(30),
    ]);
    setExpenses(expList);
    setCredits(credList);
    setSummaries(sumList);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(expAmount);
    if (!(amt > 0)) return;
    await addExpense(`exp_${Date.now().toString(36)}`, {
      dateKey: expDate,
      category: expCat,
      amount: amt,
      note: expNote.trim(),
      receiptImage,
    });
    setExpAmount('');
    setExpNote('');
    setReceiptImage('');
    await loadAll();
    await onDataChanged();
  };

  const handleAddCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    const due = Number(udDue) || 0;
    const paid = Number(udPaid) || 0;
    if (!udName.trim() || udPhone.trim().length < 7) return;
    await saveCustomerCredit(`cred_${Date.now().toString(36)}`, {
      customerName: udName.trim(),
      customerPhone: udPhone.trim(),
      amountDue: due,
      amountPaid: paid,
      balance: due - paid,
      note: udNote.trim(),
      dateKey: getTodayDateKey(),
    });
    setUdName('');
    setUdPhone('');
    setUdDue('');
    setUdPaid('0');
    setUdNote('');
    await loadAll();
  };

  const handleRecordUdhaarPayment = async (c: CustomerCredit, addPaid: number) => {
    if (!(addPaid > 0)) return;
    const nextPaid = c.amountPaid + addPaid;
    await saveCustomerCredit(c.id, {
      customerName: c.customerName,
      customerPhone: c.customerPhone,
      amountDue: c.amountDue,
      amountPaid: nextPaid,
      balance: c.amountDue - nextPaid,
      note: c.note,
      dateKey: c.dateKey,
    });
    await loadAll();
  };

  const visibleSummaries = useMemo(() => {
    if (reportRange === 'daily') return summaries.slice(0, 1);
    if (reportRange === 'weekly') return summaries.slice(0, 7);
    return summaries.slice(0, 30);
  }, [summaries, reportRange]);

  const totals = useMemo(() => aggregateSummaryTotals(visibleSummaries), [visibleSummaries]);
  const maxChartVal = Math.max(1, ...visibleSummaries.map((s) => Math.max(s.totalSales, s.totalMandiPurchases + s.totalOtherExpenses)));

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-extrabold text-[#1A201C]">Category 2: Other Expenses, Udhaar & Profit Reports</h2>

      {/* P&L Summary & SVG Chart */}
      <div className="bg-white rounded-2xl border border-stone-200 p-5 space-y-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 bg-[#FAF9F6] p-1 rounded-xl border border-stone-200">
            {(['daily', 'weekly', 'monthly'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setReportRange(r)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                  reportRange === r ? 'bg-[#15803d] text-white' : 'text-[#5C665F]'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `profit-report-${reportRange}.csv`,
                ['Date', 'Orders', 'Sales (Rs)', 'Mandi Purchases (Rs)', 'Other Expenses (Rs)', 'Net Profit (Rs)'],
                visibleSummaries.map((s) => [
                  s.dateKey,
                  s.ordersCount,
                  s.totalSales,
                  s.totalMandiPurchases,
                  s.totalOtherExpenses,
                  s.netProfit,
                ])
              )
            }
            className="min-h-[38px] px-3.5 rounded-xl border border-stone-300 bg-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-4 h-4 text-[#15803d]" />
            <span>Export Report CSV</span>
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#FAF9F6] rounded-xl p-3.5 border border-stone-200">
            <div className="text-xs text-[#5C665F]">Sales ({totals.ordersCount} orders)</div>
            <div className="text-lg font-extrabold text-[#1A201C] tabular-nums">{formatRs(totals.totalSales)}</div>
          </div>
          <div className="bg-[#FAF9F6] rounded-xl p-3.5 border border-stone-200">
            <div className="text-xs text-[#5C665F]">Mandi Purchases</div>
            <div className="text-lg font-extrabold text-[#1A201C] tabular-nums">{formatRs(totals.totalMandiPurchases)}</div>
          </div>
          <div className="bg-[#FAF9F6] rounded-xl p-3.5 border border-stone-200">
            <div className="text-xs text-[#5C665F]">Other Expenses</div>
            <div className="text-lg font-extrabold text-amber-700 tabular-nums">{formatRs(totals.totalOtherExpenses)}</div>
          </div>
          <div className="bg-emerald-50 rounded-xl p-3.5 border border-emerald-200">
            <div className="text-xs text-[#15803d]">Real Net Profit</div>
            <div className={`text-lg font-extrabold tabular-nums ${totals.netProfit >= 0 ? 'text-[#15803d]' : 'text-red-600'}`}>
              {formatRs(totals.netProfit)}
            </div>
          </div>
        </div>

        {/* Simple SVG Bar Chart */}
        {visibleSummaries.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#5C665F]">Sales (Green) vs Total Cost (Amber)</div>
            <div className="flex items-end gap-2 h-36 pt-2 overflow-x-auto border-b border-stone-200 pb-1">
              {[...visibleSummaries].reverse().map((s) => {
                const salesH = Math.round((s.totalSales / maxChartVal) * 100);
                const costH = Math.round(((s.totalMandiPurchases + s.totalOtherExpenses) / maxChartVal) * 100);
                return (
                  <div key={s.dateKey} className="flex flex-col items-center gap-1 min-w-[44px]">
                    <div className="flex items-end gap-1 h-24">
                      <div
                        style={{ height: `${Math.max(4, salesH)}%` }}
                        title={`Sales: ${formatRs(s.totalSales)}`}
                        className="w-3.5 bg-[#15803d] rounded-t"
                      />
                      <div
                        style={{ height: `${Math.max(4, costH)}%` }}
                        title={`Cost: ${formatRs(s.totalMandiPurchases + s.totalOtherExpenses)}`}
                        className="w-3.5 bg-amber-500 rounded-t"
                      />
                    </div>
                    <span className="text-[10px] text-[#5C665F] font-mono">{s.dateKey.slice(5)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Other Expenses Entry & List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#1A201C]">Add Expense</h3>
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  'other-expenses.csv',
                  ['Date', 'Category', 'Amount (Rs)', 'Note'],
                  expenses.map((ex) => [ex.dateKey, ex.category, ex.amount, ex.note])
                )
              }
              className="text-xs font-semibold text-[#15803d] hover:underline"
            >
              Export CSV
            </button>
          </div>

          <form onSubmit={handleAddExpense} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm"
              />
              <select
                aria-label="Expense category"
                value={expCat}
                onChange={(e) => setExpCat(e.target.value as ExpenseCategory)}
                className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm bg-white"
              >
                {EXP_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="1"
                required
                placeholder="Amount (Rs) *"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
              />
              <input
                type="text"
                placeholder="Note (e.g. Bike petrol)"
                value={expNote}
                onChange={(e) => setExpNote(e.target.value)}
                className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <label className="min-h-[38px] px-3 rounded-xl border border-dashed border-stone-300 flex items-center gap-1.5 text-xs font-semibold text-[#15803d] cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>{receiptImage ? 'Receipt Attached' : 'Receipt Photo (Optional)'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setReceiptImage(await compressImageFile(f, 520, 100_000));
                  }}
                  className="hidden"
                />
              </label>

              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-[#15803d] text-white text-xs font-bold flex items-center gap-1"
              >
                <Plus className="w-4 h-4" />
                <span>Add Expense</span>
              </button>
            </div>
          </form>

          <div className="divide-y divide-stone-100 max-h-64 overflow-y-auto">
            {expenses.map((ex) => (
              <div key={ex.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-[#1A201C] capitalize">
                    {ex.category.replace('_', ' ')} · {ex.dateKey}
                  </div>
                  <div className="text-[#5C665F]">{ex.note || '—'}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-bold tabular-nums">{formatRs(ex.amount)}</span>
                  <button
                    type="button"
                    aria-label="Delete expense"
                    onClick={async () => {
                      await deleteExpense(ex.id);
                      await loadAll();
                      await onDataChanged();
                    }}
                    className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Customer Udhaar Khata */}
        <div className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#1A201C]">Customer Udhaar (Credit) Khata</h3>
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  'customer-udhaar-khata.csv',
                  ['Customer', 'Phone', 'Total Due', 'Paid', 'Balance', 'Note'],
                  credits.map((c) => [c.customerName, c.customerPhone, c.amountDue, c.amountPaid, c.balance, c.note])
                )
              }
              className="text-xs font-semibold text-[#15803d] hover:underline"
            >
              Export CSV
            </button>
          </div>

          <form onSubmit={handleAddCredit} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              placeholder="Customer Name *"
              value={udName}
              onChange={(e) => setUdName(e.target.value)}
              className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm"
            />
            <input
              type="tel"
              required
              placeholder="Phone *"
              value={udPhone}
              onChange={(e) => setUdPhone(e.target.value)}
              className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm"
            />
            <input
              type="number"
              min="1"
              required
              placeholder="Udhaar Amount (Rs) *"
              value={udDue}
              onChange={(e) => setUdDue(e.target.value)}
              className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
            />
            <input
              type="number"
              min="0"
              placeholder="Paid Initially (Rs)"
              value={udPaid}
              onChange={(e) => setUdPaid(e.target.value)}
              className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
            />
            <input
              type="text"
              placeholder="Note / Flat #"
              value={udNote}
              onChange={(e) => setUdNote(e.target.value)}
              className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm sm:col-span-2"
            />
            <button
              type="submit"
              className="min-h-[40px] rounded-xl bg-[#15803d] text-white text-xs font-bold sm:col-span-2"
            >
              Add Udhaar Entry
            </button>
          </form>

          <div className="divide-y divide-stone-100 max-h-64 overflow-y-auto">
            {credits.map((c) => (
              <div key={c.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold text-[#1A201C]">{c.customerName} ({c.customerPhone})</div>
                  <div className="text-[#5C665F]">
                    Due {formatRs(c.amountDue)} · Paid {formatRs(c.amountPaid)} · Balance{' '}
                    <span className="font-bold text-amber-700">{formatRs(c.balance)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {c.balance > 0 && (
                    <button
                      type="button"
                      onClick={() => handleRecordUdhaarPayment(c, c.balance)}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[#15803d] font-semibold"
                    >
                      Mark Paid
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Delete credit"
                    onClick={async () => {
                      await deleteCustomerCredit(c.id);
                      await loadAll();
                    }}
                    className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
