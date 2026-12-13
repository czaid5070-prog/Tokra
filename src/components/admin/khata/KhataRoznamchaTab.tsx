import React, { useMemo, useState } from 'react';
import {
  Building2,
  Camera,
  Loader2,
  Plus,
  Receipt,
  ShoppingBag,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import {
  addBankTransfer,
  addChannelSale,
  addExpense,
  addPurchaseAndUpdateSupplier,
  deleteBankTransfer,
  deleteChannelSale,
  deleteExpense,
  recomputeAndSaveDailySummary,
  saveSupplier,
} from '../../../lib/apiService';
import type {
  BankTransfer,
  ChannelSale,
  Expense,
  ExpenseCategory,
  PaymentChannel,
  Purchase,
  Supplier,
} from '../../../types';
import { calculateRemainingUdhaar, formatRs } from '../../../utils/calculations';
import { compressImageFile } from '../../../utils/imageCompress';
import { VisibleDateField } from '../AdminSalesProfit';
import { ChannelPillToggle } from './KhataQuickActionSheet';

export interface KhataRoznamchaTabProps {
  todayKey: string;
  purchases: Purchase[];
  suppliers: Supplier[];
  channelSales: ChannelSale[];
  expenses: Expense[];
  bankTransfers: BankTransfer[];
  onRefresh: (statusMessage?: string) => Promise<void>;
  onError: (msg: string) => void;
}

type RoznamchaFormId = 'mandi' | 'naqad' | 'expense' | 'bank';
type RoznamchaFilterId = 'all' | 'mandi' | 'naqad' | 'expense' | 'bank';

const EXPENSE_CATEGORIES: { value: ExpenseCategory; label: string }[] = [
  { value: 'mazdoori', label: 'Mazdoori / Load' },
  { value: 'phadi_kiraya', label: 'Phadi Kiraya' },
  { value: 'petrol', label: 'Petrol' },
  { value: 'packing', label: 'Packing / Bags' },
  { value: 'dukaan_bill', label: 'Dukaan Bill' },
  { value: 'other', label: 'Other' },
];

function getExpenseCategoryLabel(cat: ExpenseCategory): string {
  const found = EXPENSE_CATEGORIES.find((c) => c.value === cat);
  if (found) return found.label;
  if (cat === 'rider_salary') return 'Rider Salary';
  if (cat === 'mobile_load') return 'Mobile Load';
  return 'Other';
}

export const KhataRoznamchaTab: React.FC<KhataRoznamchaTabProps> = ({
  todayKey,
  purchases,
  suppliers,
  channelSales,
  expenses,
  bankTransfers,
  onRefresh,
  onError,
}) => {
  const [activeForm, setActiveForm] = useState<RoznamchaFormId>('mandi');
  const [feedFilter, setFeedFilter] = useState<RoznamchaFilterId>('all');
  const [saving, setSaving] = useState(false);

  // 1. Mandi Maal Khareed form
  const [supplierName, setSupplierName] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [maalDetails, setMaalDetails] = useState('');
  const [mandiDate, setMandiDate] = useState(todayKey);
  const [mandiTotalBill, setMandiTotalBill] = useState('');
  const [mandiPaidNow, setMandiPaidNow] = useState('');
  const [mandiMethod, setMandiMethod] = useState<PaymentChannel>('cash');
  const [mandiReceiptUrl, setMandiReceiptUrl] = useState('');
  const [compressingPhoto, setCompressingPhoto] = useState(false);

  // 2. Dukaan / Phadi Naqad Sale form
  const [naqadDate, setNaqadDate] = useState(todayKey);
  const [dukaanCash, setDukaanCash] = useState('');
  const [phadiCash, setPhadiCash] = useState('');
  const [naqadMethod, setNaqadMethod] = useState<PaymentChannel>('cash');
  const [naqadNote, setNaqadNote] = useState('');

  // 3. Daily Expense form
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('mazdoori');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(todayKey);
  const [expMethod, setExpMethod] = useState<PaymentChannel>('cash');
  const [expNote, setExpNote] = useState('');

  // 4. Business Bank Deposit form (+ Bank Mein Paisa Dalwaya — internal transfer, NOT an expense)
  const [bankAmount, setBankAmount] = useState('');
  const [bankDate, setBankDate] = useState(todayKey);
  const [bankNote, setBankNote] = useState('');

  const remainingMandiUdhaar = useMemo(() => {
    const tot = Number(mandiTotalBill) || 0;
    const paid = Number(mandiPaidNow) || 0;
    return calculateRemainingUdhaar(tot, paid);
  }, [mandiTotalBill, mandiPaidNow]);

  const handleReceiptPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressingPhoto(true);
    try {
      const dataUrl = await compressImageFile(file, 720, 0.72);
      setMandiReceiptUrl(dataUrl);
    } catch {
      onError('Could not process receipt photo. Try another image.');
    } finally {
      setCompressingPhoto(false);
    }
  };

  const handleSaveMandiPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSupplier = supplierName.trim();
    const total = Math.round(Number(mandiTotalBill));
    const paid = Math.round(Number(mandiPaidNow || 0));
    if (!cleanSupplier) {
      onError('Please enter Supplier Name.');
      return;
    }
    if (!Number.isFinite(total) || total <= 0) {
      onError('Please enter a valid Total Bill Amount.');
      return;
    }
    if (!Number.isFinite(paid) || paid < 0 || paid > total) {
      onError('Paid Now must be between 0 and Total Bill.');
      return;
    }

    setSaving(true);
    onError('');
    try {
      const existing = suppliers.find(
        (s) => s.name.trim().toLowerCase() === cleanSupplier.toLowerCase()
      );
      let supplierId = existing?.id;
      if (!supplierId) {
        supplierId = `sup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await saveSupplier(supplierId, {
          name: cleanSupplier,
          phone: supplierPhone.trim(),
          mandiLocation: 'Arifwala Mandi',
          totalBought: 0,
          totalPaid: 0,
          balance: 0,
        });
      }

      const purchaseId = `pur_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const itemLabel = maalDetails.trim() || 'Mandi Maal';
      await addPurchaseAndUpdateSupplier(purchaseId, {
        supplierId,
        supplierName: cleanSupplier,
        dateKey: mandiDate || todayKey,
        vegetableName: itemLabel,
        productId: '',
        kgBought: 1,
        ratePerKg: total,
        totalAmount: total,
        amountPaidNow: paid,
        paymentMethod: mandiMethod,
        note: mandiReceiptUrl ? `${itemLabel} (Parchi attached)` : itemLabel,
      });
      void recomputeAndSaveDailySummary(mandiDate || todayKey).catch(() => {});

      setSupplierName('');
      setSupplierPhone('');
      setMaalDetails('');
      setMandiTotalBill('');
      setMandiPaidNow('');
      setMandiReceiptUrl('');
      await onRefresh(`Mandi purchase saved (${cleanSupplier} · ${formatRs(total)}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save Mandi purchase.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveNaqadSale = async (e: React.FormEvent) => {
    e.preventDefault();
    const dukaanAmt = Math.round(Number(dukaanCash || 0));
    const phadiAmt = Math.round(Number(phadiCash || 0));
    if (dukaanAmt <= 0 && phadiAmt <= 0) {
      onError('Enter Dukaan Cash Sale and/or Phadi Cash Sale amount.');
      return;
    }
    if (dukaanAmt < 0 || phadiAmt < 0) {
      onError('Cash sale amounts must be positive.');
      return;
    }
    setSaving(true);
    onError('');
    try {
      const dateKey = naqadDate || todayKey;
      const note = naqadNote.trim();
      if (dukaanAmt > 0) {
        await addChannelSale({
          channel: 'offline_dukaan',
          amount: dukaanAmt,
          dateKey,
          paymentMethod: naqadMethod,
          note: note || 'Dukaan Naqad Sale',
        });
      }
      if (phadiAmt > 0) {
        await addChannelSale({
          channel: 'mandi_phadi',
          amount: phadiAmt,
          dateKey,
          paymentMethod: naqadMethod,
          note: note || 'Phadi Naqad Sale',
        });
      }
      void recomputeAndSaveDailySummary(dateKey).catch(() => {});
      setDukaanCash('');
      setPhadiCash('');
      setNaqadNote('');
      await onRefresh(`Naqad sale saved (${formatRs(dukaanAmt + phadiAmt)}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save Naqad sale.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Math.round(Number(expAmount));
    if (!Number.isFinite(amount) || amount <= 0) {
      onError('Please enter a valid expense amount.');
      return;
    }
    setSaving(true);
    onError('');
    try {
      const dateKey = expDate || todayKey;
      const id = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await addExpense(id, {
        dateKey,
        category: expCategory,
        amount,
        paymentMethod: expMethod,
        note: expNote.trim(),
        receiptImage: '',
      });
      void recomputeAndSaveDailySummary(dateKey).catch(() => {});
      setExpAmount('');
      setExpNote('');
      await onRefresh(
        `Daily expense saved (${getExpenseCategoryLabel(expCategory)} · ${formatRs(amount)}).`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save daily expense.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBankTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Math.round(Number(bankAmount));
    if (!Number.isFinite(amount) || amount <= 0) {
      onError('Please enter a valid deposit amount.');
      return;
    }
    setSaving(true);
    onError('');
    try {
      await addBankTransfer({
        amount,
        dateKey: bankDate || todayKey,
        note: bankNote.trim() || 'Galla deposit to Tokra Business Bank (Daily Cash Flow)',
      });
      setBankAmount('');
      setBankNote('');
      await onRefresh(
        `Bank deposit logged (${formatRs(amount)} shifted Galla → Bank Cash Flow, NOT an expense).`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to log bank deposit.');
    } finally {
      setSaving(false);
    }
  };

  // Unified chronological feed
  const feedItems = useMemo(() => {
    type FeedEntry = {
      id: string;
      kind: Exclude<RoznamchaFilterId, 'all'>;
      dateKey: string;
      title: string;
      subtitle: string;
      amount: number;
      badge: string;
      badgeTone: string;
      channelLabel?: string;
      canDelete: boolean;
      rawId: string;
    };

    const list: FeedEntry[] = [];

    if (feedFilter === 'all' || feedFilter === 'mandi') {
      for (const p of purchases) {
        const remUdhaar = calculateRemainingUdhaar(p.totalAmount, p.amountPaidNow);
        list.push({
          id: `pur:${p.id}`,
          kind: 'mandi',
          dateKey: p.dateKey,
          title: p.supplierName,
          subtitle: `${p.vegetableName || p.note || 'Mandi Maal'} · Paid ${formatRs(p.amountPaidNow)}${
            remUdhaar > 0 ? ` · Udhaar +${formatRs(remUdhaar)}` : ''
          }`,
          amount: p.totalAmount,
          badge: 'Mandi Maal',
          badgeTone: 'bg-amber-50 text-amber-900',
          channelLabel: p.paymentMethod === 'bank' ? 'Bank Cash Flow' : 'Galla Cash',
          canDelete: false,
          rawId: p.id,
        });
      }
    }

    if (feedFilter === 'all' || feedFilter === 'naqad') {
      for (const s of channelSales) {
        list.push({
          id: `cs:${s.id}`,
          kind: 'naqad',
          dateKey: s.dateKey,
          title: s.channel === 'mandi_phadi' ? 'Phadi Naqad Sale' : 'Dukaan Naqad Sale',
          subtitle: s.note || 'Pure cash sale',
          amount: s.amount,
          badge: s.channel === 'mandi_phadi' ? 'Phadi Sale' : 'Dukaan Sale',
          badgeTone: 'bg-emerald-50 text-[#1B7F4B]',
          channelLabel: s.paymentMethod === 'bank' ? 'Bank Cash Flow' : 'Galla Cash',
          canDelete: true,
          rawId: s.id,
        });
      }
    }

    if (feedFilter === 'all' || feedFilter === 'expense') {
      for (const ex of expenses) {
        list.push({
          id: `exp:${ex.id}`,
          kind: 'expense',
          dateKey: ex.dateKey,
          title: getExpenseCategoryLabel(ex.category),
          subtitle: ex.note || 'Daily operating expense',
          amount: ex.amount,
          badge: 'Expense',
          badgeTone: 'bg-rose-50 text-rose-700',
          channelLabel: ex.paymentMethod === 'bank' ? 'Bank Cash Flow' : 'Galla Cash',
          canDelete: true,
          rawId: ex.id,
        });
      }
    }

    if (feedFilter === 'all' || feedFilter === 'bank') {
      for (const bt of bankTransfers) {
        list.push({
          id: `bt:${bt.id}`,
          kind: 'bank',
          dateKey: bt.dateKey,
          title: 'Bank Mein Paisa Dalwaya',
          subtitle: bt.note || 'Internal transfer: Galla → Business Bank Cash Flow (Not Expense)',
          amount: bt.amount,
          badge: 'Bank Deposit',
          badgeTone: 'bg-sky-50 text-sky-800',
          channelLabel: 'Galla → Bank',
          canDelete: true,
          rawId: bt.id,
        });
      }
    }

    return list
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.id.localeCompare(a.id))
      .slice(0, 60);
  }, [purchases, channelSales, expenses, bankTransfers, feedFilter]);

  const handleDeleteEntry = async (kind: Exclude<RoznamchaFilterId, 'all'>, rawId: string) => {
    setSaving(true);
    onError('');
    try {
      if (kind === 'naqad') await deleteChannelSale(rawId);
      else if (kind === 'expense') await deleteExpense(rawId);
      else if (kind === 'bank') await deleteBankTransfer(rawId);
      await onRefresh('Entry deleted.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to delete entry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="khata-roznamcha-tab">
      {/* 4 Daily Entry Type Switcher Buttons */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="tablist" aria-label="Daily entry type">
        {(
          [
            { id: 'mandi', label: '+ Mandi Maal', icon: ShoppingBag },
            { id: 'naqad', label: '+ Naqad Sale', icon: Store },
            { id: 'expense', label: '+ Daily Expense', icon: Receipt },
            { id: 'bank', label: '+ Bank Deposit', icon: Building2 },
          ] as { id: RoznamchaFormId; label: string; icon: React.ComponentType<{ className?: string }> }[]
        ).map((btn) => {
          const Icon = btn.icon;
          const active = activeForm === btn.id;
          return (
            <button
              key={btn.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveForm(btn.id)}
              className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-colors ${
                active
                  ? 'bg-[#1B7F4B] text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200/70'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{btn.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Daily Entry Form */}
      <div className="pb-6 border-b border-gray-100">
        {activeForm === 'mandi' && (
          <form onSubmit={handleSaveMandiPurchase} className="space-y-3" data-testid="form-mandi-purchase">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-gray-900">Mandi Maal Khareed</h3>
              <span className="text-[11px] font-semibold text-gray-500">
                Unpaid balance auto-adds to Supplier Udhaar Khata
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="mandi-supplier" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Supplier Name *
                </label>
                <input
                  id="mandi-supplier"
                  list="tokra-suppliers-list"
                  type="text"
                  required
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="e.g. Haji Akram Aarhti"
                  className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm focus:outline-none focus:border-[#1B7F4B]"
                />
                <datalist id="tokra-suppliers-list">
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.name} />
                  ))}
                </datalist>
              </div>
              <div>
                <label htmlFor="mandi-details" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Maal Details
                </label>
                <input
                  id="mandi-details"
                  type="text"
                  value={maalDetails}
                  onChange={(e) => setMaalDetails(e.target.value)}
                  placeholder="Aloo 2 bori, Pyaz, Tamatar..."
                  className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm focus:outline-none focus:border-[#1B7F4B]"
                />
              </div>
              <div>
                <span className="block text-[11px] font-semibold text-gray-600 mb-1">Date</span>
                <VisibleDateField
                  ariaLabel="Mandi Purchase Date"
                  value={mandiDate}
                  placeholder="Select Date"
                  onChange={(v) => v && setMandiDate(v)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <div>
                <label htmlFor="mandi-total" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Total Bill (Rs.) *
                </label>
                <input
                  id="mandi-total"
                  type="number"
                  min={1}
                  required
                  value={mandiTotalBill}
                  onChange={(e) => setMandiTotalBill(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm font-semibold tabular-nums focus:outline-none focus:border-[#1B7F4B]"
                />
              </div>
              <div>
                <label htmlFor="mandi-paid" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Paid Now (Rs.)
                </label>
                <input
                  id="mandi-paid"
                  type="number"
                  min={0}
                  value={mandiPaidNow}
                  onChange={(e) => setMandiPaidNow(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm font-semibold tabular-nums focus:outline-none focus:border-[#1B7F4B]"
                />
              </div>
              <ChannelPillToggle value={mandiMethod} onChange={setMandiMethod} label="Paid From" />
              <div className="flex flex-col justify-end">
                <div className="h-10 px-3 rounded-xl bg-amber-50/70 flex items-center justify-between text-xs">
                  <span className="font-semibold text-amber-900">Supplier Udhaar</span>
                  <span className="font-extrabold text-amber-950 tabular-nums">
                    {formatRs(remainingMandiUdhaar)}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200/70 text-xs font-semibold text-gray-700 cursor-pointer">
                  <Camera className="w-3.5 h-3.5" />
                  <span>
                    {compressingPhoto ? 'Processing…' : mandiReceiptUrl ? 'Parchi Attached' : 'Attach Parchi Photo'}
                  </span>
                  <input type="file" accept="image/*" onChange={handleReceiptPhoto} className="hidden" />
                </label>
                {mandiReceiptUrl && (
                  <button
                    type="button"
                    onClick={() => setMandiReceiptUrl('')}
                    aria-label="Remove receipt photo"
                    className="p-1.5 rounded-lg bg-gray-100 text-gray-600 hover:text-rose-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] disabled:opacity-60 text-white text-xs font-bold transition-colors"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Save Mandi Purchase
              </button>
            </div>
          </form>
        )}

        {activeForm === 'naqad' && (
          <form onSubmit={handleSaveNaqadSale} className="space-y-3" data-testid="form-naqad-sale">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-gray-900">Dukaan / Phadi Naqad Sale</h3>
              <span className="text-[11px] font-semibold text-[#1B7F4B]">
                Cash or Bank transfer only — enter Customer Udhaar in Udhaar Khata
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <div>
                <span className="block text-[11px] font-semibold text-gray-600 mb-1">Date</span>
                <VisibleDateField
                  ariaLabel="Naqad Sale Date"
                  value={naqadDate}
                  placeholder="Select Date"
                  onChange={(v) => v && setNaqadDate(v)}
                />
              </div>
              <div>
                <label htmlFor="dukaan-cash-input" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Dukaan Sale (Rs.)
                </label>
                <input
                  id="dukaan-cash-input"
                  type="number"
                  min={0}
                  value={dukaanCash}
                  onChange={(e) => setDukaanCash(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm font-semibold tabular-nums focus:outline-none focus:border-[#1B7F4B]"
                />
              </div>
              <div>
                <label htmlFor="phadi-cash-input" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Phadi Sale (Rs.)
                </label>
                <input
                  id="phadi-cash-input"
                  type="number"
                  min={0}
                  value={phadiCash}
                  onChange={(e) => setPhadiCash(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm font-semibold tabular-nums focus:outline-none focus:border-[#1B7F4B]"
                />
              </div>
              <ChannelPillToggle value={naqadMethod} onChange={setNaqadMethod} label="Received Into" />
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-end">
              <div className="flex-1">
                <label htmlFor="naqad-note-input" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Note (Optional)
                </label>
                <input
                  id="naqad-note-input"
                  type="text"
                  value={naqadNote}
                  onChange={(e) => setNaqadNote(e.target.value)}
                  placeholder="Morning / Evening counter closing..."
                  className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm focus:outline-none focus:border-[#1B7F4B]"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Save Naqad Sale
              </button>
            </div>
          </form>
        )}

        {activeForm === 'expense' && (
          <form onSubmit={handleSaveExpense} className="space-y-3" data-testid="form-daily-expense">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-gray-900">Daily Operating Expense (Akhrajaat)</h3>
              <span className="text-[11px] font-semibold text-gray-500">
                Deducts from Net Business Profit &amp; selected Cash/Bank wallet
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <div>
                <label htmlFor="exp-cat" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Category *
                </label>
                <select
                  id="exp-cat"
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                  className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm font-semibold focus:outline-none focus:border-[#1B7F4B]"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="exp-amount" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Amount (Rs.) *
                </label>
                <input
                  id="exp-amount"
                  type="number"
                  min={1}
                  required
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm font-semibold tabular-nums focus:outline-none focus:border-[#1B7F4B]"
                />
              </div>
              <div>
                <span className="block text-[11px] font-semibold text-gray-600 mb-1">Date</span>
                <VisibleDateField
                  ariaLabel="Daily Expense Date"
                  value={expDate}
                  placeholder="Select Date"
                  onChange={(v) => v && setExpDate(v)}
                />
              </div>
              <ChannelPillToggle value={expMethod} onChange={setExpMethod} label="Paid From" />
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-end">
              <div className="flex-1">
                <label htmlFor="exp-note" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Note
                </label>
                <input
                  id="exp-note"
                  type="text"
                  value={expNote}
                  onChange={(e) => setExpNote(e.target.value)}
                  placeholder="Shopper bags, bike petrol, electricity bill..."
                  className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm focus:outline-none focus:border-[#1B7F4B]"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Save Daily Expense
              </button>
            </div>
          </form>
        )}

        {activeForm === 'bank' && (
          <form onSubmit={handleSaveBankTransfer} className="space-y-3" data-testid="form-bank-transfer">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-gray-900">
                + Bank Mein Paisa Dalwaya (Internal Transfer)
              </h3>
              <span className="text-[11px] font-bold text-sky-800 bg-sky-50 px-2.5 py-1 rounded-lg">
                NOT an Expense · Galla Cash (−) → Bank Cash Flow (+)
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="bank-amount" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Deposit Amount (Rs.) *
                </label>
                <input
                  id="bank-amount"
                  type="number"
                  min={1}
                  required
                  value={bankAmount}
                  onChange={(e) => setBankAmount(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm font-semibold tabular-nums focus:outline-none focus:border-[#1B7F4B]"
                />
              </div>
              <div>
                <span className="block text-[11px] font-semibold text-gray-600 mb-1">Date</span>
                <VisibleDateField
                  ariaLabel="Bank Transfer Date"
                  value={bankDate}
                  placeholder="Select Date"
                  onChange={(v) => v && setBankDate(v)}
                />
              </div>
              <div>
                <label htmlFor="bank-note" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Note
                </label>
                <input
                  id="bank-note"
                  type="text"
                  value={bankNote}
                  onChange={(e) => setBankNote(e.target.value)}
                  placeholder="Meezan / JazzCash deposit..."
                  className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm focus:outline-none focus:border-[#1B7F4B]"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-5 rounded-xl bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Save Bank Deposit
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Bottom Section: Detailed Chronological Roznamcha Feed */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
            Recent Roznamcha Activity Log
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'mandi', label: 'Mandi' },
                { id: 'naqad', label: 'Naqad Sales' },
                { id: 'expense', label: 'Expenses' },
                { id: 'bank', label: 'Bank Deposits' },
              ] as { id: RoznamchaFilterId; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFeedFilter(f.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                  feedFilter === f.id
                    ? 'bg-gray-900 text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200/70'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {feedItems.length === 0 ? (
          <p className="py-8 text-center text-xs text-gray-500">
            No daily entries recorded yet for this filter.
          </p>
        ) : (
          <div className="divide-y divide-gray-100">
            {feedItems.map((item) => (
              <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${item.badgeTone}`}>
                      {item.badge}
                    </span>
                    {item.channelLabel && (
                      <span className="px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-600 text-[10px] font-semibold">
                        {item.channelLabel}
                      </span>
                    )}
                    <span className="text-sm font-bold text-gray-900 truncate">{item.title}</span>
                    <span className="text-[11px] text-gray-400 tabular-nums">{item.dateKey}</span>
                  </div>
                  <p className="text-xs text-gray-500 truncate">{item.subtitle}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-extrabold text-gray-900 tabular-nums">
                    {formatRs(item.amount)}
                  </span>
                  {item.canDelete && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleDeleteEntry(item.kind, item.rawId)}
                      aria-label={`Delete ${item.title} ${item.dateKey}`}
                      className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
