import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, FileText, Trash2, X } from 'lucide-react';
import type {
  EquityPayout,
  PartnerAccountSummary,
  PaymentChannel,
  PeshgiAdvance,
  StaffPartner,
} from '../../../types';
import { getTodayDateKey } from '../../../utils/calculations';
import {
  formatEntryTime,
  formatRs,
  formatShortDate,
  getPaymentMethodLabel,
  paymentModeTextClass,
} from '../../../utils/labels';
import {
  buildPartnerStatementEntries,
  buildStaffLedgerRows,
  getPartnerBalanceStatus,
  getPartnerLedgerEntryLabel,
  getStaffBalanceStatus,
} from '../../../utils/teamLedger';
import {
  addPeshgiAdvance,
  createPartnerWithdrawal,
  deletePartnerWithdrawal,
  deletePeshgiAdvance,
  payStaffSalaryWithPeshgi,
} from '../../../lib/khataApi';
import { ModalPortal, useBodyScrollLock } from '../../ui/ModalPortal';
import { KhataStatementModal } from './KhataStatementModal';

export interface SelectedPartnerLedger {
  kind: 'partner';
  account: PartnerAccountSummary;
}

export interface SelectedStaffLedger {
  kind: 'staff';
  member: StaffPartner;
  openPeshgiTotal: number;
  earnedSalary: number;
  salaryAlreadyPaid: number;
  netPayable: number;
  peshgiAdvances: PeshgiAdvance[];
  equityPayouts: EquityPayout[];
}

export type SelectedTeamLedger = SelectedPartnerLedger | SelectedStaffLedger;

interface KhataTeamLedgerViewProps {
  target: SelectedTeamLedger;
  onBack: () => void;
  onSaved: () => Promise<void>;
}

const PAYMENT_MODES: { value: PaymentChannel; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank' },
];

