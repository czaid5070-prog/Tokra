import React, { useMemo, useState } from 'react';
import {
  HeartHandshake,
  Landmark,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  addCapitalLoan,
  addInvestmentFundEntry,
  deleteAllahFundEntry,
  deleteCapitalLoan,
  deleteInvestmentFundEntry,
  recordSadqahGiven,
  repayCapitalLoan,
} from '../../../lib/apiService';
import type {
  AllahFundEntry,
  CapitalLoan,
  CapitalRepayment,
  InvestmentFundEntry,
  QarzFundingSource,
  TijoriSummary,
} from '../../../types';
import { formatRs } from '../../../utils/calculations';
import { VisibleDateField } from '../AdminSalesProfit';

export interface KhataTijoriTabProps {
  todayKey: string;
  summary: TijoriSummary;
  investmentEntries: InvestmentFundEntry[];
  allahEntries: AllahFundEntry[];
  loans: CapitalLoan[];
  repayments: CapitalRepayment[];
  onRefresh: (statusMessage?: string) => Promise<void>;
  onError: (msg: string) => void;
}

type InvestAction = null | 'own_investment' | 'profit_deposit' | 'withdrawal';

function getFundingSourceLabel(src?: QarzFundingSource): string {
  if (src === 'owner_profit') return 'Owner Personal Profit';
  if (src === 'investment_fund') return 'Business Investment Fund';
  return 'Galla Cash';
}

function getInvestmentEntryLabel(type: InvestmentFundEntry['entryType']): string {
  if (type === 'own_investment') return 'Own Investment';
  if (type === 'profit_deposit') return 'Owner Profit Deposit';
  if (type === 'friday_allocation') return 'Friday 10% Allocation';
  return 'Withdrawal / Asset';
}

