import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Heart,
  HeartHandshake,
  Landmark,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import type {
  CapitalTxType,
  FridaySettlement,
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
import { FlatBottomSheet } from '../../ui/FlatBottomSheet';
import { ModalPortal, useBodyScrollLock } from '../../ui/ModalPortal';

interface KhataTijoriFridayTabProps {
  workspace: TijoriWorkspaceSnapshot | null;
  onRefresh: () => Promise<void>;
}

type CapitalModalMode = CapitalTxType | null;
type PartnerDispositionChoice = 'payout' | 'reinvest' | 'carry_forward';

const SADQAH_CATEGORIES = [
  'Needy Family Ration',
  'Medical Aid',
  'Local Welfare / Poor',
  'Mosque / Madrasa',
  'Other / Helper',
] as const;

const DEPOSIT_METHODS = ['Bank Transfer', 'Cash Deposit', 'Cheque'] as const;
const WITHDRAW_METHODS = ['Bank Transfer', 'Cash Withdrawal', 'Cheque'] as const;
const REINVEST_SOURCES = ['10% Business Reserve', 'Partner Share', 'Unsettled Profit'] as const;
const SPEND_CATEGORIES = [
  'Shop Equipment',
  'Bulk Mandi Stock',
  'Shop Setup / Deposit',
  'Delivery Asset',
  'Other',
] as const;

export const KhataTijoriFridayTab: React.FC<KhataTijoriFridayTabProps> = ({
  workspace,
  onRefresh,
}) => {
  const today = getTodayDateKey();

  // Capital modal state (Pages 18-21, STRICT BANK-ONLY)
  const [capitalModal, setCapitalModal] = useState<CapitalModalMode>(null);
  const [capPersonId, setCapPersonId] = useState('owner');
  const [capSpendCategory, setCapSpendCategory] = useState<string>(SPEND_CATEGORIES[0]);
  const [capDepositMethod, setCapDepositMethod] = useState<string>(DEPOSIT_METHODS[0]);
  const [capWithdrawMethod, setCapWithdrawMethod] = useState<string>(WITHDRAW_METHODS[0]);
  const [capReinvestSource, setCapReinvestSource] = useState<string>(REINVEST_SOURCES[0]);
  const [capVendor, setCapVendor] = useState('');
  const [capRefId, setCapRefId] = useState('');
  const [capAmt, setCapAmt] = useState('');
  const [capDate, setCapDate] = useState(today);
  const [capNote, setCapNote] = useState('');
  const [capReceipt, setCapReceipt] = useState('');
  const [capSaving, setCapSaving] = useState(false);
  const [capErr, setCapErr] = useState('');
  const [zoomReceipt, setZoomReceipt] = useState<string | null>(null);

  useBodyScrollLock(Boolean(zoomReceipt));

  // Cash -> Bank quick transfer modal
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferAmt, setTransferAmt] = useState('');
  const [transferDate, setTransferDate] = useState(today);
  const [transferNote, setTransferNote] = useState('');
  const [transferSaving, setTransferSaving] = useState(false);
  const [transferErr, setTransferErr] = useState('');

  // Page 17: Give / Distribute Sadqah modal & history toggle
  const [showSadqahModal, setShowSadqahModal] = useState(false);
  const [showSadqahHistory, setShowSadqahHistory] = useState(false);
  const [sadqahCategory, setSadqahCategory] = useState<string>(SADQAH_CATEGORIES[0]);
  const [sadqahRecipient, setSadqahRecipient] = useState('');
  const [sadqahAmt, setSadqahAmt] = useState('');
  const [sadqahMode, setSadqahMode] = useState<PaymentChannel>('cash');
  const [sadqahDate, setSadqahDate] = useState(today);
  const [sadqahNote, setSadqahNote] = useState('');
  const [sadqahSaving, setSadqahSaving] = useState(false);
  const [sadqahErr, setSadqahErr] = useState('');

  // Page 16: Weekly Friday Settlement controls & View Split modal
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
  const [viewingSettlement, setViewingSettlement] = useState<FridaySettlement | null>(null);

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

  const equityPeople = useMemo(() => {
    const list: {
      personId: string;
      personName: string;
      role: 'owner' | 'partner';
      sharePercent: number;
      runningBal: number;
    }[] = [];
    for (const acc of partnerAccounts) {
      list.push({
        personId: acc.personId,
        personName: acc.personName,
        role: acc.role === 'owner' ? 'owner' : 'partner',
        sharePercent: acc.sharePercent,
        runningBal: acc.currentRunningBalance,
      });
    }
    if (list.length === 0) {
      list.push({
        personId: 'owner',
        personName: 'Me (Owner)',
        role: 'owner',
        sharePercent: 40,
        runningBal: 0,
      });
    }
    return list;
  }, [partnerAccounts]);

  if (!workspace) {
    return (
      <div className="bg-white px-4 py-12 text-center text-sm text-gray-400">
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
    setCapSpendCategory(SPEND_CATEGORIES[0]);
    setCapDepositMethod(DEPOSIT_METHODS[0]);
    setCapWithdrawMethod(WITHDRAW_METHODS[0]);
    setCapReinvestSource(REINVEST_SOURCES[0]);
    setCapVendor('');
    setCapRefId('');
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

  const handleSaveCapital = async () => {
    if (!capitalModal) return;
    const amt = Math.round(Number(capAmt));
    if (!Number.isFinite(amt) || amt <= 0) {
      setCapErr('Enter a valid positive amount.');
      return;
    }
    if (capitalModal === 'purchase' && !capVendor.trim() && !capSpendCategory) {
      setCapErr('Enter vendor or spend category.');
      return;
    }
    const person = equityPeople.find((p) => p.personId === capPersonId) || equityPeople[0];
    const metaBits: string[] = [];
    if (capitalModal === 'in') {
      metaBits.push(capDepositMethod);
      if (capRefId.trim()) metaBits.push(`Ref: ${capRefId.trim()}`);
    } else if (capitalModal === 'reinvest') {
      metaBits.push(capReinvestSource);
    } else if (capitalModal === 'purchase') {
      if (capVendor.trim()) metaBits.push(`Paid to ${capVendor.trim()}`);
    } else if (capitalModal === 'out') {
      metaBits.push(capWithdrawMethod);
      if (capRefId.trim()) metaBits.push(`Ref: ${capRefId.trim()}`);
    }
    if (capNote.trim()) metaBits.push(capNote.trim());

    setCapSaving(true);
    setCapErr('');
    try {
      await createCapitalTransaction({
        personId: person.personId,
        personName: capPersonId === 'external' ? 'External / Other' : person.personName,
        role: person.role,
        txType: capitalModal,
        amount: amt,
        paymentMethod: 'bank',
        dateKey: capDate,
        title:
          capitalModal === 'purchase'
            ? capVendor.trim()
              ? `${capSpendCategory} — ${capVendor.trim()}`
              : capSpendCategory
            : undefined,
        note: metaBits.join(' · '),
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

  const handleSaveTransfer = async () => {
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

  const handleGiveSadqah = async () => {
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
      const composedNote = [sadqahCategory, sadqahRecipient.trim(), sadqahNote.trim()]
        .filter(Boolean)
        .join(' · ');
      await recordSadqahGiven({
        amount: amt,
        paymentMethod: sadqahMode,
        dateKey: sadqahDate,
        note: composedNote || 'Sadqah / Charity distribution',
      });
      setShowSadqahModal(false);
      setSadqahAmt('');
      setSadqahRecipient('');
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
    if (!fridayHisab) return;
    setSettling(true);
    setSettleError('');
    setSettleSuccess('');
    try {
      const isBreakEvenOrLoss = fridayHisab.split.netProfit <= 0;
      const dispMap: Record<string, PartnerDispositionChoice> = {};
      for (const acc of partnerAccounts) {
        dispMap[acc.personId] = partnerDispositions[acc.personId] || 'payout';
      }
      const ownerDisp = dispMap[ownerAccount?.personId || 'owner'] || 'payout';
      await settleFridayHisab({
        periodEnd: fridayHisab.periodEnd,
        ownerDisposition: ownerDisp === 'reinvest' ? 'investment_fund' : 'personal',
        ownerQarzRepayment: isBreakEvenOrLoss ? 0 : parsedQarzAmt,
        ownerQarzLoanId: !isBreakEvenOrLoss && parsedQarzAmt > 0 ? ownerQarzLoanId : undefined,
        ownerQarzPayMode,
        payoutMethod,
        partnerDispositions: dispMap,
        note:
          settlementNote.trim() ||
          (isBreakEvenOrLoss
            ? 'Weekly Friday Settlement (Break-even / Net Loss — Rs 0 distributed)'
            : 'Weekly Friday Settlement'),
      });
      setSettlementNote('');
      setOwnerQarzLoanId('');
      setOwnerQarzAmt('');
      setSettleSuccess(
        isBreakEvenOrLoss
          ? 'Week closed cleanly — Break-even / Net Loss week recorded with Rs 0 distributed.'
          : 'Weekly Friday settlement locked — 10% Reserve, 10% Allah’s Share & 80% Partner ledgers updated.'
      );
      await onRefresh();
    } catch (err) {
      setSettleError(err instanceof Error ? err.message : 'Friday settlement failed.');
    } finally {
      setSettling(false);
    }
  };

  return (
    <div className="bg-white">
      {tijoriToastError && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-[#C62828]">
          <span>{tijoriToastError}</span>
          <button
            type="button"
            onClick={() => setTijoriToastError('')}
            className="text-[#C62828]"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* DESKTOP 2-COL HAIRLINE GRID: LIVE BALANCES (LEFT) | INVESTMENT (RIGHT) */}
      {/* ================================================================= */}
      <div className="lg:grid lg:grid-cols-2 lg:divide-x lg:divide-[#E5E7EB] border-b border-[#E5E7EB]">
        {/* LEFT COLUMN: LIVE BUSINESS BALANCES + RESERVE + SADQAH */}
        <section className="border-b lg:border-b-0 border-[#E5E7EB] lg:pr-7">
          <div className="flex flex-wrap items-center justify-between gap-2 pt-4 pb-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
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
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0D6E3E] hover:underline whitespace-nowrap"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              <span>Cash → Bank Transfer</span>
            </button>
          </div>

          {/* Row 1: Cash in Hand & Bank Balance */}
          <div className="grid grid-cols-2 divide-x divide-[#E5E7EB] border-b border-[#E5E7EB]">
            <div className="pr-3 sm:pr-5 py-4 min-w-0">
              <div className="flex items-center gap-1.5 text-gray-500">
                <Wallet className="h-4 w-4 shrink-0" />
                <span className="text-xs font-semibold truncate">Cash in Hand</span>
              </div>
              <p
                className={`mt-1.5 kpi-value ${
                  cashInHand >= 0 ? 'text-[#111827]' : 'text-[#C62828]'
                }`}
              >
                {formatRs(cashInHand)}
              </p>
              <p className="mt-0.5 text-[11px] text-gray-400 truncate">Physical Galla</p>
            </div>

            <div className="pl-3 sm:pl-5 py-4 min-w-0">
              <div className="flex items-center gap-1.5 text-gray-500">
                <Landmark className="h-4 w-4 shrink-0" />
                <span className="text-xs font-semibold truncate">Bank Balance</span>
              </div>
              <p
                className={`mt-1.5 kpi-value ${
                  bankBalance >= 0 ? 'text-[#111827]' : 'text-[#C62828]'
                }`}
              >
                {formatRs(bankBalance)}
              </p>
              <p className="mt-0.5 text-[11px] text-gray-400 truncate">Business Bank Account</p>
            </div>
          </div>

          {/* Row 2: 10% Business Reserve Fund */}
          <div className="flex items-center justify-between gap-3 py-4 border-b border-[#E5E7EB]">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <ShieldCheck className="h-4 w-4 text-[#0D6E3E] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#111827] truncate">10% Business Reserve Fund</p>
                <p className="text-xs text-gray-500 truncate">Locked 10% weekly growth reserve</p>
              </div>
            </div>
            <span className="text-base sm:text-lg font-extrabold text-[#0D6E3E] tabular-nums shrink-0 whitespace-nowrap">
              {formatRs(businessReserveFund)}
            </span>
          </div>

          {/* Row 3: 10% Allah's Share (Sadqah Fund) */}
          <div className="py-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <Heart className="h-4 w-4 text-[#0D6E3E] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#111827] truncate">
                    10% Allah&apos;s Share (Sadqah Fund)
                  </p>
                  <p className="text-xs text-gray-500 truncate">
                    Auto 10% charity fund · Separate from operating expenses
                  </p>
                </div>
              </div>
              <span className="text-base sm:text-lg font-extrabold text-[#0D6E3E] tabular-nums shrink-0 whitespace-nowrap">
                {formatRs(allahFundBalance)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 pl-6">
              <button
                type="button"
                onClick={() => {
                  setShowSadqahModal(true);
                  setSadqahCategory(SADQAH_CATEGORIES[0]);
                  setSadqahRecipient('');
                  setSadqahAmt('');
                  setSadqahMode('cash');
                  setSadqahDate(today);
                  setSadqahNote('');
                  setSadqahErr('');
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#0D6E3E] hover:bg-[#0A5A32] px-3 py-1.5 text-xs font-bold text-white whitespace-nowrap"
              >
                <HeartHandshake className="h-3.5 w-3.5" />
                <span>Give Sadqah</span>
              </button>

              <button
                type="button"
                onClick={() => setShowSadqahHistory((v) => !v)}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E5E7EB] px-3 py-1.5 text-xs font-semibold text-gray-700 hover:border-gray-400 whitespace-nowrap"
              >
                <span>History ({allahEntries.length})</span>
                {showSadqahHistory ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* Expandable Flat Allah's Share History */}
          {showSadqahHistory && allahEntries.length > 0 && (
            <div className="border-t border-[#E5E7EB]">
              <div className="py-2.5 border-b border-[#E5E7EB]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  Allah&apos;s Share (Sadqah) Ledger
                </p>
              </div>
              <div className="divide-y divide-[#E5E7EB]">
                {allahEntries.slice(0, 15).map((entry) => {
                  const isAdd = entry.entryType === 'friday_allocation';
                  return (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-2 py-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-[#111827] truncate">
                          {isAdd ? 'Weekly 10% Allocation' : 'Sadqah Distributed'}
                          {entry.note ? ` · ${entry.note}` : ''}
                        </p>
                        <p className="text-[11px] text-gray-400 truncate">
                          {formatShortDate(entry.dateKey)}
                          {!isAdd && entry.paymentMethod
                            ? ` · Paid via ${getPaymentMethodLabel(entry.paymentMethod)}`
                            : ' · Friday Settlement'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                        <span
                          className={`font-extrabold tabular-nums ${
                            isAdd ? 'text-[#0D6E3E]' : 'text-[#C62828]'
                          }`}
                        >
                          {isAdd ? '+' : '-'}
                          {formatRs(entry.amount)}
                        </span>
                        {!isAdd &&
                          (confirmDeleteAllahId === entry.id ? (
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
                                      err instanceof Error
                                        ? err.message
                                        : 'Failed to delete Sadqah entry.'
                                    );
                                  } finally {
                                    setDeletingActionId(null);
                                  }
                                }}
                                className="rounded bg-[#C62828] px-2 py-0.5 text-[11px] font-bold text-white"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAllahId(null)}
                                className="rounded border border-[#E5E7EB] px-2 py-0.5 text-[11px] text-gray-600"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAllahId(entry.id)}
                              className="p-1 text-gray-400 hover:text-[#C62828]"
                              aria-label="Delete Sadqah entry"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: INVESTMENT (BANK-ONLY CAPITAL) */}
        <section className="lg:pl-7">
          <div className="py-4 sm:py-5 space-y-4">
            <div className="flex items-start gap-2.5">
              <Building2 className="h-4 w-4 text-[#0D6E3E] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-[#111827]">
                  Investment (Bank-Only Capital)
                </h3>
                <p className="mt-0.5 text-xs text-gray-500">
                  100% Bank Account only · Separate from Galla cash flow &amp; weekly profit.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="kpi-label">Invested Capital</p>
                <p className="mt-0.5 text-2xl font-extrabold text-[#111827] tabular-nums">
                  {formatRs(totalInvestedCapital)}
                </p>
              </div>
              {totalCapitalPurchases > 0 && (
                <div className="text-right">
                  <p className="kpi-label text-gray-400">Asset Purchases</p>
                  <p className="text-base font-extrabold text-gray-700 tabular-nums">
                    {formatRs(totalCapitalPurchases)}
                  </p>
                </div>
              )}
            </div>

            {/* Sleek Compact Single-Line 2x2 Flat Capital Pills (Zero Heavy Black Box) */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => openCapitalModal('in')}
                className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl bg-[#0D6E3E] hover:bg-[#0A5A32] px-2.5 py-2 text-xs font-bold text-white whitespace-nowrap truncate transition"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Add Investment</span>
              </button>
              <button
                type="button"
                onClick={() => openCapitalModal('reinvest')}
                className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl bg-[#E8F5EE] hover:bg-[#d8eee1] px-2.5 py-2 text-xs font-bold text-[#0D6E3E] whitespace-nowrap truncate transition"
              >
                <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Reinvest Profit</span>
              </button>
              <button
                type="button"
                onClick={() => openCapitalModal('purchase')}
                className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-[#CBD5E1] bg-slate-50 hover:bg-slate-100 px-2.5 py-2 text-xs font-bold text-slate-900 whitespace-nowrap truncate transition"
              >
                <span className="truncate">Spend Investment</span>
              </button>
              <button
                type="button"
                onClick={() => openCapitalModal('out')}
                className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl bg-red-50 hover:bg-red-100 px-2.5 py-2 text-xs font-bold text-[#C62828] whitespace-nowrap truncate transition"
              >
                <span className="truncate">Withdraw Capital</span>
              </button>
            </div>
          </div>

          {/* Per-Person Capital Breakdown */}
          {workspace.capitalByPerson.length > 0 && (
            <div className="divide-y divide-[#E5E7EB] border-t border-[#E5E7EB]">
              {workspace.capitalByPerson.map((p) => (
                <div
                  key={p.personId}
                  className="flex items-center justify-between gap-2 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[#111827] truncate">{p.personName}</p>
                    <p className="text-[11px] text-gray-500 tabular-nums truncate">
                      Fresh {formatRs(p.totalAdded)} · Reinvest {formatRs(p.totalReinvested)}
                      {p.totalWithdrawn > 0 ? ` · Withdrawn ${formatRs(p.totalWithdrawn)}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-extrabold text-[#111827] tabular-nums whitespace-nowrap">
                    {formatRs(p.netInvestedCapital)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Capital Transaction Ledger */}
          {workspace.capitalTransactions.length > 0 && (
            <div className="border-t border-[#E5E7EB]">
              <div className="py-2.5 border-b border-[#E5E7EB]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  Investment Ledger (Bank Only)
                </p>
              </div>
              <div className="divide-y divide-[#E5E7EB]">
                {workspace.capitalTransactions.slice(0, 12).map((tx) => {
                  const isOut = tx.txType === 'out' || tx.txType === 'purchase';
                  return (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-2 py-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-[#111827] truncate">
                          {tx.txType === 'purchase'
                            ? tx.title || 'Capital Purchase'
                            : `${tx.personName} · ${
                                tx.txType === 'in'
                                  ? 'Fresh Investment'
                                  : tx.txType === 'reinvest'
                                  ? 'Profit Reinvested'
                                  : 'Capital Withdrawn'
                              }`}
                        </p>
                        <p className="text-[11px] text-gray-400 truncate">
                          {formatShortDate(tx.dateKey)}
                          {tx.txType === 'reinvest' ? ' · Internal Transfer' : ' · Bank'}
                          {tx.note ? ` · ${tx.note}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                        {tx.receiptImageUrl && (
                          <button
                            type="button"
                            onClick={() => setZoomReceipt(tx.receiptImageUrl || null)}
                            className="overflow-hidden rounded border border-[#E5E7EB]"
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
                            isOut ? 'text-[#C62828]' : 'text-[#0D6E3E]'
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
                                    err instanceof Error
                                      ? err.message
                                      : 'Failed to delete capital transaction.'
                                  );
                                } finally {
                                  setDeletingActionId(null);
                                }
                              }}
                              className="rounded bg-[#C62828] px-2 py-0.5 text-[11px] font-bold text-white"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCapId(null)}
                              className="rounded border border-[#E5E7EB] px-2 py-0.5 text-[11px] text-gray-600"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCapId(tx.id)}
                            className="p-1 text-gray-400 hover:text-[#C62828]"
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
      </div>

      {/* ================================================================= */}
      {/* PAGE 16: WEEKLY FRIDAY SETTLEMENT (100% SPLIT)                    */}
      {/* ================================================================= */}
      <section>
        <div className="flex flex-wrap items-start justify-between gap-2 pt-5 pb-3 border-b border-[#E5E7EB]">
          <div className="min-w-0">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
              Weekly Friday Settlement (100% Split)
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Auto-calculating net profit from {formatShortDate(fridayHisab.periodStart)} to{' '}
              {formatShortDate(fridayHisab.periodEnd)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowReport(true)}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0D6E3E] hover:underline shrink-0 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Friday Report</span>
          </button>
        </div>

        {/* Page 16: NET WEEKLY PROFIT TO SETTLE */}
        <div className="py-4 border-b border-[#E5E7EB]">
          <p className="kpi-label">Net Weekly Profit to Settle</p>
          <p
            className={`mt-1 text-2xl sm:text-3xl font-extrabold tabular-nums ${
              fridayHisab.split.netProfit >= 0 ? 'text-[#0D6E3E]' : 'text-[#C62828]'
            }`}
          >
            {formatRs(fridayHisab.split.netProfit)}
          </p>
          <p className="mt-1 text-xs text-gray-500 tabular-nums">
            Total Sales {formatRs(fridayHisab.combinedSales)} · Total Costs{' '}
            {formatRs(
              fridayHisab.totalCosts ??
                fridayHisab.mandiPurchases +
                  fridayHisab.dailyExpenses +
                  fridayHisab.staffSalaries +
                  (fridayHisab.refundsTotal ?? 0)
            )}
          </p>
          <p className="mt-0.5 text-[11px] text-gray-400 tabular-nums">
            Mandi {formatRs(fridayHisab.mandiPurchases)} · OpEx &amp; Salaries{' '}
            {formatRs(fridayHisab.dailyExpenses + fridayHisab.staffSalaries)}
            {(fridayHisab.refundsTotal ?? 0) > 0
              ? ` · Refunds ${formatRs(fridayHisab.refundsTotal ?? 0)}`
              : ''}
          </p>
        </div>

        {/* Page 16: Complete 100% Split Breakdown */}
        <div className="divide-y divide-[#E5E7EB] border-b border-[#E5E7EB]">
          <div className="flex items-center justify-between gap-3 py-3.5 text-xs sm:text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-bold text-[#111827] truncate">10% Business Reserve (Tijori)</p>
              <p className="text-[11px] text-gray-400 truncate">Locked 10% growth reserve</p>
            </div>
            <span className="font-extrabold text-[#111827] tabular-nums shrink-0 whitespace-nowrap">
              10% · {formatRs(fridayHisab.split.investmentFundShare)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 py-3.5 text-xs sm:text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-bold text-[#111827] truncate">10% Allah&apos;s Share (Sadqah Fund)</p>
              <p className="text-[11px] text-gray-400 truncate">Charity &amp; welfare fund</p>
            </div>
            <span className="font-extrabold text-[#111827] tabular-nums shrink-0 whitespace-nowrap">
              10% · {formatRs(fridayHisab.split.allahFundShare)}
            </span>
          </div>

          {partnerAccounts.map((acc, idx) => {
            const choice = partnerDispositions[acc.personId] || 'payout';
            return (
              <div
                key={`settle_${acc.personId}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-3.5 text-xs sm:text-sm"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-[#111827] truncate">
                    Partner {idx + 1}: {acc.personName}
                  </p>
                  <p className="text-[11px] text-gray-500 tabular-nums truncate">
                    {acc.sharePercent}% {acc.role === 'owner' ? 'Operating Share' : 'Share'} · Net
                    Payable {formatRs(acc.netPayableThisWeek)}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0 whitespace-nowrap">
                  <span
                    className={`font-extrabold tabular-nums ${
                      idx === 0 ? 'text-[#0D6E3E]' : 'text-[#111827]'
                    }`}
                  >
                    {acc.sharePercent}% · {formatRs(acc.weeklyProfitShare)}
                  </span>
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
                      className="border-b border-[#E5E7EB] bg-transparent py-1 text-xs font-semibold text-gray-700 focus:border-[#0D6E3E] focus:outline-none"
                    >
                      <option value="payout">Payout ({payoutMethod === 'bank' ? 'Bank' : 'Cash'})</option>
                      <option value="reinvest">Reinvest (Bank)</option>
                      <option value="carry_forward">Carry Forward</option>
                    </select>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Owner-Only Qarz Deduction Option during Friday Settlement */}
        {openLoans.length > 0 && (ownerAccount?.netPayableThisWeek ?? 0) > 0 && (
          <div className="py-4 border-b border-[#E5E7EB] space-y-3">
            <div>
              <p className="text-xs font-bold text-[#111827]">
                Pay My Qarz from My Profit Share (Owner Only)
              </p>
              <p className="text-[11px] text-gray-500">
                Deducts strictly from your Owner net payable. Partner shares &amp; reserves are untouched.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                aria-label="Select Qarz to pay from Owner profit"
                value={ownerQarzLoanId}
                onChange={(e) => {
                  setOwnerQarzLoanId(e.target.value);
                  setOwnerQarzAmt('');
                }}
                className="flat-input text-xs"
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
                className="flat-input text-xs tabular-nums disabled:opacity-40"
              />

              <select
                aria-label="Qarz disbursement account"
                disabled={!ownerQarzLoanId}
                value={ownerQarzPayMode}
                onChange={(e) => setOwnerQarzPayMode(e.target.value as PaymentChannel)}
                className="flat-input text-xs disabled:opacity-40"
              >
                <option value="cash">Pay Lender via Cash</option>
                <option value="bank">Pay Lender via Bank</option>
              </select>
            </div>
          </div>
        )}

        {/* Settle & Distribute CTA */}
        <div className="py-4 space-y-3 border-b border-[#E5E7EB]">
          {settleSuccess && (
            <div className="tokra-toast-in flex items-center gap-2 rounded-lg bg-[#E8F5EE] px-3.5 py-2.5 text-xs font-semibold text-[#0D6E3E]">
              <CheckCircle2 className="h-4 w-4 shrink-0 tokra-check-pop" />
              <span>{settleSuccess}</span>
            </div>
          )}
          {settleError && (
            <div className="rounded-lg bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-[#C62828]">
              {settleError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
            <div className="flex items-center gap-2">
              {(['cash', 'bank'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPayoutMethod(m)}
                  className={`flex-1 min-h-[36px] rounded-full px-3 py-1 text-xs font-bold transition whitespace-nowrap ${
                    payoutMethod === m
                      ? 'bg-[#E8F5EE] text-[#0D6E3E] border border-[#0D6E3E]/40'
                      : 'border border-[#E5E7EB] text-gray-600'
                  }`}
                >
                  Pay via {m === 'cash' ? 'Cash' : 'Bank'}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={settlementNote}
              onChange={(e) => setSettlementNote(e.target.value)}
              placeholder="Friday settlement note (optional)"
              className="sm:col-span-2 flat-input text-xs"
            />
          </div>

          {(workspace.unsettledRiderCodTotal ?? 0) > 0 && (
            <div
              role="status"
              data-testid="unsettled-rider-cod-warning"
              className="flex items-start gap-2.5 border-l-2 border-amber-500 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <div className="min-w-0">
                <p className="font-bold text-amber-900 tabular-nums">
                  Note: Riders still hold {formatRs(workspace.unsettledRiderCodTotal ?? 0)} in unsettled COD cash
                  {(workspace.unsettledRidersCount ?? 0) > 0
                    ? ` (${workspace.unsettledRidersCount} ${
                        workspace.unsettledRidersCount === 1 ? 'rider' : 'riders'
                      })`
                    : ''}{' '}
                  — collect before settling for accurate cash balance.
                </p>
                {workspace.unsettledRiders && workspace.unsettledRiders.length > 0 && (
                  <p className="mt-0.5 text-[11px] text-amber-800/90 tabular-nums">
                    {workspace.unsettledRiders
                      .map((r) => `${r.riderName}: ${formatRs(r.unsettledCashTotal)} (${r.orderCount})`)
                      .join(' · ')}
                  </p>
                )}
              </div>
            </div>
          )}

          {fridayHisab.split.netProfit <= 0 && (
            <div
              role="status"
              data-testid="breakeven-loss-notice"
              className="border-l-2 border-[#C62828] bg-red-50/60 px-3.5 py-2.5 text-xs font-semibold text-[#C62828]"
            >
              Break-even / Net Loss week — Rs 0 to distribute. All partner shares, 10% Business Reserve, and 10% Allah’s Share are set to Rs 0. You can still close the week cleanly to start a fresh Friday cycle.
            </div>
          )}

          {confirmSettleFriday ? (
            <div className="border-t border-[#E5E7EB] pt-3 space-y-2.5">
              <p className="text-xs font-semibold text-[#111827]">
                {fridayHisab.split.netProfit <= 0
                  ? `Close this week with ${formatRs(fridayHisab.split.netProfit)} net result and Rs 0 distributed? This permanently locks the Friday period and resets the weekly counter.`
                  : `Lock & distribute ${formatRs(fridayHisab.split.netProfit)} weekly profit now? This permanently locks the Friday period, credits reserves & partners, and updates balances.`}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={settling}
                  onClick={() => {
                    setConfirmSettleFriday(false);
                    void handleSettleFriday();
                  }}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#0D6E3E] hover:bg-[#0A5A32] px-3 py-2 text-xs font-extrabold text-white disabled:opacity-50"
                >
                  {settling
                    ? 'Settling...'
                    : fridayHisab.split.netProfit <= 0
                    ? 'Confirm & Close Week (Rs 0)'
                    : 'Confirm & Lock Settlement'}
                </button>
                <button
                  type="button"
                  disabled={settling}
                  onClick={() => setConfirmSettleFriday(false)}
                  className="min-h-[44px] rounded-xl border border-[#E5E7EB] px-4 py-2 text-xs font-bold text-gray-700"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={settling}
              onClick={() => setConfirmSettleFriday(true)}
              className="w-full min-h-[46px] rounded-xl bg-[#0D6E3E] hover:bg-[#0A5A32] py-3 text-sm font-extrabold text-white disabled:opacity-50 inline-flex items-center justify-center gap-2"
            >
              <Check className="h-4 w-4" />
              <span>
                {settling
                  ? 'Settling...'
                  : fridayHisab.split.netProfit <= 0
                  ? 'Close Week (Rs 0 to Distribute)'
                  : `Settle & Distribute Weekly Profit (${formatRs(fridayHisab.split.netProfit)})`}
              </span>
            </button>
          )}
          <p className="text-center text-[11px] text-gray-400">
            Closes the week, credits reserves &amp; partners, and resets weekly counter.
          </p>
        </div>

        {/* Page 16: PAST WEEKLY SETTLEMENTS (HISTORY) with View Split */}
        {fridayHisab.settlements.length > 0 && (
          <div>
            <div className="py-3 border-b border-[#E5E7EB]">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                Past Weekly Settlements (History)
              </p>
            </div>
            <div className="divide-y divide-[#E5E7EB]">
              {fridayHisab.settlements.slice(0, 8).map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 py-3.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[#111827] truncate">
                      {formatShortDate(s.periodStart)} – {formatShortDate(s.periodEnd)}
                    </p>
                    <p className="text-[11px] text-gray-500 tabular-nums truncate">
                      Profit: {formatRs(s.netProfit)} · 100% Distributed
                    </p>
                  </div>
                  <div className="text-right shrink-0 whitespace-nowrap">
                    <p className="font-bold text-[#0D6E3E]">Settled ✓</p>
                    <button
                      type="button"
                      onClick={() => setViewingSettlement(s)}
                      className="text-[11px] font-semibold text-gray-500 hover:text-[#0D6E3E] hover:underline"
                    >
                      View Split
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <p className="py-5 text-center text-xs text-gray-400 border-t border-[#E5E7EB]">
          All weekly settlements are immutable and recorded in the permanent audit ledger.
        </p>
      </section>

      {/* ================================================================= */}
      {/* FLAT SHEET: VIEW PAST SETTLEMENT SPLIT (Page 16)                  */}
      {/* ================================================================= */}
      <FlatBottomSheet
        open={Boolean(viewingSettlement)}
        title="Weekly Settlement Split"
        subtitle={
          viewingSettlement
            ? `${formatShortDate(viewingSettlement.periodStart)} – ${formatShortDate(
                viewingSettlement.periodEnd
              )}`
            : undefined
        }
        onClose={() => setViewingSettlement(null)}
        hideFooter
      >
        {viewingSettlement && (
          <div className="divide-y divide-[#E5E7EB] text-sm">
            <div className="py-3 flex justify-between">
              <span className="text-gray-500">Net Profit Settled</span>
              <span className="font-extrabold text-[#0D6E3E] tabular-nums">
                {formatRs(viewingSettlement.netProfit)}
              </span>
            </div>
            <div className="py-3 flex justify-between">
              <span className="text-gray-700">10% Business Reserve (Tijori)</span>
              <span className="font-bold text-[#111827] tabular-nums">
                {formatRs(viewingSettlement.investmentFundShare)}
              </span>
            </div>
            <div className="py-3 flex justify-between">
              <span className="text-gray-700">10% Allah&apos;s Share (Sadqah)</span>
              <span className="font-bold text-[#111827] tabular-nums">
                {formatRs(viewingSettlement.allahFundShare)}
              </span>
            </div>
            <div className="py-3 flex justify-between">
              <span className="text-gray-700">Owner Gross Share</span>
              <span className="font-bold text-[#111827] tabular-nums">
                {formatRs(viewingSettlement.ownerGross)}
              </span>
            </div>
            {(viewingSettlement.partner1Gross ?? 0) > 0 && (
              <div className="py-3 flex justify-between">
                <span className="text-gray-700">{viewingSettlement.partner1Name || 'Partner 1'}</span>
                <span className="font-bold text-[#111827] tabular-nums">
                  {formatRs(viewingSettlement.partner1Gross)}
                </span>
              </div>
            )}
            {(viewingSettlement.partner2Gross ?? 0) > 0 && (
              <div className="py-3 flex justify-between">
                <span className="text-gray-700">{viewingSettlement.partner2Name || 'Partner 2'}</span>
                <span className="font-bold text-[#111827] tabular-nums">
                  {formatRs(viewingSettlement.partner2Gross)}
                </span>
              </div>
            )}
            {(viewingSettlement.ownerQarzRepayment ?? 0) > 0 && (
              <div className="py-3 flex justify-between">
                <span className="text-gray-700">Owner Qarz Paid</span>
                <span className="font-bold text-[#C62828] tabular-nums">
                  -{formatRs(viewingSettlement.ownerQarzRepayment || 0)}
                </span>
              </div>
            )}
            {viewingSettlement.note && (
              <div className="py-3 text-xs text-gray-500">Note: {viewingSettlement.note}</div>
            )}
          </div>
        )}
      </FlatBottomSheet>

      {/* ================================================================= */}
      {/* PAGE 17: GIVE / DISTRIBUTE SADQAH SHEET                           */}
      {/* ================================================================= */}
      <FlatBottomSheet
        open={showSadqahModal}
        title="Give / Distribute Sadqah"
        onClose={() => setShowSadqahModal(false)}
        onSubmit={handleGiveSadqah}
        submitLabel="Distribute Sadqah"
        primaryIcon={<Heart className="h-4 w-4" />}
        helperNote="Amount will be deducted from Allah's Share (Sadqah Fund) ledger."
        saving={sadqahSaving}
        disabled={allahFundBalance <= 0}
      >
        <div className="space-y-4">
          {sadqahErr && (
            <div className="border-l-2 border-[#C62828] pl-3 py-1 text-xs font-semibold text-[#C62828]">
              {sadqahErr}
            </div>
          )}

          <div>
            <label className="flat-label">Source Fund</label>
            <div className="mt-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E8F5EE] border border-[#0D6E3E]/40 px-3.5 py-1.5 text-xs font-bold text-[#0D6E3E]">
                <Check className="h-3.5 w-3.5" />
                <span>Allah&apos;s Share (Sadqah Fund)</span>
              </span>
              <p className="mt-1.5 text-xs text-gray-500">
                Available Sadqah Balance:{' '}
                <strong className="text-[#0D6E3E] tabular-nums">{formatRs(allahFundBalance)}</strong>
              </p>
            </div>
          </div>

          <div>
            <label className="flat-label">Sadqah Amount (Rs) *</label>
            <div className="flex items-center gap-2 border-b border-[#E5E7EB] focus-within:border-[#0D6E3E]">
              <span className="text-sm font-bold text-gray-500">Rs</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={Math.max(1, allahFundBalance)}
                required
                autoFocus
                value={sadqahAmt}
                onChange={(e) => setSadqahAmt(e.target.value)}
                placeholder={`e.g. ${allahFundBalance || 375}`}
                className="w-full py-2.5 bg-transparent text-base font-bold text-[#111827] placeholder:text-gray-400 focus:outline-none tabular-nums"
              />
            </div>
            <p className="mt-1 text-[11px] text-gray-400">
              Enter amount to distribute from available charity fund
            </p>
          </div>

          <div>
            <label className="flat-label">Recipient / Purpose Category *</label>
            <div className="flex flex-wrap gap-2 mt-1.5">
              {SADQAH_CATEGORIES.map((cat) => {
                const active = sadqahCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSadqahCategory(cat)}
                    className={`inline-flex items-center gap-1 min-h-[34px] rounded-full px-3 py-1 text-xs font-semibold transition ${
                      active
                        ? 'bg-[#E8F5EE] text-[#0D6E3E] border border-[#0D6E3E]/40'
                        : 'border border-[#E5E7EB] text-gray-700 hover:border-gray-400'
                    }`}
                  >
                    {active && <Check className="h-3 w-3" />}
                    <span>{cat}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="flat-label">Distributed Via *</label>
            <div className="flex flex-wrap gap-2 mt-1.5">
              {(
                [
                  { value: 'cash' as const, label: 'Cash' },
                  { value: 'bank' as const, label: 'Bank Transfer / Easypaisa' },
                ] as const
              ).map((m) => {
                const active = sadqahMode === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setSadqahMode(m.value)}
                    className={`inline-flex items-center gap-1.5 min-h-[36px] rounded-full px-4 py-1.5 text-xs font-bold transition ${
                      active
                        ? 'bg-[#E8F5EE] text-[#0D6E3E] border border-[#0D6E3E]/40'
                        : 'border border-[#E5E7EB] text-gray-700'
                    }`}
                  >
                    {active && <Check className="h-3.5 w-3.5" />}
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="flat-label">Recipient Name / Detail (Optional)</label>
            <input
              type="text"
              value={sadqahRecipient}
              onChange={(e) => setSadqahRecipient(e.target.value)}
              placeholder="e.g. Deserving local family ration, medical expense assistance"
              className="flat-input"
            />
          </div>

          <div>
            <label className="flat-label">Distribution Date *</label>
            <input
              type="date"
              value={sadqahDate}
              onChange={(e) => setSadqahDate(e.target.value)}
              className="flat-input"
            />
          </div>

          <div>
            <label className="flat-label">Notes / Remarks (Optional)</label>
            <input
              type="text"
              value={sadqahNote}
              onChange={(e) => setSadqahNote(e.target.value)}
              placeholder="e.g. Friday distribution, dry ration bag purchased"
              className="flat-input"
            />
          </div>
        </div>
      </FlatBottomSheet>

      {/* ================================================================= */}
      {/* PAGES 18-21: INVESTMENT / CAPITAL TRANSACTION SHEETS              */}
      {/* ================================================================= */}
      <FlatBottomSheet
        open={Boolean(capitalModal)}
        title={
          capitalModal === 'in'
            ? 'Add Fresh Investment'
            : capitalModal === 'reinvest'
            ? 'Reinvest Profit'
            : capitalModal === 'purchase'
            ? 'Buy / Spend from Investment'
            : 'Withdraw from Investment'
        }
        onClose={() => setCapitalModal(null)}
        onSubmit={handleSaveCapital}
        submitLabel={
          capitalModal === 'in'
            ? '+ Add Investment to Tijori'
            : capitalModal === 'reinvest'
            ? 'Reinvest into Tijori'
            : capitalModal === 'purchase'
            ? 'Record Capital Spend'
            : 'Withdraw from Tijori'
        }
        submitTone={
          capitalModal === 'out' ? 'crimson' : capitalModal === 'purchase' ? 'dark' : 'green'
        }
        helperNote={
          capitalModal === 'in'
            ? 'Capital will be credited directly to Tijori Investment (Bank-Only Ledger).'
            : capitalModal === 'reinvest'
            ? 'Profit will be added permanently to Invested Capital (Bank-Only).'
            : capitalModal === 'purchase'
            ? 'Deducted from Invested Capital (Bank-Only) · Separate from weekly profit.'
            : 'Deducted permanently from Invested Capital (Bank-Only).'
        }
        saving={capSaving}
      >
        <div className="space-y-4">
          {capErr && (
            <div className="border-l-2 border-[#C62828] pl-3 py-1 text-xs font-semibold text-[#C62828]">
              {capErr}
            </div>
          )}

          {/* PAGE 18 & 21: Investor / Partner Pills */}
          {(capitalModal === 'in' || capitalModal === 'out') && (
            <div>
              <label className="flat-label">
                {capitalModal === 'out' ? 'Withdraw For (Partner / Investor) *' : 'Investor / Partner *'}
              </label>
              <div className="flex flex-wrap gap-2 mt-1.5">
                {[
                  ...equityPeople.map((p) => ({
                    id: p.personId,
                    label: `${p.personName} (${p.sharePercent}%)`,
                  })),
                  { id: 'external', label: 'External / Other' },
                ].map((opt) => {
                  const active = capPersonId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCapPersonId(opt.id)}
                      className={`inline-flex items-center gap-1 min-h-[34px] rounded-full px-3 py-1 text-xs font-semibold transition ${
                        active
                          ? capitalModal === 'out'
                            ? 'bg-red-50 text-[#C62828] border border-[#C62828]/40'
                            : 'bg-[#E8F5EE] text-[#0D6E3E] border border-[#0D6E3E]/40'
                          : 'border border-[#E5E7EB] text-gray-700'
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

          {/* PAGE 19: Profit Source Pills */}
          {capitalModal === 'reinvest' && (
            <div>
              <label className="flat-label">Profit Source *</label>
              <div className="flex flex-wrap gap-2 mt-1.5">
                {REINVEST_SOURCES.map((src) => {
                  const active = capReinvestSource === src;
                  return (
                    <button
                      key={src}
                      type="button"
                      onClick={() => setCapReinvestSource(src)}
                      className={`inline-flex items-center gap-1 min-h-[34px] rounded-full px-3 py-1 text-xs font-semibold transition ${
                        active
                          ? 'bg-[#E8F5EE] text-[#0D6E3E] border border-[#0D6E3E]/40'
                          : 'border border-[#E5E7EB] text-gray-700'
                      }`}
                    >
                      {active && <Check className="h-3 w-3" />}
                      <span>{src}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-xs text-gray-500">
                Available Reserve Balance:{' '}
                <strong className="text-[#0D6E3E] tabular-nums">
                  {formatRs(businessReserveFund)}
                </strong>
              </p>
            </div>
          )}

          {/* PAGE 20: Spend Category Pills */}
          {capitalModal === 'purchase' && (
            <div>
              <label className="flat-label">Spend Category *</label>
              <div className="flex flex-wrap gap-2 mt-1.5">
                {SPEND_CATEGORIES.map((cat) => {
                  const active = capSpendCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCapSpendCategory(cat)}
                      className={`inline-flex items-center gap-1 min-h-[34px] rounded-full px-3 py-1 text-xs font-semibold transition ${
                        active
                          ? 'bg-gray-100 text-[#111827] border border-gray-400'
                          : 'border border-[#E5E7EB] text-gray-700'
                      }`}
                    >
                      {active && <Check className="h-3 w-3" />}
                      <span>{cat}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Amount Input */}
          <div>
            <label className="flat-label">
              {capitalModal === 'in'
                ? 'Investment Amount (Rs) *'
                : capitalModal === 'reinvest'
                ? 'Reinvestment Amount (Rs) *'
                : capitalModal === 'purchase'
                ? 'Amount to Spend (Rs) *'
                : 'Withdrawal Amount (Rs) *'}
            </label>
            <div className="flex items-center gap-2 border-b border-[#E5E7EB] focus-within:border-[#0D6E3E]">
              <span className="text-sm font-bold text-gray-500">Rs</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                required
                autoFocus
                value={capAmt}
                onChange={(e) => setCapAmt(e.target.value)}
                placeholder={capitalModal === 'reinvest' ? 'e.g. 3,000' : 'e.g. 50,000'}
                className="w-full py-2.5 bg-transparent text-base font-bold text-[#111827] placeholder:text-gray-400 focus:outline-none tabular-nums"
              />
            </div>
            {(capitalModal === 'purchase' || capitalModal === 'out') && (
              <p className="mt-1 text-xs text-gray-500 tabular-nums">
                Available Invested Capital: <strong>{formatRs(totalInvestedCapital)}</strong>
              </p>
            )}
          </div>

          {/* PAGE 19: Partner Credit Pills */}
          {capitalModal === 'reinvest' && (
            <div>
              <label className="flat-label">Partner Credit (If Partner Share)</label>
              <div className="flex flex-wrap gap-2 mt-1.5">
                {equityPeople.map((p) => {
                  const active = capPersonId === p.personId;
                  return (
                    <button
                      key={p.personId}
                      type="button"
                      onClick={() => setCapPersonId(p.personId)}
                      className={`inline-flex items-center gap-1 min-h-[34px] rounded-full px-3 py-1 text-xs font-semibold transition ${
                        active
                          ? 'bg-[#E8F5EE] text-[#0D6E3E] border border-[#0D6E3E]/40'
                          : 'border border-[#E5E7EB] text-gray-700'
                      }`}
                    >
                      {active && <Check className="h-3 w-3" />}
                      <span>
                        {p.personName} ({p.sharePercent}%)
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* PAGE 18: Deposit Method */}
          {capitalModal === 'in' && (
            <div>
              <label className="flat-label">Deposit Method *</label>
              <div className="flex flex-wrap gap-2 mt-1.5">
                {DEPOSIT_METHODS.map((m) => {
                  const active = capDepositMethod === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setCapDepositMethod(m)}
                      className={`inline-flex items-center gap-1 min-h-[34px] rounded-full px-3.5 py-1 text-xs font-semibold transition ${
                        active
                          ? 'bg-[#E8F5EE] text-[#0D6E3E] border border-[#0D6E3E]/40'
                          : 'border border-[#E5E7EB] text-gray-700'
                      }`}
                    >
                      {active && <Check className="h-3 w-3" />}
                      <span>{m}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Bank Account Line */}
          <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2.5 text-xs">
            <div>
              <p className="flat-label">
                {capitalModal === 'purchase' || capitalModal === 'out'
                  ? 'Source Bank Account *'
                  : 'Destination Bank Account *'}
              </p>
              <p className="mt-1 font-semibold text-[#111827]">
                Business Bank Account (Bank-Only Ledger)
              </p>
            </div>
            <span className="font-extrabold text-[#111827] tabular-nums shrink-0">
              {formatRs(bankBalance)}
            </span>
          </div>

          {/* PAGE 21: Transfer Method */}
          {capitalModal === 'out' && (
            <div>
              <label className="flat-label">Transfer Method *</label>
              <div className="flex flex-wrap gap-2 mt-1.5">
                {WITHDRAW_METHODS.map((m) => {
                  const active = capWithdrawMethod === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setCapWithdrawMethod(m)}
                      className={`inline-flex items-center gap-1 min-h-[34px] rounded-full px-3.5 py-1 text-xs font-semibold transition ${
                        active
                          ? 'bg-red-50 text-[#C62828] border border-[#C62828]/40'
                          : 'border border-[#E5E7EB] text-gray-700'
                      }`}
                    >
                      {active && <Check className="h-3 w-3" />}
                      <span>{m}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* PAGE 20: Paid To / Vendor */}
          {capitalModal === 'purchase' && (
            <div>
              <label className="flat-label">Paid To / Vendor *</label>
              <input
                type="text"
                required
                value={capVendor}
                onChange={(e) => setCapVendor(e.target.value)}
                placeholder="e.g. Digital Scale Dealer, Arifwala"
                className="flat-input"
              />
            </div>
          )}

          {/* Transaction Date */}
          <div>
            <label className="flat-label">Transaction Date *</label>
            <input
              type="date"
              value={capDate}
              onChange={(e) => setCapDate(e.target.value)}
              className="flat-input"
            />
          </div>

          {/* PAGE 18 & 21: Reference / Slip ID */}
          {(capitalModal === 'in' || capitalModal === 'out') && (
            <div>
              <label className="flat-label">
                {capitalModal === 'out'
                  ? 'Reference / Slip ID (Optional)'
                  : 'Transaction Reference / Slip ID (Optional)'}
              </label>
              <input
                type="text"
                value={capRefId}
                onChange={(e) => setCapRefId(e.target.value)}
                placeholder="e.g. MEZN-840291, Bank receipt number"
                className="flat-input"
              />
            </div>
          )}

          {/* PAGE 20: Bill / Receipt Upload */}
          {capitalModal === 'purchase' && (
            <div>
              <label className="flat-label">Bill / Receipt Photo (Optional)</label>
              <label className="mt-1.5 inline-flex items-center gap-2 rounded-xl border border-[#E5E7EB] px-3.5 py-2 text-xs font-bold text-[#111827] hover:border-[#0D6E3E] cursor-pointer">
                <Upload className="h-4 w-4 text-gray-600" />
                <span>{capReceipt ? 'Change Bill / Receipt' : 'Upload Bill / Receipt'}</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleCapitalReceiptUpload}
                  className="hidden"
                />
              </label>
              <span className="ml-2 text-[11px] text-gray-400">Max 2MB · JPG, PNG</span>
              {capReceipt && (
                <div className="mt-2 flex items-center gap-3">
                  <img
                    src={capReceipt}
                    alt="Capital receipt preview"
                    className="h-12 w-12 rounded-lg border border-[#E5E7EB] object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setCapReceipt('')}
                    className="text-xs font-semibold text-[#C62828] hover:underline"
                  >
                    Remove Photo
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="flat-label">
              {capitalModal === 'out'
                ? 'Reason / Notes (Optional)'
                : capitalModal === 'reinvest'
                ? 'Notes / Purpose (Optional)'
                : 'Purpose / Notes (Optional)'}
            </label>
            <input
              type="text"
              value={capNote}
              onChange={(e) => setCapNote(e.target.value)}
              placeholder={
                capitalModal === 'in'
                  ? 'e.g. Additional capital for bulk winter produce Mandi purchase'
                  : capitalModal === 'reinvest'
                  ? 'e.g. Reinvesting reserve profit for bulk mandi buying'
                  : capitalModal === 'purchase'
                  ? 'e.g. Digital weighing scale & display crates for shop'
                  : 'e.g. Partner partial capital withdrawal'
              }
              className="flat-input"
            />
          </div>
        </div>
      </FlatBottomSheet>

      {/* ================================================================= */}
      {/* FLAT SHEET: CASH -> BANK TRANSFER                                 */}
      {/* ================================================================= */}
      <FlatBottomSheet
        open={showTransferModal}
        title="Cash → Bank Transfer"
        subtitle="Moves physical Cash in Hand into your Business Bank Account."
        onClose={() => setShowTransferModal(false)}
        onSubmit={handleSaveTransfer}
        submitLabel="Transfer Cash to Bank"
        saving={transferSaving}
      >
        <div className="space-y-4">
          {transferErr && (
            <div className="border-l-2 border-[#C62828] pl-3 py-1 text-xs font-semibold text-[#C62828]">
              {transferErr}
            </div>
          )}
          <div>
            <label className="flat-label">Amount (Rs) *</label>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              required
              autoFocus
              value={transferAmt}
              onChange={(e) => setTransferAmt(e.target.value)}
              placeholder="0"
              className="flat-input text-2xl font-extrabold tabular-nums"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="flat-label">Date</label>
              <input
                type="date"
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                className="flat-input"
              />
            </div>
            <div>
              <label className="flat-label">Note</label>
              <input
                type="text"
                value={transferNote}
                onChange={(e) => setTransferNote(e.target.value)}
                placeholder="Optional note..."
                className="flat-input"
              />
            </div>
          </div>
        </div>
      </FlatBottomSheet>

      {/* Fullscreen Receipt Lightbox */}
      {zoomReceipt && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 p-4 tokra-backdrop-in no-print"
            onClick={() => setZoomReceipt(null)}
          >
            <button
              type="button"
              onClick={() => setZoomReceipt(null)}
              className="absolute z-[10000] right-4 top-4 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
              aria-label="Close receipt"
            >
              <X className="h-6 w-6" />
            </button>
            <img
              src={zoomReceipt}
              alt="Capital purchase receipt"
              className="relative z-[10000] max-h-[85vh] max-w-full rounded-xl object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        </ModalPortal>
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
