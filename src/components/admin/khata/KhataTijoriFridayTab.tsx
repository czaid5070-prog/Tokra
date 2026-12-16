import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  CheckCircle2,
  FileText,
  HandCoins,
  History,
  Landmark,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import type {
  CapitalTxType,
  OwnerLoan,
  OwnerLoanDepositMode,
  OwnerLoanRepaymentSource,
  PartnerAccountSummary,
  PaymentChannel,
  StaffPartner,
  TijoriWorkspaceSnapshot,
} from '../../../types';
import { getTodayDateKey } from '../../../utils/calculations';
import { formatRs, formatShortDate, getPaymentMethodLabel } from '../../../utils/labels';
import {
  addBankTransfer,
  createCapitalTransaction,
  createOwnerLoan,
  createPartnerWithdrawal,
  deleteCapitalTransaction,
  deleteOwnerLoan,
  deletePartnerWithdrawal,
  repayOwnerLoan,
  saveStaffPartner,
  settleFridayHisab,
} from '../../../lib/apiService';
import { KhataFridayReportModal } from './KhataFridayReportModal';

interface KhataTijoriFridayTabProps {
  workspace: TijoriWorkspaceSnapshot | null;
  staffMembers: StaffPartner[];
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
  staffMembers,
  onRefresh,
}) => {
  const today = getTodayDateKey();

  // Capital modal state
  const [capitalModal, setCapitalModal] = useState<CapitalModalMode>(null);
  const [capPersonId, setCapPersonId] = useState('owner');
  const [capAmt, setCapAmt] = useState('');
  const [capMode, setCapMode] = useState<PaymentChannel>('cash');
  const [capDate, setCapDate] = useState(today);
  const [capNote, setCapNote] = useState('');
  const [capSaving, setCapSaving] = useState(false);
  const [capErr, setCapErr] = useState('');

  // Cash -> Bank quick transfer modal
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferAmt, setTransferAmt] = useState('');
  const [transferDate, setTransferDate] = useState(today);
  const [transferNote, setTransferNote] = useState('');
  const [transferSaving, setTransferSaving] = useState(false);
  const [transferErr, setTransferErr] = useState('');

  // Partner / Owner Withdrawal modal
  const [withdrawTarget, setWithdrawTarget] = useState<PartnerAccountSummary | null>(null);
  const [wdAmt, setWdAmt] = useState('');
  const [wdMode, setWdMode] = useState<PaymentChannel>('cash');
  const [wdDate, setWdDate] = useState(today);
  const [wdNote, setWdNote] = useState('');
  const [wdSaving, setWdSaving] = useState(false);
  const [wdErr, setWdErr] = useState('');

  // Partner Running Ledger History Modal
  const [historyPartnerId, setHistoryPartnerId] = useState<string | null>(null);

  // Add Partner Modal
  const [showAddPartner, setShowAddPartner] = useState(false);
  const [newPartnerName, setNewPartnerName] = useState('');
  const [newPartnerPercent, setNewPartnerPercent] = useState('20');
  const [newPartnerPhone, setNewPartnerPhone] = useState('');
  const [savingPartner, setSavingPartner] = useState(false);
  const [partnerErr, setPartnerErr] = useState('');

  // Weekly Friday Settlement controls
  const [payoutMethod, setPayoutMethod] = useState<PaymentChannel>('cash');
  const [partnerDispositions, setPartnerDispositions] = useState<Record<string, PartnerDispositionChoice>>({});
  const [ownerQarzLoanId, setOwnerQarzLoanId] = useState('');
  const [ownerQarzAmt, setOwnerQarzAmt] = useState('');
  const [ownerQarzPayMode, setOwnerQarzPayMode] = useState<PaymentChannel>('cash');
  const [settlementNote, setSettlementNote] = useState('');
  const [settling, setSettling] = useState(false);
  const [settleSuccess, setSettleSuccess] = useState('');
  const [settleError, setSettleError] = useState('');
  const [showReport, setShowReport] = useState(false);

  // My Loans / Qarz modals
  const [showAddLoan, setShowAddLoan] = useState(false);
  const [loanLender, setLoanLender] = useState('');
  const [loanPhone, setLoanPhone] = useState('');
  const [loanAmt, setLoanAmt] = useState('');
  const [loanDepositMode, setLoanDepositMode] = useState<OwnerLoanDepositMode>('cash');
  const [loanDate, setLoanDate] = useState(today);
  const [loanNote, setLoanNote] = useState('');
  const [loanSaving, setLoanSaving] = useState(false);
  const [loanErr, setLoanErr] = useState('');

  const [repayLoan, setRepayLoan] = useState<OwnerLoan | null>(null);
  const [repayAmt, setRepayAmt] = useState('');
  const [repaySource, setRepaySource] = useState<OwnerLoanRepaymentSource>('profit_share');
  const [repayMode, setRepayMode] = useState<PaymentChannel>('cash');
  const [repayDate, setRepayDate] = useState(today);
  const [repayNote, setRepayNote] = useState('');
  const [repaySaving, setRepaySaving] = useState(false);
  const [repayErr, setRepayErr] = useState('');

  const partnerAccounts = workspace?.partnerAccounts ?? [];
  const ownerAccount = useMemo(
    () => partnerAccounts.find((a) => a.role === 'owner') ?? null,
    [partnerAccounts]
  );
  const openLoans = useMemo(
    () => (workspace?.ownerLoans ?? []).filter((l) => l.remainingBalance > 0),
    [workspace?.ownerLoans]
  );
  const historyAccount = useMemo(
    () => partnerAccounts.find((a) => a.personId === historyPartnerId) ?? null,
    [partnerAccounts, historyPartnerId]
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
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
        Loading Tijori &amp; Weekly Friday Settlement workspace...
      </div>
    );
  }

  const { cashInHand, bankBalance, businessReserveFund, fridayHisab } = workspace;

  const openCapitalModal = (mode: CapitalTxType) => {
    setCapitalModal(mode);
    setCapPersonId(equityPeople[0]?.personId || 'owner');
    setCapAmt('');
    setCapMode('cash');
    setCapDate(today);
    setCapNote('');
    setCapErr('');
  };

  const handleSaveCapital = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!capitalModal) return;
    const amt = Math.round(Number(capAmt));
    if (!Number.isFinite(amt) || amt <= 0) {
      setCapErr('Enter a valid positive amount.');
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
        paymentMethod: capMode,
        dateKey: capDate,
        note: capNote.trim(),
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

  const handleSaveWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!withdrawTarget) return;
    const amt = Math.round(Number(wdAmt));
    if (!Number.isFinite(amt) || amt <= 0) {
      setWdErr('Enter a valid positive amount.');
      return;
    }
    setWdSaving(true);
    setWdErr('');
    try {
      await createPartnerWithdrawal({
        personId: withdrawTarget.personId,
        personName: withdrawTarget.personName,
        role: withdrawTarget.role === 'owner' ? 'owner' : 'partner',
        amount: amt,
        paymentMethod: wdMode,
        dateKey: wdDate,
        note: wdNote.trim() || 'Mid-week withdrawal',
      });
      setWithdrawTarget(null);
      await onRefresh();
    } catch (err) {
      setWdErr(err instanceof Error ? err.message : 'Failed to log withdrawal.');
    } finally {
      setWdSaving(false);
    }
  };

  const handleAddPartner = async (e: React.FormEvent) => {
    e.preventDefault();
    const pct = Number(newPartnerPercent);
    if (!newPartnerName.trim() || !Number.isFinite(pct) || pct <= 0 || pct > 80) {
      setPartnerErr('Enter partner name and a valid share percentage (1–80%).');
      return;
    }
    const existingPartners = staffMembers.filter((m) => m.role === 'partner');
    const slot = existingPartners.some((p) => p.partnerSlot === 'partner_1') ? 'partner_2' : 'partner_1';
    setSavingPartner(true);
    setPartnerErr('');
    try {
      await saveStaffPartner({
        personName: newPartnerName.trim(),
        role: 'partner',
        payType: 'profit_share',
        sharePercentOrSalary: pct,
        status: 'active',
        partnerSlot: slot,
        phone: newPartnerPhone.trim(),
      });
      setNewPartnerName('');
      setNewPartnerPhone('');
      setNewPartnerPercent('20');
      setShowAddPartner(false);
      await onRefresh();
    } catch (err) {
      setPartnerErr(err instanceof Error ? err.message : 'Failed to add partner.');
    } finally {
      setSavingPartner(false);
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
        ownerQarzPayMode: ownerQarzPayMode,
        payoutMethod,
        partnerDispositions: dispMap,
        note: settlementNote.trim() || 'Weekly Friday Settlement',
      });
      setSettlementNote('');
      setOwnerQarzLoanId('');
      setOwnerQarzAmt('');
      setSettleSuccess('Weekly Friday settlement locked and all partner ledgers updated.');
      await onRefresh();
    } catch (err) {
      setSettleError(err instanceof Error ? err.message : 'Friday settlement failed.');
    } finally {
      setSettling(false);
    }
  };

  const handleAddLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.round(Number(loanAmt));
    if (!loanLender.trim() || !Number.isFinite(amt) || amt <= 0) {
      setLoanErr('Enter lender name and a positive loan amount.');
      return;
    }
    setLoanSaving(true);
    setLoanErr('');
    try {
      await createOwnerLoan({
        lenderName: loanLender.trim(),
        phone: loanPhone.trim(),
        totalAmount: amt,
        depositMode: loanDepositMode,
        dateKey: loanDate,
        note: loanNote.trim(),
      });
      setLoanLender('');
      setLoanPhone('');
      setLoanAmt('');
      setLoanNote('');
      setShowAddLoan(false);
      await onRefresh();
    } catch (err) {
      setLoanErr(err instanceof Error ? err.message : 'Failed to add loan.');
    } finally {
      setLoanSaving(false);
    }
  };

  const handleRepayLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayLoan) return;
    const amt = Math.round(Number(repayAmt));
    if (!Number.isFinite(amt) || amt <= 0) {
      setRepayErr('Enter a valid positive repayment amount.');
      return;
    }
    if (amt > repayLoan.remainingBalance) {
      setRepayErr(`Maximum remaining balance is ${formatRs(repayLoan.remainingBalance)}.`);
      return;
    }
    setRepaySaving(true);
    setRepayErr('');
    try {
      await repayOwnerLoan(repayLoan.id, {
        amount: amt,
        source: repaySource,
        paymentMethod: repaySource === 'profit_share' ? repayMode : repaySource,
        dateKey: repayDate,
        note: repayNote.trim(),
      });
      setRepayLoan(null);
      await onRefresh();
    } catch (err) {
      setRepayErr(err instanceof Error ? err.message : 'Failed to record loan payment.');
    } finally {
      setRepaySaving(false);
    }
  };

  const ledgerTypeLabel = (entryType: string) => {
    switch (entryType) {
      case 'profit_share':
        return 'Weekly Profit Share';
      case 'withdrawal':
        return 'Mid-Week Withdrawal';
      case 'reinvest':
        return 'Reinvested into Capital';
      case 'qarz_deduction':
        return 'Qarz Paid from Profit';
      case 'payout':
        return 'Friday Payout';
      default:
        return entryType;
    }
  };

  return (
    <div className="space-y-5">
      {/* TOP 3 LIVE BALANCE CARDS ONLY (Cash in Hand, Bank Balance, 10% Business Reserve Fund) */}
      <div>
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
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
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
          >
            <ArrowRightLeft className="h-3.5 w-3.5 text-blue-600" />
            Cash → Bank Transfer
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-slate-500">
              <Wallet className="h-4 w-4 text-[#16A34A]" />
              <span className="text-xs font-semibold">Cash in Hand</span>
            </div>
            <p
              className={`mt-1.5 text-xl sm:text-2xl font-extrabold tabular-nums ${
                cashInHand >= 0 ? 'text-slate-900' : 'text-[#DC2626]'
              }`}
            >
              {formatRs(cashInHand)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">Physical Galla</p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-slate-500">
              <Landmark className="h-4 w-4 text-blue-600" />
              <span className="text-xs font-semibold">Bank Balance</span>
            </div>
            <p
              className={`mt-1.5 text-xl sm:text-2xl font-extrabold tabular-nums ${
                bankBalance >= 0 ? 'text-slate-900' : 'text-[#DC2626]'
              }`}
            >
              {formatRs(bankBalance)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">Business Bank Account</p>
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4">
            <div className="flex items-center gap-2 text-[#16A34A]">
              <ShieldCheck className="h-4 w-4" />
              <span className="text-xs font-bold">10% Business Reserve Fund</span>
            </div>
            <p className="mt-1.5 text-xl sm:text-2xl font-extrabold text-[#16A34A] tabular-nums">
              {formatRs(businessReserveFund)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">Locked 10% Friday profit reserve</p>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* SECTION 1: INVESTMENT (CAPITAL MANAGEMENT)                        */}
      {/* ================================================================= */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#16A34A]" />
              <h3 className="text-base font-extrabold text-slate-900">
                Investment (Capital Management)
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Track fresh capital injections, reinvested profits (zero double-count), and capital withdrawals.
            </p>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Total Invested Capital
            </p>
            <p className="text-xl font-extrabold text-slate-900 tabular-nums">
              {formatRs(workspace.totalInvestedCapital)}
            </p>
          </div>
        </div>

        {/* 3 Clean Capital Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => openCapitalModal('in')}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#16A34A] px-3 py-2 text-xs font-bold text-white hover:bg-green-700"
          >
            <Plus className="h-4 w-4" />
            Add Fresh Investment
          </button>
          <button
            type="button"
            onClick={() => openCapitalModal('reinvest')}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-[#16A34A] hover:bg-emerald-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reinvest Profit
          </button>
          <button
            type="button"
            onClick={() => openCapitalModal('out')}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-bold text-[#DC2626] hover:bg-red-50"
          >
            Withdraw from Investment
          </button>
        </div>

        {/* Per-Partner Capital Breakdown */}
        {workspace.capitalByPerson.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {workspace.capitalByPerson.map((p) => (
              <div
                key={p.personId}
                className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 truncate">{p.personName}</p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    Fresh {formatRs(p.totalAdded)} · Reinvest {formatRs(p.totalReinvested)}
                    {p.totalWithdrawn > 0 ? ` · Out ${formatRs(p.totalWithdrawn)}` : ''}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-extrabold text-slate-900 tabular-nums">
                  {formatRs(p.netInvestedCapital)}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Capital Transaction History */}
        {workspace.capitalTransactions.length > 0 && (
          <div className="border-t border-slate-100 pt-3">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">
              Capital History
            </p>
            <div className="divide-y divide-slate-100">
              {workspace.capitalTransactions.slice(0, 8).map((tx) => (
                <div key={tx.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-800 truncate">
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
                    </p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {formatShortDate(tx.dateKey)}
                      {tx.txType !== 'reinvest' ? ` · ${getPaymentMethodLabel(tx.paymentMethod)}` : ' · Internal Transfer'}
                      {tx.note ? ` · ${tx.note}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`font-extrabold tabular-nums ${
                        tx.txType === 'out' ? 'text-[#DC2626]' : 'text-[#16A34A]'
                      }`}
                    >
                      {tx.txType === 'out' ? '-' : '+'}
                      {formatRs(tx.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteCapitalTransaction(tx.id);
                        await onRefresh();
                      }}
                      className="p-1 text-slate-300 hover:text-[#DC2626]"
                      aria-label={`Delete capital transaction for ${tx.personName}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* SECTION 2: PARTNERS & MY ACCOUNT (FRIDAY SETTLEMENT + LEDGER)     */}
      {/* ================================================================= */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Partners &amp; My Account (Weekly Friday Settlement)
            </h3>
            <p className="text-xs text-slate-500">
              Period: {formatShortDate(fridayHisab.periodStart)} – {formatShortDate(fridayHisab.periodEnd)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowAddPartner(true);
                setPartnerErr('');
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add Partner
            </button>
            <button
              type="button"
              onClick={() => setShowReport(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <FileText className="h-3.5 w-3.5" />
              Friday Report
            </button>
          </div>
        </div>

        {/* Dedicated Account Cards for Me (Owner) & Each Partner */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {partnerAccounts.map((acc) => {
            const isOverdrawn = acc.currentRunningBalance < 0 || acc.nextCarryForwardIfUnpaid < 0;
            return (
              <div
                key={acc.personId}
                className={`rounded-2xl border p-4 space-y-3 ${
                  acc.role === 'owner'
                    ? 'border-emerald-200 bg-emerald-50/30'
                    : 'border-slate-200 bg-slate-50/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold text-slate-900">
                      {acc.personName}
                    </p>
                    <p className="text-[11px] font-semibold text-slate-500">
                      {acc.role === 'owner' ? 'Owner Account' : 'Partner Account'} · {acc.sharePercent}% Share
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`text-base font-extrabold tabular-nums ${
                        acc.currentRunningBalance < 0
                          ? 'text-[#DC2626]'
                          : acc.currentRunningBalance > 0
                          ? 'text-[#16A34A]'
                          : 'text-slate-700'
                      }`}
                    >
                      {formatRs(acc.currentRunningBalance)}
                    </p>
                    <p className="text-[10px] font-semibold text-slate-400">Running Balance</p>
                  </div>
                </div>

                {isOverdrawn && (
                  <div className="flex items-center gap-1.5 rounded-xl bg-red-50 px-3 py-2 text-[11px] font-bold text-[#DC2626]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Overdrawn: {formatRs(Math.min(acc.currentRunningBalance, acc.nextCarryForwardIfUnpaid))} carries forward to next Friday
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-1.5 text-[11px] rounded-xl bg-white p-2.5 border border-slate-100">
                  <div>
                    <span className="block text-slate-400">Prev C/F</span>
                    <span
                      className={`font-bold tabular-nums ${
                        acc.previousCarryForward < 0 ? 'text-[#DC2626]' : 'text-slate-800'
                      }`}
                    >
                      {formatRs(acc.previousCarryForward)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-400">Week Share</span>
                    <span className="font-bold text-[#16A34A] tabular-nums">
                      +{formatRs(acc.weeklyProfitShare)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-400">Withdrawn</span>
                    <span className="font-bold text-[#DC2626] tabular-nums">
                      -{formatRs(acc.withdrawalsThisWeek)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setWithdrawTarget(acc);
                      setWdAmt('');
                      setWdMode('cash');
                      setWdDate(today);
                      setWdNote('');
                      setWdErr('');
                    }}
                    className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
                  >
                    Log Withdrawal
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryPartnerId(acc.personId)}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    <History className="h-3.5 w-3.5" />
                    View Full History
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Weekly P&L Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[11px] font-medium text-slate-500">Combined Sales</p>
            <p className="mt-0.5 text-sm sm:text-base font-extrabold text-slate-900 tabular-nums">
              {formatRs(fridayHisab.combinedSales)}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[11px] font-medium text-slate-500">Mandi Purchases</p>
            <p className="mt-0.5 text-sm sm:text-base font-extrabold text-[#DC2626] tabular-nums">
              -{formatRs(fridayHisab.mandiPurchases)}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[11px] font-medium text-slate-500">Expenses &amp; Staff</p>
            <p className="mt-0.5 text-sm sm:text-base font-extrabold text-[#DC2626] tabular-nums">
              -{formatRs(fridayHisab.dailyExpenses + fridayHisab.staffSalaries)}
            </p>
          </div>
          <div className="rounded-xl bg-emerald-50/70 p-3">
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

        {/* Weekly Settlement Formula Breakdown & Dispositions */}
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs bg-emerald-50/40">
            <span className="font-bold text-[#16A34A]">10% Business Reserve Fund (Automatic)</span>
            <span className="font-extrabold text-[#16A34A] tabular-nums whitespace-nowrap shrink-0">
              {formatRs(fridayHisab.split.investmentFundShare)}
            </span>
          </div>

          {partnerAccounts.map((acc) => {
            const choice = partnerDispositions[acc.personId] || 'payout';
            return (
              <div
                key={`settle_${acc.personId}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-slate-900">
                    {acc.personName} ({acc.sharePercent}%)
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    Prev {formatRs(acc.previousCarryForward)} + Share {formatRs(acc.weeklyProfitShare)} - Withdrawn{' '}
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
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 shrink-0"
                  >
                    <option value="payout">Payout ({payoutMethod === 'bank' ? 'Bank' : 'Cash'})</option>
                    <option value="reinvest">Reinvest into Capital</option>
                    <option value="carry_forward">Leave in Running Account</option>
                  </select>
                )}
              </div>
            );
          })}
        </div>

        {/* Owner-Only Pay Qarz from My Profit Share Selector */}
        {openLoans.length > 0 && (ownerAccount?.netPayableThisWeek ?? 0) > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 space-y-3">
            <div>
              <p className="text-xs font-extrabold text-slate-900">
                Pay My Qarz from My Profit Share (Owner Only)
              </p>
              <p className="text-[11px] text-slate-600">
                Deducts strictly from your Owner net payable. Partner shares &amp; 10% Reserve Fund are untouched.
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
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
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
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold tabular-nums disabled:opacity-50"
              />

              <select
                aria-label="Qarz disbursement account"
                disabled={!ownerQarzLoanId}
                value={ownerQarzPayMode}
                onChange={(e) => setOwnerQarzPayMode(e.target.value as PaymentChannel)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 disabled:opacity-50"
              >
                <option value="cash">Pay Lender via Cash</option>
                <option value="bank">Pay Lender via Bank</option>
              </select>
            </div>
          </div>
        )}

        {settleSuccess && (
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-[#16A34A]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {settleSuccess}
          </div>
        )}
        {settleError && (
          <div className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-[#DC2626]">
            {settleError}
          </div>
        )}

        {/* Payout Mode + Note + Lock & Settle CTA */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="grid grid-cols-2 gap-1.5">
            {PAYMENT_MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => setPayoutMethod(m.value)}
                className={`min-h-[40px] rounded-xl border px-2 py-1.5 text-xs font-bold ${
                  payoutMethod === m.value
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 text-slate-600'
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
            className="sm:col-span-2 rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
          />
        </div>

        <button
          type="button"
          disabled={settling || fridayHisab.split.netProfit <= 0}
          onClick={() => void handleSettleFriday()}
          className="w-full min-h-[48px] rounded-xl bg-[#16A34A] py-3 text-sm font-extrabold text-white hover:bg-green-700 disabled:opacity-50"
        >
          {settling
            ? 'Settling...'
            : fridayHisab.split.netProfit <= 0
            ? 'No Positive Weekly Profit Yet to Settle'
            : 'Lock & Settle Weekly Friday'}
        </button>

        {/* Past Locked Friday Settlements */}
        {fridayHisab.settlements.length > 0 && (
          <div className="border-t border-slate-100 pt-3">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">
              Past Locked Friday Settlements
            </p>
            <div className="divide-y divide-slate-100">
              {fridayHisab.settlements.slice(0, 5).map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div>
                    <p className="font-bold text-slate-800">
                      {formatShortDate(s.periodStart)} – {formatShortDate(s.periodEnd)}
                    </p>
                    <p className="text-[11px] text-slate-400 tabular-nums">
                      10% Reserve: {formatRs(s.investmentFundShare)}
                      {(s.ownerQarzRepayment ?? 0) > 0
                        ? ` · Qarz Paid: ${formatRs(s.ownerQarzRepayment || 0)}`
                        : ''}
                    </p>
                  </div>
                  <span className="font-extrabold text-[#16A34A] tabular-nums">
                    {formatRs(s.netProfit)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* SECTION 3: MY LOANS / QARZ (REPAYABLE FROM MY PROFIT SHARE)       */}
      {/* ================================================================= */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <HandCoins className="h-4 w-4 text-[#DC2626]" />
              <h3 className="text-base font-extrabold text-slate-900">
                My Loans / Qarz (Repayable from My Profit Share)
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Personal/owner loans repaid exclusively from your Owner profit share — never reduces partner shares.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Remaining Qarz
              </p>
              <p className="text-lg font-extrabold text-[#DC2626] tabular-nums">
                {formatRs(workspace.totalOwnerLoansRemaining)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowAddLoan(true);
                setLoanErr('');
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              Add Qarz
            </button>
          </div>
        </div>

        {workspace.ownerLoans.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-400">
            No Owner Qarz / Loans recorded. Click &ldquo;Add Qarz&rdquo; if you borrowed funds to repay from your profit share.
          </p>
        ) : (
          <div className="space-y-3">
            {workspace.ownerLoans.map((loan) => {
              const pct = loan.totalAmount > 0 ? Math.min(100, Math.round((loan.repaidAmount / loan.totalAmount) * 100)) : 0;
              return (
                <div
                  key={loan.id}
                  className="rounded-2xl border border-slate-200 bg-slate-50/40 p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-extrabold text-slate-900">
                        {loan.lenderName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatShortDate(loan.dateKey)} · Deposited to{' '}
                        {loan.depositMode === 'personal'
                          ? 'Personal Only'
                          : getPaymentMethodLabel(loan.depositMode)}
                        {loan.phone ? ` · ${loan.phone}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <p
                          className={`text-sm font-extrabold tabular-nums ${
                            loan.remainingBalance > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
                          }`}
                        >
                          {loan.remainingBalance > 0 ? formatRs(loan.remainingBalance) : 'Paid Off'}
                        </p>
                        <p className="text-[10px] text-slate-400 tabular-nums">
                          {formatRs(loan.repaidAmount)} / {formatRs(loan.totalAmount)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteOwnerLoan(loan.id);
                          await onRefresh();
                        }}
                        className="p-1.5 text-slate-300 hover:text-[#DC2626]"
                        aria-label={`Delete loan from ${loan.lenderName}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Repayment Progress Bar */}
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-[#16A34A] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  {loan.remainingBalance > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setRepayLoan(loan);
                        setRepayAmt('');
                        setRepaySource('profit_share');
                        setRepayMode('cash');
                        setRepayDate(today);
                        setRepayNote('');
                        setRepayErr('');
                      }}
                      className="min-h-[38px] w-full sm:w-auto rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      Record Qarz Payment
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Qarz Repayment History */}
        {workspace.ownerLoanRepayments.length > 0 && (
          <div className="border-t border-slate-100 pt-3">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">
              Qarz Repayment History
            </p>
            <div className="divide-y divide-slate-100">
              {workspace.ownerLoanRepayments.slice(0, 6).map((rp) => (
                <div key={rp.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-800 truncate">{rp.lenderName}</p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {formatShortDate(rp.dateKey)} ·{' '}
                      {rp.source === 'profit_share'
                        ? 'From Owner Profit Share'
                        : `From Business ${getPaymentMethodLabel(rp.source)}`}
                      {rp.note ? ` · ${rp.note}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 font-extrabold text-[#16A34A] tabular-nums">
                    {formatRs(rp.amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* MODALS                                                            */}
      {/* ================================================================= */}

      {/* Capital Transaction Modal */}
      {capitalModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <form
            onSubmit={handleSaveCapital}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  {capitalModal === 'in'
                    ? 'Add Fresh Investment'
                    : capitalModal === 'reinvest'
                    ? 'Reinvest Profit into Capital'
                    : 'Withdraw from Investment'}
                </h4>
                <p className="text-xs text-slate-500">
                  {capitalModal === 'in'
                    ? `Adds to Total Invested Capital & ${capMode === 'bank' ? 'Bank Balance' : 'Cash in Hand'}`
                    : capitalModal === 'reinvest'
                    ? 'Moves profit balance to Capital (zero Cash/Bank double-counting)'
                    : `Deducts from Invested Capital & ${capMode === 'bank' ? 'Bank Balance' : 'Cash in Hand'}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCapitalModal(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {capErr && (
              <div className="rounded-xl bg-red-50 px-3 py-2 text-xs text-[#DC2626]">{capErr}</div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Person (Owner / Partner)
              </label>
              <select
                value={capPersonId}
                onChange={(e) => setCapPersonId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold"
              >
                {equityPeople.map((p) => (
                  <option key={p.personId} value={p.personId}>
                    {p.personName}
                    {capitalModal === 'reinvest' ? ` (Profit Bal: ${formatRs(p.runningBal)})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (Rs)</label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                required
                autoFocus
                value={capAmt}
                onChange={(e) => setCapAmt(e.target.value)}
                placeholder="0"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-2xl font-extrabold tabular-nums focus:border-[#16A34A] focus:bg-white focus:outline-none"
              />
            </div>

            {capitalModal !== 'reinvest' && (
              <div>
                <p className="text-xs font-semibold text-slate-600 mb-1.5">Account / Mode</p>
                <div className="grid grid-cols-2 gap-2">
                  {PAYMENT_MODES.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setCapMode(m.value)}
                      className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold ${
                        capMode === m.value
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="date"
                value={capDate}
                onChange={(e) => setCapDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <input
                type="text"
                value={capNote}
                onChange={(e) => setCapNote(e.target.value)}
                placeholder="Note (optional)"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={capSaving}
              className={`w-full min-h-[46px] rounded-xl py-3 text-sm font-extrabold text-white disabled:opacity-60 ${
                capitalModal === 'out'
                  ? 'bg-[#DC2626] hover:bg-red-700'
                  : 'bg-[#16A34A] hover:bg-green-700'
              }`}
            >
              {capSaving ? 'Saving...' : 'Save Capital Entry'}
            </button>
          </form>
        </div>
      )}

      {/* Cash -> Bank Transfer Modal */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <form
            onSubmit={handleSaveTransfer}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-base font-extrabold text-slate-900">
                Deposit Cash to Bank (Galla → Bank)
              </h4>
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {transferErr && (
              <div className="rounded-xl bg-red-50 px-3 py-2 text-xs text-[#DC2626]">{transferErr}</div>
            )}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              required
              autoFocus
              value={transferAmt}
              onChange={(e) => setTransferAmt(e.target.value)}
              placeholder="Amount (Rs)"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-2xl font-extrabold tabular-nums"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="date"
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <input
                type="text"
                value={transferNote}
                onChange={(e) => setTransferNote(e.target.value)}
                placeholder="Note (optional)"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={transferSaving}
              className="w-full min-h-[46px] rounded-xl bg-slate-900 py-3 text-sm font-extrabold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {transferSaving ? 'Transferring...' : 'Transfer Cash → Bank'}
            </button>
          </form>
        </div>
      )}

      {/* Log Partner / Owner Withdrawal Modal */}
      {withdrawTarget && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <form
            onSubmit={handleSaveWithdrawal}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  Log Withdrawal · {withdrawTarget.personName}
                </h4>
                <p className="text-xs text-slate-500">
                  Deducts from {wdMode === 'bank' ? 'Bank Balance' : 'Cash in Hand'} &amp; running profit account
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWithdrawTarget(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {wdErr && (
              <div className="rounded-xl bg-red-50 px-3 py-2 text-xs text-[#DC2626]">{wdErr}</div>
            )}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              required
              autoFocus
              value={wdAmt}
              onChange={(e) => setWdAmt(e.target.value)}
              placeholder="Amount (Rs)"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-2xl font-extrabold tabular-nums"
            />
            <div className="grid grid-cols-2 gap-2">
              {PAYMENT_MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setWdMode(m.value)}
                  className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold ${
                    wdMode === m.value
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="date"
                value={wdDate}
                onChange={(e) => setWdDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <input
                type="text"
                value={wdNote}
                onChange={(e) => setWdNote(e.target.value)}
                placeholder="Reason / Note"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={wdSaving}
              className="w-full min-h-[46px] rounded-xl bg-[#DC2626] py-3 text-sm font-extrabold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {wdSaving ? 'Saving...' : 'Log Withdrawal'}
            </button>
          </form>
        </div>
      )}

      {/* Partner / Owner Running Ledger History Modal */}
      {historyAccount && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`${historyAccount.personName} Ledger History`}
        >
          <div className="w-full max-w-lg max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  {historyAccount.personName} — Full Running Ledger
                </h4>
                <p className="text-xs text-slate-500 tabular-nums">
                  Current Running Balance:{' '}
                  <strong
                    className={
                      historyAccount.currentRunningBalance < 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
                    }
                  >
                    {formatRs(historyAccount.currentRunningBalance)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryPartnerId(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 px-5 py-2">
              {historyAccount.ledger.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">
                  No ledger entries yet for {historyAccount.personName}.
                </p>
              ) : (
                historyAccount.ledger.map((row) => (
                  <div key={row.id} className="flex items-center justify-between gap-2 py-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900">{ledgerTypeLabel(row.entryType)}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {formatShortDate(row.dateKey)} · {getPaymentMethodLabel(row.paymentMethod)}
                        {row.note ? ` · ${row.note}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <p
                          className={`font-extrabold tabular-nums ${
                            row.delta >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                          }`}
                        >
                          {row.delta >= 0 ? '+' : ''}
                          {formatRs(row.delta)}
                        </p>
                        <p className="text-[10px] text-slate-400 tabular-nums">
                          Bal: {formatRs(row.runningBalance)}
                        </p>
                      </div>
                      {row.entryType === 'withdrawal' && !row.settlementId && (
                        <button
                          type="button"
                          onClick={async () => {
                            await deletePartnerWithdrawal(row.id);
                            await onRefresh();
                          }}
                          className="p-1 text-slate-300 hover:text-[#DC2626]"
                          aria-label="Delete withdrawal"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add Partner Modal */}
      {showAddPartner && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <form
            onSubmit={handleAddPartner}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-base font-extrabold text-slate-900">Add Profit-Share Partner</h4>
              <button
                type="button"
                onClick={() => setShowAddPartner(false)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {partnerErr && (
              <div className="rounded-xl bg-red-50 px-3 py-2 text-xs text-[#DC2626]">{partnerErr}</div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Partner Name</label>
              <input
                type="text"
                required
                value={newPartnerName}
                onChange={(e) => setNewPartnerName(e.target.value)}
                placeholder="e.g. Usman Partner"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Profit Share (%)
                </label>
                <input
                  type="number"
                  min={1}
                  max={80}
                  required
                  value={newPartnerPercent}
                  onChange={(e) => setNewPartnerPercent(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Phone</label>
                <input
                  type="tel"
                  value={newPartnerPhone}
                  onChange={(e) => setNewPartnerPhone(e.target.value)}
                  placeholder="03001234567"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={savingPartner}
              className="w-full min-h-[46px] rounded-xl bg-[#16A34A] py-3 text-sm font-extrabold text-white hover:bg-green-700 disabled:opacity-60"
            >
              {savingPartner ? 'Saving...' : 'Add Partner'}
            </button>
          </form>
        </div>
      )}

      {/* Add My Loan / Qarz Modal */}
      {showAddLoan && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <form
            onSubmit={handleAddLoan}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-base font-extrabold text-slate-900">Add My Loan / Qarz</h4>
              <button
                type="button"
                onClick={() => setShowAddLoan(false)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {loanErr && (
              <div className="rounded-xl bg-red-50 px-3 py-2 text-xs text-[#DC2626]">{loanErr}</div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Lender Name</label>
                <input
                  type="text"
                  required
                  value={loanLender}
                  onChange={(e) => setLoanLender(e.target.value)}
                  placeholder="e.g. Uncle Tariq"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Phone</label>
                <input
                  type="tel"
                  value={loanPhone}
                  onChange={(e) => setLoanPhone(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Loan Amount (Rs)</label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                required
                value={loanAmt}
                onChange={(e) => setLoanAmt(e.target.value)}
                placeholder="0"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-2xl font-extrabold tabular-nums"
              />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-600 mb-1.5">Where was this money placed?</p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'cash', label: 'Cash' },
                    { id: 'bank', label: 'Bank' },
                    { id: 'personal', label: 'Personal Only' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLoanDepositMode(opt.id)}
                    className={`min-h-[40px] rounded-xl border px-2 py-1.5 text-xs font-bold ${
                      loanDepositMode === opt.id
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="date"
                value={loanDate}
                onChange={(e) => setLoanDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <input
                type="text"
                value={loanNote}
                onChange={(e) => setLoanNote(e.target.value)}
                placeholder="Note (optional)"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={loanSaving}
              className="w-full min-h-[46px] rounded-xl bg-[#16A34A] py-3 text-sm font-extrabold text-white hover:bg-green-700 disabled:opacity-60"
            >
              {loanSaving ? 'Saving...' : 'Save Loan / Qarz'}
            </button>
          </form>
        </div>
      )}

      {/* Record Qarz Payment Modal */}
      {repayLoan && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <form
            onSubmit={handleRepayLoan}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  Record Qarz Payment · {repayLoan.lenderName}
                </h4>
                <p className="text-xs text-slate-500">
                  Remaining Balance: {formatRs(repayLoan.remainingBalance)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRepayLoan(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {repayErr && (
              <div className="rounded-xl bg-red-50 px-3 py-2 text-xs text-[#DC2626]">{repayErr}</div>
            )}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={repayLoan.remainingBalance}
              required
              autoFocus
              value={repayAmt}
              onChange={(e) => setRepayAmt(e.target.value)}
              placeholder={`Max ${repayLoan.remainingBalance}`}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-2xl font-extrabold tabular-nums"
            />
            <div>
              <p className="text-xs font-semibold text-slate-600 mb-1.5">Repayment Source</p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'profit_share', label: 'My Profit' },
                    { id: 'cash', label: 'Cash' },
                    { id: 'bank', label: 'Bank' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRepaySource(opt.id)}
                    className={`min-h-[40px] rounded-xl border px-2 py-1.5 text-xs font-bold ${
                      repaySource === opt.id
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            {repaySource === 'profit_share' && (
              <div>
                <p className="text-xs font-semibold text-slate-600 mb-1.5">
                  Disburse from Account
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {PAYMENT_MODES.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setRepayMode(m.value)}
                      className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-bold ${
                        repayMode === m.value
                          ? 'border-[#16A34A] bg-[#16A34A]/10 text-[#16A34A]'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="date"
                value={repayDate}
                onChange={(e) => setRepayDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <input
                type="text"
                value={repayNote}
                onChange={(e) => setRepayNote(e.target.value)}
                placeholder="Note (optional)"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={repaySaving}
              className="w-full min-h-[46px] rounded-xl bg-[#16A34A] py-3 text-sm font-extrabold text-white hover:bg-green-700 disabled:opacity-60"
            >
              {repaySaving ? 'Saving...' : 'Record Payment'}
            </button>
          </form>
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
