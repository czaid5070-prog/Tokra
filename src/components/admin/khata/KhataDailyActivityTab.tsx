import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Camera,
  Pencil,
  Receipt,
  RotateCcw,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CashbookEntry,
  ExpenseCategory,
  PaymentChannel,
  RefundMode,
  RefundRecord,
  SalesChannel,
} from '../../../types';
import { getTodayDateKey } from '../../../utils/calculations';
import {
  cashbookCategoryLabel,
  EXPENSE_CATEGORY_OPTIONS,
  formatEntryTime,
  formatRs,
  formatShortDate,
  getPaymentMethodLabel,
  paymentModeTextClass,
} from '../../../utils/labels';
import { compressImageFile } from '../../../utils/imageCompress';
import {
  addChannelSale,
  addExpense,
  createRefund,
  deleteChannelSale,
  deleteExpense,
  deleteRefund,
  fetchCashbook,
  fetchRefunds,
  updateExpense,
} from '../../../lib/apiService';

interface KhataDailyActivityTabProps {
  refreshSignal: number;
  onMutated: () => Promise<void>;
}

const PAYMENT_MODES: { value: PaymentChannel; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank' },
];

export const KhataDailyActivityTab: React.FC<KhataDailyActivityTabProps> = ({
  refreshSignal,
  onMutated,
}) => {
  const [dateKey, setDateKey] = useState(getTodayDateKey());
  const [modeFilter, setModeFilter] = useState<PaymentChannel | ''>('');
  const [entries, setEntries] = useState<CashbookEntry[]>([]);
  const [cashIn, setCashIn] = useState(0);
  const [cashOut, setCashOut] = useState(0);
  const [loading, setLoading] = useState(true);
  const [zoomImg, setZoomImg] = useState<string | null>(null);

  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [deletingRefundId, setDeletingRefundId] = useState<string | null>(null);
  const [confirmDeleteRefundId, setConfirmDeleteRefundId] = useState<string | null>(null);
  const [confirmDeleteExpenseId, setConfirmDeleteExpenseId] = useState<string | null>(null);
  const [deletingExpenseId, setDeletingExpenseId] = useState<string | null>(null);
  const [confirmDeleteSaleId, setConfirmDeleteSaleId] = useState<string | null>(null);
  const [deletingSaleId, setDeletingSaleId] = useState<string | null>(null);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [toastError, setToastError] = useState('');

  // Modal state: Add Expense, Add Offline / Mandi Sale, OR Record Refund / Return
  const [activeModal, setActiveModal] = useState<'expense' | 'sale' | 'refund' | null>(null);
  const [amount, setAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentChannel>('cash');
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategory>('mazdoori');
  const [saleChannel, setSaleChannel] = useState<SalesChannel>('offline_dukaan');
  const [refundMode, setRefundMode] = useState<RefundMode>('cash');
  const [refundOrderNumber, setRefundOrderNumber] = useState('');
  const [refundCustomerName, setRefundCustomerName] = useState('');
  const [refundCustomerPhone, setRefundCustomerPhone] = useState('');
  const [entryDate, setEntryDate] = useState(getTodayDateKey());
  const [note, setNote] = useState('');
  const [receiptImage, setReceiptImage] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadFeed = useCallback(async () => {
    setLoading(true);
    try {
      const [res, refundsList] = await Promise.all([
        fetchCashbook({
          dateKey,
          paymentMode: modeFilter || undefined,
        }),
        fetchRefunds().catch(() => [] as RefundRecord[]),
      ]);
      setEntries(res.entries || []);
      setCashIn(res.cashIn || 0);
      setCashOut(res.cashOut || 0);
      setRefunds(refundsList);
    } catch (err) {
      setToastError(err instanceof Error ? err.message : 'Failed to load daily cashbook.');
    } finally {
      setLoading(false);
    }
  }, [dateKey, modeFilter]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed, refreshSignal]);

  const openModal = (kind: 'expense' | 'sale' | 'refund') => {
    setEditingExpenseId(null);
    setActiveModal(kind);
    setAmount('');
    setPaymentMode('cash');
    setExpenseCategory('mazdoori');
    setSaleChannel('offline_dukaan');
    setRefundMode('cash');
    setRefundOrderNumber('');
    setRefundCustomerName('');
    setRefundCustomerPhone('');
    setEntryDate(dateKey);
    setNote('');
    setReceiptImage('');
    setErrorMsg('');
  };

  const openEditExpense = (entry: CashbookEntry) => {
    if (!entry.sourceId) return;
    setEditingExpenseId(entry.sourceId);
    setActiveModal('expense');
    setAmount(String(Math.round(entry.amount)));
    setPaymentMode(entry.paymentMode === 'bank' ? 'bank' : 'cash');
    const validCat = EXPENSE_CATEGORY_OPTIONS.find((opt) => opt.value === entry.category);
    setExpenseCategory(validCat ? validCat.value : 'other');
    setEntryDate(entry.dateKey || dateKey);
    setNote(entry.note || '');
    setReceiptImage(entry.receiptImage || '');
    setErrorMsg('');
  };

  const handleDeleteExpense = async (sourceId: string) => {
    setDeletingExpenseId(sourceId);
    setToastError('');
    try {
      await deleteExpense(sourceId);
      setConfirmDeleteExpenseId(null);
      await onMutated();
    } catch (err) {
      setToastError(err instanceof Error ? err.message : 'Failed to delete expense.');
    } finally {
      setDeletingExpenseId(null);
    }
  };

  const handleDeleteChannelSale = async (sourceId: string) => {
    setDeletingSaleId(sourceId);
    setToastError('');
    try {
      await deleteChannelSale(sourceId);
      setConfirmDeleteSaleId(null);
      await onMutated();
    } catch (err) {
      setToastError(err instanceof Error ? err.message : 'Failed to delete offline/mandi sale.');
    } finally {
      setDeletingSaleId(null);
    }
  };

  const handleDeleteRefund = async (id: string) => {
    setDeletingRefundId(id);
    setToastError('');
    try {
      await deleteRefund(id);
      setConfirmDeleteRefundId(null);
      await onMutated();
    } catch (err) {
      setToastError(err instanceof Error ? err.message : 'Failed to delete refund.');
    } finally {
      setDeletingRefundId(null);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      setReceiptImage(compressed);
      setErrorMsg('');
    } catch {
      setErrorMsg('Could not process image. Try a smaller photo.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModal) return;
    const amt = Math.round(Number(amount));
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg('Enter a valid positive amount.');
      return;
    }

    if (activeModal === 'refund' && !refundCustomerName.trim() && !refundOrderNumber.trim()) {
      setErrorMsg('Enter the customer name or order number for this refund.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      if (activeModal === 'expense') {
        if (editingExpenseId) {
          await updateExpense(editingExpenseId, {
            dateKey: entryDate,
            category: expenseCategory,
            amount: amt,
            paymentMethod: paymentMode,
            note: note.trim(),
            receiptImage,
          });
        } else {
          const expId = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          await addExpense(expId, {
            dateKey: entryDate,
            category: expenseCategory,
            amount: amt,
            paymentMethod: paymentMode,
            note: note.trim(),
            receiptImage,
          });
        }
      } else if (activeModal === 'sale') {
        await addChannelSale({
          channel: saleChannel,
          amount: amt,
          paymentMethod: paymentMode,
          dateKey: entryDate,
          note: note.trim(),
          receiptImage,
        });
      } else {
        await createRefund({
          orderNumber: refundOrderNumber.trim() || undefined,
          customerName: refundCustomerName.trim(),
          customerPhone: refundCustomerPhone.trim() || undefined,
          amount: amt,
          refundMode,
          reason: note.trim() || undefined,
          dateKey: entryDate,
        });
      }
      setEditingExpenseId(null);
      setActiveModal(null);
      await onMutated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save entry.');
    } finally {
      setSaving(false);
    }
  };

  const netDay = cashIn - cashOut;

  return (
    <div className="bg-white">
      {toastError && (
        <div className="mx-4 sm:mx-6 mt-3 flex items-center justify-between gap-2 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-[#DC2626]">
          <span>{toastError}</span>
          <button
            type="button"
            onClick={() => setToastError('')}
            className="text-red-500 hover:text-red-700"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {/* Primary Daily Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 px-4 sm:px-6 py-4 border-b border-gray-100">
        <button
          type="button"
          onClick={() => openModal('expense')}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#DC2626] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-red-700 transition"
        >
          <Receipt className="h-4 w-4 shrink-0" />
          + Add Expense
        </button>
        <button
          type="button"
          onClick={() => openModal('sale')}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#16A34A] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-green-700 transition"
        >
          <Store className="h-4 w-4 shrink-0" />
          + Add Offline / Mandi Sale
        </button>
        <button
          type="button"
          onClick={() => openModal('refund')}
          data-testid="record-refund-btn"
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-amber-700 transition"
        >
          <RotateCcw className="h-4 w-4 shrink-0" />
          Record Refund / Return
        </button>
      </div>

      {/* Date Picker & Cash/Bank Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 py-3 border-b border-gray-100">
        <label className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-semibold text-slate-700">
          <Calendar className="h-4 w-4 text-[#16A34A]" />
          <span>Date:</span>
          <input
            type="date"
            value={dateKey}
            onChange={(e) => setDateKey(e.target.value)}
            className="bg-transparent font-bold text-slate-900 focus:outline-none"
          />
        </label>

        <div className="inline-flex rounded-lg bg-gray-100 p-1">
          {(
            [
              { id: '', label: 'All' },
              { id: 'cash', label: 'Cash' },
              { id: 'bank', label: 'Bank' },
            ] as const
          ).map((f) => (
            <button
              key={f.id || 'all'}
              type="button"
              onClick={() => setModeFilter(f.id)}
              className={`min-h-[32px] rounded-md px-3.5 py-1 text-xs font-bold transition ${
                modeFilter === f.id
                  ? 'bg-white text-slate-900'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Selected Day Cash & Bank Summary Strip (Flat Hairlines) */}
      <div className="grid grid-cols-3 divide-x divide-gray-100 border-b border-gray-100">
        <div className="px-3 py-3.5 text-center">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Money In</p>
          <p className="mt-1 text-sm sm:text-lg font-extrabold text-[#16A34A] tabular-nums">
            +{formatRs(cashIn)}
          </p>
        </div>
        <div className="px-3 py-3.5 text-center">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Money Out</p>
          <p className="mt-1 text-sm sm:text-lg font-extrabold text-[#DC2626] tabular-nums">
            -{formatRs(cashOut)}
          </p>
        </div>
        <div className="px-3 py-3.5 text-center">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Day Net</p>
          <p
            className={`mt-1 text-sm sm:text-lg font-extrabold tabular-nums ${
              netDay >= 0 ? 'text-slate-900' : 'text-[#DC2626]'
            }`}
          >
            {formatRs(netDay)}
          </p>
        </div>
      </div>

      {/* Slim Flat Section Divider Band */}
      <div className="h-1.5 bg-gray-100" />

      {/* Read-Only Unified Daily Cash & Bank Activity Feed */}
      <div>
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-4 sm:px-6 py-3">
          <div className="min-w-0">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Daily Cash &amp; Bank Activity Feed
            </h3>
            <p className="text-[11px] text-slate-400">
              Auto-synced from Online Orders, Parties, Team, Tijori &amp; Daily Entries
            </p>
          </div>
          <span className="text-xs font-bold text-slate-500 tabular-nums whitespace-nowrap shrink-0">
            {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {loading ? (
          <div className="px-4 sm:px-6 py-10 text-center text-sm text-slate-400">Loading activity...</div>
        ) : entries.length === 0 ? (
          <div className="px-4 sm:px-6 py-10 text-center">
            <p className="text-sm font-semibold text-slate-600">
              No Cash or Bank activity on {formatShortDate(dateKey)}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Delivered orders, party recoveries, supplier payments, staff salaries, expenses, and offline sales appear here automatically.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {entries.map((entry) => {
              const isIn = entry.direction === 'in';
              return (
                <div
                  key={entry.id}
                  className="flex items-start justify-between gap-3 px-4 sm:px-6 py-3.5 hover:bg-gray-50/70 transition"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        isIn ? 'bg-emerald-50 text-[#16A34A]' : 'bg-red-50 text-[#DC2626]'
                      }`}
                    >
                      {isIn ? (
                        <ArrowDownLeft className="h-4 w-4" />
                      ) : (
                        <ArrowUpRight className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <p className="text-sm font-bold text-slate-900 truncate">
                          {cashbookCategoryLabel(entry.category)}
                        </p>
                        <span
                          className={`text-[11px] font-bold ${paymentModeTextClass(entry.paymentMode)}`}
                        >
                          · {getPaymentMethodLabel(entry.paymentMode)}
                        </span>
                      </div>
                      {(entry.partyName || entry.note) && (
                        <p className="mt-0.5 text-xs text-slate-600 break-words">
                          {entry.partyName ? `${entry.partyName}${entry.note ? ` — ${entry.note}` : ''}` : entry.note}
                        </p>
                      )}
                      <p className="mt-1 text-[11px] text-slate-400">
                        {formatShortDate(entry.dateKey)}
                        {formatEntryTime(entry.createdAt) ? ` · ${formatEntryTime(entry.createdAt)}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {entry.receiptImage && (
                      <button
                        type="button"
                        onClick={() => setZoomImg(entry.receiptImage)}
                        className="overflow-hidden rounded border border-gray-200"
                        aria-label="View receipt photo"
                      >
                        <img
                          src={entry.receiptImage}
                          alt="Receipt"
                          className="h-10 w-10 object-cover"
                        />
                      </button>
                    )}
                    <p
                      className={`text-sm sm:text-base font-extrabold tabular-nums ${
                        isIn ? 'text-[#16A34A]' : 'text-[#DC2626]'
                      }`}
                    >
                      {isIn ? '+' : '-'}
                      {formatRs(entry.amount)}
                    </p>
                    {entry.sourceType === 'expense' && entry.sourceId && (
                      confirmDeleteExpenseId === entry.sourceId ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={deletingExpenseId === entry.sourceId}
                            onClick={() => void handleDeleteExpense(entry.sourceId)}
                            className="rounded bg-[#DC2626] px-2 py-1 text-[11px] font-bold text-white hover:bg-red-700 disabled:opacity-60"
                          >
                            {deletingExpenseId === entry.sourceId ? '...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteExpenseId(null)}
                            className="rounded bg-gray-100 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-gray-200"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => openEditExpense(entry)}
                            aria-label="Edit expense"
                            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteExpenseId(entry.sourceId)}
                            aria-label="Delete expense"
                            className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-[#DC2626] transition"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )
                    )}
                    {entry.sourceType === 'channel_sale' && entry.sourceId && (
                      confirmDeleteSaleId === entry.sourceId ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={deletingSaleId === entry.sourceId}
                            onClick={() => void handleDeleteChannelSale(entry.sourceId)}
                            className="rounded bg-[#DC2626] px-2 py-1 text-[11px] font-bold text-white hover:bg-red-700 disabled:opacity-60"
                          >
                            {deletingSaleId === entry.sourceId ? '...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSaleId(null)}
                            className="rounded bg-gray-100 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-gray-200"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSaleId(entry.sourceId)}
                          aria-label="Delete offline or mandi sale"
                          className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-[#DC2626] transition"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Recent Refunds & Returns History (shown when refunds exist) */}
      {refunds.length > 0 && (
        <>
          <div className="h-1.5 bg-gray-100" />
          <div>
            <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-4 sm:px-6 py-3">
              <div className="min-w-0">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Recent Refunds &amp; Returns
                </h3>
                <p className="text-[11px] text-slate-400">
                  Deducted cleanly from Cash, Bank, or Customer Udhaar without altering sales totals
                </p>
              </div>
              <span className="text-xs font-bold text-slate-500 tabular-nums shrink-0">
                {refunds.length}
              </span>
            </div>
            <div className="divide-y divide-gray-100">
              {refunds.slice(0, 10).map((r) => (
                <div
                  key={r.id}
                  className="flex items-start justify-between gap-3 px-4 sm:px-6 py-3 hover:bg-gray-50/70"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {r.customerName}
                      {r.orderNumber ? (
                        <span className="ml-1.5 text-xs font-semibold text-slate-500">
                          · Order #{r.orderNumber}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {r.refundMode === 'customer_credit'
                        ? 'Adjusted Customer Udhaar'
                        : r.refundMode === 'bank'
                        ? 'Refunded via Bank'
                        : 'Refunded via Cash'}
                      {r.reason ? ` — ${r.reason}` : ''}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">{formatShortDate(r.dateKey)}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-extrabold text-amber-700 tabular-nums">
                      -{formatRs(r.amount)}
                    </span>
                    {confirmDeleteRefundId === r.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingRefundId === r.id}
                          onClick={() => void handleDeleteRefund(r.id)}
                          className="rounded bg-[#DC2626] px-2 py-1 text-[11px] font-bold text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          {deletingRefundId === r.id ? '...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRefundId(null)}
                          className="rounded bg-gray-100 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-gray-200"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={deletingRefundId === r.id}
                        onClick={() => setConfirmDeleteRefundId(r.id)}
                        aria-label={`Delete refund for ${r.customerName}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 transition"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Add Expense / Add Offline or Mandi Sale / Record Refund Modal */}
      {activeModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-5 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  {activeModal === 'expense'
                    ? editingExpenseId
                      ? 'Edit Expense'
                      : 'Add Daily Expense'
                    : activeModal === 'sale'
                    ? 'Add Offline / Mandi Sale'
                    : 'Record Refund / Return'}
                </h4>
                <p className="text-xs text-slate-500">
                  {activeModal === 'refund'
                    ? refundMode === 'customer_credit'
                      ? 'Reduces open customer Udhaar balance cleanly'
                      : `Deducts from ${refundMode === 'bank' ? 'Bank Balance' : 'Cash in Hand'} without changing sales totals`
                    : `Updates ${paymentMode === 'bank' ? 'Bank Balance' : 'Cash in Hand'} automatically`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingExpenseId(null);
                  setActiveModal(null);
                }}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-medium text-[#DC2626]">
                {errorMsg}
              </div>
            )}

            {activeModal === 'expense' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Expense Category
                </label>
                <select
                  value={expenseCategory}
                  onChange={(e) => setExpenseCategory(e.target.value as ExpenseCategory)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-[#16A34A] focus:outline-none"
                >
                  {EXPENSE_CATEGORY_OPTIONS.filter((c) => c.value !== 'rider_salary').map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : activeModal === 'sale' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Sales Channel
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSaleChannel('offline_dukaan')}
                    className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition ${
                      saleChannel === 'offline_dukaan'
                        ? 'border-[#16A34A] bg-[#16A34A]/10 text-[#16A34A]'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    Offline Shop Sale
                  </button>
                  <button
                    type="button"
                    onClick={() => setSaleChannel('mandi_phadi')}
                    className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition ${
                      saleChannel === 'mandi_phadi'
                        ? 'border-[#16A34A] bg-[#16A34A]/10 text-[#16A34A]'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    Mandi Stall Sale
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="refund-customer-name" className="block text-xs font-semibold text-slate-600 mb-1">
                      Customer Name *
                    </label>
                    <input
                      id="refund-customer-name"
                      type="text"
                      value={refundCustomerName}
                      onChange={(e) => setRefundCustomerName(e.target.value)}
                      placeholder="e.g. Bilal Ahmed"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="refund-order-number" className="block text-xs font-semibold text-slate-600 mb-1">
                      Order # (optional)
                    </label>
                    <input
                      id="refund-order-number"
                      type="text"
                      value={refundOrderNumber}
                      onChange={(e) => setRefundOrderNumber(e.target.value)}
                      placeholder="e.g. TK-1234"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="refund-customer-phone" className="block text-xs font-semibold text-slate-600 mb-1">
                    Customer Phone (optional)
                  </label>
                  <input
                    id="refund-customer-phone"
                    type="tel"
                    value={refundCustomerPhone}
                    onChange={(e) => setRefundCustomerPhone(e.target.value)}
                    placeholder="03001234567"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (Rs)</label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                required
                autoFocus={activeModal !== 'refund'}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-2xl font-extrabold text-slate-900 tabular-nums focus:border-[#16A34A] focus:bg-white focus:outline-none"
              />
            </div>

            {activeModal === 'refund' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Refund Method / Account
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { value: 'cash', label: 'Cash' },
                      { value: 'bank', label: 'Bank' },
                      { value: 'customer_credit', label: 'Udhaar Credit' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setRefundMode(m.value)}
                      className={`min-h-[42px] rounded-xl border px-2 py-2 text-xs font-bold transition ${
                        refundMode === m.value
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Account / Payment Mode
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {PAYMENT_MODES.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setPaymentMode(m.value)}
                      className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition ${
                        paymentMode === m.value
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Date</label>
                <input
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {activeModal === 'refund' ? 'Reason' : 'Note'}
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={activeModal === 'refund' ? 'e.g. Damaged produce / return' : 'Optional details...'}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            {activeModal !== 'refund' && (
              <div>
                <label className="inline-flex items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3.5 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer">
                  <Camera className="h-4 w-4 text-slate-500" />
                  {receiptImage ? 'Change Receipt Photo' : 'Attach Receipt Photo (Optional)'}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
                {receiptImage && (
                  <div className="mt-2 flex items-center gap-3">
                    <img
                      src={receiptImage}
                      alt="Receipt preview"
                      className="h-14 w-14 rounded-lg border border-slate-200 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setReceiptImage('')}
                      className="text-xs font-semibold text-[#DC2626] hover:underline"
                    >
                      Remove Photo
                    </button>
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className={`w-full min-h-[46px] rounded-xl py-3 text-sm font-extrabold text-white transition disabled:opacity-60 ${
                activeModal === 'expense'
                  ? 'bg-[#DC2626] hover:bg-red-700'
                  : activeModal === 'refund'
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-[#16A34A] hover:bg-green-700'
              }`}
            >
              {saving
                ? 'Saving...'
                : activeModal === 'expense'
                ? 'Save Expense'
                : activeModal === 'refund'
                ? 'Save Refund / Return'
                : 'Save Offline / Mandi Sale'}
            </button>
          </form>
        </div>
      )}

      {/* Fullscreen Photo Lightbox */}
      {zoomImg && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setZoomImg(null)}
        >
          <button
            type="button"
            onClick={() => setZoomImg(null)}
            className="absolute right-4 top-4 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
            aria-label="Close image"
          >
            <X className="h-6 w-6" />
          </button>
          <img
            src={zoomImg}
            alt="Receipt full view"
            className="max-h-[85vh] max-w-full rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
