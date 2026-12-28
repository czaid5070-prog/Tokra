import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  Check,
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
import { FlatBottomSheet } from '../../ui/FlatBottomSheet';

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

  // Add Partner Bottom Sheet
  const [showAddPartner, setShowAddPartner] = useState(false);
  const [partnerName, setPartnerName] = useState('');
  const [partnerPhone, setPartnerPhone] = useState('');
  const [partnerShare, setPartnerShare] = useState('20');
  const [partnerSaving, setPartnerSaving] = useState(false);
  const [partnerErr, setPartnerErr] = useState('');

  // Log Mid-Week Partner/Owner Withdrawal Bottom Sheet
  const [withdrawTarget, setWithdrawTarget] = useState<PartnerAccountSummary | null>(null);
  const [wdAmt, setWdAmt] = useState('');
  const [wdMode, setWdMode] = useState<PaymentChannel>('cash');
  const [wdDate, setWdDate] = useState(today);
  const [wdNote, setWdNote] = useState('');
  const [wdSaving, setWdSaving] = useState(false);
  const [wdErr, setWdErr] = useState('');

  // Partner Full Running History Bottom Sheet
  const [historyTargetId, setHistoryTargetId] = useState<string | null>(null);

  // Add Owner Qarz / Loan Bottom Sheet
  const [showAddLoan, setShowAddLoan] = useState(false);
  const [loanLender, setLoanLender] = useState('');
  const [loanPhone, setLoanPhone] = useState('');
  const [loanAmt, setLoanAmt] = useState('');
  const [loanDepositMode, setLoanDepositMode] = useState<OwnerLoanDepositMode>('bank');
  const [loanDate, setLoanDate] = useState(today);
  const [loanNote, setLoanNote] = useState('');
  const [loanSaving, setLoanSaving] = useState(false);
  const [loanErr, setLoanErr] = useState('');

  // Repay Owner Qarz Bottom Sheet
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
      <div className="px-4 py-12 text-center text-sm text-[#5B635D]">
        Loading partner accounts &amp; loans...
      </div>
    );
  }

  const handleAddPartner = async () => {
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
      setPartnerShare('20');
      setShowAddPartner(false);
      await onRefresh();
    } catch (err) {
      setPartnerErr(err instanceof Error ? err.message : 'Failed to add partner.');
    } finally {
      setPartnerSaving(false);
    }
  };

  const handleLogWithdrawal = async () => {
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

  const handleAddLoan = async () => {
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

  const handleRepayLoan = async () => {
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
        return 'Mid-Week Withdrawal / Advance';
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
    <div className="bg-[#F8F6F0]">
      {partnerToastError && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-[#F9EFEF] px-3.5 py-2.5 text-xs font-semibold text-[#A63A3A]">
          <span>{partnerToastError}</span>
          <button
            type="button"
            onClick={() => setPartnerToastError('')}
            className="text-[#A63A3A]"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* SECTION 1: PARTNERS & MY ACCOUNT */}
      <div className="py-4 border-b border-[#E4DFD3] flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm sm:text-base font-extrabold text-[#1E2420]">
            Partners &amp; Carry-Forward Balances
          </h3>
          <p className="text-xs text-[#5B635D]">
            80% profit pool (Owner + Partners) · Auto-synced from Friday Settlement
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowAddPartner(true);
            setPartnerErr('');
          }}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#2E7D32] hover:bg-[#256628] px-3.5 py-1.5 text-xs font-bold text-[#F8F6F0] shrink-0 whitespace-nowrap"
        >
          <UserPlus className="h-3.5 w-3.5" />
          Add Partner
        </button>
      </div>

      <div className="lg:grid lg:grid-cols-2 lg:gap-x-8 border-b border-[#E4DFD3]">
        {partnerAccounts.map((acc) => {
          const isOwner = acc.role === 'owner';
          return (
            <div key={acc.personId} className="py-4 space-y-3 border-b border-[#E4DFD3] last:border-b-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold text-[#1E2420] truncate">
                    {acc.personName}
                  </p>
                  <p className="text-xs text-[#5B635D] mt-0.5">
                    {isOwner ? 'Managing Partner' : 'Partner'} · {acc.sharePercent}% Share
                    {!acc.active ? ' · Inactive' : ''}
                  </p>
                </div>
                <div className="text-right shrink-0 whitespace-nowrap">
                  <p
                    className={`text-base font-extrabold tabular-nums ${
                      acc.currentRunningBalance < 0
                        ? 'text-[#A63A3A]'
                        : acc.currentRunningBalance > 0
                        ? 'text-[#2E7D32]'
                        : 'text-[#1E2420]'
                    }`}
                  >
                    {formatRs(acc.currentRunningBalance)}
                  </p>
                  <p className="text-[11px] text-[#5B635D]">Running Balance</p>
                </div>
              </div>

              {/* Zero-Dabba Hairline 3-Col Metric Strip */}
              <div className="grid grid-cols-3 divide-x divide-[#E4DFD3] border-y border-[#E4DFD3] py-2.5 text-center">
                <div className="px-2 min-w-0">
                  <p className="text-[11px] text-[#5B635D] truncate">Prev C/F</p>
                  <p
                    className={`text-xs sm:text-sm font-extrabold tabular-nums mt-0.5 truncate ${
                      acc.previousCarryForward < 0 ? 'text-[#A63A3A]' : 'text-[#1E2420]'
                    }`}
                  >
                    {formatRs(acc.previousCarryForward)}
                  </p>
                </div>
                <div className="px-2 min-w-0">
                  <p className="text-[11px] text-[#5B635D] truncate">Week Share</p>
                  <p className="text-xs sm:text-sm font-extrabold text-[#2E7D32] tabular-nums mt-0.5 truncate">
                    +{formatRs(acc.weeklyProfitShare)}
                  </p>
                </div>
                <div className="px-2 min-w-0">
                  <p className="text-[11px] text-[#5B635D] truncate">Advance</p>
                  <p className="text-xs sm:text-sm font-extrabold text-[#A63A3A] tabular-nums mt-0.5 truncate">
                    -{formatRs(acc.withdrawalsThisWeek)}
                  </p>
                </div>
              </div>

              {acc.nextCarryForwardIfUnpaid < 0 && (
                <p className="text-xs font-semibold text-[#A63A3A] tabular-nums">
                  Overdrawn this week · Net Payable Rs 0 · Carries forward{' '}
                  {formatRs(acc.nextCarryForwardIfUnpaid)}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-semibold">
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
                  className="inline-flex items-center gap-1.5 text-[#1E2420] hover:text-[#1E2420] whitespace-nowrap"
                >
                  <ArrowDownLeft className="h-3.5 w-3.5" />
                  <span>Give Advance / Withdrawal</span>
                </button>
                <span className="text-[#5B635D]" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setHistoryTargetId(acc.personId)}
                  className="inline-flex items-center gap-1.5 text-[#5B635D] hover:text-[#1E2420] whitespace-nowrap"
                >
                  <History className="h-3.5 w-3.5 text-[#5B635D]" />
                  <span>View Ledger</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* SECTION 2: MY LOANS / QARZ (OWNER-ONLY) */}
      <div className="py-4 border-b border-[#E4DFD3] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <HandCoins className="h-4 w-4 text-[#A63A3A] shrink-0" />
            <h3 className="text-sm sm:text-base font-extrabold text-[#1E2420]">
              Owner Loans / Qarz
            </h3>
          </div>
          <p className="text-xs text-[#5B635D] mt-0.5">
            Repaid strictly from Owner profit share — never affects partner shares.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right">
            <p className="text-[11px] font-semibold text-[#5B635D]">Remaining Qarz</p>
            <p className="text-base font-extrabold text-[#A63A3A] tabular-nums">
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
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#2E7D32] hover:bg-[#256628] px-3.5 py-1.5 text-xs font-bold text-[#F8F6F0] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Qarz
          </button>
        </div>
      </div>

      {ownerLoans.length === 0 ? (
        <div className="py-8 text-center text-xs text-[#5B635D]">
          No Owner Qarz / Loans recorded.
        </div>
      ) : (
        <div className="divide-y divide-[#E4DFD3]">
          {ownerLoans.map((loan) => {
            const loanReps = ownerLoanRepayments.filter((r) => r.loanId === loan.id);
            return (
              <div key={loan.id} className="py-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold text-[#1E2420] truncate">
                      {loan.lenderName}
                    </p>
                    <p className="text-xs text-[#5B635D] mt-0.5 tabular-nums">
                      {formatShortDate(loan.dateKey)} · Total {formatRs(loan.totalAmount)} · Paid{' '}
                      {formatRs(loan.repaidAmount)}
                      {loan.phone ? ` · ${loan.phone}` : ''}
                    </p>
                    {loan.note && <p className="text-xs text-[#5B635D] mt-0.5">{loan.note}</p>}
                  </div>

                  <div className="text-right shrink-0 whitespace-nowrap">
                    <p
                      className={`text-sm sm:text-base font-extrabold tabular-nums ${
                        loan.remainingBalance > 0 ? 'text-[#A63A3A]' : 'text-[#2E7D32]'
                      }`}
                    >
                      {loan.remainingBalance > 0 ? formatRs(loan.remainingBalance) : 'Paid Off'}
                    </p>
                    <p className="text-[11px] text-[#5B635D]">
                      {loan.depositMode === 'bank'
                        ? 'Deposited to Bank'
                        : loan.depositMode === 'cash'
                        ? 'Deposited to Cash'
                        : 'Personal / Outside'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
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
                      className="text-[#2E7D32] hover:underline font-bold"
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
                        className="rounded bg-[#A63A3A] px-2.5 py-1 text-[11px] font-bold text-[#F8F6F0] disabled:opacity-60"
                      >
                        {deletingActionId === loan.id ? 'Deleting...' : 'Confirm Delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteLoanId(null)}
                        className="rounded border border-[#E4DFD3] px-2.5 py-1 text-[11px] font-semibold text-[#5B635D]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteLoanId(loan.id)}
                      className="inline-flex items-center gap-1 text-[#A63A3A] hover:underline"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>

                {loanReps.length > 0 && (
                  <div className="pt-2 border-t border-[#E4DFD3] space-y-1">
                    {loanReps.map((rep) => (
                      <div
                        key={rep.id}
                        className="flex items-center justify-between gap-2 text-xs text-[#5B635D]"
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
                        <span className="font-bold text-[#2E7D32] tabular-nums shrink-0">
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

      {/* FLAT SHEET: Add Partner */}
      <FlatBottomSheet
        open={showAddPartner}
        title="Add Partner"
        onClose={() => setShowAddPartner(false)}
        onSubmit={handleAddPartner}
        submitLabel="+ Add Partner"
        saving={partnerSaving}
      >
        <div className="space-y-4">
          {partnerErr && (
            <div className="border-l-2 border-[#A63A3A] pl-3 py-1 text-xs font-semibold text-[#A63A3A]">
              {partnerErr}
            </div>
          )}
          <div>
            <label className="flat-label">Partner Full Name *</label>
            <input
              type="text"
              required
              value={partnerName}
              onChange={(e) => setPartnerName(e.target.value)}
              placeholder="e.g. Bilal Ahmed"
              className="flat-input"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="flat-label">Profit Share (%) *</label>
              <input
                type="number"
                min={1}
                max={80}
                required
                value={partnerShare}
                onChange={(e) => setPartnerShare(e.target.value)}
                className="flat-input tabular-nums"
              />
            </div>
            <div>
              <label className="flat-label">Phone Number</label>
              <input
                type="tel"
                value={partnerPhone}
                onChange={(e) => setPartnerPhone(e.target.value)}
                placeholder="0300-1234567"
                className="flat-input tabular-nums"
              />
            </div>
          </div>
        </div>
      </FlatBottomSheet>

      {/* FLAT SHEET: Log Partner / Owner Mid-Week Advance / Withdrawal */}
      <FlatBottomSheet
        open={Boolean(withdrawTarget)}
        title={`Give Advance · ${withdrawTarget?.personName ?? ''}`}
        subtitle="Auto-deducts from weekly share; any excess carries forward."
        onClose={() => setWithdrawTarget(null)}
        onSubmit={handleLogWithdrawal}
        submitLabel="Save Advance / Withdrawal"
        submitTone="crimson"
        saving={wdSaving}
      >
        <div className="space-y-4">
          {wdErr && (
            <div className="border-l-2 border-[#A63A3A] pl-3 py-1 text-xs font-semibold text-[#A63A3A]">
              {wdErr}
            </div>
          )}
          <div>
            <label className="flat-label">Amount (Rs) *</label>
            <input
              type="number"
              min={1}
              required
              autoFocus
              value={wdAmt}
              onChange={(e) => setWdAmt(e.target.value)}
              placeholder="e.g. 2,000"
              className="flat-input text-xl font-extrabold tabular-nums"
            />
          </div>
          <div>
            <label className="flat-label">Paid From *</label>
            <div className="flex flex-wrap gap-2 mt-1.5">
              {PAYMENT_MODES.map((m) => {
                const active = wdMode === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setWdMode(m.value)}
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="flat-label">Date</label>
              <input
                type="date"
                value={wdDate}
                onChange={(e) => setWdDate(e.target.value)}
                className="flat-input"
              />
            </div>
            <div>
              <label className="flat-label">Note (Optional)</label>
              <input
                type="text"
                value={wdNote}
                onChange={(e) => setWdNote(e.target.value)}
                placeholder="Optional reason..."
                className="flat-input"
              />
            </div>
          </div>
        </div>
      </FlatBottomSheet>

      {/* FLAT SHEET: Partner Full Running Balance Ledger */}
      <FlatBottomSheet
        open={Boolean(historyTarget)}
        title={`${historyTarget?.personName ?? ''} — Ledger`}
        subtitle={`Running Balance: ${formatRs(historyTarget?.currentRunningBalance ?? 0)}`}
        onClose={() => setHistoryTargetId(null)}
        hideFooter
      >
        {historyTarget && (
          <div className="divide-y divide-[#E4DFD3]">
            {historyTarget.ledger.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#5B635D]">
                No ledger entries yet for {historyTarget.personName}.
              </div>
            ) : (
              [...historyTarget.ledger].reverse().map((row) => {
                const canDelete = row.entryType === 'withdrawal' && !row.settlementId;
                return (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-3 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#1E2420]">{ledgerTypeLabel(row.entryType)}</p>
                      <p className="text-[11px] text-[#5B635D] truncate">
                        {formatShortDate(row.dateKey)} · {getPaymentMethodLabel(row.paymentMethod)}
                        {row.note ? ` · ${row.note}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <p
                          className={`font-extrabold tabular-nums ${
                            row.delta >= 0 ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
                          }`}
                        >
                          {row.delta >= 0 ? `+${formatRs(row.amount)}` : `-${formatRs(row.amount)}`}
                        </p>
                        <p className="text-[11px] text-[#5B635D] tabular-nums">
                          Bal: {formatRs(row.runningBalance)}
                        </p>
                      </div>
                      {canDelete &&
                        (confirmDeleteWithdrawalId === row.id ? (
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
                                    err instanceof Error
                                      ? err.message
                                      : 'Failed to delete withdrawal.'
                                  );
                                } finally {
                                  setDeletingActionId(null);
                                }
                              }}
                              className="rounded bg-[#A63A3A] px-2 py-0.5 text-[11px] font-bold text-[#F8F6F0] disabled:opacity-60"
                            >
                              {deletingActionId === row.id ? '...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteWithdrawalId(null)}
                              className="rounded border border-[#E4DFD3] px-2 py-0.5 text-[11px] font-semibold text-[#5B635D]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteWithdrawalId(row.id)}
                            className="p-1 text-[#5B635D] hover:text-[#A63A3A]"
                            aria-label="Delete withdrawal"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </FlatBottomSheet>

      {/* FLAT SHEET: Add Owner Qarz / Loan */}
      <FlatBottomSheet
        open={showAddLoan}
        title="Add Owner Qarz / Loan"
        subtitle="Repaid exclusively from your Owner profit share."
        onClose={() => setShowAddLoan(false)}
        onSubmit={handleAddLoan}
        submitLabel="Save Owner Qarz"
        saving={loanSaving}
      >
        <div className="space-y-4">
          {loanErr && (
            <div className="border-l-2 border-[#A63A3A] pl-3 py-1 text-xs font-semibold text-[#A63A3A]">
              {loanErr}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="flat-label">Lender Name *</label>
              <input
                type="text"
                required
                value={loanLender}
                onChange={(e) => setLoanLender(e.target.value)}
                placeholder="e.g. Uncle Tariq"
                className="flat-input"
              />
            </div>
            <div>
              <label className="flat-label">Phone</label>
              <input
                type="tel"
                value={loanPhone}
                onChange={(e) => setLoanPhone(e.target.value)}
                placeholder="0300..."
                className="flat-input tabular-nums"
              />
            </div>
          </div>
          <div>
            <label className="flat-label">Loan Amount (Rs) *</label>
            <input
              type="number"
              min={1}
              required
              value={loanAmt}
              onChange={(e) => setLoanAmt(e.target.value)}
              placeholder="0"
              className="flat-input text-xl font-extrabold tabular-nums"
            />
          </div>
          <div>
            <label className="flat-label">Received In *</label>
            <div className="flex flex-wrap gap-2 mt-1.5">
              {(
                [
                  { value: 'bank', label: 'Bank' },
                  { value: 'cash', label: 'Cash' },
                  { value: 'personal', label: 'Personal' },
                ] as const
              ).map((opt) => {
                const active = loanDepositMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setLoanDepositMode(opt.value)}
                    className={`inline-flex items-center gap-1 min-h-[36px] rounded-full px-4 py-1.5 text-xs font-bold transition ${
                      active
                        ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]/40'
                        : 'border border-[#E4DFD3] text-[#5B635D]'
                    }`}
                  >
                    {active && <Check className="h-3.5 w-3.5" />}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="flat-label">Date</label>
              <input
                type="date"
                value={loanDate}
                onChange={(e) => setLoanDate(e.target.value)}
                className="flat-input"
              />
            </div>
            <div>
              <label className="flat-label">Note</label>
              <input
                type="text"
                value={loanNote}
                onChange={(e) => setLoanNote(e.target.value)}
                placeholder="Optional note..."
                className="flat-input"
              />
            </div>
          </div>
        </div>
      </FlatBottomSheet>

      {/* FLAT SHEET: Pay Owner Qarz */}
      <FlatBottomSheet
        open={Boolean(repayLoan)}
        title={`Pay Qarz · ${repayLoan?.lenderName ?? ''}`}
        subtitle={`Remaining Balance: ${formatRs(repayLoan?.remainingBalance ?? 0)}`}
        onClose={() => setRepayLoan(null)}
        onSubmit={handleRepayLoan}
        submitLabel="Confirm Loan Payment"
        saving={repaySaving}
      >
        <div className="space-y-4">
          {repayErr && (
            <div className="border-l-2 border-[#A63A3A] pl-3 py-1 text-xs font-semibold text-[#A63A3A]">
              {repayErr}
            </div>
          )}
          <div>
            <label className="flat-label">Payment Amount (Rs) *</label>
            <input
              type="number"
              min={1}
              max={repayLoan?.remainingBalance || undefined}
              required
              value={repayAmt}
              onChange={(e) => setRepayAmt(e.target.value)}
              className="flat-input text-xl font-extrabold tabular-nums"
            />
          </div>
          <div>
            <label className="flat-label">Funding Source</label>
            <div className="flex flex-wrap gap-2 mt-1.5">
              {(
                [
                  { value: 'profit_share', label: 'My Profit' },
                  { value: 'cash', label: 'Cash' },
                  { value: 'bank', label: 'Bank' },
                ] as const
              ).map((s) => {
                const active = repaySource === s.value;
                return (
                  <button
                    key={s.value}
                    type="button"
                    onClick={() => setRepaySource(s.value)}
                    className={`inline-flex items-center gap-1 min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                      active
                        ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]/40'
                        : 'border border-[#E4DFD3] text-[#5B635D]'
                    }`}
                  >
                    {active && <Check className="h-3.5 w-3.5" />}
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          {repaySource === 'profit_share' && (
            <div>
              <label className="flat-label">Pay Out Via</label>
              <div className="flex flex-wrap gap-2 mt-1.5">
                {PAYMENT_MODES.map((m) => {
                  const active = repayMode === m.value;
                  return (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setRepayMode(m.value)}
                      className={`inline-flex items-center gap-1 min-h-[36px] rounded-full px-4 py-1.5 text-xs font-bold transition ${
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="flat-label">Date</label>
              <input
                type="date"
                value={repayDate}
                onChange={(e) => setRepayDate(e.target.value)}
                className="flat-input"
              />
            </div>
            <div>
              <label className="flat-label">Note</label>
              <input
                type="text"
                value={repayNote}
                onChange={(e) => setRepayNote(e.target.value)}
                placeholder="Optional note..."
                className="flat-input"
              />
            </div>
          </div>
        </div>
      </FlatBottomSheet>
    </div>
  );
};
