import React, { useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Lock,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { settleFridayHisab } from '../../../lib/apiService';
import type { FridayHisabSummary, OwnerSettlementDisposition } from '../../../types';
import { formatRs } from '../../../utils/calculations';
import { VisibleDateField } from '../AdminSalesProfit';

export interface KhataFridayHisabTabProps {
  fridayHisab: FridayHisabSummary | null;
  selectedEndDate: string;
  onChangeEndDate: (dateKey: string) => void;
  onRefresh: (statusMessage?: string) => Promise<void>;
  onError: (msg: string) => void;
}

export const KhataFridayHisabTab: React.FC<KhataFridayHisabTabProps> = ({
  fridayHisab,
  selectedEndDate,
  onChangeEndDate,
  onRefresh,
  onError,
}) => {
  const [ownerDisposition, setOwnerDisposition] = useState<OwnerSettlementDisposition>('personal');
  const [settlementNote, setSettlementNote] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [settling, setSettling] = useState(false);

  if (!fridayHisab) {
    return (
      <div className="py-10 text-center text-xs text-gray-500">
        Loading Friday Hisab breakdown…
      </div>
    );
  }

  const { split } = fridayHisab;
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
        ownerDisposition,
        note: settlementNote.trim(),
      });
      setConfirmOpen(false);
      setSettlementNote('');
      await onRefresh(
        `Friday Hisab settled (${fridayHisab.periodStart} to ${fridayHisab.periodEnd})! Period is now locked.`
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
                : `All dates up to ${fridayHisab.alreadySettledUpTo || fridayHisab.periodEnd} are already settled & locked.`}
            </p>
          </div>
          <div className="w-44">
            <span className="block text-[10px] font-semibold text-gray-500 mb-1">Settle Up To Date</span>
            <VisibleDateField
              ariaLabel="Friday Hisab End Date"
              value={selectedEndDate}
              placeholder="End Date"
              onChange={(v) => v && onChangeEndDate(v)}
            />
          </div>
        </div>

        {/* Formula Row */}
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
            Mid-week Peshgi auto-deducted
          </span>
        </div>

        <div className="divide-y divide-gray-100 text-xs">
          {/* Partner 1 */}
          <div className="py-3 flex flex-wrap items-center justify-between gap-2" data-testid="friday-row-partner1">
            <div>
              <span className="text-sm font-extrabold text-gray-900">{split.partner1Name}</span>
              <span className="ms-1.5 px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 text-[10px] font-bold">
                {split.partner1Active ? `${split.partner1Percent}%` : 'Inactive · 0%'}
              </span>
              <p className="text-[11px] text-gray-500 tabular-nums">
                Gross {formatRs(split.partner1Gross)} − Peshgi {formatRs(split.partner1Peshgi)}
              </p>
            </div>
            <div className="text-end">
              <p className="text-[10px] font-semibold uppercase text-gray-400">Net Payable</p>
              <p className="text-sm font-extrabold text-gray-900 tabular-nums">
                {formatRs(split.partner1NetPayable)}
              </p>
            </div>
          </div>

          {/* Partner 2 */}
          <div className="py-3 flex flex-wrap items-center justify-between gap-2" data-testid="friday-row-partner2">
            <div>
              <span className="text-sm font-extrabold text-gray-900">{split.partner2Name}</span>
              <span className="ms-1.5 px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 text-[10px] font-bold">
                {split.partner2Active ? `${split.partner2Percent}%` : 'Inactive · 0%'}
              </span>
              <p className="text-[11px] text-gray-500 tabular-nums">
                Gross {formatRs(split.partner2Gross)} − Peshgi {formatRs(split.partner2Peshgi)}
              </p>
            </div>
            <div className="text-end">
              <p className="text-[10px] font-semibold uppercase text-gray-400">Net Payable</p>
              <p className="text-sm font-extrabold text-gray-900 tabular-nums">
                {formatRs(split.partner2NetPayable)}
              </p>
            </div>
          </div>

          {/* Business Investment Fund 10% */}
          <div className="py-3 flex flex-wrap items-center justify-between gap-2" data-testid="friday-row-investment">
            <div>
              <span className="text-sm font-extrabold text-gray-900">Business Investment Fund</span>
              <span className="ms-1.5 px-2 py-0.5 rounded-md bg-emerald-50 text-[#1B7F4B] text-[10px] font-bold">
                {split.investmentFundPercent}% · Auto-credits Owner Tijori
              </span>
              <p className="text-[11px] text-gray-500">100% Owner-controlled business account</p>
            </div>
            <p className="text-sm font-extrabold text-[#1B7F4B] tabular-nums">
              {formatRs(split.investmentFundShare)}
            </p>
          </div>

          {/* Allah Fund 10% */}
          <div className="py-3 flex flex-wrap items-center justify-between gap-2" data-testid="friday-row-allah">
            <div>
              <span className="text-sm font-extrabold text-gray-900">Allah Fund (Sadqah Amanat)</span>
              <span className="ms-1.5 px-2 py-0.5 rounded-md bg-emerald-50 text-[#1B7F4B] text-[10px] font-bold">
                {split.allahFundPercent}% · Auto-credits Allah Fund
              </span>
              <p className="text-[11px] text-gray-500">Reserved for charity &amp; Sadqah</p>
            </div>
            <p className="text-sm font-extrabold text-[#1B7F4B] tabular-nums">
              {formatRs(split.allahFundShare)}
            </p>
          </div>

          {/* Me / Bhai Personal Share (40% + inactive partner %) */}
          <div className="py-3 space-y-3" data-testid="friday-row-owner">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-sm font-extrabold text-gray-900">Me / Bhai Personal Share</span>
                <span className="ms-1.5 px-2 py-0.5 rounded-md bg-emerald-100 text-[#1B7F4B] text-[10px] font-bold">
                  {split.ownerPercent}%
                </span>
                <p className="text-[11px] text-gray-500 tabular-nums">
                  Gross {formatRs(split.ownerGross)} − Owner Peshgi {formatRs(split.ownerPeshgi)}
                </p>
              </div>
              <div className="text-end">
                <p className="text-[10px] font-semibold uppercase text-gray-400">Net Owner Share Available</p>
                <p className="text-base font-extrabold text-[#1B7F4B] tabular-nums">
                  {formatRs(split.ownerNetAvailable)}
                </p>
              </div>
            </div>

            {/* Owner Quick Choice Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setOwnerDisposition('personal')}
                className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold border transition-colors ${
                  ownerDisposition === 'personal'
                    ? 'bg-[#1B7F4B] text-white border-[#1B7F4B]'
                    : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                }`}
              >
                <Wallet className="w-3.5 h-3.5" />
                Transfer to Personal Account
              </button>
              <button
                type="button"
                onClick={() => setOwnerDisposition('investment_fund')}
                className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold border transition-colors ${
                  ownerDisposition === 'investment_fund'
                    ? 'bg-[#1B7F4B] text-white border-[#1B7F4B]'
                    : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Deposit into Business Investment Fund
              </button>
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
              This period up to {fridayHisab.alreadySettledUpTo || fridayHisab.periodEnd} is locked and settled so it can never be settled twice.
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
                onClick={() => setConfirmOpen(true)}
                className="w-full h-11 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" />
                Close Friday Hisab (Settle Week)
              </button>
            ) : (
              <div className="p-3.5 rounded-xl bg-amber-50/80 space-y-2.5">
                <p className="text-xs font-bold text-amber-950">
                  Lock period {fridayHisab.periodStart} to {fridayHisab.periodEnd}, credit Investment Fund (
                  {formatRs(split.investmentFundShare)}) &amp; Allah Fund ({formatRs(split.allahFundShare)}), and mark open partner/owner Peshgi as settled?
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

      {/* Settled Weeks Archive */}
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
                  {s.partner1Name} ({s.partner1Percent}%): {formatRs(s.partner1NetPayable)} · {s.partner2Name} ({s.partner2Percent}%): {formatRs(s.partner2NetPayable)} · Inv 10%: {formatRs(s.investmentFundShare)} · Allah 10%: {formatRs(s.allahFundShare)} · Owner ({s.ownerPercent}%): {formatRs(s.ownerNetAvailable)} ({s.ownerDisposition === 'investment_fund' ? 'Deposited to Business Fund' : 'Personal Account'})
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
