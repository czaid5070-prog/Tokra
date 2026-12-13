import React, { useState } from 'react';
import {
  ArrowRightLeft,
  Building2,
  CheckCircle2,
  FileText,
  Landmark,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import type { Language } from '../../../contexts/LanguageContext';
import type {
  FridayHisabSummary,
  LiveWalletSnapshot,
  OwnerSettlementDisposition,
  TijoriSummary,
} from '../../../types';
import { getTodayDateKey } from '../../../utils/calculations';
import {
  addBankTransfer,
  addInvestmentFundEntry,
  recordSadqahGiven,
  settleFridayHisab,
} from '../../../lib/apiService';
import { formatRs, formatShortDate, KHATA_TEXT } from './khataI18n';
import { KhataFridayReportModal } from './KhataFridayReportModal';

interface KhataTijoriFridayTabProps {
  liveWallet: LiveWalletSnapshot | null;
  tijoriSummary: TijoriSummary | null;
  fridayHisab: FridayHisabSummary | null;
  lang: Language;
  onRefresh: () => Promise<void>;
}

type TijoriModal = 'bank_transfer' | 'own_investment' | 'investment_purchase' | 'sadqah' | null;

export const KhataTijoriFridayTab: React.FC<KhataTijoriFridayTabProps> = ({
  liveWallet,
  tijoriSummary,
  fridayHisab,
  lang,
  onRefresh,
}) => {
  const t = KHATA_TEXT[lang];
  const today = getTodayDateKey();

  const [disposition, setDisposition] = useState<OwnerSettlementDisposition>('investment_fund');
  const [settlementNote, setSettlementNote] = useState('');
  const [settling, setSettling] = useState(false);
  const [settleSuccess, setSettleSuccess] = useState('');
  const [settleError, setSettleError] = useState('');
  const [showReport, setShowReport] = useState(false);

  // Compact Tijori modal
  const [activeModal, setActiveModal] = useState<TijoriModal>(null);
  const [modalAmt, setModalAmt] = useState('');
  const [modalNote, setModalNote] = useState('');
  const [modalDate, setModalDate] = useState(today);
  const [modalSaving, setModalSaving] = useState(false);
  const [modalErr, setModalErr] = useState('');

  const cashInHand = liveWallet?.gallaCashInHand ?? 0;
  const totalBank = liveWallet?.totalBankBalance ?? 0;
  const digitalWallets = liveWallet?.digitalWalletBalance ?? 0;
  const jazzCashBal = liveWallet?.jazzCashBalance ?? 0;
  const easypaisaBal = liveWallet?.easypaisaBalance ?? 0;
  const reserveFund = tijoriSummary?.investmentFundBalance ?? liveWallet?.investmentBucketBalance ?? 0;
  const allahFund = tijoriSummary?.allahFundBalance ?? liveWallet?.allahFundBalance ?? 0;
  const ownerQarzRemaining = tijoriSummary?.remainingLoansPayable ?? 0;

  const openTijoriModal = (kind: TijoriModal) => {
    setActiveModal(kind);
    setModalAmt('');
    setModalNote('');
    setModalDate(today);
    setModalErr('');
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModal) return;
    const amt = Math.round(Number(modalAmt));
    if (!Number.isFinite(amt) || amt <= 0) {
      setModalErr('Enter a valid positive amount.');
      return;
    }
    setModalSaving(true);
    setModalErr('');
    try {
      if (activeModal === 'bank_transfer') {
        await addBankTransfer({
          amount: amt,
          dateKey: modalDate,
          note: modalNote.trim() || 'Galla to Business Bank',
        });
      } else if (activeModal === 'own_investment') {
        await addInvestmentFundEntry({
          entryType: 'own_investment',
          amount: amt,
          dateKey: modalDate,
          purpose: modalNote.trim() || 'Owner Capital Deposit',
        });
      } else if (activeModal === 'investment_purchase') {
        if (!modalNote.trim()) {
          setModalErr('Please describe the item / asset purchased from Investment Fund.');
          setModalSaving(false);
          return;
        }
        await addInvestmentFundEntry({
          entryType: 'investment_purchase',
          amount: amt,
          dateKey: modalDate,
          purpose: modalNote.trim(),
        });
      } else if (activeModal === 'sadqah') {
        await recordSadqahGiven({
          amount: amt,
          dateKey: modalDate,
          note: modalNote.trim() || 'Sadqah distributed',
        });
      }
      setActiveModal(null);
      await onRefresh();
    } catch (err) {
      setModalErr(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setModalSaving(false);
    }
  };

  const handleSettleFriday = async () => {
    if (!fridayHisab || fridayHisab.split.netProfit <= 0) return;
    setSettling(true);
    setSettleError('');
    setSettleSuccess('');
    try {
      await settleFridayHisab({
        periodEnd: fridayHisab.periodEnd,
        ownerDisposition: disposition,
        note: settlementNote.trim() || 'Weekly Friday Settlement',
      });
      setSettlementNote('');
      setSettleSuccess('Weekly Friday Hisab settled & locked cleanly.');
      await onRefresh();
    } catch (err) {
      setSettleError(err instanceof Error ? err.message : 'Settlement failed.');
    } finally {
      setSettling(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Live Auto-Calculated Balances (Zero Manual Duplication) */}
      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            {lang === 'ur' ? 'لائیو بزنس بیلنس (خودکار)' : 'Live Auto-Calculated Balances'}
          </h3>
          <span className="text-[11px] font-medium text-slate-400">Synced from Cashbook</span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-slate-500">
              <Wallet className="h-4 w-4 text-[#16A34A]" />
              <span className="text-[11px] font-semibold">{t.cashInHand}</span>
            </div>
            <p
              className={`mt-1.5 text-lg sm:text-xl font-extrabold tabular-nums ${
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
              <span className="text-[11px] font-semibold">{t.bankBalance}</span>
            </div>
            <p className="mt-1.5 text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums">
              {formatRs(totalBank)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
              Flow {formatRs(liveWallet?.cashFlowBankBalance ?? 0)}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-slate-500">
              <Smartphone className="h-4 w-4 text-emerald-600" />
              <span className="text-[11px] font-semibold">{t.digitalWallets}</span>
            </div>
            <p className="mt-1.5 text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums">
              {formatRs(digitalWallets)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
              JC {formatRs(jazzCashBal)} · EP {formatRs(easypaisaBal)}
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
            <div className="flex items-center gap-2 text-[#16A34A]">
              <ShieldCheck className="h-4 w-4" />
              <span className="text-[11px] font-bold">{t.reserveFund}</span>
            </div>
            <p className="mt-1.5 text-lg sm:text-xl font-extrabold text-[#16A34A] tabular-nums">
              {formatRs(reserveFund)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              Allah Fund {formatRs(allahFund)}
              {ownerQarzRemaining > 0 ? ` · Qarz ${formatRs(ownerQarzRemaining)}` : ''}
            </p>
          </div>
        </div>
      </div>

      {/* Compact Tijori Quick Actions */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => openTijoriModal('bank_transfer')}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
        >
          <ArrowRightLeft className="h-3.5 w-3.5 text-blue-600" />
          Galla → Bank
        </button>
        <button
          type="button"
          onClick={() => openTijoriModal('own_investment')}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
        >
          <Building2 className="h-3.5 w-3.5 text-[#16A34A]" />
          Add Capital
        </button>
        <button
          type="button"
          onClick={() => openTijoriModal('investment_purchase')}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
        >
          Reserve Khareed
        </button>
        <button
          type="button"
          onClick={() => openTijoriModal('sadqah')}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
        >
          Give Sadqah
        </button>
      </div>

      {/* Weekly Friday Settlement Calculator (Fri-Fri) */}
      {fridayHisab && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">{t.fridayHisab}</h3>
              <p className="text-xs text-slate-500">
                {formatShortDate(fridayHisab.periodStart)} – {formatShortDate(fridayHisab.periodEnd)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowReport(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <FileText className="h-4 w-4" />
              {t.weeklyReport}
            </button>
          </div>

          {/* Weekly Formula Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[11px] font-medium text-slate-500">Total Sales</p>
              <p className="mt-0.5 text-sm sm:text-base font-extrabold text-slate-900 tabular-nums">
                {formatRs(fridayHisab.combinedSales)}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[11px] font-medium text-slate-500">Mandi COGS</p>
              <p className="mt-0.5 text-sm sm:text-base font-extrabold text-[#DC2626] tabular-nums">
                −{formatRs(fridayHisab.mandiPurchases)}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[11px] font-medium text-slate-500">Expenses & Staff</p>
              <p className="mt-0.5 text-sm sm:text-base font-extrabold text-[#DC2626] tabular-nums">
                −{formatRs(fridayHisab.dailyExpenses + fridayHisab.staffSalaries)}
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

          {/* Split Breakdown (10% Reserve + Partner Splits separated from Personal Withdrawals) */}
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-100">
            <div className="flex items-center justify-between px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-slate-700">10% Business Reserve Fund</span>
              <span className="font-extrabold text-[#16A34A] tabular-nums">
                {formatRs(fridayHisab.split.investmentFundShare)}
              </span>
            </div>
            <div className="flex items-center justify-between px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-slate-700">Allah Fund (Sadqah)</span>
              <span className="font-bold text-slate-800 tabular-nums">
                {formatRs(fridayHisab.split.allahFundShare)}
              </span>
            </div>
            {fridayHisab.split.partner1Active && (
              <div className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                <div>
                  <span className="font-semibold text-slate-800">
                    {fridayHisab.split.partner1Name} ({fridayHisab.split.partner1Percent}%)
                  </span>
                  {fridayHisab.split.partner1Peshgi > 0 && (
                    <span className="block text-[11px] text-slate-400">
                      Personal Peshgi deducted: {formatRs(fridayHisab.split.partner1Peshgi)}
                    </span>
                  )}
                </div>
                <span className="font-extrabold text-slate-900 tabular-nums">
                  {formatRs(fridayHisab.split.partner1NetPayable)}
                </span>
              </div>
            )}
            {fridayHisab.split.partner2Active && (
              <div className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                <div>
                  <span className="font-semibold text-slate-800">
                    {fridayHisab.split.partner2Name} ({fridayHisab.split.partner2Percent}%)
                  </span>
                  {fridayHisab.split.partner2Peshgi > 0 && (
                    <span className="block text-[11px] text-slate-400">
                      Personal Peshgi deducted: {formatRs(fridayHisab.split.partner2Peshgi)}
                    </span>
                  )}
                </div>
                <span className="font-extrabold text-slate-900 tabular-nums">
                  {formatRs(fridayHisab.split.partner2NetPayable)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between px-3.5 py-2.5 text-xs bg-slate-50/60">
              <span className="font-bold text-slate-900">
                Owner Share ({fridayHisab.split.ownerPercent}%)
              </span>
              <span className="font-extrabold text-[#16A34A] tabular-nums">
                {formatRs(fridayHisab.split.ownerNetAvailable)}
              </span>
            </div>
          </div>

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

          {/* Lock / Settle Controls */}
          <div className="space-y-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select
                value={disposition}
                onChange={(e) => setDisposition(e.target.value as OwnerSettlementDisposition)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700"
              >
                <option value="investment_fund">Owner Share → Business Reserve Fund</option>
                <option value="personal">
                  Owner Share → Personal Take Home{ownerQarzRemaining > 0 ? ' (Qarz tracked separately)' : ''}
                </option>
              </select>
              <input
                type="text"
                value={settlementNote}
                onChange={(e) => setSettlementNote(e.target.value)}
                placeholder="Friday settlement note (optional)"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
              />
            </div>

            <button
              type="button"
              disabled={settling || fridayHisab.split.netProfit <= 0}
              onClick={() => void handleSettleFriday()}
              className="w-full min-h-[48px] rounded-xl bg-[#16A34A] py-3 text-sm font-extrabold text-white hover:bg-green-700 disabled:opacity-50"
            >
              {settling
                ? t.saving
                : fridayHisab.split.netProfit <= 0
                ? 'No Positive Weekly Profit Yet to Settle'
                : t.settleFriday}
            </button>
          </div>

          {/* Past Friday Settlements */}
          {fridayHisab.settlements.length > 0 && (
            <div className="border-t border-slate-100 pt-3">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">
                Past Locked Friday Settlements
              </p>
              <div className="divide-y divide-slate-100">
                {fridayHisab.settlements.slice(0, 5).map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 py-2 text-xs"
                  >
                    <div>
                      <p className="font-bold text-slate-800">
                        {formatShortDate(s.periodStart)} – {formatShortDate(s.periodEnd)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        10% Reserve: {formatRs(s.investmentFundShare)}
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
        </div>
      )}

      {/* Tijori Action Modal */}
      {activeModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <form
            onSubmit={handleSaveModal}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-base font-extrabold text-slate-900">
                {activeModal === 'bank_transfer'
                  ? 'Deposit Cash (Galla → Bank)'
                  : activeModal === 'own_investment'
                  ? 'Add Owner Capital to Business'
                  : activeModal === 'investment_purchase'
                  ? 'Spend from 10% Reserve / Investment Fund'
                  : 'Record Sadqah Given (Allah Fund)'}
              </h4>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {modalErr && (
              <div className="rounded-xl bg-red-50 px-3 py-2 text-xs text-[#DC2626]">{modalErr}</div>
            )}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              required
              autoFocus
              value={modalAmt}
              onChange={(e) => setModalAmt(e.target.value)}
              placeholder="Amount (Rs)"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-2xl font-extrabold tabular-nums focus:border-[#16A34A] focus:bg-white focus:outline-none"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="date"
                value={modalDate}
                onChange={(e) => setModalDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <input
                type="text"
                value={modalNote}
                onChange={(e) => setModalNote(e.target.value)}
                placeholder={
                  activeModal === 'investment_purchase' ? 'Item / Asset bought (required)' : 'Note'
                }
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={modalSaving}
              className="w-full min-h-[46px] rounded-xl bg-[#16A34A] py-3 text-sm font-extrabold text-white hover:bg-green-700 disabled:opacity-60"
            >
              {modalSaving ? t.saving : t.saveEntry}
            </button>
          </form>
        </div>
      )}

      {/* Printable Friday Report Modal */}
      {showReport && fridayHisab && (
        <KhataFridayReportModal
          hisab={fridayHisab}
          lang={lang}
          onClose={() => setShowReport(false)}
        />
      )}
    </div>
  );
};