export const KhataTeamLedgerView: React.FC<KhataTeamLedgerViewProps> = ({
  target,
  onBack,
  onSaved,
}) => {
  const [drawerSide, setDrawerSide] = useState<'advance' | 'payout' | null>(null);
  const [amount, setAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentChannel>('cash');
  const [dateKey, setDateKey] = useState(getTodayDateKey());
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toastError, setToastError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [showStatement, setShowStatement] = useState(false);
  const amountInputRef = useRef<HTMLInputElement | null>(null);

  useBodyScrollLock(Boolean(drawerSide));

  useEffect(() => {
    if (drawerSide) {
      setTimeout(() => amountInputRef.current?.focus(), 60);
    }
  }, [drawerSide]);

  const personName =
    target.kind === 'partner' ? target.account.personName : target.member.personName;

  const subtitle = useMemo(() => {
    if (target.kind === 'partner') {
      const roleLabel = target.account.role === 'owner' ? 'Managing Partner' : 'Partner';
      return `${roleLabel} · ${target.account.sharePercent}% Share`;
    }
    const cycleLabel =
      target.member.payCycle === 'daily'
        ? 'Daily Wage'
        : target.member.payCycle === 'weekly'
        ? 'Weekly Salary'
        : 'Monthly Salary';
    const suffix =
      target.member.payCycle === 'daily'
        ? '/day'
        : target.member.payCycle === 'weekly'
        ? '/wk'
        : '/mo';
    return `${cycleLabel} · ${formatRs(target.member.sharePercentOrSalary)}${suffix}`;
  }, [target]);

  const personPhone = target.kind === 'staff' ? target.member.phone || '' : '';

  const staffData = useMemo(() => {
    if (target.kind !== 'staff') return null;
    return buildStaffLedgerRows(target.member, target.peshgiAdvances, target.equityPayouts);
  }, [target]);

  const partnerStatementEntries = useMemo(() => {
    if (target.kind !== 'partner') return [];
    return buildPartnerStatementEntries(target.account);
  }, [target]);

  const closingBalance = useMemo(() => {
    if (target.kind === 'partner') {
      return Math.round(target.account.currentRunningBalance);
    }
    const net = Math.round(target.netPayable);
    if (net !== 0) return net;
    if (target.openPeshgiTotal > 0) return -Math.round(target.openPeshgiTotal);
    return 0;
  }, [target]);

  const balanceStatus = useMemo(() => {
    if (target.kind === 'partner') {
      return getPartnerBalanceStatus(target.account.currentRunningBalance);
    }
    return getStaffBalanceStatus(target.netPayable, target.openPeshgiTotal);
  }, [target]);

  const openDrawer = (side: 'advance' | 'payout') => {
    setDrawerSide(side);
    setPaymentMode('cash');
    setDateKey(getTodayDateKey());
    setErrorMsg('');

    if (target.kind === 'partner') {
      if (side === 'payout') {
        const suggested = Math.max(0, Math.round(target.account.netPayableThisWeek));
        setAmount(suggested > 0 ? String(suggested) : '');
        setNote('Weekly Profit Share Payout');
      } else {
        setAmount('');
        setNote('Mid-week Partner Advance');
      }
    } else {
      if (side === 'payout') {
        const remainingUnpaid = Math.max(0, target.earnedSalary - target.salaryAlreadyPaid);
        const suggested =
          remainingUnpaid > 0
            ? remainingUnpaid
            : target.earnedSalary > 0
            ? 0
            : Math.round(target.member.sharePercentOrSalary);
        setAmount(suggested > 0 ? String(suggested) : '');
        setNote('Staff Salary');
      } else {
        setAmount('');
        setNote('Staff Advance');
      }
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
      if (target.kind === 'partner') {
        await createPartnerWithdrawal({
          personId: target.account.personId,
          personName: target.account.personName,
          role: target.account.role === 'owner' ? 'owner' : 'partner',
          amount: amt,
          paymentMethod: paymentMode,
          dateKey,
          note:
            note.trim() ||
            (drawerSide === 'payout' ? 'Weekly Profit Share Payout' : 'Partner Advance'),
        });
      } else if (drawerSide === 'advance') {
        await addPeshgiAdvance({
          personId: target.member.id,
          personName: target.member.personName,
          role: 'staff',
          amount: amt,
          paymentMethod: paymentMode,
          dateKey,
          note: note.trim() || 'Staff Advance',
        });
      } else {
        await payStaffSalaryWithPeshgi({
          personId: target.member.id,
          personName: target.member.personName,
          grossSalary: amt,
          paymentMethod: paymentMode,
          dateKey,
          note: note.trim() || 'Staff Salary',
        });
      }
      setDrawerSide(null);
      await onSaved();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEntry = async (entryId: string) => {
    setDeletingId(entryId);
    setToastError('');
    try {
      if (target.kind === 'partner') {
        await deletePartnerWithdrawal(entryId);
      } else {
        await deletePeshgiAdvance(entryId);
      }
      setConfirmDeleteId(null);
      await onSaved();
    } catch (err) {
      setToastError(err instanceof Error ? err.message : 'Failed to delete entry.');
    } finally {
      setDeletingId(null);
    }
  };

  const statusColorClass =
    balanceStatus.tone === 'green'
      ? 'text-[#2E7D32]'
      : balanceStatus.tone === 'crimson'
      ? 'text-[#A63A3A]'
      : 'text-[#5B635D]';

  const leftButtonLabel = 'Give Advance';
  const leftButtonSub =
    target.kind === 'partner' ? 'Withdrawal / Advance' : 'Staff Peshgi / Advance';
  const rightButtonLabel = target.kind === 'partner' ? 'Pay Share' : 'Pay Salary';
  const rightButtonSub =
    target.kind === 'partner' ? 'Weekly Profit Share Payout' : 'Deducts Open Advance';

  return (
    <div className="flex flex-col min-h-[72vh] bg-[#F8F6F0]" data-testid="team-ledger-view">
      {/* Sticky Ledger Header (matches KhataPartyLedgerView top-[80px] sm:top-[86px]) */}
      <div className="sticky top-[80px] sm:top-[86px] z-20 flex items-center justify-between gap-2 border-b border-[#E4DFD3] bg-[#F8F6F0] py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#5B635D] hover:bg-[#F1EDE4]"
            aria-label={target.kind === 'partner' ? 'Back to Partners & Qarz' : 'Back to Staff & Team'}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h3 className="truncate text-sm sm:text-base font-bold text-[#1E2420]">{personName}</h3>
            <p className="text-xs text-[#5B635D] tabular-nums truncate">{subtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="text-right mr-1">
            <p className={`text-sm sm:text-base font-extrabold tabular-nums ${statusColorClass}`}>
              {formatRs(Math.abs(closingBalance))}
            </p>
            <p className="text-[10px] font-semibold text-[#5B635D]">{balanceStatus.label}</p>
          </div>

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

      {/* Compact Hairline 3-Col Summary Strip */}
      {target.kind === 'partner' ? (
        <div className="grid grid-cols-3 divide-x divide-[#E4DFD3] border-b border-[#E4DFD3] bg-[#FFFFFF] py-2.5 text-center">
          <div className="px-2 min-w-0">
            <p className="text-[11px] text-[#5B635D] truncate">Prev C/F</p>
            <p
              className={`text-xs sm:text-sm font-extrabold tabular-nums mt-0.5 truncate ${
                target.account.previousCarryForward < 0 ? 'text-[#A63A3A]' : 'text-[#1E2420]'
              }`}
            >
              {formatRs(target.account.previousCarryForward)}
            </p>
          </div>
          <div className="px-2 min-w-0">
            <p className="text-[11px] text-[#5B635D] truncate">Week Share</p>
            <p className="text-xs sm:text-sm font-extrabold text-[#2E7D32] tabular-nums mt-0.5 truncate">
              +{formatRs(target.account.weeklyProfitShare)}
            </p>
          </div>
          <div className="px-2 min-w-0">
            <p className="text-[11px] text-[#5B635D] truncate">Advance</p>
            <p className="text-xs sm:text-sm font-extrabold text-[#A63A3A] tabular-nums mt-0.5 truncate">
              -{formatRs(target.account.withdrawalsThisWeek)}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-3 divide-x divide-[#E4DFD3] border-b border-[#E4DFD3] bg-[#FFFFFF] py-2.5 text-center">
          <div className="px-2 min-w-0">
            <p className="text-[11px] text-[#5B635D] truncate">Earned</p>
            <p className="text-xs sm:text-sm font-extrabold text-[#1E2420] tabular-nums mt-0.5 truncate">
              {formatRs(target.earnedSalary)}
            </p>
          </div>
          <div className="px-2 min-w-0">
            <p className="text-[11px] text-[#5B635D] truncate">Open Advance</p>
            <p className="text-xs sm:text-sm font-extrabold text-[#A63A3A] tabular-nums mt-0.5 truncate">
              {formatRs(target.openPeshgiTotal)}
            </p>
          </div>
          <div className="px-2 min-w-0">
            <p className="text-[11px] text-[#5B635D] truncate">Paid (Month)</p>
            <p className="text-xs sm:text-sm font-extrabold text-[#2E7D32] tabular-nums mt-0.5 truncate">
              {formatRs(target.salaryAlreadyPaid)}
            </p>
          </div>
        </div>
      )}

      {toastError && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-[#F9EFEF] px-3.5 py-2.5 text-xs font-semibold text-[#A63A3A]">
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

      {/* Middle Scrollable Transaction History */}
      <div className="flex-1 overflow-y-auto py-4 pb-20 space-y-3">
        {target.kind === 'partner' ? (
          target.account.ledger.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm font-medium text-[#5B635D]">No transactions yet</p>
              <p className="mt-1 text-xs text-[#5B635D]">
                Use Give Advance or Pay Share below to record the first entry for {personName}.
              </p>
            </div>
          ) : (
            target.account.ledger.map((row) => {
              const isGreen = row.delta >= 0;
              const isRight = !isGreen;
              const canDelete = row.entryType === 'withdrawal' && !row.settlementId;

              return (
                <div
                  key={row.id}
                  className={`flex flex-col ${isRight ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[86%] sm:max-w-[70%] rounded-2xl px-4 py-3 border bg-[#FFFFFF] ${
                      isGreen ? 'border-[#2E7D32]/75' : 'border-[#A63A3A]/75'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-4">
                      <span
                        className={`text-base sm:text-lg font-extrabold tabular-nums whitespace-nowrap ${
                          isGreen ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
                        }`}
                      >
                        {isGreen ? `+${formatRs(row.amount)}` : `-${formatRs(row.amount)}`}
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wide ${
                          isGreen ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
                        }`}
                      >
                        {getPartnerLedgerEntryLabel(row.entryType)}
                      </span>
                    </div>

                    {row.note && (
                      <p className="mt-1 text-xs text-[#5B635D] leading-relaxed break-words">
                        {row.note}
                      </p>
                    )}

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5B635D]">
                      <span>
                        {formatShortDate(row.dateKey)}
                        {formatEntryTime(row.createdAt) ? ` · ${formatEntryTime(row.createdAt)}` : ''}
                      </span>
                      <div className="flex items-center gap-2">
                        {row.paymentMethod && (
                          <span
                            className={`font-semibold ${paymentModeTextClass(row.paymentMethod)}`}
                          >
                            {getPaymentMethodLabel(row.paymentMethod)}
                          </span>
                        )}
                        {canDelete &&
                          (confirmDeleteId === row.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingId === row.id}
                                onClick={() => void handleDeleteEntry(row.id)}
                                className="rounded bg-[#A63A3A] px-2 py-0.5 text-[10px] font-bold text-[#F8F6F0] disabled:opacity-60"
                              >
                                {deletingId === row.id ? '...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded border border-[#E4DFD3] px-1.5 py-0.5 text-[10px] text-[#5B635D]"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(row.id)}
                              className="p-0.5 text-[#5B635D] hover:text-[#A63A3A]"
                              aria-label="Delete withdrawal"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ))}
                      </div>
                    </div>
                  </div>

                  <p className="mt-1 px-1 text-[11px] font-medium text-[#5B635D] tabular-nums">
                    Bal: {formatRs(row.runningBalance)}
                  </p>
                </div>
              );
            })
          )
        ) : !staffData || staffData.rows.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-medium text-[#5B635D]">No transactions yet</p>
            <p className="mt-1 text-xs text-[#5B635D]">
              Use Give Advance or Pay Salary below to record the first entry for {personName}.
            </p>
          </div>
        ) : (
          staffData.rows.map((row) => {
            const isGreen = row.entryType === 'salary';
            const isRight = !isGreen;

            return (
              <div
                key={row.id}
                className={`flex flex-col ${isRight ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[86%] sm:max-w-[70%] rounded-2xl px-4 py-3 border bg-[#FFFFFF] ${
                    isGreen ? 'border-[#2E7D32]/75' : 'border-[#A63A3A]/75'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-4">
                    <span
                      className={`text-base sm:text-lg font-extrabold tabular-nums whitespace-nowrap ${
                        isGreen ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
                      }`}
                    >
                      {isGreen ? formatRs(row.amount) : `-${formatRs(row.amount)}`}
                    </span>
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wide ${
                        isGreen ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
                      }`}
                    >
                      {row.label}
                    </span>
                  </div>

                  {row.note && (
                    <p className="mt-1 text-xs text-[#5B635D] leading-relaxed break-words">
                      {row.note}
                    </p>
                  )}

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5B635D]">
                    <span>
                      {formatShortDate(row.dateKey)}
                      {formatEntryTime(row.createdAt) ? ` · ${formatEntryTime(row.createdAt)}` : ''}
                    </span>
                    <div className="flex items-center gap-2">
                      {row.paymentMethod && (
                        <span
                          className={`font-semibold ${paymentModeTextClass(row.paymentMethod)}`}
                        >
                          {getPaymentMethodLabel(row.paymentMethod)}
                        </span>
                      )}
                      {row.canDelete &&
                        (confirmDeleteId === row.sourceId ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === row.sourceId}
                              onClick={() => void handleDeleteEntry(row.sourceId)}
                              className="rounded bg-[#A63A3A] px-2 py-0.5 text-[10px] font-bold text-[#F8F6F0] disabled:opacity-60"
                            >
                              {deletingId === row.sourceId ? '...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded border border-[#E4DFD3] px-1.5 py-0.5 text-[10px] text-[#5B635D]"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(row.sourceId)}
                            className="p-0.5 text-[#5B635D] hover:text-[#A63A3A]"
                            aria-label="Delete advance"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ))}
                    </div>
                  </div>
                </div>

                <p className="mt-1 px-1 text-[11px] font-medium text-[#5B635D] tabular-nums">
                  Bal: {formatRs(row.runningBalance)}
                </p>
              </div>
            );
          })
        )}
      </div>

      {/* Sticky Bottom Action Bar (2 buttons matching KhataPartyLedgerView) */}
      <div className="sticky bottom-0 z-20 grid grid-cols-2 gap-3 border-t border-[#E4DFD3] bg-[#F8F6F0] p-3">
        <button
          type="button"
          onClick={() => openDrawer('advance')}
          className="min-h-[48px] rounded-xl bg-[#A63A3A] px-4 py-3 text-xs sm:text-sm font-extrabold tracking-wide text-[#F8F6F0] hover:bg-[#8E2F2F] active:scale-[0.99] transition"
        >
          {leftButtonLabel}
          <span className="block text-[10px] font-medium text-[#F8F6F0]/80 mt-0.5">
            {leftButtonSub}
          </span>
        </button>

        <button
          type="button"
          onClick={() => openDrawer('payout')}
          className="min-h-[48px] rounded-xl bg-[#2E7D32] px-4 py-3 text-xs sm:text-sm font-extrabold tracking-wide text-[#F8F6F0] hover:bg-[#256628] active:scale-[0.99] transition"
        >
          {rightButtonLabel}
          <span className="block text-[10px] font-medium text-[#F8F6F0]/80 mt-0.5">
            {rightButtonSub}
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
                      drawerSide === 'advance' ? 'text-[#A63A3A]' : 'text-[#2E7D32]'
                    }`}
                  >
                    {drawerSide === 'advance' ? leftButtonLabel : rightButtonLabel} · {personName}
                  </h4>
                  <p className="text-xs text-[#5B635D]">
                    {target.kind === 'partner'
                      ? drawerSide === 'advance'
                        ? 'Auto-deducts from weekly share; excess carries forward.'
                        : 'Records profit share payout & syncs to Daily Khata.'
                      : drawerSide === 'advance'
                      ? 'Records staff advance & deducts from Cash/Bank.'
                      : 'Records salary payment & settles open advances.'}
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
                  Amount (Rs)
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
                    className="w-full rounded-xl border border-[#CFC8B8] bg-[#F1EDE4] py-3.5 pl-11 pr-4 text-2xl font-extrabold text-[#1E2420] tabular-nums focus:border-[#2E7D32] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                </div>
              </div>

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
                          : 'border-[#E4DFD3] bg-[#FFFFFF] text-[#5B635D] hover:bg-[#F1EDE4]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5B635D] mb-1">Date</label>
                  <input
                    type="date"
                    value={dateKey}
                    onChange={(e) => setDateKey(e.target.value)}
                    className="w-full rounded-xl border border-[#E4DFD3] bg-[#FFFFFF] px-3.5 py-2.5 text-sm focus:border-[#2E7D32] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5B635D] mb-1">Note</label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional details..."
                    className="w-full rounded-xl border border-[#E4DFD3] bg-[#FFFFFF] px-3.5 py-2.5 text-sm focus:border-[#2E7D32] focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className={`w-full min-h-[48px] rounded-xl py-3 text-sm font-extrabold text-[#F8F6F0] transition disabled:opacity-60 ${
                  drawerSide === 'advance'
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

      {/* Printable / Save PDF Statement Modal */}
      {showStatement && (
        <KhataStatementModal
          partyName={personName}
          partyPhone={personPhone}
          partySubtitle={subtitle}
          partyRole={target.kind}
          entries={
            target.kind === 'partner'
              ? partnerStatementEntries
              : staffData?.statementEntries ?? []
          }
          closingBalance={closingBalance}
          onClose={() => setShowStatement(false)}
        />
      )}
    </div>
  );
};
