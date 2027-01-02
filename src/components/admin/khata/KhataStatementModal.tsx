import React from 'react';
import { Printer, X } from 'lucide-react';
import type { PartyChatEntry } from '../../../utils/calculations';
import { formatRs, formatShortDate, getPaymentMethodLabel } from '../../../utils/labels';
import { ModalPortal, useBodyScrollLock } from '../../ui/ModalPortal';

interface KhataStatementModalProps {
  partyName: string;
  partyPhone?: string;
  partySubtitle?: string;
  partyRole: 'customer' | 'supplier' | 'partner' | 'staff';
  entries: PartyChatEntry[];
  closingBalance: number;
  onClose: () => void;
}

export const KhataStatementModal: React.FC<KhataStatementModalProps> = ({
  partyName,
  partyPhone,
  partySubtitle,
  partyRole,
  entries,
  closingBalance,
  onClose,
}) => {
  useBodyScrollLock(true);

  const totalGave = entries.filter((e) => e.side === 'gave').reduce((s, e) => s + e.amount, 0);
  const totalGot = entries.filter((e) => e.side === 'got').reduce((s, e) => s + e.amount, 0);
  const startDate = entries.length > 0 ? entries[0].dateKey : '';
  const endDate = entries.length > 0 ? entries[entries.length - 1].dateKey : '';
  const isPositiveGreen =
    partyRole === 'customer'
      ? closingBalance >= 0
      : partyRole === 'supplier'
      ? closingBalance < 0
      : closingBalance > 0;
  const closingStatusLabel =
    closingBalance === 0
      ? 'Settled'
      : partyRole === 'partner' || partyRole === 'staff'
      ? closingBalance < 0
        ? 'Advance'
        : 'Due'
      : isPositiveGreen
      ? 'To Receive'
      : 'To Pay';
  const leftSummaryLabel =
    partyRole === 'customer'
      ? 'Total Credit'
      : partyRole === 'supplier'
      ? 'Total Paid'
      : partyRole === 'partner'
      ? 'Advances / Payouts'
      : 'Total Advances';
  const rightSummaryLabel =
    partyRole === 'customer'
      ? 'Total Received'
      : partyRole === 'supplier'
      ? 'Total Stock Bills'
      : partyRole === 'partner'
      ? 'Profit Shares'
      : 'Salary Paid';
  const leftColLabel =
    partyRole === 'customer'
      ? 'Credit'
      : partyRole === 'supplier'
      ? 'Paid'
      : partyRole === 'partner'
      ? 'Advance'
      : 'Advance';
  const rightColLabel =
    partyRole === 'customer'
      ? 'Received'
      : partyRole === 'supplier'
      ? 'Bill'
      : partyRole === 'partner'
      ? 'Share'
      : 'Salary';

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#1E2420]/45 p-3 sm:p-6 tokra-backdrop-in print:static print:bg-[#F8F6F0] print:p-0"
        role="dialog"
        aria-modal="true"
        aria-label="Party Ledger Statement"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="relative z-[10000] w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-[#F8F6F0] border border-[#E4DFD3] tokra-sheet-in print:max-h-none print:border-0 print:rounded-none">
        {/* Top Controls (Hidden on Print) */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#E4DFD3] bg-[#F8F6F0] px-5 py-3.5 print:hidden">
          <h3 className="text-sm font-bold text-[#1E2420]">Account Statement (PDF / Print)</h3>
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
              className="rounded-lg p-2 text-[#5B635D] hover:bg-[#F1EDE4] hover:text-[#1E2420]"
              aria-label="Close statement"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Printable Statement Body */}
        <div className="p-5 sm:p-7 space-y-5">
          <div className="flex items-start justify-between gap-4 border-b border-[#E4DFD3] pb-4">
            <div className="flex items-center gap-3">
              <img src="/tokra-icon.png" alt="Tokra" className="h-11 w-11 object-contain" />
              <div>
                <p className="text-base font-extrabold tracking-tight text-[#1E2420]">TOKRA</p>
                <p className="text-[11px] font-medium text-[#5B635D]">
                  Fresh &amp; Clean · Digital Account Statement
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-sm font-bold text-[#1E2420]">{partyName}</p>
              {partySubtitle && <p className="text-[11px] text-[#5B635D]">{partySubtitle}</p>}
              {partyPhone && <p className="text-xs text-[#5B635D] tabular-nums">{partyPhone}</p>}
              <p className="text-[11px] text-[#5B635D] mt-0.5">
                {startDate && endDate
                  ? `${formatShortDate(startDate)} – ${formatShortDate(endDate)}`
                  : 'All Entries'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 divide-x divide-[#E4DFD3] rounded-xl border border-[#E4DFD3] bg-[#F1EDE4]">
            <div className="p-3 text-center">
              <p className="text-[11px] font-medium text-[#5B635D]">{leftSummaryLabel}</p>
              <p className="mt-0.5 text-sm sm:text-base font-bold text-[#A63A3A] tabular-nums whitespace-nowrap">
                {formatRs(totalGave)}
              </p>
            </div>
            <div className="p-3 text-center">
              <p className="text-[11px] font-medium text-[#5B635D]">{rightSummaryLabel}</p>
              <p className="mt-0.5 text-sm sm:text-base font-bold text-[#2E7D32] tabular-nums whitespace-nowrap">
                {formatRs(totalGot)}
              </p>
            </div>
            <div className="p-3 text-center">
              <p className="text-[11px] font-medium text-[#5B635D]">Closing Balance</p>
              <p
                className={`mt-0.5 text-sm sm:text-base font-extrabold tabular-nums whitespace-nowrap ${
                  closingBalance === 0
                    ? 'text-[#5B635D]'
                    : isPositiveGreen
                    ? 'text-[#2E7D32]'
                    : 'text-[#A63A3A]'
                }`}
              >
                {formatRs(Math.abs(closingBalance))}
              </p>
              <p className="text-[10px] font-medium text-[#5B635D]">{closingStatusLabel}</p>
            </div>
          </div>

          <div className="divide-y divide-[#E4DFD3] border-t border-b border-[#E4DFD3]">
            <div className="grid grid-cols-12 gap-2 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#5B635D]">
              <div className="col-span-5">Date &amp; Details</div>
              <div className="col-span-2 text-right">{leftColLabel}</div>
              <div className="col-span-2 text-right">{rightColLabel}</div>
              <div className="col-span-3 text-right">Balance</div>
            </div>
            {entries.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#5B635D]">No entries recorded yet.</p>
            ) : (
              entries.map((entry) => (
                <div key={entry.id} className="grid grid-cols-12 gap-2 py-2.5 text-xs items-start">
                  <div className="col-span-5 min-w-0">
                    <p className="font-semibold text-[#1E2420]">{formatShortDate(entry.dateKey)}</p>
                    {entry.note && <p className="text-[11px] text-[#5B635D] truncate">{entry.note}</p>}
                    {entry.paymentMode && (
                      <p className="text-[10px] font-medium text-[#5B635D]">
                        {getPaymentMethodLabel(entry.paymentMode)}
                      </p>
                    )}
                  </div>
                  <div className="col-span-2 text-right font-semibold text-[#A63A3A] tabular-nums whitespace-nowrap">
                    {entry.side === 'gave' ? formatRs(entry.amount) : '—'}
                  </div>
                  <div className="col-span-2 text-right font-semibold text-[#2E7D32] tabular-nums">
                    {entry.side === 'got' ? formatRs(entry.amount) : '—'}
                  </div>
                  <div className="col-span-3 text-right font-bold text-[#1E2420] tabular-nums">
                    {formatRs(Math.abs(entry.runningBalance))}
                  </div>
                </div>
              ))
            )}
          </div>

          <p className="text-center text-[11px] text-[#5B635D]">
            Generated by Tokra Khata Book · Use browser Print → Save as PDF to share.
          </p>
        </div>
        </div>
      </div>
    </ModalPortal>
  );
};
