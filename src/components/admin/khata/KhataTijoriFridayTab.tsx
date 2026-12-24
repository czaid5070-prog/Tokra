import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Building2,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  HeartHandshake,
  Landmark,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type {
  CapitalTxType,
  PaymentChannel,
  TijoriWorkspaceSnapshot,
} from '../../../types';
import { getTodayDateKey } from '../../../utils/calculations';
import { formatRs, formatShortDate, getPaymentMethodLabel } from '../../../utils/labels';
import { compressImageFile } from '../../../utils/imageCompress';
import {
  addBankTransfer,
  createCapitalTransaction,
  deleteAllahFundEntry,
  deleteCapitalTransaction,
  recordSadqahGiven,
  settleFridayHisab,
} from '../../../lib/apiService';
import { KhataFridayReportModal } from './KhataFridayReportModal';

interface KhataTijoriFridayTabProps {
  workspace: TijoriWorkspaceSnapshot | null;
  onRefresh: () => Promise<void>;
}

type CapitalModalMode = CapitalTxType | null;
type PartnerDispositionChoice = 'payout' | 'reinvest' | 'carry_forward';

const PAYMENT_MODES: { value: PaymentChannel; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank' },
];

export const KhataTijoriFridayTab: React.FC<KhataTijoriFridayTabProps> = ({
  workspace,
  onRefresh,
}) => {
  const today = getTodayDateKey();

  // Capital modal state (STRICT BANK-ONLY — no Cash option)
  const [capitalModal, setCapitalModal] = useState<CapitalModalMode>(null);
  const [capPersonId, setCapPersonId] = useState('owner');
  const [capTitle, setCapTitle] = useState('');
  const [capAmt, setCapAmt] = useState('');
  const [capDate, setCapDate] = useState(today);
  const [capNote, setCapNote] = useState('');
  const [capReceipt, setCapReceipt] = useState('');
  const [capSaving, setCapSaving] = useState(false);
  const [capErr, setCapErr] = useState('');
  const [zoomReceipt, setZoomReceipt] = useState<string | null>(null);

  // Cash -> Bank quick transfer modal
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferAmt, setTransferAmt] = useState('');
  const [transferDate, setTransferDate] = useState(today);
  const [transferNote, setTransferNote] = useState('');
  const [transferSaving, setTransferSaving] = useState(false);
  const [transferErr, setTransferErr] = useState('');

  // Allah's Share (10% Sadqah / Charity) modal & history toggle
  const [showSadqahModal, setShowSadqahModal] = useState(false);
  const [showSadqahHistory, setShowSadqahHistory] = useState(false);
  const [sadqahAmt, setSadqahAmt] = useState('');
  const [sadqahMode, setSadqahMode] = useState<PaymentChannel>('cash');
  const [sadqahDate, setSadqahDate] = useState(today);
  const [sadqahNote, setSadqahNote] = useState('');
  const [sadqahSaving, setSadqahSaving] = useState(false);
  const [sadqahErr, setSadqahErr] = useState('');

  // Weekly Friday Settlement controls
  const [payoutMethod, setPayoutMethod] = useState<PaymentChannel>('cash');
  const [partnerDispositions, setPartnerDispositions] = useState<Record<string, PartnerDispositionChoice>>({});
  const [ownerQarzLoanId, setOwnerQarzLoanId] = useState('');
  const [ownerQarzAmt, setOwnerQarzAmt] = useState('');
  const [ownerQarzPayMode, setOwnerQarzPayMode] = useState<PaymentChannel>('cash');
  const [settlementNote, setSettlementNote] = useState('');
  const [settling, setSettling] = useState(false);
  const [confirmSettleFriday, setConfirmSettleFriday] = useState(false);
  const [settleSuccess, setSettleSuccess] = useState('');
  const [settleError, setSettleError] = useState('');
  const [showReport, setShowReport] = useState(false);

  // Destructive delete confirmations + error banner
  const [confirmDeleteAllahId, setConfirmDeleteAllahId] = useState<string | null>(null);
  const [confirmDeleteCapId, setConfirmDeleteCapId] = useState<string | null>(null);
  const [deletingActionId, setDeletingActionId] = useState<string | null>(null);
  const [tijoriToastError, setTijoriToastError] = useState('');

  const partnerAccounts = workspace?.partnerAccounts ?? [];
  const ownerAccount = useMemo(
    () => partnerAccounts.find((a) => a.role === 'owner') ?? null,
    [partnerAccounts]
  );
  const openLoans = useMemo(
    () => (workspace?.ownerLoans ?? []).filter((l) => l.remainingBalance > 0),
    [workspace?.ownerLoans]
  );

  // Selectable people for Capital transactions (Owner + all Partners)
  const equityPeople = useMemo(() => {
    const list: { personId: string; personName: string; role: 'owner' | 'partner'; runningBal: number }[] = [];
    for (const acc of partnerAccounts) {
      list.push({
        personId: acc.personId,
        personName: acc.personName,
        role: acc.role === 'owner' ? 'owner' : 'partner',
        runningBal: acc.currentRunningBalance,
      });
    }
    if (list.length === 0) {
      list.push({ personId: 'owner', personName: 'Me (Owner)', role: 'owner', runningBal: 0 });
    }
    return list;
  }, [partnerAccounts]);

  if (!workspace) {
    return (
      <div className="bg-white px-4 py-12 text-center text-sm text-slate-400">
        Loading Tijori &amp; Weekly Friday Settlement workspace...
      </div>
    );
  }

  const {
    cashInHand,
    bankBalance,
    businessReserveFund,
    allahFundBalance,
    allahEntries,
    totalInvestedCapital,
    totalCapitalPurchases,
    fridayHisab,
  } = workspace;

  const openCapitalModal = (mode: CapitalTxType) => {
    setCapitalModal(mode);
    setCapPersonId(equityPeople[0]?.personId || 'owner');
    setCapTitle('');
    setCapAmt('');
    setCapDate(today);
    setCapNote('');
    setCapReceipt('');
    setCapErr('');
  };

  const handleCapitalReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      setCapReceipt(compressed);
      setCapErr('');
    } catch {
      setCapErr('Could not process receipt photo. Try a smaller image.');
    }
  };

  const handleSaveCapital = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!capitalModal) return;
    const amt = Math.round(Number(capAmt));
    if (!Number.isFinite(amt) || amt <= 0) {
      setCapErr('Enter a valid positive amount.');
      return;
    }
    if (capitalModal === 'purchase' && !capTitle.trim()) {
      setCapErr('Enter an item / purchase title (e.g., Digital Weighing Scale, Shop Rack).');
      return;
    }
    const person = equityPeople.find((p) => p.personId === capPersonId) || equityPeople[0];
    setCapSaving(true);
    setCapErr('');
    try {
      await createCapitalTransaction({
        personId: person.personId,
        personName: person.personName,
        role: person.role,
        txType: capitalModal,
        amount: amt,
        paymentMethod: 'bank',
        dateKey: capDate,
        title: capitalModal === 'purchase' ? capTitle.trim() : undefined,
        note: capNote.trim(),
        receiptImageUrl: capitalModal === 'purchase' && capReceipt ? capReceipt : undefined,
      });
      setCapitalModal(null);
      await onRefresh();
    } catch (err) {
      setCapErr(err instanceof Error ? err.message : 'Failed to save capital transaction.');
    } finally {
      setCapSaving(false);
    }
  };

  const handleSaveTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.round(Number(transferAmt));
    if (!Number.isFinite(amt) || amt <= 0) {
      setTransferErr('Enter a valid positive amount.');
      return;
    }
    setTransferSaving(true);
    setTransferErr('');
    try {
      await addBankTransfer({
        amount: amt,
        dateKey: transferDate,
        note: transferNote.trim() || 'Cash to Bank Transfer',
      });
      setShowTransferModal(false);
      setTransferAmt('');
      setTransferNote('');
      await onRefresh();
    } catch (err) {
      setTransferErr(err instanceof Error ? err.message : 'Transfer failed.');
    } finally {
      setTransferSaving(false);
    }
  };

  const handleGiveSadqah = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.round(Number(sadqahAmt));
    if (!Number.isFinite(amt) || amt <= 0) {
      setSadqahErr('Enter a valid positive amount.');
      return;
    }
    if (amt > allahFundBalance) {
      setSadqahErr(`Available Allah's Share balance is ${formatRs(allahFundBalance)}.`);
      return;
    }
    setSadqahSaving(true);
    setSadqahErr('');
    try {
      await recordSadqahGiven({
        amount: amt,
        paymentMethod: sadqahMode,
        dateKey: sadqahDate,
        note: sadqahNote.trim() || 'Sadqah / Charity distribution',
      });
      setShowSadqahModal(false);
      setSadqahAmt('');
      setSadqahNote('');
      await onRefresh();
    } catch (err) {
      setSadqahErr(err instanceof Error ? err.message : 'Failed to record Sadqah distribution.');
    } finally {
      setSadqahSaving(false);
    }
  };

  const selectedQarzLoan = openLoans.find((l) => l.id === ownerQarzLoanId) || null;
  const maxQarzFromFriday = Math.max(
    0,
    Math.min(ownerAccount?.netPayableThisWeek ?? 0, selectedQarzLoan?.remainingBalance ?? 0)
  );
  const parsedQarzAmt = ownerQarzLoanId
    ? Math.max(0, Math.min(maxQarzFromFriday, Math.round(Number(ownerQarzAmt) || 0)))
    : 0;

  const handleSettleFriday = async () => {
    if (!fridayHisab || fridayHisab.split.netProfit <= 0) return;
    setSettling(true);
    setSettleError('');
    setSettleSuccess('');
    try {
      const dispMap: Record<string, PartnerDispositionChoice> = {};
      for (const acc of partnerAccounts) {
        dispMap[acc.personId] = partnerDispositions[acc.personId] || 'payout';
      }
      const ownerDisp = dispMap[ownerAccount?.personId || 'owner'] || 'payout';
      await settleFridayHisab({
        periodEnd: fridayHisab.periodEnd,
        ownerDisposition: ownerDisp === 'reinvest' ? 'investment_fund' : 'personal',
        ownerQarzRepayment: parsedQarzAmt,
        ownerQarzLoanId: parsedQarzAmt > 0 ? ownerQarzLoanId : undefined,
        ownerQarzPayMode,
        payoutMethod,
        partnerDispositions: dispMap,
        note: settlementNote.trim() || 'Weekly Friday Settlement',
      });
      setSettlementNote('');
      setOwnerQarzLoanId('');
      setOwnerQarzAmt('');
      setSettleSuccess('Weekly Friday settlement locked — 10% Reserve, 10% Allah’s Share & 80% Partner ledgers updated.');
      await onRefresh();
    } catch (err) {
      setSettleError(err instanceof Error ? err.message : 'Friday settlement failed.');
    } finally {
      setSettling(false);
    }
  };

  const totalPartnerPct = partnerAccounts.reduce((s, a) => s + a.sharePercent, 0);

  return (
    <div className="bg-white">
      {tijoriToastError && (
        <div className="mx-4 sm:mx-6 mt-3 flex items-center justify-between gap-2 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-[#DC2626]">
          <span>{tijoriToastError}</span>
          <button
            type="button"
            onClick={() => setTijoriToastError('')}
            className="text-red-500 hover:text-red-700"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {/* ================================================================= */}
      {/* SECTION 1: LIVE BUSINESS BALANCES (4 FLAT HAIRLINE ITEMS)         */}
      {/* ================================================================= */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3.5 border-b border-gray-100">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Live Business Balances
          </h3>
          <button
            type="button"
            onClick={() => {
              setShowTransferModal(true);
              setTransferAmt('');
              setTransferNote('');
              setTransferDate(today);
              setTransferErr('');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-gray-200"
          >
            <ArrowRightLeft className="h-3.5 w-3.5 text-blue-600" />
            Cash → Bank Transfer
          </button>
        </div>

        {/* Row 1: Cash in Hand & Bank Balance */}
        <div className="grid grid-cols-2 divide-x divide-gray-100 border-b border-gray-100">
          <div className="px-4 sm:px-6 py-4">
            <div className="flex items-center gap-1.5 text-slate-500">
              <Wallet className="h-4 w-4 text-[#16A34A] shrink-0" />
              <span className="text-xs font-semibold">Cash in Hand</span>
            </div>
            <p
              className={`mt-1.5 text-lg sm:text-2xl font-extrabold tabular-nums ${
                cashInHand >= 0 ? 'text-slate-900' : 'text-[#DC2626]'
              }`}
            >
              {formatRs(cashInHand)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">Physical Galla</p>
          </div>

          <div className="px-4 sm:px-6 py-4">
            <div className="flex items-center gap-1.5 text-slate-500">
              <Landmark className="h-4 w-4 text-blue-600 shrink-0" />
              <span className="text-xs font-semibold">Bank Balance</span>
            </div>
            <p
              className={`mt-1.5 text-lg sm:text-2xl font-extrabold tabular-nums ${
                bankBalance >= 0 ? 'text-slate-900' : 'text-[#DC2626]'
              }`}
            >
              {formatRs(bankBalance)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">Business Bank Account</p>
          </div>
        </div>

        {/* Row 2: 10% Business Reserve Fund & 10% Allah's Share (Sadqah) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-gray-100 border-b border-gray-100">
          <div className="px-4 sm:px-6 py-4">
            <div className="flex items-center gap-1.5 text-[#16A34A]">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span className="text-xs font-bold">10% Business Reserve Fund</span>
            </div>
            <p className="mt-1.5 text-lg sm:text-2xl font-extrabold text-[#16A34A] tabular-nums">
              {formatRs(businessReserveFund)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">Locked 10% weekly growth reserve</p>
          </div>

          <div className="px-4 sm:px-6 py-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-emerald-700">
                  <HeartHandshake className="h-4 w-4 shrink-0" />
                  <span className="text-xs font-bold">10% Allah&apos;s Share (Sadqah Fund)</span>
                </div>
                <p className="mt-1.5 text-lg sm:text-2xl font-extrabold text-emerald-700 tabular-nums">
                  {formatRs(allahFundBalance)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Auto 10% charity fund · Separate from operating expenses
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setShowSadqahModal(true);
                  setSadqahAmt('');
                  setSadqahMode('cash');
                  setSadqahDate(today);
                  setSadqahNote('');
                  setSadqahErr('');
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#16A34A] px-3 py-1.5 text-xs font-bold text-white hover:bg-green-700"
              >
                <HeartHandshake className="h-3.5 w-3.5" />
                Give / Distribute Sadqah
              </button>

              {allahEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSadqahHistory((v) => !v)}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-gray-200"
                >
                  History ({allahEntries.length})
                  {showSadqahHistory ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Expandable Flat Allah's Share History */}
        {showSadqahHistory && allahEntries.length > 0 && (
          <div className="bg-gray-50/60 border-b border-gray-100">
            <div className="px-4 sm:px-6 py-2.5 border-b border-gray-100">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Allah&apos;s Share (Sadqah) Ledger
              </p>
            </div>
            <div className="divide-y divide-gray-100">
              {allahEntries.slice(0, 15).map((entry) => {
                const isAdd = entry.entryType === 'friday_allocation';
                return (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-800 truncate">
                        {isAdd ? 'Weekly 10% Allocation' : 'Sadqah Distributed'}
                        {entry.note ? ` · ${entry.note}` : ''}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {formatShortDate(entry.dateKey)}
                        {!isAdd && entry.paymentMethod
                          ? ` · Paid via ${getPaymentMethodLabel(entry.paymentMethod)}`
                          : ' · Friday Settlement'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-extrabold tabular-nums ${
                          isAdd ? 'text-[#16A34A]' : 'text-[#DC2626]'
                        }`}
                      >
                        {isAdd ? '+' : '-'}
                        {formatRs(entry.amount)}
                      </span>
                      {!isAdd && (
                        confirmDeleteAllahId === entry.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingActionId === entry.id}
                              onClick={async () => {
                                setDeletingActionId(entry.id);
                                setTijoriToastError('');
                                try {
                                  await deleteAllahFundEntry(entry.id);
                                  setConfirmDeleteAllahId(null);
                                  await onRefresh();
                                } catch (err) {
                                  setTijoriToastError(
                                    err instanceof Error ? err.message : 'Failed to delete Sadqah entry.'
                                  );
                                } finally {
                                  setDeletingActionId(null);
                                }
                              }}
                              className="rounded bg-[#DC2626] px-2 py-0.5 text-[11px] font-bold text-white hover:bg-red-700 disabled:opacity-60"
                            >
                              {deletingActionId === entry.id ? '...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAllahId(null)}
                              className="rounded bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-gray-200"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteAllahId(entry.id)}
                            className="p-1 text-slate-400 hover:text-[#DC2626]"
                            aria-label="Delete Sadqah entry"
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
          </div>
        )}
      </section>

      {/* Slim Flat Section Divider Band */}
      <div className="h-1.5 bg-gray-100" />

      {/* ================================================================= */}
      {/* SECTION 2: INVESTMENT (STRICTLY BANK-ONLY CAPITAL MANAGEMENT)     */}
      {/* ================================================================= */}
      <section>
        <div className="flex flex-wrap items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-gray-100">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#16A34A] shrink-0" />
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                Investment (Bank-Only Capital)
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              100% Bank Account only · Separate from Galla cash flow &amp; weekly profit.
            </p>
          </div>

          <div className="flex items-center gap-5 shrink-0">
            {totalCapitalPurchases > 0 && (
              <div className="text-right">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Asset Purchases
                </p>
                <p className="text-base font-extrabold text-slate-700 tabular-nums">
                  {formatRs(totalCapitalPurchases)}
                </p>
              </div>
            )}
            <div className="text-left sm:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Invested Capital
              </p>
              <p className="text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums">
                {formatRs(totalInvestedCapital)}
              </p>
            </div>
          </div>
        </div>

        {/* 4 Flat Capital Actions (Strict Bank-Only) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 px-4 sm:px-6 py-3.5 border-b border-gray-100">
          <button
            type="button"
            onClick={() => openCapitalModal('in')}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#16A34A] px-3 py-2 text-xs font-bold text-white hover:bg-green-700"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>Add Fresh Investment</span>
          </button>
          <button
            type="button"
            onClick={() => openCapitalModal('reinvest')}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-[#16A34A] hover:bg-emerald-100"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            <span>Reinvest Profit</span>
          </button>
          <button
            type="button"
            onClick={() => openCapitalModal('purchase')}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
            <span>Buy / Spend from Investment</span>
          </button>
          <button
            type="button"
            onClick={() => openCapitalModal('out')}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-[#DC2626] hover:bg-red-100"
          >
            <span>Withdraw from Investment</span>
          </button>
        </div>

        {/* Per-Person Capital Breakdown (Flat Hairlines) */}
        {workspace.capitalByPerson.length > 0 && (
          <div className="divide-y divide-gray-100 border-b border-gray-100">
            {workspace.capitalByPerson.map((p) => (
              <div
                key={p.personId}
                className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 truncate">{p.personName}</p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    Fresh {formatRs(p.totalAdded)} · Reinvest {formatRs(p.totalReinvested)}
                    {p.totalWithdrawn > 0 ? ` · Withdrawn ${formatRs(p.totalWithdrawn)}` : ''}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-extrabold text-slate-900 tabular-nums">
                  {formatRs(p.netInvestedCapital)}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Capital Transaction Ledger (Flat Hairlines) */}
        {workspace.capitalTransactions.length > 0 && (
          <div>
            <div className="px-4 sm:px-6 py-2.5 border-b border-gray-100 bg-gray-50/60">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Investment Ledger (Bank Only)
              </p>
            </div>
            <div className="divide-y divide-gray-100">
              {workspace.capitalTransactions.slice(0, 12).map((tx) => {
                const isOut = tx.txType === 'out' || tx.txType === 'purchase';
                return (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">
                        {tx.txType === 'purchase' ? (
                          <>
                            {tx.title || 'Capital Purchase'} ·{' '}
                            <span className="text-slate-600">Spent from Investment</span>
                          </>
                        ) : (
                          <>
                            {tx.personName} ·{' '}
                            <span
                              className={
                                tx.txType === 'out'
                                  ? 'text-[#DC2626]'
                                  : tx.txType === 'reinvest'
                                  ? 'text-blue-700'
                                  : 'text-[#16A34A]'
                              }
                            >
                              {tx.txType === 'in'
                                ? 'Fresh Investment'
                                : tx.txType === 'reinvest'
                                ? 'Profit Reinvested'
                                : 'Capital Withdrawn'}
                            </span>
                          </>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {formatShortDate(tx.dateKey)}
                        {tx.txType === 'reinvest' ? ' · Internal Transfer' : ' · Bank'}
                        {tx.note ? ` · ${tx.note}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {tx.receiptImageUrl && (
                        <button
                          type="button"
                          onClick={() => setZoomReceipt(tx.receiptImageUrl || null)}
                          className="overflow-hidden rounded border border-gray-200"
                          aria-label="View capital purchase receipt"
                        >
                          <img
                            src={tx.receiptImageUrl}
                            alt="Receipt"
                            className="h-8 w-8 object-cover"
                          />
                        </button>
                      )}
                      <span
                        className={`font-extrabold tabular-nums ${
                          isOut ? 'text-[#DC2626]' : 'text-[#16A34A]'
                        }`}
                      >
                        {isOut ? '-' : '+'}
                        {formatRs(tx.amount)}
                      </span>
                      {confirmDeleteCapId === tx.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={deletingActionId === tx.id}
                            onClick={async () => {
                              setDeletingActionId(tx.id);
                              setTijoriToastError('');
                              try {
                                await deleteCapitalTransaction(tx.id);
                                setConfirmDeleteCapId(null);
                                await onRefresh();
                              } catch (err) {
                                setTijoriToastError(
                                  err instanceof Error ? err.message : 'Failed to delete capital transaction.'
                                );
                              } finally {
                                setDeletingActionId(null);
                              }
                            }}
                            className="rounded bg-[#DC2626] px-2 py-0.5 text-[11px] font-bold text-white hover:bg-red-700 disabled:opacity-60"
                          >
                            {deletingActionId === tx.id ? '...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCapId(null)}
                            className="rounded bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-gray-200"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCapId(tx.id)}
                          className="p-1 text-slate-400 hover:text-[#DC2626]"
                          aria-label={`Delete capital transaction for ${tx.title || tx.personName}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Slim Flat Section Divider Band */}
      <div className="h-1.5 bg-gray-100" />

      {/* ================================================================= */}
      {/* SECTION 3: WEEKLY FRIDAY SETTLEMENT (COMPLETE 100% SPLIT)         */}
      {/* ================================================================= */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-4 border-b border-gray-100">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
              Weekly Friday Settlement (100% Split)
            </h3>
            <p className="text-xs text-slate-500">
              Period: {formatShortDate(fridayHisab.periodStart)} – {formatShortDate(fridayHisab.periodEnd)} ·
              10% Reserve + 10% Allah&apos;s Share + {totalPartnerPct}% Team
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowReport(true)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-gray-200"
          >
            <FileText className="h-3.5 w-3.5" />
            Friday Report
          </button>
        </div>

        {/* Flat 4-Metric Weekly P&L Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-gray-100 border-b border-gray-100">
          <div className="px-4 py-3">
            <p className="text-[11px] font-medium text-slate-500">Combined Sales</p>
            <p className="mt-0.5 text-sm sm:text-base font-extrabold text-slate-900 tabular-nums">
              {formatRs(fridayHisab.combinedSales)}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11px] font-medium text-slate-500">Mandi Purchases</p>
            <p className="mt-0.5 text-sm sm:text-base font-extrabold text-[#DC2626] tabular-nums">
              -{formatRs(fridayHisab.mandiPurchases)}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11px] font-medium text-slate-500">Expenses &amp; Staff</p>
            <p className="mt-0.5 text-sm sm:text-base font-extrabold text-[#DC2626] tabular-nums">
              -{formatRs(fridayHisab.dailyExpenses + fridayHisab.staffSalaries)}
            </p>
          </div>
          <div className="px-4 py-3 bg-emerald-50/40">
            <p className="text-[11px] font-semibold text-[#16A34A]">Weekly Net Profit</p>
            <p
              className={`mt-0.5 text-sm sm:text-base font-extrabold tabular-nums ${
                fridayHisab.split.netProfit >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
              }`}
            >
              {formatRs(fridayHisab.split.netProfit)}
            </p>
          </div>
        </div>

        {/* Complete 100% Allocation Breakdown (10% Reserve + 10% Allah's Share + 80% Owner/Partners) */}
        <div className="divide-y divide-gray-100 border-b border-gray-100">
          <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 text-xs bg-emerald-50/30">
            <span className="font-bold text-[#16A34A]">
              10% Business Reserve Fund (Automatic)
            </span>
            <span className="font-extrabold text-[#16A34A] tabular-nums whitespace-nowrap shrink-0">
              {formatRs(fridayHisab.split.investmentFundShare)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 text-xs bg-emerald-50/20">
            <span className="font-bold text-emerald-700">
              10% Allah&apos;s Share — Sadqah / Charity Fund (Automatic)
            </span>
            <span className="font-extrabold text-emerald-700 tabular-nums whitespace-nowrap shrink-0">
              {formatRs(fridayHisab.split.allahFundShare)}
            </span>
          </div>

          {partnerAccounts.map((acc) => {
            const choice = partnerDispositions[acc.personId] || 'payout';
            return (
              <div
                key={`settle_${acc.personId}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 sm:px-6 py-3.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-slate-900">
                    {acc.personName} ({acc.sharePercent}%)
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    Prev {formatRs(acc.previousCarryForward)} + Share {formatRs(acc.weeklyProfitShare)} − Withdrawn{' '}
                    {formatRs(acc.withdrawalsThisWeek)} ={' '}
                    <strong
                      className={
                        acc.netPayableThisWeek > 0
                          ? 'text-[#16A34A]'
                          : acc.nextCarryForwardIfUnpaid < 0
                          ? 'text-[#DC2626]'
                          : 'text-slate-700'
                      }
                    >
                      Net Payable {formatRs(acc.netPayableThisWeek)}
                    </strong>
                  </p>
                  {acc.nextCarryForwardIfUnpaid < 0 && (
                    <p className="text-[11px] font-bold text-[#DC2626] tabular-nums">
                      Payable Rs 0 · Carries Forward {formatRs(acc.nextCarryForwardIfUnpaid)}
                    </p>
                  )}
                </div>

                {acc.netPayableThisWeek > 0 && (
                  <select
                    aria-label={`Settlement action for ${acc.personName}`}
                    value={choice}
                    onChange={(e) =>
                      setPartnerDispositions((prev) => ({
                        ...prev,
                        [acc.personId]: e.target.value as PartnerDispositionChoice,
                      }))
                    }
                    className="rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 shrink-0"
                  >
                    <option value="payout">Payout ({payoutMethod === 'bank' ? 'Bank' : 'Cash'})</option>
                    <option value="reinvest">Reinvest into Capital (Bank)</option>
                    <option value="carry_forward">Leave in Running Account</option>
                  </select>
                )}
              </div>
            );
          })}
        </div>

        {/* Owner-Only Qarz Deduction Option during Friday Settlement */}
        {openLoans.length > 0 && (ownerAccount?.netPayableThisWeek ?? 0) > 0 && (
          <div className="px-4 sm:px-6 py-4 bg-amber-50/40 border-b border-gray-100 space-y-3">
            <div>
              <p className="text-xs font-extrabold text-slate-900">
                Pay My Qarz from My Profit Share (Owner Only)
              </p>
              <p className="text-[11px] text-slate-600">
                Deducts strictly from your Owner net payable. Partner shares, 10% Reserve &amp; 10% Allah&apos;s Share are untouched.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                aria-label="Select Qarz to pay from Owner profit"
                value={ownerQarzLoanId}
                onChange={(e) => {
                  setOwnerQarzLoanId(e.target.value);
                  setOwnerQarzAmt('');
                }}
                className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
              >
                <option value="">Don&apos;t deduct Qarz this Friday</option>
                {openLoans.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.lenderName} (Bal: {formatRs(l.remainingBalance)})
                  </option>
                ))}
              </select>

              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={maxQarzFromFriday}
                disabled={!ownerQarzLoanId}
                value={ownerQarzAmt}
                onChange={(e) => setOwnerQarzAmt(e.target.value)}
                placeholder={ownerQarzLoanId ? `Max ${formatRs(maxQarzFromFriday)}` : 'Amount (Rs)'}
                className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold tabular-nums disabled:opacity-50"
              />

              <select
                aria-label="Qarz disbursement account"
                disabled={!ownerQarzLoanId}
                value={ownerQarzPayMode}
                onChange={(e) => setOwnerQarzPayMode(e.target.value as PaymentChannel)}
                className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 disabled:opacity-50"
              >
                <option value="cash">Pay Lender via Cash</option>
                <option value="bank">Pay Lender via Bank</option>
              </select>
            </div>
          </div>
        )}

        {/* Payout Mode + Note + Lock & Settle CTA */}
        <div className="px-4 sm:px-6 py-4 space-y-3 border-b border-gray-100">
          {settleSuccess && (
            <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-[#16A34A]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {settleSuccess}
            </div>
          )}
          {settleError && (
            <div className="rounded-lg bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-[#DC2626]">
              {settleError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="grid grid-cols-2 gap-1.5">
              {PAYMENT_MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setPayoutMethod(m.value)}
                  className={`min-h-[40px] rounded-lg px-2 py-1.5 text-xs font-bold ${
                    payoutMethod === m.value
                      ? 'bg-slate-900 text-white'
                      : 'bg-gray-100 text-slate-700 hover:bg-gray-200'
                  }`}
                >
                  Pay via {m.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={settlementNote}
              onChange={(e) => setSettlementNote(e.target.value)}
              placeholder="Friday settlement note (optional)"
              className="sm:col-span-2 rounded-lg border border-gray-200 px-3.5 py-2 text-xs"
            />
          </div>

          {confirmSettleFriday ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2.5">
              <p className="text-xs font-bold text-amber-950">
                Lock &amp; settle {formatRs(fridayHisab.split.netProfit)} weekly profit now? This permanently locks the Friday period, records partner payouts/reinvestments, and updates Galla/Bank balances.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={settling}
                  onClick={() => {
                    setConfirmSettleFriday(false);
                    void handleSettleFriday();
                  }}
                  className="flex-1 min-h-[42px] rounded-lg bg-[#16A34A] px-3 py-2 text-xs font-extrabold text-white hover:bg-green-700 disabled:opacity-50"
                >
                  {settling ? 'Settling...' : 'Confirm Lock & Settle'}
                </button>
                <button
                  type="button"
                  disabled={settling}
                  onClick={() => setConfirmSettleFriday(false)}
                  className="min-h-[42px] rounded-lg bg-white border border-gray-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={settling || fridayHisab.split.netProfit <= 0}
              onClick={() => setConfirmSettleFriday(true)}
              className="w-full min-h-[46px] rounded-lg bg-[#16A34A] py-3 text-sm font-extrabold text-white hover:bg-green-700 disabled:opacity-50"
            >
              {settling
                ? 'Settling...'
                : fridayHisab.split.netProfit <= 0
                ? 'No Positive Weekly Profit Yet to Settle'
                : 'Lock & Settle Weekly Friday'}
            </button>
          )}
        </div>

        {/* Past Locked Friday Settlements */}
        {fridayHisab.settlements.length > 0 && (
          <div>
            <div className="px-4 sm:px-6 py-2.5 border-b border-gray-100 bg-gray-50/60">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Past Locked Friday Settlements
              </p>
            </div>
            <div className="divide-y divide-gray-100">
              {fridayHisab.settlements.slice(0, 8).map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-800">
                      {formatShortDate(s.periodStart)} – {formatShortDate(s.periodEnd)}
                    </p>
                    <p className="text-[11px] text-slate-400 tabular-nums">
                      10% Reserve: {formatRs(s.investmentFundShare)} · 10% Allah&apos;s Share:{' '}
                      {formatRs(s.allahFundShare)}
                      {(s.ownerQarzRepayment ?? 0) > 0
                        ? ` · Qarz Paid: ${formatRs(s.ownerQarzRepayment || 0)}`
                        : ''}
                    </p>
                  </div>
                  <span className="font-extrabold text-[#16A34A] tabular-nums shrink-0">
                    {formatRs(s.netProfit)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* MODAL: GIVE / DISTRIBUTE SADQAH (CASH OR BANK)                    */}
      {/* ================================================================= */}
      {showSadqahModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Give / Distribute Sadqah"
        >
          <form
            onSubmit={handleGiveSadqah}
            className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  Give / Distribute Sadqah
                </h4>
                <p className="text-xs text-slate-500">
                  Available Allah&apos;s Share Balance: <strong>{formatRs(allahFundBalance)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSadqahModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-gray-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {sadqahErr && (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-[#DC2626]">
                {sadqahErr}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Amount (Rs) *</label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={Math.max(1, allahFundBalance)}
                required
                autoFocus
                value={sadqahAmt}
                onChange={(e) => setSadqahAmt(e.target.value)}
                placeholder="0"
                className="w-full rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-2xl font-extrabold tabular-nums focus:border-[#16A34A] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <p className="text-xs font-bold text-slate-700 mb-1.5">Pay Out From Account</p>
              <div className="grid grid-cols-2 gap-2">
                {PAYMENT_MODES.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setSadqahMode(m.value)}
                    className={`min-h-[40px] rounded-lg px-3 py-2 text-xs font-bold ${
                      sadqahMode === m.value
                        ? 'bg-slate-900 text-white'
                        : 'bg-gray-100 text-slate-700 hover:bg-gray-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-400">
                Deducts from Allah&apos;s Share Fund &amp; {sadqahMode === 'bank' ? 'Bank Balance' : 'Cash in Hand'}. Does not count as an operating expense.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  value={sadqahDate}
                  onChange={(e) => setSadqahDate(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Recipient / Note</label>
                <input
                  type="text"
                  value={sadqahNote}
                  onChange={(e) => setSadqahNote(e.target.value)}
                  placeholder="e.g., Ration pack, Mosque"
                  className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-xs"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={sadqahSaving || allahFundBalance <= 0}
              className="w-full min-h-[44px] rounded-lg bg-[#16A34A] py-2.5 text-sm font-extrabold text-white hover:bg-green-700 disabled:opacity-50"
            >
              {sadqahSaving ? 'Saving...' : 'Confirm Sadqah Distribution'}
            </button>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: INVESTMENT / CAPITAL TRANSACTION (STRICTLY BANK-ONLY)      */}
      {/* ================================================================= */}
      {capitalModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Investment Capital Action"
        >
          <form
            onSubmit={handleSaveCapital}
            className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  {capitalModal === 'in'
                    ? 'Add Fresh Investment (Bank Only)'
                    : capitalModal === 'reinvest'
                    ? 'Reinvest Profit into Capital'
                    : capitalModal === 'purchase'
                    ? 'Buy / Spend from Investment (Bank Only)'
                    : 'Withdraw from Investment (Bank Only)'}
                </h4>
                <p className="text-xs text-slate-500">
                  {capitalModal === 'in'
                    ? 'Adds to Invested Capital & Business Bank Balance.'
                    : capitalModal === 'reinvest'
                    ? 'Moves profit share into Invested Capital with zero double-counting.'
                    : capitalModal === 'purchase'
                    ? 'Deducts from Invested Capital & Bank Balance. Never mixes with daily expenses or profit.'
                    : `Withdraws strictly from Bank Balance (Available Bank: ${formatRs(bankBalance)}).`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCapitalModal(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-gray-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {capErr && (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-[#DC2626]">
                {capErr}
              </div>
            )}

            {capitalModal === 'purchase' ? (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Item / Asset Purchased *
                </label>
                <input
                  type="text"
                  required
                  value={capTitle}
                  onChange={(e) => setCapTitle(e.target.value)}
                  placeholder="e.g., Weighing Scale, Shop Freezer, Delivery Crates"
                  className="w-full rounded-lg border border-gray-200 px-3.5 py-2.5 text-sm font-medium focus:border-[#16A34A] focus:outline-none"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Owner / Partner
                </label>
                <select
                  value={capPersonId}
                  onChange={(e) => setCapPersonId(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 text-sm font-semibold"
                >
                  {equityPeople.map((p) => (
                    <option key={p.personId} value={p.personId}>
                      {p.personName}
                      {capitalModal === 'reinvest'
                        ? ` (Running Bal: ${formatRs(p.runningBal)})`
                        : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Amount (Rs) *</label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                required
                autoFocus={capitalModal !== 'purchase'}
                value={capAmt}
                onChange={(e) => setCapAmt(e.target.value)}
                placeholder="0"
                className="w-full rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-2xl font-extrabold tabular-nums focus:border-[#16A34A] focus:bg-white focus:outline-none"
              />
            </div>

            {/* Locked Bank-Only Indicator (Zero Cash Option) */}
            {capitalModal !== 'reinvest' && (
              <div className="flex items-center justify-between rounded-lg bg-blue-50/70 px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2 font-bold text-blue-800">
                  <Landmark className="h-4 w-4 shrink-0" />
                  <span>Account: Business Bank Account Only</span>
                </div>
                <span className="font-extrabold text-blue-900 tabular-nums">
                  {formatRs(bankBalance)}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  value={capDate}
                  onChange={(e) => setCapDate(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Note</label>
                <input
                  type="text"
                  value={capNote}
                  onChange={(e) => setCapNote(e.target.value)}
                  placeholder="Optional details..."
                  className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-xs"
                />
              </div>
            </div>

            {capitalModal === 'purchase' && (
              <div>
                <label className="inline-flex items-center gap-2 rounded-lg border border-dashed border-gray-300 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-gray-50 cursor-pointer">
                  <Camera className="h-4 w-4 text-slate-500" />
                  {capReceipt ? 'Change Receipt Photo' : 'Attach Receipt Photo (Optional)'}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleCapitalReceiptUpload}
                    className="hidden"
                  />
                </label>
                {capReceipt && (
                  <div className="mt-2 flex items-center gap-3">
                    <img
                      src={capReceipt}
                      alt="Capital receipt preview"
                      className="h-12 w-12 rounded border border-gray-200 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setCapReceipt('')}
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
              disabled={capSaving}
              className={`w-full min-h-[44px] rounded-lg py-2.5 text-sm font-extrabold text-white disabled:opacity-60 ${
                capitalModal === 'out'
                  ? 'bg-[#DC2626] hover:bg-red-700'
                  : capitalModal === 'purchase'
                  ? 'bg-slate-900 hover:bg-slate-800'
                  : 'bg-[#16A34A] hover:bg-green-700'
              }`}
            >
              {capSaving
                ? 'Saving...'
                : capitalModal === 'in'
                ? 'Save Fresh Investment'
                : capitalModal === 'reinvest'
                ? 'Confirm Profit Reinvestment'
                : capitalModal === 'purchase'
                ? 'Save Investment Purchase'
                : 'Confirm Capital Withdrawal'}
            </button>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: CASH -> BANK TRANSFER                                      */}
      {/* ================================================================= */}
      {showTransferModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Cash to Bank Transfer"
        >
          <form
            onSubmit={handleSaveTransfer}
            className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">Cash → Bank Transfer</h4>
                <p className="text-xs text-slate-500">
                  Moves physical Cash in Hand into your Business Bank Account.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-gray-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {transferErr && (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-[#DC2626]">
                {transferErr}
              </div>
            )}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Amount (Rs)</label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                required
                autoFocus
                value={transferAmt}
                onChange={(e) => setTransferAmt(e.target.value)}
                placeholder="0"
                className="w-full rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-2xl font-extrabold tabular-nums focus:border-[#16A34A] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="date"
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-xs font-semibold"
              />
              <input
                type="text"
                value={transferNote}
                onChange={(e) => setTransferNote(e.target.value)}
                placeholder="Note (optional)"
                className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={transferSaving}
              className="w-full min-h-[44px] rounded-lg bg-slate-900 py-2.5 text-sm font-extrabold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {transferSaving ? 'Transferring...' : 'Transfer Cash to Bank'}
            </button>
          </form>
        </div>
      )}

      {/* Fullscreen Receipt Lightbox */}
      {zoomReceipt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setZoomReceipt(null)}
        >
          <button
            type="button"
            onClick={() => setZoomReceipt(null)}
            className="absolute right-4 top-4 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
            aria-label="Close receipt"
          >
            <X className="h-6 w-6" />
          </button>
          <img
            src={zoomReceipt}
            alt="Capital purchase receipt"
            className="max-h-[85vh] max-w-full rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* Printable Friday Report Modal */}
      {showReport && (
        <KhataFridayReportModal
          hisab={fridayHisab}
          partnerAccounts={partnerAccounts}
          onClose={() => setShowReport(false)}
        />
      )}
    </div>
  );
};
