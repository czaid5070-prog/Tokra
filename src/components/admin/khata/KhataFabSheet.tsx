import React, { useEffect, useRef, useState } from 'react';
import { Camera, Plus, X } from 'lucide-react';
import type { Language } from '../../../contexts/LanguageContext';
import type {
  ExpenseCategory,
  PaymentChannel,
  SalesChannel,
  StaffPartner,
  Supplier,
} from '../../../types';
import { getTodayDateKey } from '../../../utils/calculations';
import { compressImageFile } from '../../../utils/imageCompress';
import {
  addChannelSale,
  addExpense,
  addManualCashbookEntry,
  addPeshgiAdvance,
  addPurchaseAndUpdateSupplier,
  recordCustomerVasooli,
  recordSupplierPayment,
} from '../../../lib/apiService';
import { EXPENSE_CATEGORY_OPTIONS, KHATA_TEXT } from './khataI18n';

export type QuickActionType =
  | 'sale_in'
  | 'expense_out'
  | 'mandi_purchase'
  | 'customer_vasooli'
  | 'supplier_payment'
  | 'staff_peshgi'
  | 'cash_in_other';

interface KhataFabSheetProps {
  lang: Language;
  suppliers: Supplier[];
  staffMembers: StaffPartner[];
  pendingCustomers: { name: string; phone: string; balance: number }[];
  onSaved: () => Promise<void>;
}

const PAYMENT_MODES: { value: PaymentChannel; en: string; ur: string }[] = [
  { value: 'cash', en: 'Cash', ur: 'نقد کیش' },
  { value: 'bank', en: 'Bank', ur: 'بینک' },
  { value: 'jazzcash', en: 'JazzCash', ur: 'جاز کیش' },
  { value: 'easypaisa', en: 'Easypaisa', ur: 'ایزی پیسہ' },
];

const ACTION_TYPES: { id: QuickActionType; en: string; ur: string; direction: 'in' | 'out' }[] = [
  { id: 'sale_in', en: 'Shop / Mandi Sale', ur: 'دکان / منڈی سیل', direction: 'in' },
  { id: 'expense_out', en: 'Daily Expense', ur: 'روزانہ خرچ', direction: 'out' },
  { id: 'mandi_purchase', en: 'Mandi Purchase', ur: 'منڈی خرید', direction: 'out' },
  { id: 'customer_vasooli', en: 'Customer Vasooli', ur: 'کسٹمر وصولی', direction: 'in' },
  { id: 'supplier_payment', en: 'Pay Supplier', ur: 'آڑھتی ادائیگی', direction: 'out' },
  { id: 'staff_peshgi', en: 'Staff Peshgi', ur: 'عملہ پیشگی', direction: 'out' },
  { id: 'cash_in_other', en: 'Other Cash In', ur: 'دیگر کیش آیا', direction: 'in' },
];

