import React from 'react';
import { Printer, X } from 'lucide-react';
import type { Language } from '../../../contexts/LanguageContext';
import type { FridayHisabSummary } from '../../../types';
import { formatRs, formatShortDate } from './khataI18n';

interface KhataFridayReportModalProps {
  hisab: FridayHisabSummary;
  lang: Language;
  onClose: () => void;
}

export const KhataFridayReportModal: React.FC<KhataFridayReportModalProps> = ({
  hisab,
  lang,
  onClose,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6 print:static print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-label="Weekly Friday Settlement Report"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-xl print:max-h-none print:shadow-none print:rounded-none">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3.5 print:hidden">
          <h3 className="text-sm font-bold text-slate-900">
            {lang === 'ur' ? 'ہفتہ وار جمعہ حساب رپورٹ' : 'Weekly Friday Settlement Report'}
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-green-700"
            >
              <Printer className="h-4 w-4" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-7 space-y-5">
          {/* Header */}
          <div className="flex items-start justify-between border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <img src="/tokra-icon.png" alt="Tokra" className="h-11 w-11 object-contain" />
              <div>
                <p className="text-base font-extrabold text-slate-900">TOKRA</p>
                <p className="text-[11px] font-medium text-slate-500">
                  Weekly Friday Hisab & Profit Split Statement
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs font-bold text-slate-900">
                {formatShortDate(hisab.periodStart)} – {formatShortDate(hisab.periodEnd)}
              </p>
              <p className="text-[11px] text-slate-400">Friday Settlement Schedule</p>
            </div>
          </div>

          {/* Weekly P&L Formula */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div>
              <p className="text-[11px] text-slate-500">Total Sales</p>
              <p className="text-sm font-extrabold text-slate-900 tabular-nums">
                {formatRs(hisab.combinedSales)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Mandi COGS</p>
              <p className="text-sm font-extrabold text-[#DC2626] tabular-nums">
                −{formatRs(hisab.mandiPurchases)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Expenses + Salaries</p>
              <p className="text-sm font-extrabold text-[#DC2626] tabular-nums">
                −{formatRs(hisab.dailyExpenses + hisab.staffSalaries)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Weekly Net Profit</p>
              <p
                className={`text-sm font-extrabold tabular-nums ${
                  hisab.split.netProfit >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                }`}
              >
                {formatRs(hisab.split.netProfit)}
              </p>
            </div>
          </div>

          {/* Profit Distribution */}
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            <div className="flex items-center justify-between px-4 py-3 text-xs">
              <span className="font-semibold text-slate-700">10% Business Reserve Fund (Tijori)</span>
              <span className="font-extrabold text-[#16A34A] tabular-nums">
                {formatRs(hisab.split.investmentFundShare)}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-3 text-xs">
              <span className="font-semibold text-slate-700">Allah Fund (Sadqah Share)</span>
              <span className="font-extrabold text-slate-900 tabular-nums">
                {formatRs(hisab.split.allahFundShare)}
              </span>
            </div>
            {hisab.split.partner1Active && (
              <div className="flex items-center justify-between px-4 py-3 text-xs">
                <div>
                  <span className="font-semibold text-slate-800">
                    {hisab.split.partner1Name} ({hisab.split.partner1Percent}%)
                  </span>
                  {hisab.split.partner1Peshgi > 0 && (
                    <span className="block text-[11px] text-slate-400">
                      Share {formatRs(hisab.split.partner1Gross)} − Peshgi {formatRs(hisab.split.partner1Peshgi)}
                    </span>
                  )}
                </div>
                <span className="font-extrabold text-slate-900 tabular-nums">
                  {formatRs(hisab.split.partner1NetPayable)}
                </span>
              </div>
            )}
            {hisab.split.partner2Active && (
              <div className="flex items-center justify-between px-4 py-3 text-xs">
                <div>
                  <span className="font-semibold text-slate-800">
                    {hisab.split.partner2Name} ({hisab.split.partner2Percent}%)
                  </span>
                  {hisab.split.partner2Peshgi > 0 && (
                    <span className="block text-[11px] text-slate-400">
                      Share {formatRs(hisab.split.partner2Gross)} − Peshgi {formatRs(hisab.split.partner2Peshgi)}
                    </span>
                  )}
                </div>
                <span className="font-extrabold text-slate-900 tabular-nums">
                  {formatRs(hisab.split.partner2NetPayable)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between px-4 py-3 text-xs bg-emerald-50/50">
              <span className="font-bold text-slate-900">
                Owner Share ({hisab.split.ownerPercent}%)
              </span>
              <span className="font-extrabold text-[#16A34A] tabular-nums">
                {formatRs(hisab.split.ownerNetAvailable)}
              </span>
            </div>
          </div>

          <p className="text-center text-[11px] text-slate-400">
            Tokra Accounting · Business Reserve Fund & Partner Personal Withdrawals tracked separately.
          </p>
        </div>
      </div>
    </div>
  );
};
