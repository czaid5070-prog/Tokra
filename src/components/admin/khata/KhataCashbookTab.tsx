import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Camera,
  Image as ImageIcon,
  Trash2,
  X,
} from 'lucide-react';
import type { Language } from '../../../contexts/LanguageContext';
import type { CashbookDirection, CashbookEntry, PaymentChannel } from '../../../types';
import { getTodayDateKey } from '../../../utils/calculations';
import { compressImageFile } from '../../../utils/imageCompress';
import {
  addManualCashbookEntry,
  deleteManualCashbookEntry,
  fetchCashbook,
} from '../../../lib/apiService';
import {
  cashbookCategoryLabel,
  formatEntryTime,
  formatRs,
  formatShortDate,
  KHATA_TEXT,
  paymentModeLabel,
  paymentModeTextClass,
} from './khataI18n';

interface KhataCashbookTabProps {
  lang: Language;
  refreshSignal: number;
  onMutated: () => Promise<void>;
}

type DatePreset = 'today' | 'yesterday' | 'all' | 'custom';

function getYesterdayDateKey(): string {
  const today = getTodayDateKey();
  const [y, m, d] = today.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

const PAYMENT_MODES: { value: PaymentChannel; en: string; ur: string }[] = [
  { value: 'cash', en: 'Cash', ur: 'نقد کیش' },
  { value: 'bank', en: 'Bank', ur: 'بینک' },
  { value: 'jazzcash', en: 'JazzCash', ur: 'جاز کیش' },
  { value: 'easypaisa', en: 'Easypaisa', ur: 'ایزی پیسہ' },
];

export const KhataCashbookTab: React.FC<KhataCashbookTabProps> = ({
  lang,
  refreshSignal,
  onMutated,
}) => {
  const t = KHATA_TEXT[lang];
  const today = getTodayDateKey();
  const yesterday = getYesterdayDateKey();

  const [preset, setPreset] = useState<DatePreset>('today');
  const [customDate, setCustomDate] = useState(today);
  const [modeFilter, setModeFilter] = useState<PaymentChannel | ''>('');
  const [entries, setEntries] = useState<CashbookEntry[]>([]);
  const [cashIn, setCashIn] = useState(0);
  const [cashOut, setCashOut] = useState(0);
  const [loading, setLoading] = useState(true);
  const [zoomImage, setZoomImage] = useState<string | null>(null);

  // Quick manual Cash In / Cash Out modal
  const [manualDir, setManualDir] = useState<CashbookDirection | null>(null);
  const [amount, setAmount] = useState('');
  const [payMode, setPayMode] = useState<PaymentChannel>('cash');
  const [category, setCategory] = useState('other');
  const [partyName, setPartyName] = useState('');
  const [note, setNote] = useState('');
  const [receiptImage, setReceiptImage] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const activeDateKey = useMemo(() => {
    if (preset === 'today') return today;
    if (preset === 'yesterday') return yesterday;
    if (preset === 'custom') return customDate;
    return '';
  }, [preset, today, yesterday, customDate]);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetchCashbook({
        dateKey: activeDateKey || undefined,
        paymentMode: modeFilter || undefined,
      });
      setEntries(res.entries ?? []);
      setCashIn(res.cashIn ?? 0);
      setCashOut(res.cashOut ?? 0);
    } catch {
      setEntries([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDateKey, modeFilter, refreshSignal]);

  const netBalance = cashIn - cashOut;

  const openManual = (dir: CashbookDirection) => {
    setManualDir(dir);
    setAmount('');
    setPayMode('cash');
    setCategory(dir === 'in' ? 'cash_in' : 'other');
    setPartyName('');
    setNote('');
    setReceiptImage('');
    setErrorMsg('');
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      setReceiptImage(compressed);
    } catch {
      setErrorMsg('Could not process image.');
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualDir) return;
    const amt = Math.round(Number(amount));
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg('Enter a valid positive amount.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      await addManualCashbookEntry({
        direction: manualDir,
        amount: amt,
        paymentMode: payMode,
        category,
        dateKey: activeDateKey || today,
        partyName: partyName.trim(),
        note: note.trim() || (manualDir === 'in' ? 'Cash In' : 'Cash Out'),
        receiptImage,
      });
      setManualDir(null);
      await loadData();
      await onMutated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteManual = async (id: string) => {
    try {
      await deleteManualCashbookEntry(id);
      await loadData();
      await onMutated();
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-4">
      {/* Top 2-Box Summary Header + Net Line */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="grid grid-cols-2 divide-x divide-slate-100">
          <div className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {t.todayCashIn}
            </p>
            <p className="mt-1 text-xl sm:text-2xl font-extrabold text-[#16A34A] tabular-nums">
              {formatRs(cashIn)}
            </p>
          </div>
          <div className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {t.todayCashOut}
            </p>
            <p className="mt-1 text-xl sm:text-2xl font-extrabold text-[#DC2626] tabular-nums">
              {formatRs(cashOut)}
            </p>
          </div>
        </div>
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 text-xs">
          <span className="font-semibold text-slate-500">{t.netBalance}</span>
          <span
            className={`font-extrabold tabular-nums ${
              netBalance >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
            }`}
          >
            {netBalance >= 0 ? '+' : ''}
            {formatRs(netBalance)}
          </span>
        </div>
      </div>

      {/* Date Selector + Direct Cash In / Out CTAs */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'today', label: t.today },
              { id: 'yesterday', label: t.yesterday },
              { id: 'all', label: t.allDates },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPreset(item.id)}
              className={`min-h-[36px] rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                preset === item.id
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {item.label}
            </button>
          ))}
          <label className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600">
            <Calendar className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="date"
              value={customDate}
              onChange={(e) => {
                setCustomDate(e.target.value);
                setPreset('custom');
              }}
              className="bg-transparent text-xs font-semibold text-slate-700 focus:outline-none"
            />
          </label>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openManual('in')}
            className="min-h-[38px] rounded-xl bg-[#16A34A] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-green-700"
          >
            + {t.todayCashIn}
          </button>
          <button
            type="button"
            onClick={() => openManual('out')}
            className="min-h-[38px] rounded-xl bg-[#DC2626] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-red-700"
          >
            − {t.todayCashOut}
          </button>
        </div>
      </div>

      {/* Payment Mode Filter */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setModeFilter('')}
          className={`min-h-[32px] rounded-lg border px-2.5 py-1 text-xs font-semibold ${
            modeFilter === ''
              ? 'border-slate-800 bg-slate-800 text-white'
              : 'border-slate-200 bg-white text-slate-600'
          }`}
        >
          {t.filterAll}
        </button>
        {PAYMENT_MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            onClick={() => setModeFilter(m.value)}
            className={`min-h-[32px] rounded-lg border px-2.5 py-1 text-xs font-semibold ${
              modeFilter === m.value
                ? 'border-slate-800 bg-slate-800 text-white'
                : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            {lang === 'ur' ? m.ur : m.en}
          </button>
        ))}
      </div>

      {/* Chronological Cashbook Cards (Zero Horizontal Tables) */}
      <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading cashbook...</div>
        ) : entries.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-semibold text-slate-600">
              {lang === 'ur' ? 'اس تاریخ کا کوئی اندراج نہیں' : 'No cashbook entries for this date'}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Online deliveries, sales, expenses, vasooli, and staff payments auto-sync here.
            </p>
          </div>
        ) : (
          entries.map((entry) => {
            const isIn = entry.direction === 'in';
            return (
              <div
                key={entry.id}
                className="flex items-start justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/70"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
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
                      <p className="text-sm font-bold text-slate-900">
                        {cashbookCategoryLabel(entry.category, lang)}
                      </p>
                      {entry.partyName && (
                        <span className="text-xs font-medium text-slate-500">
                          · {entry.partyName}
                        </span>
                      )}
                    </div>
                    {entry.note && (
                      <p className="mt-0.5 text-xs text-slate-600 break-words">{entry.note}</p>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-400">
                      <span>
                        {formatShortDate(entry.dateKey)}
                        {formatEntryTime(entry.createdAt)
                          ? ` · ${formatEntryTime(entry.createdAt)}`
                          : ''}
                      </span>
                      <span className={`font-semibold ${paymentModeTextClass(entry.paymentMode)}`}>
                        {paymentModeLabel(entry.paymentMode, lang)}
                      </span>
                      {entry.sourceType !== 'manual' && (
                        <span className="text-[10px] text-slate-400">Auto-synced</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {entry.receiptImage && (
                    <button
                      type="button"
                      onClick={() => setZoomImage(entry.receiptImage || null)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                      title="View Bill Photo"
                    >
                      <ImageIcon className="h-4 w-4" />
                    </button>
                  )}

                  <div className="text-right">
                    <p
                      className={`text-sm sm:text-base font-extrabold tabular-nums ${
                        isIn ? 'text-[#16A34A]' : 'text-[#DC2626]'
                      }`}
                    >
                      {isIn ? '+' : '-'}
                      {formatRs(entry.amount)}
                    </p>
                  </div>

                  {entry.sourceType === 'manual' && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteManual(entry.id)}
                      className="rounded-lg p-1.5 text-slate-300 hover:bg-red-50 hover:text-[#DC2626]"
                      title="Delete manual entry"
                      aria-label="Delete manual entry"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Quick Manual Cash In / Out Modal */}
      {manualDir && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <form
            onSubmit={handleSaveManual}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h4
                className={`text-base font-extrabold ${
                  manualDir === 'in' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                }`}
              >
                {manualDir === 'in' ? `+ ${t.todayCashIn}` : `− ${t.todayCashOut}`}
              </h4>
              <button
                type="button"
                onClick={() => setManualDir(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-red-50 px-3.5 py-2 text-xs font-medium text-[#DC2626]">
                {errorMsg}
              </div>
            )}

            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-bold text-slate-400">
                Rs
              </span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                required
                autoFocus
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 py-3.5 pl-11 pr-4 text-2xl font-extrabold tabular-nums focus:border-[#16A34A] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {PAYMENT_MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setPayMode(m.value)}
                  className={`min-h-[38px] rounded-xl border px-2 py-1.5 text-xs font-bold ${
                    payMode === m.value
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  {lang === 'ur' ? m.ur : m.en}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={partyName}
                onChange={(e) => setPartyName(e.target.value)}
                placeholder="Party / Person (optional)"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Note / Details"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            </div>

            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-600 cursor-pointer">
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
                <button
                  type="button"
                  onClick={() => setReceiptImage('')}
                  className="text-xs font-semibold text-[#DC2626]"
                >
                  Remove
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={saving}
              className={`w-full min-h-[46px] rounded-xl py-3 text-sm font-extrabold text-white disabled:opacity-60 ${
                manualDir === 'in' ? 'bg-[#16A34A] hover:bg-green-700' : 'bg-[#DC2626] hover:bg-red-700'
              }`}
            >
              {saving ? t.saving : t.saveEntry}
            </button>
          </form>
        </div>
      )}

      {/* Bill Photo Lightbox */}
      {zoomImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setZoomImage(null)}
        >
          <button
            type="button"
            onClick={() => setZoomImage(null)}
            className="absolute right-4 top-4 rounded-full bg-white/15 p-2 text-white"
            aria-label="Close photo"
          >
            <X className="h-6 w-6" />
          </button>
          <img
            src={zoomImage}
            alt="Bill receipt"
            className="max-h-[85vh] max-w-full rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
