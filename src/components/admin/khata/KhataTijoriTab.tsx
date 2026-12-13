import React, { useMemo, useState } from 'react';
import {
  HeartHandshake,
  Landmark,
  Loader2,
  Plus,
  ShieldCheck,
  ShoppingCart,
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
  LiveWalletSnapshot,
  QarzFundingSource,
  TijoriSummary,
} from '../../../types';
import { formatRs } from '../../../utils/calculations';
import { VisibleDateField } from '../AdminSalesProfit';

export interface KhataTijoriTabProps {
  todayKey: string;
  summary: TijoriSummary;
  liveWallet: LiveWalletSnapshot;
  investmentEntries: InvestmentFundEntry[];
  allahEntries: AllahFundEntry[];
  loans: CapitalLoan[];
  repayments: CapitalRepayment[];
  onRefresh: (statusMessage?: string) => Promise<void>;
  onError: (msg: string) => void;
}

type InvestAction = null | 'own_investment' | 'profit_deposit' | 'investment_purchase';

function getFundingSourceLabel(src?: QarzFundingSource): string {
  if (src === 'owner_profit') return 'Owner Personal Profit (Me / Bhai Only)';
  if (src === 'investment_fund') return 'Investment Ka Hissa';
  return 'Galla Cash';
}

function getInvestmentEntryBadge(type: InvestmentFundEntry['entryType']): {
  label: string;
  tone: string;
  isOut: boolean;
} {
  if (type === 'own_investment') {
    return { label: 'Own Investment', tone: 'bg-emerald-50 text-[#1B7F4B]', isOut: false };
  }
  if (type === 'profit_deposit') {
    return { label: 'Owner Profit → Inv', tone: 'bg-emerald-50 text-[#1B7F4B]', isOut: false };
  }
  if (type === 'friday_allocation') {
    return { label: 'Friday 10% Allocation', tone: 'bg-sky-50 text-sky-800', isOut: false };
  }
  return { label: 'Investment Khareed', tone: 'bg-indigo-50 text-indigo-800', isOut: true };
}

