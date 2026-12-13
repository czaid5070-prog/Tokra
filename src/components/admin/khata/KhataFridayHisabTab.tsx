import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { settleFridayHisab } from '../../../lib/apiService';
import type {
  CapitalLoan,
  FridayHisabSummary,
  LiveWalletSnapshot,
} from '../../../types';
import { calculateFridayCashFlowTransfer, formatRs } from '../../../utils/calculations';
import { VisibleDateField } from '../AdminSalesProfit';

export interface KhataFridayHisabTabProps {
  fridayHisab: FridayHisabSummary | null;
  liveWallet: LiveWalletSnapshot;
  loans: CapitalLoan[];
  selectedEndDate: string;
  onChangeEndDate: (dateKey: string) => void;
  onRefresh: (statusMessage?: string) => Promise<void>;
  onError: (msg: string) => void;
}

export const KhataFridayHisabTab: React.FC<KhataFridayHisabTabProps> = ({
  fridayHisab,
  liveWallet,
  loans,
  selectedEndDate,
  onChangeEndDate,
  onRefresh,
  onError,
}) => {
  const [ownerQarzRepayInput, setOwnerQarzRepayInput] = useState('0');
  const [ownerTakeHomeInput, setOwnerTakeHomeInput] = useState('');
  const [hasEditedTakeHome, setHasEditedTakeHome] = useState(false);
  const [settlementNote, setSettlementNote] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [settling, setSettling] = useState(false);

  const remainingOwnerQarz = useMemo(
    () =>
      loans
        .filter((l) => l.entryType === 'borrowed_loan')
        .reduce((sum, l) => sum + Math.max(0, l.amount - l.repaidAmount), 0),
    [loans]
  );

  const split = fridayHisab?.split ?? null;

  const ownerQarzRepayment = useMemo(() => {
    const raw = Math.max(0, Math.round(Number(ownerQarzRepayInput || 0)));
    return remainingOwnerQarz > 0 ? Math.min(raw, remainingOwnerQarz) : raw;
  }, [ownerQarzRepayInput, remainingOwnerQarz]);

  const ownerNetAfterQarz = useMemo(() => {
    if (!split) return 0;
    return Math.round(split.ownerGross - split.ownerPeshgi - ownerQarzRepayment);
  }, [split, ownerQarzRepayment]);

  const maxOwnerTakeHome = Math.max(0, ownerNetAfterQarz);

  // Default Owner Cash Take-Home to full Net Owner Available whenever period/profit changes
  useEffect(() => {
    if (!hasEditedTakeHome) {
      setOwnerTakeHomeInput(String(maxOwnerTakeHome));
    } else {
      const curr = Math.max(0, Math.round(Number(ownerTakeHomeInput || 0)));
      if (curr > maxOwnerTakeHome) {
        setOwnerTakeHomeInput(String(maxOwnerTakeHome));
      }
    }
  }, [maxOwnerTakeHome, hasEditedTakeHome]);

  if (!fridayHisab || !split) {
    return (
      <div className="py-10 text-center text-xs text-gray-500">
        Loading Friday Hisab breakdown…
      </div>
    );
  }

  const ownerTakeHome = Math.max(
    0,
    Math.min(maxOwnerTakeHome, Math.round(Number(ownerTakeHomeInput || 0)))
  );
  const unwithdrawnOwnerToInvestment = Math.max(0, maxOwnerTakeHome - ownerTakeHome);
  const totalNewInvestmentAddition = split.investmentFundShare + unwithdrawnOwnerToInvestment;
  const transferPlan = calculateFridayCashFlowTransfer({
    totalNewInvestmentAddition,
    cashFlowBankBalance: liveWallet.cashFlowBankBalance,
    gallaCashInHand: liveWallet.gallaCashInHand,
  });

  const totalPct =
    split.partner1Percent +
    split.partner2Percent +
    split.investmentFundPercent +
    split.allahFundPercent +
    split.ownerPercent;

  const handleSettle = async () => {
    setSettling(true);
    onError('');
    try {
      await settleFridayHisab({
        periodEnd: selectedEndDate || fridayHisab.periodEnd,
        ownerDisposition: ownerTakeHome === 0 && maxOwnerTakeHome > 0 ? 'investment_fund' : 'personal',
        ownerTakeHome,
        ownerQarzRepayment,
        note: settlementNote.trim(),
      });
      setConfirmOpen(false);
      setSettlementNote('');
      setOwnerQarzRepayInput('0');
      setHasEditedTakeHome(false);
      await onRefresh(
        `Friday Hisab settled (${fridayHisab.periodStart} to ${fridayHisab.periodEnd})! Investment Bucket +${formatRs(
          totalNewInvestmentAddition
        )} synced.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to close Friday Hisab.');
    } finally {
      setSettling(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="khata-friday-hisab-tab">
      {/* Period Selector & Net Profit Header */}
      <div className="pb-5 border-b border-gray-100 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-gray-900">
              Friday Hisab — Current Unsettled Period
            </h3>
            <p className="text-xs text-gray-500 tabular-nums">
              {fridayHisab.hasUnsettledPeriod
                ? `Unsettled Period: ${fridayHisab.periodStart} to ${fridayHisab.periodEnd}`
                : `All dates up to ${
                    fridayHisab.alreadySettledUpTo || fridayHisab.periodEnd
                  } are already settled & locked.`}
            </p>
          </div>
          <div className="w-44">
            <span className="block text-[10px] font-semibold text-gray-500 mb-1">
              Settle Up To Date
            </span>
            <VisibleDateField
              ariaLabel="Friday Hisab End Date"
              value={selectedEndDate}
              placeholder="End Date"
              onChange={(v) => {
                if (v) {
                  setHasEditedTakeHome(false);
                  onChangeEndDate(v);
                }
              }}
            />
          </div>
        </div>

        {/* Formula Summary */}
        <div className="rounded-2xl bg-gray-50 p-4 space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-xs font-bold text-gray-600">Unsettled Week Net Profit</span>
            <span
              data-testid="friday-net-profit"
              className={`text-2xl font-extrabold tabular-nums ${
                split.netProfit >= 0 ? 'text-[#1B7F4B]' : 'text-rose-700'
              }`}
            >
              {formatRs(split.netProfit)}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-gray-200/70 text-[11px] tabular-nums">
            <div>
              <p className="text-gray-500">Combined Sales</p>
              <p className="font-bold text-gray-900">{formatRs(fridayHisab.combinedSales)}</p>
            </div>
            <div>
              <p className="text-gray-500">Mandi Purchases</p>
              <p className="font-bold text-gray-900">−{formatRs(fridayHisab.mandiPurchases)}</p>
            </div>
            <div>
              <p className="text-gray-500">Daily Expenses</p>
              <p className="font-bold text-gray-900">−{formatRs(fridayHisab.dailyExpenses)}</p>
            </div>
            <div>
              <p className="text-gray-500">Staff Salaries</p>
              <p className="font-bold text-gray-900">−{formatRs(fridayHisab.staffSalaries)}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Exact 100% 5-Way Profit Split Breakdown */}
      <div className="space-y-3 pb-5 border-b border-gray-100">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400">
            Exact {totalPct}% Profit Split Breakdown
          </h4>
          <span className="text-[11px] font-semibold text-gray-500">
            Peshgi &amp; Oper Ke Paise auto-deducted
          </span>
        </div>

        <div className="divide-y divide-gray-100 text-xs">
          {/* Partner 1 (Salman 20%) */}
          <div className="py-3 space-y-1.5" data-testid="friday-row-partner1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-sm font-extrabold text-gray-900">{split.partner1Name}</span>
                <span className="ms-1.5 px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 text-[10px] font-bold">
                  {split.partner1Active ? `${split.partner1Percent}%` : 'Inactive · 0%'}
                </span>
                <p className="text-[11px] text-gray-500 tabular-nums">
                  Gross {formatRs(split.partner1Gross)} − Peshgi/Carry-Forward{' '}
                  {formatRs(split.partner1Peshgi)}
                </p>
              </div>
              <div className="text-end">
                <p className="text-[10px] font-semibold uppercase text-gray-400">Friday Payout</p>
                <p className="text-sm font-extrabold text-gray-900 tabular-nums">
                  {formatRs(split.partner1NetPayable)}
                </p>
              </div>
            </div>
            {split.partner1CarryForward > 0 && (
              <div
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 text-[11px] font-bold tabular-nums"
                data-testid="friday-carryforward-partner1"
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                <span>
                  Oper Ke Paise Auto Carry-Forward Next Week: {formatRs(split.partner1CarryForward)}{' '}
                  (rolls to Udhaar Khata &amp; deducts next Friday)
                </span>
              </div>
            )}
          </div>

          {/* Partner 2 (Hafiz Akraam 20%) */}
          <div className="py-3 space-y-1.5" data-testid="friday-row-partner2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-sm font-extrabold text-gray-900">{split.partner2Name}</span>
                <span className="ms-1.5 px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 text-[10px] font-bold">
                  {split.partner2Active ? `${split.partner2Percent}%` : 'Inactive · 0%'}
                </span>
                <p className="text-[11px] text-gray-500 tabular-nums">
                  Gross {formatRs(split.partner2Gross)} − Peshgi/Carry-Forward{' '}
                  {formatRs(split.partner2Peshgi)}
                </p>
              </div>
              <div className="text-end">
                <p className="text-[10px] font-semibold uppercase text-gray-400">Friday Payout</p>
                <p className="text-sm font-extrabold text-gray-900 tabular-nums">
                  {formatRs(split.partner2NetPayable)}
                </p>
              </div>
            </div>
            {split.partner2CarryForward > 0 && (
              <div
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 text-[11px] font-bold tabular-nums"
                data-testid="friday-carryforward-partner2"
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                <span>
                  Oper Ke Paise Auto Carry-Forward Next Week: {formatRs(split.partner2CarryForward)}{' '}
                  (rolls to Udhaar Khata &amp; deducts next Friday)
                </span>
              </div>
            )}
          </div>

          {/* Business Investment Fund 10% */}
          <div
            className="py-3 flex flex-wrap items-center justify-between gap-2"
            data-testid="friday-row-investment"
          >
            <div>
              <span className="text-sm font-extrabold text-gray-900">Business Investment Fund</span>
              <span className="ms-1.5 px-2 py-0.5 rounded-md bg-emerald-50 text-[#1B7F4B] text-[10px] font-bold">
                {split.investmentFundPercent}% · Auto-credits Investment Ka Hissa
              </span>
              <p className="text-[11px] text-gray-500">
                100% Owner-controlled bucket inside Business Bank
              </p>
            </div>
            <p className="text-sm font-extrabold text-[#1B7F4B] tabular-nums">
              {formatRs(split.investmentFundShare)}
            </p>
          </div>

          {/* Allah Fund 10% */}
          <div
            className="py-3 flex flex-wrap items-center justify-between gap-2"
            data-testid="friday-row-allah"
          >
            <div>
              <span className="text-sm font-extrabold text-gray-900">
                Allah Fund (Sadqah Amanat)
              </span>
              <span className="ms-1.5 px-2 py-0.5 rounded-md bg-emerald-50 text-[#1B7F4B] text-[10px] font-bold">
                {split.allahFundPercent}% · Auto-credits Allah Fund
              </span>
              <p className="text-[11px] text-gray-500">Reserved strictly for charity &amp; Sadqah</p>
            </div>
            <p className="text-sm font-extrabold text-[#1B7F4B] tabular-nums">
              {formatRs(split.allahFundShare)}
            </p>
          </div>

          {/* Me / Bhai Personal Share (40% + editable Owner Take-Home + optional Owner Qarz) */}
          <div className="py-4 space-y-3.5" data-testid="friday-row-owner">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-sm font-extrabold text-gray-900">
                  Me / Bhai Personal Share
                </span>
                <span className="ms-1.5 px-2 py-0.5 rounded-md bg-emerald-100 text-[#1B7F4B] text-[10px] font-bold">
                  {split.ownerPercent}%
                </span>
                <p className="text-[11px] text-gray-500 tabular-nums">
                  Gross {formatRs(split.ownerGross)} − Owner Peshgi {formatRs(split.ownerPeshgi)}
                  {ownerQarzRepayment > 0 ? ` − Owner Qarz ${formatRs(ownerQarzRepayment)}` : ''}
                </p>
              </div>
              <div className="text-end">
                <p className="text-[10px] font-semibold uppercase text-gray-400">
                  Net Owner Available
                </p>
                <p
                  data-testid="friday-owner-net-available"
                  className="text-base font-extrabold text-[#1B7F4B] tabular-nums"
                >
                  {formatRs(ownerNetAfterQarz)}
                </p>
              </div>
            </div>

            {/* Optional Owner Qarz Repayment (Strictly Owner Share Only) */}
            {remainingOwnerQarz > 0 && (
              <div className="rounded-xl bg-gray-50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <label
                    htmlFor="friday-owner-qarz"
                    className="block text-xs font-bold text-gray-800"
                  >
                    Optional Owner Qarz Repayment (Baqi Qarz: {formatRs(remainingOwnerQarz)})
                  </label>
                  <p className="text-[11px] text-gray-500">
                    Deducts strictly from Me / Bhai share only — never reduces Partner shares or Allah Fund
                  </p>
                </div>
                <input
                  id="friday-owner-qarz"
                  type="number"
                  min={0}
                  max={remainingOwnerQarz}
                  value={ownerQarzRepayInput}
                  onChange={(e) => setOwnerQarzRepayInput(e.target.value)}
                  className="w-full sm:w-36 h-9 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                />
              </div>
            )}

            {/* Editable Owner Cash Take-Home (Mujhe Kitna Chahiye) */}
            <div
              className="rounded-2xl bg-emerald-50/75 border border-emerald-200/70 p-3.5 space-y-3"
              data-testid="friday-owner-takehome-box"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <label
                    htmlFor="friday-owner-takehome"
                    className="block text-xs font-extrabold text-gray-900"
                  >
                    Owner Cash Take-Home (Mujhe Kitna Chahiye)
                  </label>
                  <p className="text-[11px] text-gray-600">
                    Defaults to full Net Owner Available. Any unwithdrawn rupee auto-moves into Investment Ka Hissa.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-extrabold text-gray-500">Rs</span>
                  <input
                    id="friday-owner-takehome"
                    data-testid="input-owner-takehome"
                    type="number"
                    min={0}
                    max={maxOwnerTakeHome}
                    value={ownerTakeHomeInput}
                    onChange={(e) => {
                      setHasEditedTakeHome(true);
                      setOwnerTakeHomeInput(e.target.value);
                    }}
                    className="w-32 h-10 px-3 rounded-xl bg-white border border-emerald-300 text-sm font-extrabold text-gray-900 tabular-nums focus:outline-none focus:border-[#1B7F4B]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setHasEditedTakeHome(true);
                    setOwnerTakeHomeInput(String(maxOwnerTakeHome));
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white text-gray-800 hover:bg-emerald-100/70 text-[11px] font-bold"
                >
                  Take Full ({formatRs(maxOwnerTakeHome)})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHasEditedTakeHome(true);
                    setOwnerTakeHomeInput(String(Math.round(maxOwnerTakeHome / 2)));
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white text-gray-800 hover:bg-emerald-100/70 text-[11px] font-bold"
                >
                  Take Half ({formatRs(Math.round(maxOwnerTakeHome / 2))})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHasEditedTakeHome(true);
                    setOwnerTakeHomeInput('0');
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white text-[#1B7F4B] hover:bg-emerald-100/70 text-[11px] font-bold"
                >
                  Keep All in Investment (Rs 0)
                </button>
              </div>

              {/* Automatic Cash Flow -> Investment Bucket Transfer Preview */}
              <div
                className="pt-2.5 border-t border-emerald-200/70 space-y-1.5 text-[11px] tabular-nums"
                data-testid="friday-transfer-preview"
              >
                <div className="flex items-center justify-between text-gray-700">
                  <span className="inline-flex items-center gap-1 font-bold text-[#1B7F4B]">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Total Added to Investment Ka Hissa (10% + Unwithdrawn)
                  </span>
                  <span className="font-extrabold text-[#1B7F4B]">
                    +{formatRs(totalNewInvestmentAddition)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-gray-600">
                  <span className="inline-flex items-center gap-1">
                    <ArrowRightLeft className="w-3 h-3 text-sky-700" />
                    Auto-funded from Daily Cash Flow Bank first, then Galla Cash:
                  </span>
                  <span className="font-bold text-gray-900">
                    Bank −{formatRs(transferPlan.transferredFromBank)} · Galla −
                    {formatRs(transferPlan.transferredFromGalla)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Settlement Action / Lock Banner */}
        {!fridayHisab.hasUnsettledPeriod ? (
          <div
            className="p-3.5 rounded-xl bg-emerald-50 text-[#1B7F4B] text-xs font-bold flex items-center gap-2"
            data-testid="friday-already-settled-banner"
          >
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              This period up to {fridayHisab.alreadySettledUpTo || fridayHisab.periodEnd} is locked
              and settled so it can never be settled twice.
            </span>
          </div>
        ) : (
          <div className="space-y-2.5 pt-2">
            <div>
              <label htmlFor="friday-note" className="block text-[11px] font-semibold text-gray-600 mb-1">
                Settlement Note (Optional)
              </label>
              <input
                id="friday-note"
                type="text"
                value={settlementNote}
                onChange={(e) => setSettlementNote(e.target.value)}
                placeholder="Friday weekly closing remarks..."
                className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm"
              />
            </div>

            {!confirmOpen ? (
              <button
                type="button"
                data-testid="btn-open-friday-confirm"
                onClick={() => setConfirmOpen(true)}
                className="w-full h-11 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" />
                Close Friday Hisab (Settle Week)
              </button>
            ) : (
              <div className="p-3.5 rounded-xl bg-amber-50/80 space-y-2.5">
                <p className="text-xs font-bold text-amber-950">
                  Lock period {fridayHisab.periodStart} to {fridayHisab.periodEnd}? Owner Take-Home{' '}
                  {formatRs(ownerTakeHome)}, Investment Bucket +{formatRs(totalNewInvestmentAddition)}{' '}
                  (Bank {formatRs(transferPlan.transferredFromBank)} + Galla{' '}
                  {formatRs(transferPlan.transferredFromGalla)}), Allah Fund +
                  {formatRs(split.allahFundShare)}.
                </p>
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(false)}
                    className="px-3.5 py-2 rounded-xl bg-white text-gray-700 text-xs font-bold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="btn-confirm-friday-settle"
                    disabled={settling}
                    onClick={() => void handleSettle()}
                    className="px-4 py-2 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    {settling && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Confirm &amp; Lock Friday Hisab
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Section: Settled Weeks Archive */}
      <div className="space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400">
          Past Settled Weeks ({fridayHisab.settlements.length})
        </h4>
        {fridayHisab.settlements.length === 0 ? (
          <p className="py-5 text-center text-xs text-gray-500">
            No Friday settlements closed yet.
          </p>
        ) : (
          <div className="divide-y divide-gray-100">
            {fridayHisab.settlements.map((s) => (
              <div key={s.id} className="py-3 space-y-1 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#1B7F4B]" />
                    <span className="font-extrabold text-gray-900 tabular-nums">
                      {s.periodStart} → {s.periodEnd}
                    </span>
                  </div>
                  <span className="font-extrabold text-[#1B7F4B] tabular-nums">
                    Net Profit: {formatRs(s.netProfit)}
                  </span>
                </div>
                <p className="text-[11px] text-gray-600 tabular-nums">
                  {s.partner1Name} ({s.partner1Percent}%): {formatRs(s.partner1NetPayable)}
                  {(s.partner1CarryForward ?? 0) > 0 ? ` (CF ${formatRs(s.partner1CarryForward ?? 0)})` : ''} ·{' '}
                  {s.partner2Name} ({s.partner2Percent}%): {formatRs(s.partner2NetPayable)}
                  {(s.partner2CarryForward ?? 0) > 0 ? ` (CF ${formatRs(s.partner2CarryForward ?? 0)})` : ''} ·
                  Inv 10%: {formatRs(s.investmentFundShare)} · Allah 10%:{' '}
                  {formatRs(s.allahFundShare)}
                </p>
                <p className="text-[11px] text-gray-500 tabular-nums">
                  Owner Take-Home: <strong>{formatRs(s.ownerTakeHome ?? s.ownerNetAvailable)}</strong>
                  {(s.ownerQarzRepayment ?? 0) > 0
                    ? ` · Owner Qarz Repaid: ${formatRs(s.ownerQarzRepayment ?? 0)}`
                    : ''}{' '}
                  · Transferred to Investment: Bank {formatRs(s.transferredFromBank ?? 0)} + Galla{' '}
                  {formatRs(s.transferredFromGalla ?? 0)}
                </p>
                {s.note && <p className="text-[11px] text-gray-400">{s.note}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
