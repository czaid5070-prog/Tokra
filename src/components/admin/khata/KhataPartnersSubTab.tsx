import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  HandCoins,
  History,
  Plus,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  OwnerLoan,
  OwnerLoanDepositMode,
  OwnerLoanRepaymentSource,
  PartnerAccountSummary,
  PaymentChannel,
  TijoriWorkspaceSnapshot,
} from '../../../types';
import { getTodayDateKey } from '../../../utils/calculations';
import { formatRs, formatShortDate, getPaymentMethodLabel } from '../../../utils/labels';
import {
  createOwnerLoan,
  createPartnerWithdrawal,
  deleteOwnerLoan,
  deletePartnerWithdrawal,
  repayOwnerLoan,
  saveStaffPartner,
} from '../../../lib/apiService';

interface KhataPartnersSubTabProps {
  workspace: TijoriWorkspaceSnapshot | null;
  onRefresh: () => Promise<void>;
}

const PAYMENT_MODES: { value: PaymentChannel; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank' },
];

export const KhataPartnersSubTab: React.FC<KhataPartnersSubTabProps> = ({
  workspace,
  onRefresh,
}) => {
  const today = getTodayDateKey();

  // Add Partner Modal
  const [showAddPartner, setShowAddPartner] = useState(false);
  const [partnerName, setPartnerName] = useState('');
  const [partnerPhone, setPartnerPhone] = useState('');
  const [partnerShare, setPartnerShare] = useState('10');
  const [partnerSaving, setPartnerSaving] = useState(false);
  const [partnerErr, setPartnerErr] = useState('');

  // Log Mid-Week Partner/Owner Withdrawal Modal
  const [withdrawTarget, setWithdrawTarget] = useState<PartnerAccountSummary | null>(null);
  const [wdAmt, setWdAmt] = useState('');
  const [wdMode, setWdMode] = useState<PaymentChannel>('cash');
  const [wdDate, setWdDate] = useState(today);
  const [wdNote, setWdNote] = useState('');
  const [wdSaving, setWdSaving] = useState(false);
  const [wdErr, setWdErr] = useState('');

  // Partner Full Running History Modal
  const [historyTargetId, setHistoryTargetId] = useState<string | null>(null);

  // Add Owner Qarz / Loan Modal
  const [showAddLoan, setShowAddLoan] = useState(false);
  const [loanLender, setLoanLender] = useState('');
  const [loanPhone, setLoanPhone] = useState('');
  const [loanAmt, setLoanAmt] = useState('');
  const [loanDepositMode, setLoanDepositMode] = useState<OwnerLoanDepositMode>('bank');
  const [loanDate, setLoanDate] = useState(today);
  const [loanNote, setLoanNote] = useState('');
  const [loanSaving, setLoanSaving] = useState(false);
  const [loanErr, setLoanErr] = useState('');

  // Repay Owner Qarz Modal
  const [repayLoan, setRepayLoan] = useState<OwnerLoan | null>(null);
  const [repayAmt, setRepayAmt] = useState('');
  const [repaySource, setRepaySource] = useState<OwnerLoanRepaymentSource>('profit_share');
  const [repayMode, setRepayMode] = useState<PaymentChannel>('cash');
  const [repayDate, setRepayDate] = useState(today);
  const [repayNote, setRepayNote] = useState('');
  const [repaySaving, setRepaySaving] = useState(false);
  const [repayErr, setRepayErr] = useState('');

  // Inline destructive confirmations + error banner
  const [confirmDeleteLoanId, setConfirmDeleteLoanId] = useState<string | null>(null);
  const [confirmDeleteWithdrawalId, setConfirmDeleteWithdrawalId] = useState<string | null>(null);
  const [deletingActionId, setDeletingActionId] = useState<string | null>(null);
  const [partnerToastError, setPartnerToastError] = useState('');

  const partnerAccounts = workspace?.partnerAccounts ?? [];
  const ownerLoans = workspace?.ownerLoans ?? [];
  const ownerLoanRepayments = workspace?.ownerLoanRepayments ?? [];
  const totalOwnerLoansRemaining = workspace?.totalOwnerLoansRemaining ?? 0;

  const historyTarget = useMemo(
    () => partnerAccounts.find((p) => p.personId === historyTargetId) ?? null,
    [partnerAccounts, historyTargetId]
  );

  if (!workspace) {
    return (
      <div className="px-4 py-12 text-center text-sm text-slate-400">
        Loading partner accounts &amp; loans...
      </div>
    );
  }

  const handleAddPartner = async (e: React.FormEvent) => {
    e.preventDefault();
    const pct = Number(partnerShare);
    if (!partnerName.trim() || !Number.isFinite(pct) || pct <= 0 || pct > 80) {
      setPartnerErr('Enter a partner name and valid profit share % (1–80).');
      return;
    }
    setPartnerSaving(true);
    setPartnerErr('');
    try {
      await saveStaffPartner({
        personName: partnerName.trim(),
        role: 'partner',
        payType: 'profit_share',
        sharePercentOrSalary: pct,
        phone: partnerPhone.trim(),
        status: 'active',
      });
      setPartnerName('');
      setPartnerPhone('');
      setPartnerShare('10');
      setShowAddPartner(false);
      await onRefresh();
    } catch (err) {
      setPartnerErr(err instanceof Error ? err.message : 'Failed to add partner.');
    } finally {
      setPartnerSaving(false);
    }
  };

  const handleLogWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!withdrawTarget) return;
    const amt = Math.round(Number(wdAmt));
    if (!Number.isFinite(amt) || amt <= 0) {
      setWdErr('Enter a valid positive withdrawal amount.');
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
        note: wdNote.trim(),
      });
      setWithdrawTarget(null);
      await onRefresh();
    } catch (err) {
      setWdErr(err instanceof Error ? err.message : 'Failed to log withdrawal.');
    } finally {
      setWdSaving(false);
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
      setLoanErr(err instanceof Error ? err.message : 'Failed to save loan.');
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
    <div className="bg-white">
      {partnerToastError && (
        <div className="mx-4 sm:mx-6 mt-3 flex items-center justify-between gap-2 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-[#DC2626]">
          <span>{partnerToastError}</span>
          <button
            type="button"
            onClick={() => setPartnerToastError('')}
            className="text-red-500 hover:text-red-700"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {/* SECTION 1: PARTNERS & MY ACCOUNT */}
      <div className="px-4 sm:px-6 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
            Partners &amp; My Account
          </h3>
          <p className="text-xs text-slate-500">
            80% profit pool (Owner + Partners) · Running carry-forward balances
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowAddPartner(true);
            setPartnerErr('');
          }}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-2 text-xs font-bold text-white hover:bg-green-700"
        >
          <UserPlus className="h-3.5 w-3.5" />
          Add Partner
        </button>
      </div>

      {/* Flat Hairline-Divided Partner Rows */}
      <div className="divide-y divide-gray-100">
        {partnerAccounts.map((acc) => {
          const isOwner = acc.role === 'owner';
          return (
            <div key={acc.personId} className="px-4 sm:px-6 py-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-slate-900 truncate">
                    {acc.personName}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isOwner ? 'Owner Account' : 'Partner Account'} · {acc.sharePercent}% Share
                    {!acc.active ? ' · Inactive' : ''}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p
                    className={`text-base sm:text-lg font-extrabold tabular-nums ${
                      acc.currentRunningBalance < 0
                        ? 'text-[#DC2626]'
                        : acc.currentRunningBalance > 0
                        ? 'text-[#16A34A]'
                        : 'text-slate-900'
                    }`}
                  >
                    {formatRs(acc.currentRunningBalance)}
                  </p>
                  <p className="text-[11px] text-slate-400">Running Balance</p>
                </div>
              </div>

              {/* Clean Flat 3-Column Metric Strip */}
              <div className="grid grid-cols-3 divide-x divide-gray-100 bg-gray-50/70 rounded-lg py-2.5 text-center">
                <div className="px-2">
                  <p className="text-[11px] text-slate-500">Prev C/F</p>
                  <p
                    className={`text-xs sm:text-sm font-extrabold tabular-nums mt-0.5 ${
                      acc.previousCarryForward < 0 ? 'text-[#DC2626]' : 'text-slate-900'
                    }`}
                  >
                    {formatRs(acc.previousCarryForward)}
                  </p>
                </div>
                <div className="px-2">
                  <p className="text-[11px] text-slate-500">Week Share</p>
                  <p className="text-xs sm:text-sm font-extrabold text-[#16A34A] tabular-nums mt-0.5">
                    +{formatRs(acc.weeklyProfitShare)}
                  </p>
                </div>
                <div className="px-2">
                  <p className="text-[11px] text-slate-500">Withdrawn</p>
                  <p className="text-xs sm:text-sm font-extrabold text-[#DC2626] tabular-nums mt-0.5">
                    -{formatRs(acc.withdrawalsThisWeek)}
                  </p>
                </div>
              </div>

              {acc.nextCarryForwardIfUnpaid < 0 && (
                <p className="text-xs font-semibold text-[#DC2626] tabular-nums">
                  Overdrawn this week · Net Payable Rs 0 · Carries forward{' '}
                  {formatRs(acc.nextCarryForwardIfUnpaid)}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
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
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-gray-100 px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-gray-200"
                >
                  <ArrowDownLeft className="h-3.5 w-3.5 text-[#DC2626]" />
                  Log Withdrawal
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryTargetId(acc.personId)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <History className="h-3.5 w-3.5" />
                  View Full History
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Slim Flat Section Divider Band */}
      <div className="h-1.5 bg-gray-100" />

      {/* SECTION 2: MY LOANS / QARZ (OWNER-ONLY) */}
      <div className="px-4 sm:px-6 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <HandCoins className="h-4 w-4 text-[#DC2626] shrink-0" />
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
              My Loans / Qarz (Repayable from My Profit Share)
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Personal or owner loans repaid strictly from Owner profit — never affects partner shares.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right">
            <p className="text-[11px] font-semibold text-slate-400">Remaining Qarz</p>
            <p className="text-base font-extrabold text-[#DC2626] tabular-nums">
              {formatRs(totalOwnerLoansRemaining)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowAddLoan(true);
              setLoanLender('');
              setLoanPhone('');
              setLoanAmt('');
              setLoanDepositMode('bank');
              setLoanDate(today);
              setLoanNote('');
              setLoanErr('');
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Qarz
          </button>
        </div>
      </div>

      {ownerLoans.length === 0 ? (
        <div className="px-4 sm:px-6 py-8 text-center text-xs text-slate-400">
          No Owner Qarz / Loans recorded. Click &ldquo;Add Qarz&rdquo; if you borrowed funds to repay from your profit share.
        </div>
      ) : (
        <div className="divide-y divide-gray-100">
          {ownerLoans.map((loan) => {
            const loanReps = ownerLoanRepayments.filter((r) => r.loanId === loan.id);
            return (
              <div key={loan.id} className="px-4 sm:px-6 py-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-slate-900 truncate">
                      {loan.lenderName}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {formatShortDate(loan.dateKey)} · Total {formatRs(loan.totalAmount)} · Paid{' '}
                      {formatRs(loan.repaidAmount)}
                      {loan.phone ? ` · ${loan.phone}` : ''}
                    </p>
                    {loan.note && <p className="text-xs text-slate-400 mt-0.5">{loan.note}</p>}
                  </div>

                  <div className="text-right shrink-0">
                    <p
                      className={`text-sm sm:text-base font-extrabold tabular-nums ${
                        loan.remainingBalance > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
                      }`}
                    >
                      {loan.remainingBalance > 0 ? formatRs(loan.remainingBalance) : 'Paid Off'}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {loan.depositMode === 'bank'
                        ? 'Deposited to Bank'
                        : loan.depositMode === 'cash'
                        ? 'Deposited to Cash'
                        : 'Personal / Outside'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {loan.remainingBalance > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setRepayLoan(loan);
                        setRepayAmt(String(loan.remainingBalance));
                        setRepaySource('profit_share');
                        setRepayMode('cash');
                        setRepayDate(today);
                        setRepayNote('');
                        setRepayErr('');
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-green-700"
                    >
                      Pay Loan
                    </button>
                  )}
                  {confirmDeleteLoanId === loan.id ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deletingActionId === loan.id}
                        onClick={async () => {
                          setDeletingActionId(loan.id);
                          setPartnerToastError('');
                          try {
                            await deleteOwnerLoan(loan.id);
                            setConfirmDeleteLoanId(null);
                            await onRefresh();
                          } catch (err) {
                            setPartnerToastError(
                              err instanceof Error ? err.message : 'Failed to delete owner loan.'
                            );
                          } finally {
                            setDeletingActionId(null);
                          }
                        }}
                        className="inline-flex min-h-[36px] items-center rounded-lg bg-[#DC2626] px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        {deletingActionId === loan.id ? 'Deleting...' : 'Confirm Delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteLoanId(null)}
                        className="inline-flex min-h-[36px] items-center rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-gray-200"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteLoanId(loan.id)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-red-50 px-3 py-1.5 text-xs font-semibold text-[#DC2626] hover:bg-red-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  )}
                </div>

                {loanReps.length > 0 && (
                  <div className="pt-2 border-t border-gray-100 space-y-1">
                    {loanReps.map((rep) => (
                      <div
                        key={rep.id}
                        className="flex items-center justify-between gap-2 text-xs text-slate-500"
                      >
                        <span className="truncate">
                          {formatShortDate(rep.dateKey)} ·{' '}
                          {rep.source === 'profit_share'
                            ? 'Owner Profit Share'
                            : rep.source === 'bank'
                            ? 'Bank'
                            : 'Cash'}
                          {rep.note ? ` · ${rep.note}` : ''}
                        </span>
                        <span className="font-bold text-[#16A34A] tabular-nums shrink-0">
                          -{formatRs(rep.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL: Add Partner */}
      {showAddPartner && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add Partner"
        >
          <form
            onSubmit={handleAddPartner}
            className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">Add Partner</h3>
              <button
                type="button"
                onClick={() => setShowAddPartner(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-gray-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {partnerErr && <p className="text-xs font-semibold text-[#DC2626]">{partnerErr}</p>}

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Partner Name *</label>
              <input
                type="text"
                required
                value={partnerName}
                onChange={(e) => setPartnerName(e.target.value)}
                placeholder="e.g., Bilal"
                className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm font-medium focus:border-[#16A34A] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Profit Share % *</label>
                <input
                  type="number"
                  min={1}
                  max={80}
                  required
                  value={partnerShare}
                  onChange={(e) => setPartnerShare(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm font-bold tabular-nums focus:border-[#16A34A] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Phone</label>
                <input
                  type="tel"
                  value={partnerPhone}
                  onChange={(e) => setPartnerPhone(e.target.value)}
                  placeholder="0300..."
                  className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm font-medium focus:border-[#16A34A] focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={partnerSaving}
              className="w-full min-h-[44px] rounded-lg bg-[#16A34A] py-2.5 text-sm font-bold text-white hover:bg-green-700 disabled:opacity-50"
            >
              {partnerSaving ? 'Saving...' : 'Save Partner'}
            </button>
          </form>
        </div>
      )}

      {/* MODAL: Log Partner / Owner Mid-Week Withdrawal */}
      {withdrawTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Log Partner Withdrawal"
        >
          <form
            onSubmit={handleLogWithdrawal}
            className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Log Withdrawal — {withdrawTarget.personName}
                </h3>
                <p className="text-xs text-slate-500">
                  Auto-deducts from weekly share; any excess carries forward.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWithdrawTarget(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-gray-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {wdErr && <p className="text-xs font-semibold text-[#DC2626]">{wdErr}</p>}

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Amount (Rs) *</label>
              <input
                type="number"
                min={1}
                required
                autoFocus
                value={wdAmt}
                onChange={(e) => setWdAmt(e.target.value)}
                placeholder="0"
                className="w-full rounded-lg border border-gray-200 px-3.5 py-2.5 text-xl font-extrabold tabular-nums focus:border-[#DC2626] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Account</label>
              <div className="grid grid-cols-2 gap-2">
                {PAYMENT_MODES.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setWdMode(m.value)}
                    className={`min-h-[40px] rounded-lg text-xs font-bold ${
                      wdMode === m.value
                        ? 'bg-slate-900 text-white'
                        : 'bg-gray-100 text-slate-700 hover:bg-gray-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Date</label>
                <input
                  type="date"
                  value={wdDate}
                  onChange={(e) => setWdDate(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Note</label>
                <input
                  type="text"
                  value={wdNote}
                  onChange={(e) => setWdNote(e.target.value)}
                  placeholder="Optional reason..."
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={wdSaving}
              className="w-full min-h-[44px] rounded-lg bg-[#DC2626] py-2.5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {wdSaving ? 'Saving...' : 'Save Withdrawal'}
            </button>
          </form>
        </div>
      )}

      {/* MODAL: Partner Full Running Balance Ledger */}
      {historyTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`${historyTarget.personName} Full History`}
        >
          <div className="w-full max-w-xl rounded-t-2xl sm:rounded-2xl bg-white max-h-[88vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {historyTarget.personName} — Full Ledger
                </h3>
                <p className="text-xs text-slate-500">
                  Running Balance:{' '}
                  <strong
                    className={
                      historyTarget.currentRunningBalance < 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
                    }
                  >
                    {formatRs(historyTarget.currentRunningBalance)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryTargetId(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-gray-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="overflow-y-auto divide-y divide-gray-100">
              {historyTarget.ledger.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No ledger entries yet for {historyTarget.personName}.
                </div>
              ) : (
                [...historyTarget.ledger].reverse().map((row) => {
                  const canDelete = row.entryType === 'withdrawal' && !row.settlementId;
                  return (
                    <div
                      key={row.id}
                      className="flex items-center justify-between gap-3 px-5 py-3.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900">
                          {ledgerTypeLabel(row.entryType)}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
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
                            {row.delta >= 0 ? `+${formatRs(row.amount)}` : `-${formatRs(row.amount)}`}
                          </p>
                          <p className="text-[11px] text-slate-400 tabular-nums">
                            Bal: {formatRs(row.runningBalance)}
                          </p>
                        </div>
                        {canDelete && (
                          confirmDeleteWithdrawalId === row.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingActionId === row.id}
                                onClick={async () => {
                                  setDeletingActionId(row.id);
                                  setPartnerToastError('');
                                  try {
                                    await deletePartnerWithdrawal(row.id);
                                    setConfirmDeleteWithdrawalId(null);
                                    await onRefresh();
                                  } catch (err) {
                                    setPartnerToastError(
                                      err instanceof Error ? err.message : 'Failed to delete withdrawal.'
                                    );
                                  } finally {
                                    setDeletingActionId(null);
                                  }
                                }}
                                className="rounded bg-[#DC2626] px-2 py-0.5 text-[11px] font-bold text-white hover:bg-red-700 disabled:opacity-60"
                              >
                                {deletingActionId === row.id ? '...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteWithdrawalId(null)}
                                className="rounded bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-gray-200"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteWithdrawalId(row.id)}
                              className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-[#DC2626]"
                              aria-label="Delete withdrawal"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Add Owner Qarz / Loan */}
      {showAddLoan && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add Owner Qarz"
        >
          <form
            onSubmit={handleAddLoan}
            className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Add Owner Qarz / Loan</h3>
                <p className="text-xs text-slate-500">Repaid exclusively from your Owner profit share.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddLoan(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-gray-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {loanErr && <p className="text-xs font-semibold text-[#DC2626]">{loanErr}</p>}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Lender Name *</label>
                <input
                  type="text"
                  required
                  value={loanLender}
                  onChange={(e) => setLoanLender(e.target.value)}
                  placeholder="e.g., Uncle Tariq"
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Phone</label>
                <input
                  type="tel"
                  value={loanPhone}
                  onChange={(e) => setLoanPhone(e.target.value)}
                  placeholder="0300..."
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Loan Amount (Rs) *</label>
              <input
                type="number"
                min={1}
                required
                value={loanAmt}
                onChange={(e) => setLoanAmt(e.target.value)}
                placeholder="0"
                className="w-full rounded-lg border border-gray-200 px-3.5 py-2.5 text-xl font-extrabold tabular-nums"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Where was the money received?</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { value: 'bank', label: 'Bank' },
                    { value: 'cash', label: 'Cash' },
                    { value: 'personal', label: 'Personal' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setLoanDepositMode(opt.value)}
                    className={`min-h-[38px] rounded-lg text-xs font-bold ${
                      loanDepositMode === opt.value
                        ? 'bg-slate-900 text-white'
                        : 'bg-gray-100 text-slate-700 hover:bg-gray-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Date</label>
                <input
                  type="date"
                  value={loanDate}
                  onChange={(e) => setLoanDate(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Note</label>
                <input
                  type="text"
                  value={loanNote}
                  onChange={(e) => setLoanNote(e.target.value)}
                  placeholder="Optional note..."
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loanSaving}
              className="w-full min-h-[44px] rounded-lg bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {loanSaving ? 'Saving...' : 'Save Owner Qarz'}
            </button>
          </form>
        </div>
      )}

      {/* MODAL: Pay Owner Qarz */}
      {repayLoan && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Pay Owner Qarz"
        >
          <form
            onSubmit={handleRepayLoan}
            className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Pay Qarz — {repayLoan.lenderName}
                </h3>
                <p className="text-xs text-slate-500">
                  Remaining Balance: {formatRs(repayLoan.remainingBalance)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRepayLoan(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-gray-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {repayErr && <p className="text-xs font-semibold text-[#DC2626]">{repayErr}</p>}

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Payment Amount (Rs) *</label>
              <input
                type="number"
                min={1}
                max={repayLoan.remainingBalance}
                required
                value={repayAmt}
                onChange={(e) => setRepayAmt(e.target.value)}
                className="w-full rounded-lg border border-gray-200 px-3.5 py-2.5 text-xl font-extrabold tabular-nums"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Funding Source</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { value: 'profit_share', label: 'My Profit' },
                    { value: 'cash', label: 'Cash' },
                    { value: 'bank', label: 'Bank' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    onClick={() => setRepaySource(s.value)}
                    className={`min-h-[38px] rounded-lg text-xs font-bold ${
                      repaySource === s.value
                        ? 'bg-slate-900 text-white'
                        : 'bg-gray-100 text-slate-700 hover:bg-gray-200'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {repaySource === 'profit_share' && (
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Pay Out Via</label>
                <div className="grid grid-cols-2 gap-2">
                  {PAYMENT_MODES.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setRepayMode(m.value)}
                      className={`min-h-[38px] rounded-lg text-xs font-bold ${
                        repayMode === m.value
                          ? 'bg-[#16A34A] text-white'
                          : 'bg-gray-100 text-slate-700 hover:bg-gray-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Date</label>
                <input
                  type="date"
                  value={repayDate}
                  onChange={(e) => setRepayDate(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Note</label>
                <input
                  type="text"
                  value={repayNote}
                  onChange={(e) => setRepayNote(e.target.value)}
                  placeholder="Optional note..."
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={repaySaving}
              className="w-full min-h-[44px] rounded-lg bg-[#16A34A] py-2.5 text-sm font-bold text-white hover:bg-green-700 disabled:opacity-50"
            >
              {repaySaving ? 'Saving...' : 'Confirm Loan Payment'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