export const KhataTijoriTab: React.FC<KhataTijoriTabProps> = ({
  todayKey,
  summary,
  liveWallet,
  investmentEntries,
  allahEntries,
  loans,
  repayments,
  onRefresh,
  onError,
}) => {
  const [saving, setSaving] = useState(false);

  // 1. Owner Investment Bucket (inside Business Bank Account — NO Withdraw button)
  const [investAction, setInvestAction] = useState<InvestAction>(null);
  const [investAmount, setInvestAmount] = useState('');
  const [investDate, setInvestDate] = useState(todayKey);
  const [investPurpose, setInvestPurpose] = useState('');

  // 2. Allah Fund (10% Sadqah Amanat)
  const [showSadqahForm, setShowSadqahForm] = useState(false);
  const [sadqahAmount, setSadqahAmount] = useState('');
  const [sadqahDate, setSadqahDate] = useState(todayKey);
  const [sadqahNote, setSadqahNote] = useState('');

  // 3. Owner Qarz Khata (Pure Owner Record — Owner Profit Only)
  const [showAddQarz, setShowAddQarz] = useState(false);
  const [qarzPerson, setQarzPerson] = useState('');
  const [qarzPhone, setQarzPhone] = useState('');
  const [qarzAmount, setQarzAmount] = useState('');
  const [qarzDate, setQarzDate] = useState(todayKey);
  const [qarzNote, setQarzNote] = useState('');

  const [repayLoanId, setRepayLoanId] = useState<string | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repayDate, setRepayDate] = useState(todayKey);
  const [repaySource, setRepaySource] = useState<QarzFundingSource>('owner_profit');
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
    if (investAction === 'investment_purchase') {
      if (!investPurpose.trim()) {
        onError('Please enter Item / Purpose for Investment Se Khareed.');
        return;
      }
      if (amt > summary.investmentFundBalance) {
        onError(
          `Cannot spend ${formatRs(amt)} — available Investment Ka Hissa is ${formatRs(
            summary.investmentFundBalance
          )}.`
        );
        return;
      }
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
        investAction === 'investment_purchase'
          ? `Investment Se Khareed recorded (${formatRs(amt)} deducted from Investment Ka Hissa only).`
          : `Added ${formatRs(amt)} to Investment Ka Hissa inside Business Bank.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update Investment Bucket.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteInvestmentEntry = async (id: string) => {
    setSaving(true);
    onError('');
    try {
      await deleteInvestmentFundEntry(id);
      await onRefresh('Investment ledger entry deleted.');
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
      await onRefresh(`Owner Qarz added (${name} · ${formatRs(amt)}).`);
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
      {/* SECTION 1: OWNER INVESTMENT BUCKET (STRICTLY INSIDE BUSINESS BANK — NO WITHDRAW BUTTON) */}
      <section
        className="space-y-4 pb-6 border-b border-gray-100"
        aria-label="Investment Ka Hissa inside Business Bank"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#1B7F4B]" />
              <h3 className="text-sm font-extrabold text-gray-900">
                Investment Ka Hissa (Owner Capital Bucket)
              </h3>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              100% Owner-Controlled inside Business Bank ({formatRs(liveWallet.totalBankBalance)} total) · Never counts as Sales, Expenses, or Partner Profit
            </p>
          </div>
          <div className="text-end" data-testid="tijori-investment-balance">
            <p className="text-[11px] font-semibold text-gray-500">Investment Bucket Balance</p>
            <p className="text-xl font-extrabold text-[#1B7F4B] tabular-nums">
              {formatRs(summary.investmentFundBalance)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-600 tabular-nums">
          <span>
            Own Investment: <strong className="text-gray-900">{formatRs(summary.totalOwnInvestment)}</strong>
          </span>
          <span>
            Friday 10% + Unwithdrawn:{' '}
            <strong className="text-gray-900">
              {formatRs(summary.totalFridayInvestmentAllocations + summary.totalProfitDeposits)}
            </strong>
          </span>
          <span>
            Investment Se Khareed:{' '}
            <strong className="text-indigo-700">
              −{formatRs(summary.totalCapitalPurchases + summary.totalInvestmentWithdrawals)}
            </strong>
          </span>
        </div>

        {/* Owner Investment Actions — STRICTLY NO Withdraw from Investment Button */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="btn-add-own-investment"
            onClick={() =>
              setInvestAction(investAction === 'own_investment' ? null : 'own_investment')
            }
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
              investAction === 'own_investment'
                ? 'bg-[#1B7F4B] text-white'
                : 'bg-emerald-50 text-[#1B7F4B] hover:bg-emerald-100/70'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            + Add Own Investment
          </button>

          <button
            type="button"
            data-testid="btn-investment-se-khareed"
            onClick={() =>
              setInvestAction(
                investAction === 'investment_purchase' ? null : 'investment_purchase'
              )
            }
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
              investAction === 'investment_purchase'
                ? 'bg-indigo-700 text-white'
                : 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100/70'
            }`}
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            − Investment Se Khareed
          </button>

          <button
            type="button"
            onClick={() =>
              setInvestAction(investAction === 'profit_deposit' ? null : 'profit_deposit')
            }
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
              investAction === 'profit_deposit'
                ? 'bg-gray-900 text-white'
                : 'bg-gray-100 text-gray-800 hover:bg-gray-200/70'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            Move Owner Profit to Investment
          </button>
        </div>

        {investAction && (
          <form
            onSubmit={handleSaveInvestmentAction}
            className="p-4 rounded-2xl bg-gray-50 space-y-3"
            data-testid="form-investment-fund"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-extrabold text-gray-900">
                  {investAction === 'own_investment'
                    ? '+ Add Own Investment (Adds to Investment Ka Hissa & Total Bank)'
                    : investAction === 'profit_deposit'
                    ? `Move Personal Profit into Investment Bucket (Available: ${formatRs(
                        summary.ownerPersonalProfitBalance
                      )})`
                    : `− Investment Se Khareed (Available Bucket: ${formatRs(
                        summary.investmentFundBalance
                      )})`}
                </h4>
                {investAction === 'investment_purchase' && (
                  <p className="text-[11px] text-indigo-800 mt-0.5">
                    Deducts ONLY from Investment Bucket &amp; Total Bank Balance. Does NOT touch Daily Cash Flow, Galla Cash, Daily Operating Expenses, or Net Business Profit.
                  </p>
                )}
              </div>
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
                  max={
                    investAction === 'investment_purchase'
                      ? Math.max(1, summary.investmentFundBalance)
                      : undefined
                  }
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
                  {investAction === 'investment_purchase' ? 'Item / Purpose *' : 'Note / Purpose'}
                </label>
                <input
                  id="inv-purpose"
                  type="text"
                  required={investAction === 'investment_purchase'}
                  value={investPurpose}
                  onChange={(e) => setInvestPurpose(e.target.value)}
                  placeholder={
                    investAction === 'investment_purchase'
                      ? 'e.g. Digital weighing scale, counter rack, crates...'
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
                  investAction === 'investment_purchase'
                    ? 'bg-indigo-700 hover:bg-indigo-800'
                    : 'bg-[#1B7F4B] hover:bg-[#15663C]'
                }`}
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {investAction === 'investment_purchase'
                  ? 'Save Investment Khareed'
                  : 'Save to Investment Bucket'}
              </button>
            </div>
          </form>
        )}

        {/* Bottom Investment History Ledger */}
        <div className="space-y-1.5" data-testid="investment-history-ledger">
          <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
            Investment History Ledger ({investmentEntries.length})
          </p>
          {investmentEntries.length === 0 ? (
            <p className="py-4 text-xs text-gray-500">No investment entries recorded yet.</p>
          ) : (
            <div className="divide-y divide-gray-100">
              {investmentEntries.slice(0, 20).map((entry) => {
                const badge = getInvestmentEntryBadge(entry.entryType);
                return (
                  <div
                    key={entry.id}
                    className="py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${badge.tone}`}
                        >
                          {badge.label}
                        </span>
                        <span className="text-[11px] text-gray-400 tabular-nums">
                          {entry.dateKey}
                        </span>
                      </div>
                      {entry.purpose && (
                        <p className="text-gray-600 truncate mt-0.5">{entry.purpose}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-extrabold tabular-nums ${
                          badge.isOut ? 'text-indigo-700' : 'text-[#1B7F4B]'
                        }`}
                      >
                        {badge.isOut ? '−' : '+'}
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
        </div>
      </section>

      {/* SECTION 2: ALLAH FUND (10% SADQAH AMANAT) */}
      <section
        className="space-y-4 pb-6 border-b border-gray-100"
        aria-label="Allah Fund 10 Percent Sadqah Amanat"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5">
              <HeartHandshake className="w-4 h-4 text-[#1B7F4B]" />
              <h3 className="text-sm font-extrabold text-gray-900">
                Allah Fund (10% Sadqah Amanat)
              </h3>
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
                    <span className="ms-2 text-[11px] text-gray-400 tabular-nums">
                      {entry.dateKey}
                    </span>
                    {entry.note && <p className="text-gray-500 truncate">{entry.note}</p>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`font-extrabold tabular-nums ${
                        isGiven ? 'text-amber-700' : 'text-[#1B7F4B]'
                      }`}
                    >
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

      {/* SECTION 3: OWNER QARZ KHATA (PURE OWNER RECORD — NEVER REDUCES SHOP PROFIT OR PARTNER SHARES) */}
      <section className="space-y-4" aria-label="Owner Qarz Khata">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5">
              <Landmark className="w-4 h-4 text-gray-700" />
              <h3 className="text-sm font-extrabold text-gray-900">
                Owner Qarz Khata (Pure Owner Record)
              </h3>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Deducts ONLY from <strong className="text-gray-800">Me / Bhai Personal Profit (40%)</strong> — never reduces Shop Net Profit, Partner shares (Salman/Hafiz Akraam), or 10% Allah Fund.
            </p>
            <p className="text-xs text-gray-600 mt-1 tabular-nums">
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
                        <span className="text-sm font-extrabold text-gray-900">
                          {loan.personName}
                        </span>
                        <span className="text-[11px] text-gray-400 tabular-nums">
                          {loan.dateKey}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 tabular-nums">
                        Borrowed: {formatRs(loan.amount)} · Repaid: {formatRs(loan.repaidAmount)}
                        {loan.note ? ` · ${loan.note}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-end">
                        <p className="text-[10px] font-semibold uppercase text-gray-400">Baqi</p>
                        <p
                          className={`text-sm font-extrabold tabular-nums ${
                            remaining > 0 ? 'text-rose-700' : 'text-[#1B7F4B]'
                          }`}
                        >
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
                            setRepaySource('owner_profit');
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
                            <option value="owner_profit">Owner Personal Profit (Recommended)</option>
                            <option value="galla">Galla Cash</option>
                            <option value="investment_fund">Investment Ka Hissa</option>
                          </select>
                        </div>
                        <div>
                          <span className="block text-[11px] font-semibold text-gray-600 mb-1">
                            Date
                          </span>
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
