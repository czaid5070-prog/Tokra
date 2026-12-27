import React from 'react';
import { Printer, X } from 'lucide-react';
import type { PartyChatEntry } from '../../../utils/calculations';
import { formatRs, formatShortDate, getPaymentMethodLabel } from '../../../utils/labels';
import { ModalPortal, useBodyScrollLock } from '../../ui/ModalPortal';

interface KhataStatementModalProps {
  partyName: string;
  partyPhone?: string;
  partyRole: 'customer' | 'supplier';
  entries: PartyChatEntry[];
  closingBalance: number;
  onClose: () => void;
}

export const KhataStatementModal: React.FC<KhataStatementModalProps> = ({
  partyName,
  partyPhone,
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
  const isReceivable = partyRole === 'customer' ? closingBalance >= 0 : closingBalance < 0;

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-3 sm:p-6 tokra-backdrop-in print:static print:bg-white print:p-0"
        role="dialog"
        aria-modal="true"
        aria-label="Party Ledger Statement"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="relative z-[10000] w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-[#E5E7EB] tokra-sheet-in print:max-h-none print:border-0 print:rounded-none">
        {/* Top Controls (Hidden on Print) */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3.5 print:hidden">
          <h3 className="text-sm font-bold text-slate-900">Account Statement (PDF / Print)</h3>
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
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              aria-label="Close statement"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Printable Statement Body */}
        <div className="p-5 sm:p-7 space-y-5">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <img src="/tokra-icon.png" alt="Tokra" className="h-11 w-11 object-contain" />
              <div>
                <p className="text-base font-extrabold tracking-tight text-slate-900">TOKRA</p>
                <p className="text-[11px] font-medium text-slate-500">
                  Fresh &amp; Clean · Digital Account Statement
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-sm font-bold text-slate-900">{partyName}</p>
              {partyPhone && <p className="text-xs text-slate-500 tabular-nums">{partyPhone}</p>}
              <p className="text-[11px] text-slate-400 mt-0.5">
                {startDate && endDate
                  ? `${formatShortDate(startDate)} – ${formatShortDate(endDate)}`
                  : 'All Entries'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 divide-x divide-slate-200 rounded-xl border border-slate-200 bg-slate-50/70">
            <div className="p-3 text-center">
              <p className="text-[11px] font-medium text-slate-500">
                {partyRole === 'customer' ? 'Total Credit' : 'Total Paid'}
              </p>
              <p className="mt-0.5 text-sm sm:text-base font-bold text-[#DC2626] tabular-nums">
                {formatRs(totalGave)}
              </p>
            </div>
            <div className="p-3 text-center">
              <p className="text-[11px] font-medium text-slate-500">
                {partyRole === 'customer' ? 'Total Received' : 'Total Stock Bills'}
              </p>
              <p className="mt-0.5 text-sm sm:text-base font-bold text-[#16A34A] tabular-nums">
                {formatRs(totalGot)}
              </p>
            </div>
            <div className="p-3 text-center">
              <p className="text-[11px] font-medium text-slate-500">Closing Balance</p>
              <p
                className={`mt-0.5 text-sm sm:text-base font-extrabold tabular-nums ${
                  closingBalance === 0
                    ? 'text-slate-700'
                    : isReceivable
                    ? 'text-[#16A34A]'
                    : 'text-[#DC2626]'
                }`}
              >
                {formatRs(Math.abs(closingBalance))}
              </p>
              <p className="text-[10px] font-medium text-slate-500">
                {closingBalance === 0 ? 'Settled' : isReceivable ? 'To Receive' : 'To Pay'}
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100 border-t border-b border-slate-200">
            <div className="grid grid-cols-12 gap-2 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <div className="col-span-5">Date &amp; Details</div>
              <div className="col-span-2 text-right">
                {partyRole === 'customer' ? 'Credit' : 'Paid'}
              </div>
              <div className="col-span-2 text-right">
                {partyRole === 'customer' ? 'Received' : 'Bill'}
              </div>
              <div className="col-span-3 text-right">Balance</div>
            </div>
            {entries.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">No entries recorded yet.</p>
            ) : (
              entries.map((entry) => (
                <div key={entry.id} className="grid grid-cols-12 gap-2 py-2.5 text-xs items-start">
                  <div className="col-span-5 min-w-0">
                    <p className="font-semibold text-slate-800">{formatShortDate(entry.dateKey)}</p>
                    {entry.note && <p className="text-[11px] text-slate-500 truncate">{entry.note}</p>}
                    {entry.paymentMode && (
                      <p className="text-[10px] font-medium text-slate-400">
                        {getPaymentMethodLabel(entry.paymentMode)}
                      </p>
                    )}
                  </div>
                  <div className="col-span-2 text-right font-semibold text-[#DC2626] tabular-nums">
                    {entry.side === 'gave' ? formatRs(entry.amount) : '—'}
                  </div>
                  <div className="col-span-2 text-right font-semibold text-[#16A34A] tabular-nums">
                    {entry.side === 'got' ? formatRs(entry.amount) : '—'}
                  </div>
                  <div className="col-span-3 text-right font-bold text-slate-800 tabular-nums">
                    {formatRs(Math.abs(entry.runningBalance))}
                  </div>
                </div>
              ))
            )}
          </div>

          <p className="text-center text-[11px] text-slate-400">
            Generated by Tokra Khata Book · Use browser Print → Save as PDF to share.
          </p>
        </div>
        </div>
      </div>
    </ModalPortal>
  );
};
