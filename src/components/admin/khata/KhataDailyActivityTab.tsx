import React, { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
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
  formatEntryTime,
  formatRs,
  formatShortDate,
  getPaymentMethodLabel,
} from '../../../utils/labels';
import { compressImageUpload } from '../../../utils/imageCompress';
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
import { FlatBottomSheet } from '../../ui/FlatBottomSheet';
import { FlatListSkeleton } from '../../ui/FlatSkeleton';
import { ModalPortal, useBodyScrollLock } from '../../ui/ModalPortal';

interface KhataDailyActivityTabProps {
  refreshSignal: number;
  onMutated: () => Promise<void>;
}

const EXPENSE_PILLS: { value: ExpenseCategory; label: string }[] = [
  { value: 'phadi_kiraya', label: 'Mandi Transport' },
  { value: 'mazdoori', label: 'Loader & Coolie' },
  { value: 'packing', label: 'Packaging & Bags' },
  { value: 'dukaan_bill', label: 'Shop Rent & Utility' },
  { value: 'petrol', label: 'Fuel / Logistics' },
  { value: 'other', label: 'Other / Miscellaneous' },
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

  useBodyScrollLock(Boolean(zoomImg));

  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [deletingRefundId, setDeletingRefundId] = useState<string | null>(null);
  const [confirmDeleteRefundId, setConfirmDeleteRefundId] = useState<string | null>(null);
  const [confirmDeleteExpenseId, setConfirmDeleteExpenseId] = useState<string | null>(null);
  const [deletingExpenseId, setDeletingExpenseId] = useState<string | null>(null);
  const [confirmDeleteSaleId, setConfirmDeleteSaleId] = useState<string | null>(null);
  const [deletingSaleId, setDeletingSaleId] = useState<string | null>(null);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [toastError, setToastError] = useState('');
  const [highlightTopRow, setHighlightTopRow] = useState(false);

  // Modal state: Add Expense (Page 11), Add Offline Sale (Page 10), OR Record Refund / Return
  const [activeModal, setActiveModal] = useState<'expense' | 'sale' | 'refund' | null>(null);
  const [amount, setAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentChannel>('cash');
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategory>('phadi_kiraya');
  const [paidToVendor, setPaidToVendor] = useState('');
  const [saleChannel, setSaleChannel] = useState<SalesChannel>('offline_dukaan');
  const [refundMode, setRefundMode] = useState<RefundMode>('cash');
  const [refundOrderNumber, setRefundOrderNumber] = useState('');
  const [refundCustomerName, setRefundCustomerName] = useState('');
  const [refundCustomerPhone, setRefundCustomerPhone] = useState('');
  const [entryDate, setEntryDate] = useState(getTodayDateKey());
  const [note, setNote] = useState('');
  const [receiptImage, setReceiptImage] = useState('');
  const [optimizingPhoto, setOptimizingPhoto] = useState(false);
  const [photoSizeChip, setPhotoSizeChip] = useState('');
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
    setExpenseCategory('phadi_kiraya');
    setPaidToVendor('');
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
    const validCat = EXPENSE_PILLS.find((opt) => opt.value === entry.category);
    setExpenseCategory(validCat ? validCat.value : 'other');
    setEntryDate(entry.dateKey || dateKey);
    const rawNote = entry.note || '';
    if (rawNote.startsWith('Paid to ')) {
      const parts = rawNote.slice(8).split(' — ');
      setPaidToVendor(parts[0] || '');
      setNote(parts.slice(1).join(' — '));
    } else {
      setPaidToVendor('');
      setNote(rawNote);
    }
    setReceiptImage(entry.receiptImage || '');
    setPhotoSizeChip('');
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
    e.target.value = '';
    if (!file) return;
    setOptimizingPhoto(true);
    setErrorMsg('');
    try {
      const result = await compressImageUpload(file, 'document');
      if (result.isImage && result.dataUrl) {
        setReceiptImage(result.dataUrl);
        setPhotoSizeChip(result.summaryLabel);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not process image. Try another photo.');
    } finally {
      setOptimizingPhoto(false);
    }
  };

  const handleSubmit = async () => {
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
        const composedNote = [
          paidToVendor.trim() ? `Paid to ${paidToVendor.trim()}` : '',
          note.trim(),
        ]
          .filter(Boolean)
          .join(' — ');
        if (editingExpenseId) {
          await updateExpense(editingExpenseId, {
            dateKey: entryDate,
            category: expenseCategory,
            amount: amt,
            paymentMethod: paymentMode,
            note: composedNote,
            receiptImage,
          });
        } else {
          const expId = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          await addExpense(expId, {
            dateKey: entryDate,
            category: expenseCategory,
            amount: amt,
            paymentMethod: paymentMode,
            note: composedNote,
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
      setHighlightTopRow(true);
      window.setTimeout(() => setHighlightTopRow(false), 1200);
      await onMutated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save entry.');
    } finally {
      setSaving(false);
    }
  };

  const netDay = cashIn - cashOut;

  return (
    <div className="bg-[#F8F6F0]">
      {toastError && (
        <div className="tokra-toast-in mt-3 flex items-center justify-between gap-2 rounded-lg bg-[#F9EFEF] px-3.5 py-2.5 text-xs font-semibold text-[#A63A3A]">
          <span>{toastError}</span>
          <button
            type="button"
            onClick={() => setToastError('')}
            className="text-[#A63A3A]"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Page 9: Primary 2-Col Daily Actions + Centered Refund Link */}
      <div className="py-4 space-y-3 border-b border-[#E4DFD3]">
        <div className="grid grid-cols-2 gap-2.5 sm:max-w-md">
          <button
            type="button"
            onClick={() => openModal('expense')}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#A63A3A] px-3 py-2 text-xs sm:text-sm font-bold text-[#F8F6F0] hover:bg-[#8E2F2F] transition whitespace-nowrap"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>Add Expense</span>
          </button>
          <button
            type="button"
            onClick={() => openModal('sale')}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#2E7D32] px-3 py-2 text-xs sm:text-sm font-bold text-[#F8F6F0] hover:bg-[#256628] transition whitespace-nowrap"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>Add Offline Sale</span>
          </button>
        </div>

        <div className="flex justify-center sm:justify-start">
          <button
            type="button"
            onClick={() => openModal('refund')}
            data-testid="record-refund-btn"
            className="inline-flex items-center gap-1.5 py-1 text-xs font-semibold text-[#1E2420] hover:text-[#1E2420] transition"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            <span>Record Refund / Return</span>
          </button>
        </div>
      </div>

      {/* Page 9: Date Picker & Scrollable All | Cash | Bank Hairline Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 py-3 border-b border-[#E4DFD3]">
        <label className="inline-flex min-h-[34px] items-center gap-2 text-xs font-semibold text-[#5B635D]">
          <Calendar className="h-4 w-4 text-[#5B635D]" />
          <span>Date:</span>
          <input
            type="date"
            value={dateKey}
            onChange={(e) => setDateKey(e.target.value)}
            className="bg-transparent font-bold text-[#1E2420] focus:outline-none"
          />
        </label>

        <div className="flex items-center gap-4 overflow-x-auto whitespace-nowrap no-scrollbar">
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
              className={`shrink-0 pb-1 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                modeFilter === f.id
                  ? 'border-[#1E2420] text-[#1E2420]'
                  : 'border-transparent text-[#5B635D] hover:text-[#1E2420]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Page 9: 3-Column KPI Strip (MONEY IN | MONEY OUT | DAY NET) */}
      <div className="tokra-kpi-in grid grid-cols-3 divide-x divide-[#E4DFD3] border-b border-[#E4DFD3]">
        <div className="pr-2 sm:pr-5 py-4 text-center sm:text-left min-w-0">
          <p className="kpi-label">Money In</p>
          <p className="mt-1 kpi-value text-[#2E7D32]">+{formatRs(cashIn)}</p>
        </div>
        <div className="px-2 sm:px-5 py-4 text-center sm:text-left min-w-0">
          <p className="kpi-label">Money Out</p>
          <p className="mt-1 kpi-value text-[#A63A3A]">-{formatRs(cashOut)}</p>
        </div>
        <div className="pl-2 sm:pl-5 py-4 text-center sm:text-left min-w-0">
          <p className="kpi-label">Day Net</p>
          <p
            className={`mt-1 kpi-value ${
              netDay >= 0 ? 'text-[#1E2420]' : 'text-[#A63A3A]'
            }`}
          >
            {netDay > 0 ? `+${formatRs(netDay)}` : formatRs(netDay)}
          </p>
        </div>
      </div>

      {/* Page 9: Daily Cash & Bank Activity Feed */}
      <div>
        <div className="flex items-start justify-between gap-3 border-b border-[#E4DFD3] py-3.5">
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#1E2420]">
              Daily Cash &amp; Bank Activity Feed
            </h3>
            <p className="text-[11px] text-[#5B635D] mt-0.5 truncate">
              Auto-synced from Online Orders, Parties, Team, Tijori &amp; Daily Entries
            </p>
          </div>
          <span className="text-xs font-semibold text-[#5B635D] tabular-nums whitespace-nowrap shrink-0">
            {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {loading ? (
          <FlatListSkeleton rows={4} />
        ) : entries.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-semibold text-[#5B635D]">
              No Cash or Bank activity on {formatShortDate(dateKey)}
            </p>
            <p className="mt-1 text-xs text-[#5B635D]">
              Delivered orders, party recoveries, supplier payments, staff salaries, expenses, and offline sales appear here automatically.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E4DFD3]">
            {entries.map((entry, idx) => {
              const isIn = entry.direction === 'in';
              const entryTitle = entry.partyName
                ? `${cashbookCategoryLabel(entry.category)} · ${entry.partyName}`
                : cashbookCategoryLabel(entry.category);
              const entryTime = formatEntryTime(entry.createdAt);
              return (
                <div
                  key={entry.id}
                  className={`flex items-start justify-between gap-3 py-3.5 ${
                    highlightTopRow && idx === 0 ? 'tokra-row-highlight' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#1E2420] truncate">{entryTitle}</p>
                    <p className="mt-0.5 text-xs text-[#5B635D] truncate">
                      {entryTime ? `${entryTime} · ` : `${formatShortDate(entry.dateKey)} · `}
                      {getPaymentMethodLabel(entry.paymentMode)}
                      {entry.note ? ` · ${entry.note}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                    {entry.receiptImage && (
                      <button
                        type="button"
                        onClick={() => setZoomImg(entry.receiptImage)}
                        className="overflow-hidden rounded border border-[#E4DFD3]"
                        aria-label="View receipt photo"
                      >
                        <img
                          src={entry.receiptImage}
                          alt="Receipt"
                          className="h-9 w-9 object-cover"
                        />
                      </button>
                    )}
                    <p
                      className={`text-sm sm:text-base font-extrabold tabular-nums ${
                        isIn ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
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
                            className="rounded bg-[#A63A3A] px-2 py-1 text-[11px] font-bold text-[#F8F6F0] disabled:opacity-60"
                          >
                            {deletingExpenseId === entry.sourceId ? '...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteExpenseId(null)}
                            className="rounded border border-[#E4DFD3] px-2 py-1 text-[11px] font-semibold text-[#5B635D]"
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
                            className="p-1.5 rounded text-[#5B635D] hover:text-[#1E2420] transition"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteExpenseId(entry.sourceId)}
                            aria-label="Delete expense"
                            className="p-1.5 rounded text-[#5B635D] hover:text-[#A63A3A] transition"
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
                            className="rounded bg-[#A63A3A] px-2 py-1 text-[11px] font-bold text-[#F8F6F0] disabled:opacity-60"
                          >
                            {deletingSaleId === entry.sourceId ? '...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSaleId(null)}
                            className="rounded border border-[#E4DFD3] px-2 py-1 text-[11px] font-semibold text-[#5B635D]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSaleId(entry.sourceId)}
                          aria-label="Delete offline or mandi sale"
                          className="p-1.5 rounded text-[#5B635D] hover:text-[#A63A3A] transition"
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

      {/* Recent Refunds & Returns History */}
      {refunds.length > 0 && (
        <div className="border-t border-[#E4DFD3]">
          <div className="flex items-center justify-between gap-3 border-b border-[#E4DFD3] py-3">
            <div className="min-w-0 flex-1">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#1E2420]">
                Recent Refunds &amp; Returns
              </h3>
              <p className="text-[11px] text-[#5B635D] truncate">
                Deducted cleanly from Cash, Bank, or Customer Udhaar
              </p>
            </div>
            <span className="text-xs font-bold text-[#5B635D] tabular-nums shrink-0">
              {refunds.length}
            </span>
          </div>
          <div className="divide-y divide-[#E4DFD3]">
            {refunds.slice(0, 10).map((r) => (
              <div
                key={r.id}
                className="flex items-start justify-between gap-3 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[#1E2420] truncate">
                    {r.customerName}
                    {r.orderNumber ? (
                      <span className="ml-1.5 text-xs font-semibold text-[#5B635D]">
                        · Order #{r.orderNumber}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-xs text-[#5B635D] mt-0.5 truncate">
                    {r.refundMode === 'customer_credit'
                      ? 'Adjusted Customer Udhaar'
                      : r.refundMode === 'bank'
                      ? 'Refunded via Bank'
                      : 'Refunded via Cash'}
                    {r.reason ? ` — ${r.reason}` : ''}
                  </p>
                  <p className="text-[11px] text-[#5B635D] mt-0.5">{formatShortDate(r.dateKey)}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                  <span className="text-sm font-extrabold text-[#1E2420] tabular-nums">
                    -{formatRs(r.amount)}
                  </span>
                  {confirmDeleteRefundId === r.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={deletingRefundId === r.id}
                        onClick={() => void handleDeleteRefund(r.id)}
                        className="rounded bg-[#A63A3A] px-2 py-1 text-[11px] font-bold text-[#F8F6F0] disabled:opacity-60"
                      >
                        {deletingRefundId === r.id ? '...' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteRefundId(null)}
                        className="rounded border border-[#E4DFD3] px-2 py-1 text-[11px] font-semibold text-[#5B635D]"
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
                      className="p-1.5 rounded text-[#5B635D] hover:text-[#A63A3A] transition"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Pages 10-11: Add Offline Sale / Add Expense / Record Refund Flat Bottom Sheet */}
      <FlatBottomSheet
        open={Boolean(activeModal)}
        title={
          activeModal === 'expense'
            ? editingExpenseId
              ? 'Edit Expense'
              : 'Add Expense'
            : activeModal === 'sale'
            ? 'Add Offline Sale'
            : 'Record Refund / Return'
        }
        onClose={() => {
          setEditingExpenseId(null);
          setActiveModal(null);
        }}
        onSubmit={handleSubmit}
        submitLabel={
          optimizingPhoto
            ? 'Optimizing photo...'
            : activeModal === 'expense'
            ? editingExpenseId
              ? 'Save Expense'
              : '+ Add Expense'
            : activeModal === 'refund'
            ? 'Save Refund'
            : '+ Add Offline Sale'
        }
        helperNote={
          activeModal === 'expense'
            ? 'Expense will be recorded instantly in your Daily Khata Book.'
            : activeModal === 'sale'
            ? 'Amount will be added instantly to your Daily Khata.'
            : 'Refund will update your Daily Khata & balances immediately.'
        }
        submitTone="green"
        saving={saving || optimizingPhoto}
      >
        <div className="space-y-4">
          {errorMsg && (
            <div className="border-l-2 border-[#A63A3A] pl-3 py-1 text-xs font-semibold text-[#A63A3A]">
              {errorMsg}
            </div>
          )}

          {activeModal === 'expense' && (
            <div>
              <label className="flat-label">Expense Category *</label>
              <div className="flex flex-wrap gap-2 mt-1.5">
                {EXPENSE_PILLS.map((opt) => {
                  const active = expenseCategory === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setExpenseCategory(opt.value)}
                      className={`inline-flex items-center gap-1 min-h-[34px] rounded-full px-3 py-1 text-xs font-semibold transition ${
                        active
                          ? 'bg-[#F9EFEF] text-[#A63A3A] border border-[#A63A3A]/40'
                          : 'border border-[#E4DFD3] text-[#5B635D] hover:border-[#CFC8B8]'
                      }`}
                    >
                      {active && <Check className="h-3 w-3" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeModal === 'refund' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="refund-customer-name" className="flat-label">
                    Customer Name *
                  </label>
                  <input
                    id="refund-customer-name"
                    type="text"
                    value={refundCustomerName}
                    onChange={(e) => setRefundCustomerName(e.target.value)}
                    placeholder="e.g. Bilal Ahmed"
                    className="flat-input"
                  />
                </div>
                <div>
                  <label htmlFor="refund-order-number" className="flat-label">
                    Order # (Optional)
                  </label>
                  <input
                    id="refund-order-number"
                    type="text"
                    value={refundOrderNumber}
                    onChange={(e) => setRefundOrderNumber(e.target.value)}
                    placeholder="e.g. TK-1225-0001"
                    className="flat-input"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="refund-customer-phone" className="flat-label">
                  Customer Phone (Optional)
                </label>
                <input
                  id="refund-customer-phone"
                  type="tel"
                  value={refundCustomerPhone}
                  onChange={(e) => setRefundCustomerPhone(e.target.value)}
                  placeholder="03001234567"
                  className="flat-input tabular-nums"
                />
              </div>
            </div>
          )}

          <div>
            <label className="flat-label">Amount (Rs) *</label>
            <div className="flex items-center gap-2 border-b border-[#E4DFD3] focus-within:border-[#2E7D32]">
              <span className="text-sm font-bold text-[#5B635D]">Rs</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                required
                autoFocus={activeModal !== 'refund'}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={activeModal === 'expense' ? 'e.g. 1,500' : 'e.g. 5,000'}
                className="w-full py-2.5 bg-transparent text-base font-bold text-[#1E2420] placeholder:text-[#5B635D] focus:outline-none tabular-nums"
              />
            </div>
          </div>

          {activeModal === 'refund' ? (
            <div>
              <label className="flat-label">Refund Method *</label>
              <div className="flex flex-wrap gap-2 mt-1.5">
                {(
                  [
                    { value: 'cash', label: 'Cash' },
                    { value: 'bank', label: 'Bank' },
                    { value: 'customer_credit', label: 'Udhaar Credit' },
                  ] as const
                ).map((m) => {
                  const active = refundMode === m.value;
                  return (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setRefundMode(m.value)}
                      className={`inline-flex items-center gap-1 min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                        active
                          ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]/40'
                          : 'border border-[#E4DFD3] text-[#5B635D]'
                      }`}
                    >
                      {active && <Check className="h-3.5 w-3.5" />}
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div>
              <label className="flat-label">
                {activeModal === 'expense' ? 'Paid From *' : 'Received In *'}
              </label>
              <div className="flex flex-wrap gap-2 mt-1.5">
                {(
                  activeModal === 'expense'
                    ? [
                        { value: 'cash' as const, label: 'Cash Drawer' },
                        { value: 'bank' as const, label: 'Bank / Easypaisa' },
                      ]
                    : [
                        { value: 'cash' as const, label: 'Cash' },
                        { value: 'bank' as const, label: 'Bank' },
                      ]
                ).map((m) => {
                  const active = paymentMode === m.value;
                  return (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setPaymentMode(m.value)}
                      className={`inline-flex items-center gap-1.5 min-h-[36px] rounded-full px-4 py-1.5 text-xs font-bold transition ${
                        active
                          ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]/40'
                          : 'border border-[#E4DFD3] text-[#5B635D]'
                      }`}
                    >
                      {active && <Check className="h-3.5 w-3.5" />}
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeModal === 'sale' && (
            <div>
              <label className="flat-label">Sales Channel</label>
              <div className="flex flex-wrap gap-2 mt-1.5">
                {(
                  [
                    { value: 'offline_dukaan', label: 'Offline Shop Counter' },
                    { value: 'mandi_phadi', label: 'Mandi Stall Sale' },
                  ] as const
                ).map((ch) => {
                  const active = saleChannel === ch.value;
                  return (
                    <button
                      key={ch.value}
                      type="button"
                      onClick={() => setSaleChannel(ch.value)}
                      className={`inline-flex items-center gap-1.5 min-h-[34px] rounded-full px-3.5 py-1 text-xs font-semibold transition ${
                        active
                          ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]/40'
                          : 'border border-[#E4DFD3] text-[#5B635D]'
                      }`}
                    >
                      {active && <Check className="h-3 w-3" />}
                      <span>{ch.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label className="flat-label">
              {activeModal === 'expense'
                ? 'Expense Date *'
                : activeModal === 'sale'
                ? 'Sale Date *'
                : 'Refund Date *'}
            </label>
            <input
              type="date"
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              className="flat-input"
            />
          </div>

          {activeModal === 'expense' && (
            <div>
              <label className="flat-label">Paid To (Person / Vendor)</label>
              <input
                type="text"
                value={paidToVendor}
                onChange={(e) => setPaidToVendor(e.target.value)}
                placeholder="e.g. Loader Bilal, Suzuki Driver"
                className="flat-input"
              />
            </div>
          )}

          {activeModal === 'expense' && (
            <div>
              <label className="flat-label">Receipt / Bill Photo (Optional)</label>
              <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                <label className={`inline-flex items-center gap-2.5 rounded-xl border border-[#E4DFD3] px-4 py-2.5 text-left cursor-pointer hover:border-[#2E7D32] transition ${optimizingPhoto ? 'opacity-60 pointer-events-none' : ''}`}>
                  <Upload className="h-4 w-4 text-[#5B635D] shrink-0" />
                  <div>
                    <span className="block text-xs font-bold text-[#1E2420]">
                      {optimizingPhoto
                        ? 'Optimizing photo...'
                        : receiptImage
                        ? 'Change Receipt Photo'
                        : 'Upload Receipt Photo'}
                    </span>
                    <span className="block text-[10px] text-[#5B635D]">Auto-optimized · Crisp bill readability</span>
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    disabled={optimizingPhoto}
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
                {photoSizeChip && !optimizingPhoto && (
                  <span
                    data-testid="image-compress-chip"
                    className="inline-flex items-center rounded-full bg-[#EBF2EC] border border-[#2E7D32]/25 px-2.5 py-1 text-[11px] font-semibold text-[#2E7D32] tabular-nums"
                  >
                    {photoSizeChip}
                  </span>
                )}
              </div>
              {receiptImage && (
                <div className="mt-2 flex items-center gap-3">
                  <img
                    src={receiptImage}
                    alt="Receipt preview"
                    className="h-12 w-12 rounded-lg border border-[#E4DFD3] object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setReceiptImage('');
                      setPhotoSizeChip('');
                    }}
                    className="text-xs font-semibold text-[#A63A3A] hover:underline"
                  >
                    Remove Photo
                  </button>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="flat-label">
              {activeModal === 'refund'
                ? 'Reason'
                : activeModal === 'expense'
                ? 'Description / Notes (Optional)'
                : 'Note (Optional)'}
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                activeModal === 'refund'
                  ? 'e.g. Damaged produce / return'
                  : activeModal === 'expense'
                  ? 'e.g. Mandi transport & unloading for 12 bags carrots & peas'
                  : 'e.g. Shop counter cash sales'
              }
              className="flat-input"
            />
          </div>
        </div>
      </FlatBottomSheet>

      {/* Fullscreen Photo Lightbox */}
      {zoomImg && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#1E2420]/80 p-4 tokra-backdrop-in no-print"
            onClick={() => setZoomImg(null)}
          >
            <button
              type="button"
              onClick={() => setZoomImg(null)}
              className="absolute z-[10000] right-4 top-4 rounded-full bg-[#F8F6F0]/15 p-2 text-[#F8F6F0] hover:bg-[#F8F6F0]/25"
              aria-label="Close image"
            >
              <X className="h-6 w-6" />
            </button>
            <img
              src={zoomImg}
              alt="Receipt full view"
              className="relative z-[10000] max-h-[85vh] max-w-full rounded-xl object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
