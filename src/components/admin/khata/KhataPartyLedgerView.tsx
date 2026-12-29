import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Camera, FileText, MessageCircle, X } from 'lucide-react';
import type {
  CustomerCredit,
  CustomerCreditPayment,
  PaymentChannel,
  Purchase,
  Supplier,
  SupplierPayment,
} from '../../../types';
import {
  buildPartyChatLedger,
  buildWhatsAppUdhaarReminderUrl,
  getTodayDateKey,
  isWalkInCustomerPhone,
  type PartyChatEntry,
} from '../../../utils/calculations';
import {
  formatEntryTime,
  formatRs,
  formatShortDate,
  getPaymentMethodLabel,
  paymentModeTextClass,
} from '../../../utils/labels';
import { compressImageUpload } from '../../../utils/imageCompress';
import { ModalPortal, useBodyScrollLock } from '../../ui/ModalPortal';
import {
  addPurchaseAndUpdateSupplier,
  recordCustomerVasooli,
  recordSupplierPayment,
  saveCustomerCredit,
} from '../../../lib/apiService';
import { KhataStatementModal } from './KhataStatementModal';

export interface SelectedCustomerParty {
  kind: 'customer';
  key: string;
  name: string;
  phone: string;
  credits: CustomerCredit[];
  payments: CustomerCreditPayment[];
}

export interface SelectedSupplierParty {
  kind: 'supplier';
  supplier: Supplier;
  purchases: Purchase[];
  payments: SupplierPayment[];
}

export type SelectedParty = SelectedCustomerParty | SelectedSupplierParty;

interface KhataPartyLedgerViewProps {
  party: SelectedParty;
  initialDrawerSide?: 'gave' | 'got' | null;
  onBack: () => void;
  onSaved: () => Promise<void>;
}

const PAYMENT_MODES: { value: PaymentChannel; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank' },
];