export const KhataFabSheet: React.FC<KhataFabSheetProps> = ({
  lang,
  suppliers,
  staffMembers,
  pendingCustomers,
  onSaved,
}) => {
  const t = KHATA_TEXT[lang];
  const [open, setOpen] = useState(false);
  const [actionType, setActionType] = useState<QuickActionType>('sale_in');
  const [amount, setAmount] = useState('');
  const [paidNow, setPaidNow] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentChannel>('cash');
  const [salesChannel, setSalesChannel] = useState<SalesChannel>('offline_dukaan');
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategory>('mazdoori');
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [selectedCustomerIdx, setSelectedCustomerIdx] = useState('');
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [vegetableName, setVegetableName] = useState('');
  const [note, setNote] = useState('');
  const [dateKey, setDateKey] = useState(getTodayDateKey());
  const [receiptImage, setReceiptImage] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const amountRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => amountRef.current?.focus(), 60);
    }
  }, [open]);

  const activeMeta = ACTION_TYPES.find((a) => a.id === actionType) ?? ACTION_TYPES[0];
  const isInflow = activeMeta.direction === 'in';

  const resetForm = () => {
    setAmount('');
    setPaidNow('');
    setNote('');
    setVegetableName('');
    setReceiptImage('');
    setDateKey(getTodayDateKey());
    setErrorMsg('');
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file);
      setReceiptImage(dataUrl);
    } catch {
      setErrorMsg('Could not compress receipt photo.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.round(Number(amount));
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg('Please enter a valid positive amount.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      if (actionType === 'sale_in') {
        await addChannelSale({
          channel: salesChannel,
          amount: amt,
          paymentMethod: paymentMode,
          dateKey,
          note: note.trim(),
          receiptImage,
        });
      } else if (actionType === 'expense_out') {
        const expId = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await addExpense(expId, {
          dateKey,
          category: expenseCategory,
          amount: amt,
          paymentMethod: paymentMode,
          note: note.trim(),
          receiptImage,
        });
      } else if (actionType === 'mandi_purchase') {
        const sup = suppliers.find((s) => s.id === selectedSupplierId) ?? suppliers[0];
        if (!sup) {
          setErrorMsg('Please add a Mandi Supplier in Parties tab first.');
          setSaving(false);
          return;
        }
        const paidNowNum =
          paidNow.trim() === ''
            ? amt
            : Math.max(0, Math.min(amt, Math.round(Number(paidNow) || 0)));
        const purId = `pur_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await addPurchaseAndUpdateSupplier(purId, {
          dateKey,
          productId: '',
          vegetableName: vegetableName.trim() || 'Mandi Maal',
          kgBought: 1,
          ratePerKg: amt,
          totalAmount: amt,
          supplierId: sup.id,
          supplierName: sup.name,
          amountPaidNow: paidNowNum,
          paymentMethod: paymentMode,
          note: note.trim(),
          receiptImage,
        });
      } else if (actionType === 'customer_vasooli') {
        const cust = pendingCustomers[Number(selectedCustomerIdx)] ?? pendingCustomers[0];
        if (!cust) {
          setErrorMsg('No customer with pending udhaar balance.');
          setSaving(false);
          return;
        }
        await recordCustomerVasooli({
          customerName: cust.name,
          customerPhone: cust.phone,
          amount: amt,
          paymentMethod: paymentMode,
          dateKey,
          note: note.trim() || 'Vasooli',
          receiptImage,
          logToCashbook: true,
        });
      } else if (actionType === 'supplier_payment') {
        const sup = suppliers.find((s) => s.id === selectedSupplierId) ?? suppliers[0];
        if (!sup) {
          setErrorMsg('Please add a Mandi Supplier first.');
          setSaving(false);
          return;
        }
        const payId = `sp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await recordSupplierPayment(
          payId,
          {
            supplierId: sup.id,
            supplierName: sup.name,
            dateKey,
            amount: amt,
            paymentMethod: paymentMode,
            note: note.trim() || 'Supplier payment',
            receiptImage,
          },
          sup,
          true
        );
      } else if (actionType === 'staff_peshgi') {
        const member = staffMembers.find((m) => m.id === selectedStaffId) ?? staffMembers[0];
        if (!member) {
          setErrorMsg('Please add a Staff/Team member in Staff Book first.');
          setSaving(false);
          return;
        }
        await addPeshgiAdvance({
          personId: member.id,
          personName: member.personName,
          role: member.role,
          amount: amt,
          paymentMethod: paymentMode,
          dateKey,
          note: note.trim() || 'Peshgi Advance',
        });
      } else {
        await addManualCashbookEntry({
          direction: 'in',
          amount: amt,
          paymentMode,
          category: 'cash_in',
          dateKey,
          note: note.trim() || 'Other Cash In',
          receiptImage,
        });
      }

      resetForm();
      setOpen(false);
      await onSaved();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save entry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {/* Single Fast Floating Action Button (+) */}
      <button
        type="button"
        onClick={() => {
          resetForm();
          setOpen(true);
        }}
        className="fixed bottom-5 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-[#16A34A] text-white shadow-lg shadow-emerald-600/30 hover:bg-green-700 active:scale-95 transition"
        aria-label={t.quickEntry}
        title={t.quickEntry}
      >
        <Plus className="h-7 w-7 stroke-[2.5]" />
      </button>

      {/* Fast Bottom Sheet Modal */}
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t.quickEntry}
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-white p-5 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">{t.quickEntry}</h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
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

            {/* 1. Amount First (Auto-Focused) */}
            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg font-bold text-slate-400">
                Rs
              </span>
              <input
                ref={amountRef}
                type="number"
                inputMode="numeric"
                min={1}
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className={`w-full rounded-2xl border-2 bg-slate-50 py-4 pl-12 pr-4 text-3xl font-extrabold tabular-nums focus:bg-white focus:outline-none ${
                  isInflow
                    ? 'border-emerald-200 text-[#16A34A] focus:border-[#16A34A]'
                    : 'border-red-200 text-[#DC2626] focus:border-[#DC2626]'
                }`}
              />
            </div>

            {/* 2. Transaction Type Chips */}
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                Transaction Type
              </p>
              <div className="flex flex-wrap gap-2">
                {ACTION_TYPES.map((a) => {
                  const selected = actionType === a.id;
                  const activeBg =
                    a.direction === 'in'
                      ? 'border-[#16A34A] bg-[#16A34A] text-white'
                      : 'border-[#DC2626] bg-[#DC2626] text-white';
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        setActionType(a.id);
                        setErrorMsg('');
                      }}
                      className={`min-h-[36px] rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        selected
                          ? activeBg
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {lang === 'ur' ? a.ur : a.en}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Mandatory Payment Mode */}
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                Payment Mode
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {PAYMENT_MODES.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setPaymentMode(m.value)}
                    className={`min-h-[40px] rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
                      paymentMode === m.value
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {lang === 'ur' ? m.ur : m.en}
                  </button>
                ))}
              </div>
            </div>

            {/* 4. Contextual Details */}
            {actionType === 'sale_in' && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSalesChannel('offline_dukaan')}
                  className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-bold ${
                    salesChannel === 'offline_dukaan'
                      ? 'border-[#16A34A] bg-emerald-50 text-[#16A34A]'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  Offline Shop (Dukaan)
                </button>
                <button
                  type="button"
                  onClick={() => setSalesChannel('mandi_phadi')}
                  className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-bold ${
                    salesChannel === 'mandi_phadi'
                      ? 'border-[#16A34A] bg-emerald-50 text-[#16A34A]'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  Mandi Stall (Phadi)
                </button>
              </div>
            )}

            {actionType === 'expense_out' && (
              <div className="flex flex-wrap gap-1.5">
                {EXPENSE_CATEGORY_OPTIONS.map((cat) => (
                  <button
                    key={cat.value}
                    type="button"
                    onClick={() => setExpenseCategory(cat.value)}
                    className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                      expenseCategory === cat.value
                        ? 'border-[#DC2626] bg-red-50 text-[#DC2626]'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {lang === 'ur' ? cat.ur : cat.en}
                  </button>
                ))}
              </div>
            )}

            {(actionType === 'mandi_purchase' || actionType === 'supplier_payment') && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Mandi Supplier / Aarhti
                  </label>
                  <select
                    value={selectedSupplierId || suppliers[0]?.id || ''}
                    onChange={(e) => setSelectedSupplierId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-[#16A34A] focus:outline-none"
                  >
                    {suppliers.length === 0 ? (
                      <option value="">No suppliers added yet</option>
                    ) : (
                      suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} (Bal: Rs {Math.round(s.balance).toLocaleString('en-PK')})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {actionType === 'mandi_purchase' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Maal / Item Name
                      </label>
                      <input
                        type="text"
                        value={vegetableName}
                        onChange={(e) => setVegetableName(e.target.value)}
                        placeholder="e.g. Aloo, Piyaz"
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Paid Now (blank = full paid)
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={paidNow}
                        onChange={(e) => setPaidNow(e.target.value)}
                        placeholder="Full Paid"
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {actionType === 'customer_vasooli' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Select Customer
                </label>
                <select
                  value={selectedCustomerIdx || '0'}
                  onChange={(e) => setSelectedCustomerIdx(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-[#16A34A] focus:outline-none"
                >
                  {pendingCustomers.length === 0 ? (
                    <option value="">No pending customer udhaar</option>
                  ) : (
                    pendingCustomers.map((c, idx) => (
                      <option key={`${c.phone}_${idx}`} value={String(idx)}>
                        {c.name} — Due Rs {Math.round(c.balance).toLocaleString('en-PK')}
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            {actionType === 'staff_peshgi' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Select Staff / Partner
                </label>
                <select
                  value={selectedStaffId || staffMembers[0]?.id || ''}
                  onChange={(e) => setSelectedStaffId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-[#16A34A] focus:outline-none"
                >
                  {staffMembers.length === 0 ? (
                    <option value="">No staff members added yet</option>
                  ) : (
                    staffMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.personName} ({m.role})
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            {/* Date, Note & Optional Photo */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Date</label>
                <input
                  type="date"
                  value={dateKey}
                  onChange={(e) => setDateKey(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Note</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Short note..."
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            {actionType !== 'staff_peshgi' && (
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer">
                  <Camera className="h-4 w-4 text-slate-500" />
                  {receiptImage ? 'Change Photo' : t.attachBill}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
                {receiptImage && (
                  <div className="flex items-center gap-2">
                    <img
                      src={receiptImage}
                      alt="Bill preview"
                      className="h-10 w-10 rounded-lg object-cover border border-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => setReceiptImage('')}
                      className="text-xs font-semibold text-[#DC2626]"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className={`w-full min-h-[48px] rounded-xl py-3 text-sm font-extrabold text-white transition disabled:opacity-60 ${
                isInflow ? 'bg-[#16A34A] hover:bg-green-700' : 'bg-[#DC2626] hover:bg-red-700'
              }`}
            >
              {saving ? t.saving : t.saveEntry}
            </button>
          </form>
        </div>
      )}
    </>
  );
};