export const KhataTijoriTab: React.FC<KhataTijoriTabProps> = ({
  todayKey,
  summary,
  investmentEntries,
  allahEntries,
  loans,
  repayments,
  onRefresh,
  onError,
}) => {
  const [saving, setSaving] = useState(false);

  // 1. Owner Business Account & Investment Fund
  const [investAction, setInvestAction] = useState<InvestAction>(null);
  const [investAmount, setInvestAmount] = useState('');
  const [investDate, setInvestDate] = useState(todayKey);
  const [investPurpose, setInvestPurpose] = useState('');

  // 2. Allah Fund (10% Sadqah Amanat)
  const [showSadqahForm, setShowSadqahForm] = useState(false);
  const [sadqahAmount, setSadqahAmount] = useState('');
  const [sadqahDate, setSadqahDate] = useState(todayKey);
  const [sadqahNote, setSadqahNote] = useState('');

  // 3. Owner Qarz Khata (Borrowed Loans Only)
  const [showAddQarz, setShowAddQarz] = useState(false);
  const [qarzPerson, setQarzPerson] = useState('');
  const [qarzPhone, setQarzPhone] = useState('');
  const [qarzAmount, setQarzAmount] = useState('');
  const [qarzDate, setQarzDate] = useState(todayKey);
  const [qarzNote, setQarzNote] = useState('');

  const [repayLoanId, setRepayLoanId] = useState<string | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repayDate, setRepayDate] = useState(todayKey);
  const [repaySource, setRepaySource] = useState<QarzFundingSource>('galla');
  const [repayNote, setRepayNote] = useState('');

  const borrowedLoans = useMemo(
    () => loans.filter((l) => l.entryType === 'borrowed_loan'),
    [loans]
  );

  const repaymentsByLoan = useMemo(() => {
    const map = new Map<string, CapitalRepayment[]>();
    for (const r of repayments) {
      const arr = map.get(r.capitalId) ?? [];
      arr.push(r);
      map.set(r.capitalId, arr);
    }
    return map;
  }, [repayments]);

  const handleSaveInvestmentAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!investAction) return;
    const amt = Math.round(Number(investAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      onError('Please enter a valid positive amount.');
      return;
    }
    if (investAction === 'withdrawal' && !investPurpose.trim()) {
      onError('Please enter a Purpose / Reason for withdrawing from Business Investment Fund.');
      return;
    }
    setSaving(true);
    onError('');
    try {
      await addInvestmentFundEntry({
        entryType: investAction,
        amount: amt,
        dateKey: investDate || todayKey,
        purpose: investPurpose.trim() || undefined,
      });
      setInvestAmount('');
      setInvestPurpose('');
      setInvestAction(null);
      await onRefresh(
        investAction === 'withdrawal'
          ? `Withdrew ${formatRs(amt)} from Business Investment Fund.`
          : `Added ${formatRs(amt)} to Business Investment Fund.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update Business Investment Fund.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteInvestmentEntry = async (id: string) => {
    setSaving(true);
    onError('');
    try {
      await deleteInvestmentFundEntry(id);
      await onRefresh('Investment fund entry deleted.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to delete entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleRecordSadqah = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.round(Number(sadqahAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      onError('Please enter a valid Sadqah amount.');
      return;
    }
    setSaving(true);
    onError('');
    try {
      await recordSadqahGiven({
        amount: amt,
        dateKey: sadqahDate || todayKey,
        note: sadqahNote.trim() || 'Sadqah distributed',
      });
      setSadqahAmount('');
      setSadqahNote('');
      setShowSadqahForm(false);
      await onRefresh(`Sadqah recorded (${formatRs(amt)}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to record Sadqah.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAllahEntry = async (id: string) => {
    setSaving(true);
    onError('');
    try {
      await deleteAllahFundEntry(id);
      await onRefresh('Sadqah entry deleted.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to delete Sadqah entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddQarz = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = qarzPerson.trim();
    const amt = Math.round(Number(qarzAmount));
    if (!name || !Number.isFinite(amt) || amt <= 0) {
      onError('Please enter Lender Name and a valid positive loan amount.');
      return;
    }
    setSaving(true);
    onError('');
    try {
      await addCapitalLoan({
        personName: name,
        phone: qarzPhone.trim(),
        entryType: 'borrowed_loan',
        amount: amt,
        dateKey: qarzDate || todayKey,
        note: qarzNote.trim() || 'Owner Qarz',
      });
      setQarzPerson('');
      setQarzPhone('');
      setQarzAmount('');
      setQarzNote('');
      setShowAddQarz(false);
      await onRefresh(`Qarz added (${name} · ${formatRs(amt)}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to add loan.');
    } finally {
      setSaving(false);
    }
  };

  const handleRepayQarz = async (loan: CapitalLoan) => {
    const amt = Math.round(Number(repayAmount));
    const remaining = Math.max(0, loan.amount - loan.repaidAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      onError('Please enter a valid repayment amount.');
      return;
    }
    if (amt > remaining && remaining > 0) {
      onError(`Repayment cannot exceed remaining loan (${formatRs(remaining)}).`);
      return;
    }
    setSaving(true);
    onError('');
    try {
      await repayCapitalLoan(loan.id, {
        amount: amt,
        dateKey: repayDate || todayKey,
        fundingSource: repaySource,
        note: repayNote.trim() || `Repaid from ${getFundingSourceLabel(repaySource)}`,
      });
      setRepayLoanId(null);
      setRepayAmount('');
      setRepayNote('');
      await onRefresh(`Qarz Wapsi saved (${loan.personName} · ${formatRs(amt)}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to record Qarz repayment.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLoan = async (id: string) => {
    setSaving(true);
    onError('');
    try {
      await deleteCapitalLoan(id);
      await onRefresh('Loan record deleted.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to delete loan record.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-7" data-testid="khata-tijori-tab">
      {/* SECTION 1: OWNER BUSINESS ACCOUNT & INVESTMENT FUND */}
      <section className="space-y-4 pb-6 border-b border-gray-100" aria-label="Owner Business Account and Investment Fund">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#1B7F4B]" />
              <h3 className="text-sm font-extrabold text-gray-900">
                Owner Business Account &amp; Investment Fund
              </h3>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              100% Owner-Controlled · Excluded from partner equity
            </p>
          </div>
          <div className="text-end" data-testid="tijori-investment-balance">
            <p className="text-[11px] font-semibold text-gray-500">Live Investment Fund Balance</p>
            <p className="text-xl font-extrabold text-[#1B7F4B] tabular-nums">
              {formatRs(summary.investmentFundBalance)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-600 tabular-nums">
          <span>Own Investment: <strong className="text-gray-900">{formatRs(summary.totalOwnInvestment)}</strong></span>
          <span>10% Friday Allocations: <strong className="text-gray-900">{formatRs(summary.totalFridayInvestmentAllocations)}</strong></span>
          <span>Owner Profit Deposits: <strong className="text-gray-900">{formatRs(summary.totalProfitDeposits)}</strong></span>
          <span>Withdrawals: <strong className="text-rose-700">−{formatRs(summary.totalInvestmentWithdrawals)}</strong></span>
        </div>

        {/* 3 Owner Actions */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setInvestAction(investAction === 'own_investment' ? null : 'own_investment')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
              investAction === 'own_investment'
                ? 'bg-[#1B7F4B] text-white'
                : 'bg-emerald-50 text-[#1B7F4B] hover:bg-emerald-100/70'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            Add Own Investment
          </button>
          <button
            type="button"
            onClick={() => setInvestAction(investAction === 'profit_deposit' ? null : 'profit_deposit')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
              investAction === 'profit_deposit'
                ? 'bg-[#1B7F4B] text-white'
                : 'bg-gray-100 text-gray-800 hover:bg-gray-200/70'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            Add My Profit to Business Account
          </button>
          <button
            type="button"
            onClick={() => setInvestAction(investAction === 'withdrawal' ? null : 'withdrawal')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
              investAction === 'withdrawal'
                ? 'bg-rose-700 text-white'
                : 'bg-rose-50 text-rose-700 hover:bg-rose-100/70'
            }`}
          >
            <Minus className="w-3.5 h-3.5" />
            Withdraw from Investment
          </button>
        </div>

        {investAction && (
          <form
            onSubmit={handleSaveInvestmentAction}
            className="p-4 rounded-2xl bg-gray-50 space-y-3"
            data-testid="form-investment-fund"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-extrabold text-gray-900">
                {investAction === 'own_investment'
                  ? 'Add Own Investment to Business Account'
                  : investAction === 'profit_deposit'
                  ? `Deposit My Personal Profit (Available: ${formatRs(summary.ownerPersonalProfitBalance)})`
                  : 'Withdraw from Business Investment Fund'}
              </h4>
              <button
                type="button"
                onClick={() => setInvestAction(null)}
                className="text-xs font-semibold text-gray-500"
              >
                Cancel
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="inv-amount" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Amount (Rs.) *
                </label>
                <input
                  id="inv-amount"
                  type="number"
                  min={1}
                  required
                  value={investAmount}
                  onChange={(e) => setInvestAmount(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-semibold tabular-nums"
                />
              </div>
              <div>
                <span className="block text-[11px] font-semibold text-gray-600 mb-1">Date</span>
                <VisibleDateField
                  ariaLabel="Investment Fund Entry Date"
                  value={investDate}
                  placeholder="Select Date"
                  onChange={(v) => v && setInvestDate(v)}
                />
              </div>
              <div>
                <label htmlFor="inv-purpose" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  {investAction === 'withdrawal' ? 'Purpose / Reason *' : 'Note / Purpose'}
                </label>
                <input
                  id="inv-purpose"
                  type="text"
                  required={investAction === 'withdrawal'}
                  value={investPurpose}
                  onChange={(e) => setInvestPurpose(e.target.value)}
                  placeholder={
                    investAction === 'withdrawal'
                      ? 'e.g. Digital scale, freezer, personal need...'
                      : 'Optional note...'
                  }
                  className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className={`h-10 px-5 rounded-xl text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60 ${
                  investAction === 'withdrawal'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-[#1B7F4B] hover:bg-[#15663C]'
                }`}
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {investAction === 'withdrawal' ? 'Record Withdrawal' : 'Save Deposit'}
              </button>
            </div>
          </form>
        )}

        {investmentEntries.length > 0 && (
          <div className="divide-y divide-gray-100">
            {investmentEntries.slice(0, 15).map((entry) => {
              const isOut = entry.entryType === 'withdrawal';
              return (
                <div key={entry.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-bold text-gray-900">
                      {getInvestmentEntryLabel(entry.entryType)}
                    </span>
                    <span className="ms-2 text-[11px] text-gray-400 tabular-nums">{entry.dateKey}</span>
                    {entry.purpose && <p className="text-gray-500 truncate">{entry.purpose}</p>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`font-extrabold tabular-nums ${isOut ? 'text-rose-700' : 'text-[#1B7F4B]'}`}>
                      {isOut ? '−' : '+'}
                      {formatRs(entry.amount)}
                    </span>
                    {!entry.settlementId && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleDeleteInvestmentEntry(entry.id)}
                        aria-label={`Delete investment entry ${entry.id}`}
                        className="p-1 text-gray-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION 2: ALLAH FUND (10% SADQAH AMANAT) */}
      <section className="space-y-4 pb-6 border-b border-gray-100" aria-label="Allah Fund 10 Percent Sadqah Amanat">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5">
              <HeartHandshake className="w-4 h-4 text-[#1B7F4B]" />
              <h3 className="text-sm font-extrabold text-gray-900">Allah Fund (10% Sadqah Amanat)</h3>
            </div>
            <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
              Accumulated: <strong>{formatRs(summary.totalAllahAllocated)}</strong> · Distributed:{' '}
              <strong>{formatRs(summary.totalSadqahGiven)}</strong>
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-end" data-testid="tijori-allah-balance">
              <p className="text-[11px] font-semibold text-gray-500">Amanat Balance</p>
              <p className="text-xl font-extrabold text-gray-900 tabular-nums">
                {formatRs(summary.allahFundBalance)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSadqahForm((v) => !v)}
              className="px-3.5 py-2 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold transition-colors"
            >
              Record Sadqah Given
            </button>
          </div>
        </div>

        {showSadqahForm && (
          <form
            onSubmit={handleRecordSadqah}
            className="p-4 rounded-2xl bg-gray-50 space-y-3"
            data-testid="form-sadqah-given"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="sadqah-amount" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Sadqah Amount (Rs.) *
                </label>
                <input
                  id="sadqah-amount"
                  type="number"
                  min={1}
                  required
                  value={sadqahAmount}
                  onChange={(e) => setSadqahAmount(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-semibold tabular-nums"
                />
              </div>
              <div>
                <span className="block text-[11px] font-semibold text-gray-600 mb-1">Date</span>
                <VisibleDateField
                  ariaLabel="Sadqah Date"
                  value={sadqahDate}
                  placeholder="Select Date"
                  onChange={(v) => v && setSadqahDate(v)}
                />
              </div>
              <div>
                <label htmlFor="sadqah-note" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Note
                </label>
                <input
                  id="sadqah-note"
                  type="text"
                  value={sadqahNote}
                  onChange={(e) => setSadqahNote(e.target.value)}
                  placeholder="Ration / charity / needy family..."
                  className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSadqahForm(false)}
                className="h-9 px-3 rounded-xl bg-white text-gray-600 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
              >
                Save Sadqah
              </button>
            </div>
          </form>
        )}

        {allahEntries.length > 0 && (
          <div className="divide-y divide-gray-100">
            {allahEntries.slice(0, 12).map((entry) => {
              const isGiven = entry.entryType === 'sadqah_given';
              return (
                <div key={entry.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-bold text-gray-900">
                      {isGiven ? 'Sadqah Given' : 'Friday 10% Allocation'}
                    </span>
                    <span className="ms-2 text-[11px] text-gray-400 tabular-nums">{entry.dateKey}</span>
                    {entry.note && <p className="text-gray-500 truncate">{entry.note}</p>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`font-extrabold tabular-nums ${isGiven ? 'text-amber-700' : 'text-[#1B7F4B]'}`}>
                      {isGiven ? '−' : '+'}
                      {formatRs(entry.amount)}
                    </span>
                    {isGiven && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleDeleteAllahEntry(entry.id)}
                        aria-label={`Delete sadqah entry ${entry.id}`}
                        className="p-1 text-gray-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION 3: OWNER QARZ KHATA (BORROWED LOANS) */}
      <section className="space-y-4" aria-label="Owner Qarz Khata">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5">
              <Landmark className="w-4 h-4 text-gray-700" />
              <h3 className="text-sm font-extrabold text-gray-900">Owner Qarz Khata (Borrowed Loans)</h3>
            </div>
            <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
              Borrowed: <strong>{formatRs(summary.totalLoansBorrowed)}</strong> · Repaid:{' '}
              <strong>{formatRs(summary.totalLoansRepaid)}</strong> · Remaining:{' '}
              <strong className="text-rose-700">{formatRs(summary.remainingLoansPayable)}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddQarz((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Qarz Taken
          </button>
        </div>

        {showAddQarz && (
          <form
            onSubmit={handleAddQarz}
            className="p-4 rounded-2xl bg-gray-50 space-y-3"
            data-testid="form-add-qarz"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="qarz-person" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Lender / Person Name *
                </label>
                <input
                  id="qarz-person"
                  type="text"
                  required
                  value={qarzPerson}
                  onChange={(e) => setQarzPerson(e.target.value)}
                  placeholder="e.g. Chacha Tariq"
                  className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                />
              </div>
              <div>
                <label htmlFor="qarz-amount" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Loan Amount (Rs.) *
                </label>
                <input
                  id="qarz-amount"
                  type="number"
                  min={1}
                  required
                  value={qarzAmount}
                  onChange={(e) => setQarzAmount(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-semibold tabular-nums"
                />
              </div>
              <div>
                <span className="block text-[11px] font-semibold text-gray-600 mb-1">Date</span>
                <VisibleDateField
                  ariaLabel="Qarz Date"
                  value={qarzDate}
                  placeholder="Select Date"
                  onChange={(v) => v && setQarzDate(v)}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="qarz-phone" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Phone (Optional)
                </label>
                <input
                  id="qarz-phone"
                  type="tel"
                  value={qarzPhone}
                  onChange={(e) => setQarzPhone(e.target.value)}
                  placeholder="0300-..."
                  className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                />
              </div>
              <div>
                <label htmlFor="qarz-note" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Note
                </label>
                <input
                  id="qarz-note"
                  type="text"
                  value={qarzNote}
                  onChange={(e) => setQarzNote(e.target.value)}
                  placeholder="Reason / terms..."
                  className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddQarz(false)}
                className="h-9 px-3 rounded-xl bg-white text-gray-600 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
              >
                Save Qarz
              </button>
            </div>
          </form>
        )}

        {borrowedLoans.length === 0 ? (
          <p className="py-6 text-center text-xs text-gray-500">No borrowed loans recorded.</p>
        ) : (
          <div className="divide-y divide-gray-100">
            {borrowedLoans.map((loan) => {
              const remaining = Math.max(0, loan.amount - loan.repaidAmount);
              const isRepayOpen = repayLoanId === loan.id;
              const history = repaymentsByLoan.get(loan.id) ?? [];
              return (
                <div key={loan.id} className="py-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-extrabold text-gray-900">{loan.personName}</span>
                        <span className="text-[11px] text-gray-400 tabular-nums">{loan.dateKey}</span>
                      </div>
                      <p className="text-[11px] text-gray-500 tabular-nums">
                        Borrowed: {formatRs(loan.amount)} · Repaid: {formatRs(loan.repaidAmount)}
                        {loan.note ? ` · ${loan.note}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-end">
                        <p className="text-[10px] font-semibold uppercase text-gray-400">Baqi</p>
                        <p className={`text-sm font-extrabold tabular-nums ${remaining > 0 ? 'text-rose-700' : 'text-[#1B7F4B]'}`}>
                          {formatRs(remaining)}
                        </p>
                      </div>
                      {remaining > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setRepayLoanId(isRepayOpen ? null : loan.id);
                            setRepayAmount(String(remaining));
                            setRepayDate(todayKey);
                            setRepaySource('galla');
                            setRepayNote('');
                          }}
                          className="px-3 py-1.5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
                        >
                          Qarz Wapsi
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleDeleteLoan(loan.id)}
                        aria-label={`Delete loan ${loan.personName}`}
                        className="p-1.5 text-gray-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isRepayOpen && (
                    <div className="p-3 rounded-xl bg-gray-50 space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                            Repay Amount (Rs.)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={remaining}
                            value={repayAmount}
                            onChange={(e) => setRepayAmount(e.target.value)}
                            className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                            Funding Source
                          </label>
                          <select
                            aria-label={`Funding source for ${loan.personName}`}
                            value={repaySource}
                            onChange={(e) => setRepaySource(e.target.value as QarzFundingSource)}
                            className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-xs font-semibold"
                          >
                            <option value="galla">Galla Cash</option>
                            <option value="owner_profit">Owner Personal Profit</option>
                            <option value="investment_fund">Business Investment Fund</option>
                          </select>
                        </div>
                        <div>
                          <span className="block text-[11px] font-semibold text-gray-600 mb-1">Date</span>
                          <VisibleDateField
                            ariaLabel={`Repayment date for ${loan.personName}`}
                            value={repayDate}
                            placeholder="Date"
                            onChange={(v) => v && setRepayDate(v)}
                          />
                        </div>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={repayNote}
                          onChange={(e) => setRepayNote(e.target.value)}
                          placeholder="Optional note..."
                          className="flex-1 h-9 px-3 rounded-xl bg-white border border-gray-200 text-xs"
                        />
                        <div className="flex gap-1.5 justify-end">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleRepayQarz(loan)}
                            className="h-9 px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
                          >
                            Confirm Wapsi
                          </button>
                          <button
                            type="button"
                            onClick={() => setRepayLoanId(null)}
                            className="h-9 px-3 rounded-xl bg-white text-gray-600 text-xs font-semibold"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {history.length > 0 && (
                    <div className="ps-3 border-s-2 border-gray-100 space-y-1 text-[11px] text-gray-600">
                      {history.map((r) => (
                        <div key={r.id} className="flex items-center justify-between gap-2">
                          <span>
                            Repaid ({getFundingSourceLabel(r.fundingSource)}) · {r.dateKey}
                            {r.note ? ` · ${r.note}` : ''}
                          </span>
                          <span className="font-bold text-[#1B7F4B] tabular-nums">
                            −{formatRs(r.amount)}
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
      </section>
    </div>
  );
};
