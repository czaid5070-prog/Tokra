import React from 'react';
import { Printer, X } from 'lucide-react';
import type { FridayHisabSummary, PartnerAccountSummary } from '../../../types';
import { formatRs, formatShortDate } from '../../../utils/labels';
import { ModalPortal, useBodyScrollLock } from '../../ui/ModalPortal';

interface KhataFridayReportModalProps {
  hisab: FridayHisabSummary;
  partnerAccounts?: PartnerAccountSummary[];
  onClose: () => void;
}

export const KhataFridayReportModal: React.FC<KhataFridayReportModalProps> = ({
  hisab,
  partnerAccounts = [],
  onClose,
}) => {
  useBodyScrollLock(true);

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#1E2420]/45 p-3 sm:p-6 tokra-backdrop-in print:static print:bg-[#F8F6F0] print:p-0"
        role="dialog"
        aria-modal="true"
        aria-label="Weekly Friday Settlement Report"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="relative z-[10000] w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-[#F8F6F0] border border-[#E4DFD3] tokra-sheet-in print:max-h-none print:border-0 print:rounded-none">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#E4DFD3] bg-[#F8F6F0] px-5 py-3.5 print:hidden">
          <h3 className="text-sm font-bold text-[#1E2420]">Weekly Friday Settlement Report</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2E7D32] px-3.5 py-2 text-xs font-semibold text-[#F8F6F0] hover:bg-[#256628]"
            >
              <Printer className="h-4 w-4" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-[#5B635D] hover:bg-[#F1EDE4]"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-7 space-y-5">
          {/* Header */}
          <div className="flex items-start justify-between border-b border-[#E4DFD3] pb-4">
            <div className="flex items-center gap-3">
              <img src="/tokra-icon.png" alt="Tokra" className="h-11 w-11 object-contain" />
              <div>
                <p className="text-base font-extrabold text-[#1E2420]">TOKRA</p>
                <p className="text-[11px] font-medium text-[#5B635D]">
                  Weekly Friday Settlement &amp; Profit Split Statement
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs font-bold text-[#1E2420]">
                {formatShortDate(hisab.periodStart)} – {formatShortDate(hisab.periodEnd)}
              </p>
              <p className="text-[11px] text-[#5B635D]">Weekly Friday Schedule</p>
            </div>
          </div>

          {/* Weekly P&L Formula */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-[#E4DFD3] bg-[#F1EDE4] p-4">
            <div>
              <p className="text-[11px] text-[#5B635D]">Combined Sales</p>
              <p className="text-sm font-extrabold text-[#1E2420] tabular-nums">
                {formatRs(hisab.combinedSales)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#5B635D]">Mandi Purchases</p>
              <p className="text-sm font-extrabold text-[#A63A3A] tabular-nums whitespace-nowrap">
                -{formatRs(hisab.mandiPurchases)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#5B635D]">
                {(hisab.refundsTotal ?? 0) > 0 ? 'Expenses, Salaries & Refunds' : 'Expenses + Salaries'}
              </p>
              <p className="text-sm font-extrabold text-[#A63A3A] tabular-nums whitespace-nowrap">
                -{formatRs(hisab.dailyExpenses + hisab.staffSalaries + (hisab.refundsTotal ?? 0))}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#5B635D]">Weekly Net Profit</p>
              <p
                className={`text-sm font-extrabold tabular-nums whitespace-nowrap ${
                  hisab.split.netProfit >= 0 ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
                }`}
              >
                {formatRs(hisab.split.netProfit)}
              </p>
            </div>
          </div>

          {/* Profit Distribution & Running Carry-Forward */}
          <div className="divide-y divide-[#E4DFD3] rounded-xl border border-[#E4DFD3]">
            <div className="flex items-center justify-between px-4 py-3 text-xs">
              <span className="font-semibold text-[#5B635D]">10% Business Reserve Fund</span>
              <span className="font-extrabold text-[#2E7D32] tabular-nums">
                {formatRs(hisab.split.investmentFundShare)}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-3 text-xs">
              <span className="font-semibold text-[#5B635D]">10% Allah&apos;s Share (Sadqah / Charity Fund)</span>
              <span className="font-extrabold text-[#2E7D32] tabular-nums">
                {formatRs(hisab.split.allahFundShare)}
              </span>
            </div>
            {partnerAccounts.length > 0 ? (
              partnerAccounts.map((acc) => (
                <div
                  key={acc.personId}
                  className={`flex items-center justify-between gap-2 px-4 py-3 text-xs ${
                    acc.role === 'owner' ? 'bg-[#EBF2EC]' : ''
                  }`}
                >
                  <div>
                    <p className="font-bold text-[#1E2420]">
                      {acc.personName} ({acc.sharePercent}%)
                    </p>
                    <p className="text-[11px] text-[#5B635D] tabular-nums">
                      Prev Carry-Forward: {formatRs(acc.previousCarryForward)} + Share:{' '}
                      {formatRs(acc.weeklyProfitShare)} - Withdrawals: {formatRs(acc.withdrawalsThisWeek)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-extrabold text-[#1E2420] tabular-nums">
                      {formatRs(acc.netPayableThisWeek)}
                    </p>
                    {acc.nextCarryForwardIfUnpaid < 0 && (
                      <p className="text-[10px] font-bold text-[#A63A3A] tabular-nums whitespace-nowrap">
                        Carries Forward: {formatRs(acc.nextCarryForwardIfUnpaid)}
                      </p>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <div className="flex items-center justify-between px-4 py-3 text-xs bg-[#EBF2EC]">
                <span className="font-bold text-[#1E2420]">
                  Owner Share ({hisab.split.ownerPercent}%)
                </span>
                <span className="font-extrabold text-[#2E7D32] tabular-nums">
                  {formatRs(hisab.split.ownerNetAvailable)}
                </span>
              </div>
            )}
          </div>

          <p className="text-center text-[11px] text-[#5B635D]">
            Tokra Accounting · 10% Business Reserve + 10% Allah&apos;s Share + 80% Team (100% Split) · Capital &amp; Withdrawals tracked separately.
          </p>
        </div>
        </div>
      </div>
    </ModalPortal>
  );
};