export const KhataPartyLedgerView: React.FC<KhataPartyLedgerViewProps> = ({
  party,
  initialDrawerSide = null,
  onBack,
  onSaved,
}) => {
  const [drawerSide, setDrawerSide] = useState<'gave' | 'got' | null>(initialDrawerSide);
  const [amount, setAmount] = useState('');
  const [paidNow, setPaidNow] = useState('');
  const [itemName, setItemName] = useState('');
  const [kgBoughtInput, setKgBoughtInput] = useState('');
  const [ratePerKgInput, setRatePerKgInput] = useState('');
  const [note, setNote] = useState('');
  const [dateKey, setDateKey] = useState(getTodayDateKey());
  const [paymentMode, setPaymentMode] = useState<PaymentChannel>('cash');
  const [logToCashbook, setLogToCashbook] = useState(true);
  const [receiptImage, setReceiptImage] = useState('');
  const [optimizingPhoto, setOptimizingPhoto] = useState(false);
  const [photoSizeChip, setPhotoSizeChip] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [zoomImage, setZoomImage] = useState<string | null>(null);
  const [showStatement, setShowStatement] = useState(false);
  const amountInputRef = useRef<HTMLInputElement | null>(null);

  useBodyScrollLock(Boolean(drawerSide || zoomImage));

  useEffect(() => {
    if (drawerSide) {
      setTimeout(() => amountInputRef.current?.focus(), 60);
    }
  }, [drawerSide]);

  const partyName = party.kind === 'customer' ? party.name : party.supplier.name;
  const partyPhone = party.kind === 'customer' ? party.phone : party.supplier.phone;

  const ledgerEntries: PartyChatEntry[] = useMemo(() => {
    if (party.kind === 'customer') {
      const raw = [
        ...party.credits.map((c) => ({
          id: `cr_${c.id}`,
          dateKey: c.dateKey,
          createdAt: c.updatedAt,
          side: 'gave' as const,
          amount: Math.round(c.amountDue),
          note: c.note || (c.orderId ? 'Online Order' : 'Credit / Udhaar'),
          receiptImage: c.receiptImage,
        })),
        ...party.payments.map((p) => ({
          id: `cp_${p.id}`,
          dateKey: p.dateKey,
          createdAt: p.createdAt,
          side: 'got' as const,
          amount: Math.round(p.amount),
          paymentMode: p.paymentMethod,
          note: p.note || 'Payment Received',
          receiptImage: p.receiptImage,
        })),
      ];
      return buildPartyChatLedger(raw, 'customer');
    }

    const raw: {
      id: string;
      dateKey: string;
      createdAt?: unknown;
      side: 'gave' | 'got';
      amount: number;
      paymentMode?: PaymentChannel;
      note?: string;
      receiptImage?: string;
    }[] = [];

    for (const pur of party.purchases) {
      raw.push({
        id: `pur_${pur.id}`,
        dateKey: pur.dateKey,
        createdAt: pur.createdAt,
        side: 'got',
        amount: Math.round(pur.totalAmount),
        note: `${pur.vegetableName}${pur.kgBought > 0 ? ` (${pur.kgBought}kg)` : ''}${pur.note ? ` · ${pur.note}` : ''}`,
        receiptImage: pur.receiptImage,
      });
      if (pur.amountPaidNow > 0) {
        raw.push({
          id: `pur_paid_${pur.id}`,
          dateKey: pur.dateKey,
          createdAt: pur.createdAt,
          side: 'gave',
          amount: Math.round(pur.amountPaidNow),
          paymentMode: pur.paymentMethod || 'cash',
          note: `Paid with ${pur.vegetableName} bill`,
        });
      }
    }
    for (const sp of party.payments) {
      raw.push({
        id: `sp_${sp.id}`,
        dateKey: sp.dateKey,
        createdAt: sp.createdAt,
        side: 'gave',
        amount: Math.round(sp.amount),
        paymentMode: sp.paymentMethod || 'cash',
        note: sp.note || 'Payment to supplier',
        receiptImage: sp.receiptImage,
      });
    }
    return buildPartyChatLedger(raw, 'supplier');
  }, [party]);

  const closingBalance = useMemo(() => {
    if (party.kind === 'customer') {
      return party.credits.reduce((s, c) => s + Math.max(0, Math.round(c.balance)), 0);
    }
    return Math.round(party.supplier.balance);
  }, [party]);

  const whatsAppUrl =
    party.kind === 'customer' && closingBalance > 0 && partyPhone && !isWalkInCustomerPhone(partyPhone)
      ? buildWhatsAppUdhaarReminderUrl({
          customerName: partyName,
          phone: partyPhone,
          pendingAmount: closingBalance,
        })
      : '';

  const openDrawer = (side: 'gave' | 'got') => {
    setDrawerSide(side);
    setAmount('');
    setPaidNow('');
    setItemName('');
    setKgBoughtInput('');
    setRatePerKgInput('');
    setNote('');
    setDateKey(getTodayDateKey());
    setPaymentMode('cash');
    setLogToCashbook(true);
    setReceiptImage('');
    setPhotoSizeChip('');
    setErrorMsg('');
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!drawerSide) return;
    const amt = Math.round(Number(amount));
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg('Please enter a valid positive amount.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      if (party.kind === 'customer') {
        if (drawerSide === 'gave') {
          const creditId = `cc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          await saveCustomerCredit(creditId, {
            customerName: partyName,
            customerPhone: partyPhone || `walkin_${creditId.slice(-10)}`,
            channel: 'offline_dukaan',
            amountDue: amt,
            amountPaid: 0,
            balance: amt,
            note: note.trim() || 'Credit entry',
            receiptImage,
            dateKey,
          });
        } else {
          await recordCustomerVasooli({
            customerName: partyName,
            customerPhone: partyPhone,
            amount: amt,
            paymentMethod: paymentMode,
            dateKey,
            note: note.trim() || 'Customer payment received',
            receiptImage,
            logToCashbook,
          });
        }
      } else {
        if (drawerSide === 'gave') {
          const payId = `sp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          await recordSupplierPayment(
            payId,
            {
              supplierId: party.supplier.id,
              supplierName: party.supplier.name,
              dateKey,
              amount: amt,
              paymentMethod: paymentMode,
              note: note.trim() || 'Supplier payment',
              receiptImage,
            },
            party.supplier,
            logToCashbook
          );
        } else {
          const purId = `pur_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const paidNowNum = Math.max(0, Math.min(amt, Math.round(Number(paidNow) || 0)));
          const parsedKg = Number(kgBoughtInput);
          const parsedRate = Number(ratePerKgInput);
          const finalKg = Number.isFinite(parsedKg) && parsedKg > 0 ? Math.round(parsedKg * 100) / 100 : 1;
          const finalRate =
            Number.isFinite(parsedRate) && parsedRate > 0
              ? Math.round(parsedRate)
              : Math.round(amt / finalKg);
          await addPurchaseAndUpdateSupplier(purId, {
            dateKey,
            productId: '',
            vegetableName: itemName.trim() || 'Mandi Stock',
            kgBought: finalKg,
            ratePerKg: finalRate,
            totalAmount: amt,
            supplierId: party.supplier.id,
            supplierName: party.supplier.name,
            amountPaidNow: paidNowNum,
            paymentMethod: paymentMode,
            note: note.trim(),
            receiptImage,
          });
        }
      }
      setDrawerSide(null);
      await onSaved();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save entry.');
    } finally {
      setSaving(false);
    }
  };

  const isReceivable = party.kind === 'customer' ? closingBalance > 0 : closingBalance < 0;

  return (
    <div className="flex flex-col min-h-[72vh] bg-[#F8F6F0]">
      {/* Sticky Ledger Header (clears top Tokra navbar on mobile & desktop) */}
      <div className="sticky top-[80px] sm:top-[86px] z-20 flex items-center justify-between gap-2 border-b border-[#E4DFD3] bg-[#F8F6F0] py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#5B635D] hover:bg-[#F1EDE4]"
            aria-label="Back to parties"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h3 className="truncate text-sm sm:text-base font-bold text-[#1E2420]">{partyName}</h3>
            <p className="text-xs text-[#5B635D] tabular-nums truncate">
              {isWalkInCustomerPhone(partyPhone)
                ? 'Walk-in (no phone)'
                : partyPhone || (party.kind === 'supplier' ? 'Mandi Supplier' : 'Customer')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="text-right mr-1">
            <p
              className={`text-sm sm:text-base font-extrabold tabular-nums ${
                closingBalance === 0
                  ? 'text-[#5B635D]'
                  : isReceivable
                  ? 'text-[#2E7D32]'
                  : 'text-[#A63A3A]'
              }`}
            >
              {formatRs(Math.abs(closingBalance))}
            </p>
            <p className="text-[10px] font-semibold text-[#5B635D]">
              {closingBalance === 0 ? 'Settled' : isReceivable ? 'To Receive' : 'To Pay'}
            </p>
          </div>

          {whatsAppUrl && (
            <a
              href={whatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#EBF2EC] text-[#2E7D32]"
              title="Send WhatsApp Reminder"
              aria-label="Send WhatsApp Reminder"
            >
              <MessageCircle className="h-4 w-4" />
            </a>
          )}

          <button
            type="button"
            onClick={() => setShowStatement(true)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E4DFD3] text-[#5B635D] hover:border-[#2E7D32]"
            title="PDF / Print Statement"
            aria-label="PDF / Print Statement"
          >
            <FileText className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Chronological Ledger Timeline */}
      <div className="flex-1 overflow-y-auto py-4 space-y-3">
        {ledgerEntries.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-medium text-[#5B635D]">No transactions yet</p>
            <p className="mt-1 text-xs text-[#5B635D]">
              {party.kind === 'customer'
                ? 'Use Give Credit or Receive Payment below to record the first entry.'
                : 'Use Pay Supplier or Add Stock Bill below to record the first entry.'}
            </p>
          </div>
        ) : (
          ledgerEntries.map((entry) => {
            const isGave = entry.side === 'gave';
            const isGreen = party.kind === 'customer' ? !isGave : isGave;
            const label =
              party.kind === 'customer'
                ? isGave
                  ? 'Credit Given'
                  : 'Payment Received'
                : isGave
                ? 'Paid Supplier'
                : 'Stock Bill';

            return (
              <div
                key={entry.id}
                className={`flex flex-col ${isGave ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[84%] sm:max-w-[70%] rounded-2xl px-4 py-3 border ${
                    isGreen
                      ? 'bg-[#F8F6F0] border-[#2E7D32]/80'
                      : 'bg-[#F8F6F0] border-[#A63A3A]/80'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-4">
                    <span
                      className={`text-base sm:text-lg font-extrabold tabular-nums whitespace-nowrap ${
                        isGreen ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
                      }`}
                    >
                      {formatRs(entry.amount)}
                    </span>
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wide ${
                        isGreen ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
                      }`}
                    >
                      {label}
                    </span>
                  </div>

                  {entry.note && (
                    <p className="mt-1 text-xs text-[#5B635D] leading-relaxed break-words">
                      {entry.note}
                    </p>
                  )}

                  {entry.receiptImage && (
                    <button
                      type="button"
                      onClick={() => setZoomImage(entry.receiptImage || null)}
                      className="mt-2 group relative block overflow-hidden rounded-lg border border-[#E4DFD3]"
                    >
                      <img
                        src={entry.receiptImage}
                        alt="Bill attachment"
                        className="h-24 w-36 object-cover transition-transform group-hover:scale-105"
                      />
                    </button>
                  )}

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5B635D]">
                    <span>
                      {formatShortDate(entry.dateKey)}
                      {formatEntryTime(entry.createdAt) ? ` · ${formatEntryTime(entry.createdAt)}` : ''}
                    </span>
                    {entry.paymentMode && (
                      <span className={`font-semibold ${paymentModeTextClass(entry.paymentMode)}`}>
                        {getPaymentMethodLabel(entry.paymentMode)}
                      </span>
                    )}
                  </div>
                </div>

                <p className="mt-1 px-1 text-[11px] font-medium text-[#5B635D] tabular-nums">
                  Bal: {formatRs(Math.abs(entry.runningBalance))}
                </p>
              </div>
            );
          })
        )}
      </div>

      {/* Sticky Bottom Action Bar */}
      <div className="sticky bottom-0 z-20 grid grid-cols-2 gap-3 border-t border-[#E4DFD3] bg-[#F8F6F0] p-3">
        <button
          type="button"
          onClick={() => openDrawer('gave')}
          className="min-h-[48px] rounded-xl bg-[#A63A3A] px-4 py-3 text-xs sm:text-sm font-extrabold tracking-wide text-[#F8F6F0] hover:bg-[#8E2F2F] active:scale-[0.99] transition"
        >
          {party.kind === 'customer' ? 'Give Credit' : 'Pay Supplier'}
          <span className="block text-[10px] font-medium text-[#F8F6F0]/80 mt-0.5">
            {party.kind === 'customer' ? 'Add to Customer Udhaar' : 'Cash or Bank Payment'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => openDrawer('got')}
          className="min-h-[48px] rounded-xl bg-[#2E7D32] px-4 py-3 text-xs sm:text-sm font-extrabold tracking-wide text-[#F8F6F0] hover:bg-[#256628] active:scale-[0.99] transition"
        >
          {party.kind === 'customer' ? 'Receive Payment' : 'Add Stock Bill'}
          <span className="block text-[10px] font-medium text-[#F8F6F0]/80 mt-0.5">
            {party.kind === 'customer' ? 'Recovery (Cash or Bank)' : 'Mandi Credit Purchase'}
          </span>
        </button>
      </div>

      {/* Slide-Up Entry Modal */}
      {drawerSide && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-[#1E2420]/45 p-0 sm:p-4 tokra-backdrop-in no-print"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget && !saving) setDrawerSide(null);
            }}
          >
            <form
              onSubmit={handleSave}
              className="relative z-[10000] w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-[#F8F6F0] border border-[#E4DFD3] p-5 space-y-4 max-h-[90vh] overflow-y-auto tokra-sheet-in"
            >
            <div className="flex items-center justify-between">
              <div>
                <h4
                  className={`text-base font-extrabold ${
                    drawerSide === 'gave' ? 'text-[#A63A3A]' : 'text-[#2E7D32]'
                  }`}
                >
                  {party.kind === 'customer'
                    ? drawerSide === 'gave'
                      ? 'Give Credit'
                      : 'Receive Payment'
                    : drawerSide === 'gave'
                    ? 'Pay Supplier'
                    : 'Add Stock Bill'}{' '}
                  · {partyName}
                </h4>
                <p className="text-xs text-[#5B635D]">
                  {party.kind === 'customer'
                    ? drawerSide === 'gave'
                      ? 'Add udhaar balance to customer account'
                      : 'Record Cash or Bank payment received from customer'
                    : drawerSide === 'gave'
                    ? 'Record Cash or Bank payment to supplier'
                    : 'Record Mandi stock purchase bill'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerSide(null)}
                className="rounded-lg p-2 text-[#5B635D] hover:bg-[#F1EDE4] hover:text-[#1E2420]"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-[#F9EFEF] px-3.5 py-2.5 text-xs font-medium text-[#A63A3A]">
                {errorMsg}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#5B635D] mb-1">
                {party.kind === 'supplier' && drawerSide === 'got'
                  ? 'Total Bill Amount (Rs)'
                  : 'Amount (Rs)'}
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-bold text-[#5B635D]">
                  Rs
                </span>
                <input
                  ref={amountInputRef}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-xl border border-[#CFC8B8] bg-[#F1EDE4] py-3.5 pl-11 pr-4 text-2xl font-extrabold text-[#1E2420] tabular-nums focus:border-[#2E7D32] focus:bg-[#F8F6F0] focus:outline-none"
                />
              </div>
            </div>

            {party.kind === 'supplier' && drawerSide === 'got' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#5B635D] mb-1">
                      Stock / Item Details
                    </label>
                    <input
                      type="text"
                      value={itemName}
                      onChange={(e) => setItemName(e.target.value)}
                      placeholder="e.g. Potato, Onion, Tomato"
                      className="w-full rounded-xl border border-[#E4DFD3] px-3.5 py-2.5 text-sm focus:border-[#2E7D32] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B635D] mb-1">
                      Paid Now (Rs, optional)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      value={paidNow}
                      onChange={(e) => setPaidNow(e.target.value)}
                      placeholder="0 (Full Credit)"
                      className="w-full rounded-xl border border-[#E4DFD3] px-3.5 py-2.5 text-sm tabular-nums focus:border-[#2E7D32] focus:outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#5B635D] mb-1">
                      Quantity (kg)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0.1}
                      step="0.1"
                      value={kgBoughtInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        setKgBoughtInput(val);
                        const kg = Number(val);
                        const rate = Number(ratePerKgInput);
                        if (Number.isFinite(kg) && kg > 0 && Number.isFinite(rate) && rate > 0) {
                          setAmount(String(Math.round(kg * rate)));
                        }
                      }}
                      placeholder="e.g. 50"
                      className="w-full rounded-xl border border-[#E4DFD3] px-3.5 py-2.5 text-sm tabular-nums focus:border-[#2E7D32] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B635D] mb-1">
                      Rate / kg (Rs)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      value={ratePerKgInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRatePerKgInput(val);
                        const kg = Number(kgBoughtInput);
                        const rate = Number(val);
                        if (Number.isFinite(kg) && kg > 0 && Number.isFinite(rate) && rate > 0) {
                          setAmount(String(Math.round(kg * rate)));
                        }
                      }}
                      placeholder="e.g. 120"
                      className="w-full rounded-xl border border-[#E4DFD3] px-3.5 py-2.5 text-sm tabular-nums focus:border-[#2E7D32] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* 2-Account Payment Mode Selector (Cash | Bank ONLY) */}
            {(party.kind === 'customer' && drawerSide === 'got') ||
            party.kind === 'supplier' ? (
              <div>
                <label className="block text-xs font-semibold text-[#5B635D] mb-1.5">
                  Account / Mode
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {PAYMENT_MODES.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setPaymentMode(m.value)}
                      className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition ${
                        paymentMode === m.value
                          ? 'border-[#2E7D32] bg-[#2E7D32]/10 text-[#2E7D32]'
                          : 'border-[#E4DFD3] bg-[#F8F6F0] text-[#5B635D] hover:bg-[#F1EDE4]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#5B635D] mb-1">Date</label>
                <input
                  type="date"
                  value={dateKey}
                  onChange={(e) => setDateKey(e.target.value)}
                  className="w-full rounded-xl border border-[#E4DFD3] px-3.5 py-2.5 text-sm focus:border-[#2E7D32] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B635D] mb-1">Note</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional details..."
                  className="w-full rounded-xl border border-[#E4DFD3] px-3.5 py-2.5 text-sm focus:border-[#2E7D32] focus:outline-none"
                />
              </div>
            </div>

            {((party.kind === 'customer' && drawerSide === 'got') ||
              (party.kind === 'supplier' && drawerSide === 'gave')) && (
              <label className="flex items-center gap-2.5 rounded-xl bg-[#F1EDE4] px-3.5 py-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={logToCashbook}
                  onChange={(e) => setLogToCashbook(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#2E7D32]"
                />
                <span className="text-xs font-semibold text-[#5B635D]">
                  Sync automatically to Daily Activity &amp; {paymentMode === 'bank' ? 'Bank' : 'Cash'} Balance
                </span>
              </label>
            )}

            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <label className={`inline-flex items-center gap-2 rounded-xl border border-dashed border-[#CFC8B8] px-3.5 py-2.5 text-xs font-semibold text-[#5B635D] hover:bg-[#F1EDE4] cursor-pointer ${optimizingPhoto ? 'opacity-60 pointer-events-none' : ''}`}>
                  <Camera className="h-4 w-4 text-[#5B635D]" />
                  {optimizingPhoto
                    ? 'Optimizing photo...'
                    : receiptImage
                    ? 'Change Bill Photo'
                    : 'Attach Bill / Receipt Photo'}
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
                    className="h-14 w-14 rounded-lg border border-[#E4DFD3] object-cover"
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

            <button
              type="submit"
              disabled={saving || optimizingPhoto}
              className={`w-full min-h-[48px] rounded-xl py-3 text-sm font-extrabold text-[#F8F6F0] transition disabled:opacity-60 ${
                drawerSide === 'gave'
                  ? 'bg-[#A63A3A] hover:bg-[#8E2F2F]'
                  : 'bg-[#2E7D32] hover:bg-[#256628]'
              }`}
            >
              {saving ? 'Saving...' : 'Save Entry'}
            </button>
          </form>
        </div>
        </ModalPortal>
      )}

      {/* Fullscreen Photo Lightbox */}
      {zoomImage && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#1E2420]/80 p-4 tokra-backdrop-in no-print"
            onClick={() => setZoomImage(null)}
          >
            <button
              type="button"
              onClick={() => setZoomImage(null)}
              className="absolute z-[10000] right-4 top-4 rounded-full bg-[#F8F6F0]/15 p-2 text-[#F8F6F0] hover:bg-[#F8F6F0]/25"
              aria-label="Close image"
            >
              <X className="h-6 w-6" />
            </button>
            <img
              src={zoomImage}
              alt="Bill full preview"
              className="relative z-[10000] max-h-[85vh] max-w-full rounded-xl object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        </ModalPortal>
      )}

      {/* Printable / Save PDF Statement Modal */}
      {showStatement && (
        <KhataStatementModal
          partyName={partyName}
          partyPhone={partyPhone}
          partyRole={party.kind}
          entries={ledgerEntries}
          closingBalance={closingBalance}
          onClose={() => setShowStatement(false)}
        />
      )}
    </div>
  );
};
