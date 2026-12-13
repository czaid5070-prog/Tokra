import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Building2,
  Loader2,
  X,
} from 'lucide-react';
import {
  addBankTransfer,
  addCapitalLoan,
  addChannelSale,
  addExpense,
  addInvestmentFundEntry,
  addPeshgiAdvance,
  addPurchaseAndUpdateSupplier,
  recomputeAndSaveDailySummary,
  recordCustomerVasooli,
  recordSadqahGiven,
  recordSupplierPayment,
  saveSupplier,
} from '../../../lib/apiService';
import type {
  CustomerCredit,
  CustomerCreditPayment,
  ExpenseCategory,
  LiveWalletSnapshot,
  PartnerSlot,
  PaymentChannel,
  StaffPartner,
  Supplier,
  TeamRole,
} from '../../../types';
import { formatRs, groupCustomerUdhaarKhatas } from '../../../utils/calculations';
import { VisibleDateField } from '../AdminSalesProfit';

interface KhataQuickActionSheetProps {
  todayKey: string;
  wallet: LiveWalletSnapshot;
  suppliers: Supplier[];
  customerCredits: CustomerCredit[];
  creditPayments: CustomerCreditPayment[];
  staffPartners: StaffPartner[];
  onRefresh: (statusMessage?: string) => Promise<void>;
  onError: (msg: string) => void;
}

type CashInType = 'naqad' | 'vasooli' | 'bank_deposit' | 'own_investment' | 'owner_qarz';
type CashOutType = 'mandi' | 'expense' | 'investment_purchase' | 'peshgi' | 'supplier_pay' | 'sadqah';

export const ChannelPillToggle: React.FC<{
  value: PaymentChannel;
  onChange: (next: PaymentChannel) => void;
  label?: string;
}> = ({ value, onChange, label = 'Payment Method' }) => (
  <div>
    <span className="block text-[11px] font-semibold text-gray-600 mb-1">{label}</span>
    <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-gray-100 p-1">
      <button
        type="button"
        onClick={() => onChange('cash')}
        className={`h-8 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors ${
          value === 'cash' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600 hover:text-gray-900'
        }`}
      >
        <Banknote className="w-3.5 h-3.5 text-[#1B7F4B]" />
        Galla Cash
      </button>
      <button
        type="button"
        onClick={() => onChange('bank')}
        className={`h-8 px-2 rounded-lg text-xs font-bold whitespace-nowrap inline-flex items-center justify-center gap-1 transition-colors ${
          value === 'bank' ? 'bg-white text-sky-900 shadow-xs' : 'text-gray-600 hover:text-gray-900'
        }`}
      >
        <Building2 className="w-3.5 h-3.5 text-sky-700 shrink-0" />
        Bank Flow
      </button>
    </div>
  </div>
);

export const KhataQuickActionSheet: React.FC<KhataQuickActionSheetProps> = ({
  todayKey,
  wallet,
  suppliers,
  customerCredits,
  creditPayments,
  staffPartners,
  onRefresh,
  onError,
}) => {
  const [openDrawer, setOpenDrawer] = useState<null | 'in' | 'out'>(null);
  const [cashInType, setCashInType] = useState<CashInType>('naqad');
  const [cashOutType, setCashOutType] = useState<CashOutType>('expense');
  const [saving, setSaving] = useState(false);

  // Shared fields
  const [dateKey, setDateKey] = useState(todayKey);
  const [amount, setAmount] = useState('');
  const [secondaryAmount, setSecondaryAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentChannel>('cash');
  const [note, setNote] = useState('');
  const [personName, setPersonName] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategory>('mazdoori');

  const openCustomerLedgers = useMemo(
    () =>
      groupCustomerUdhaarKhatas(customerCredits, creditPayments).filter(
        (c) => c.remainingBalance > 0
      ),
    [customerCredits, creditPayments]
  );

  const openSuppliers = useMemo(
    () => suppliers.filter((s) => (s.balance ?? 0) > 0),
    [suppliers]
  );

  const peshgiRecipients = useMemo(() => {
    const p1 = staffPartners.find((m) => m.partnerSlot === 'partner_1' || m.id === 'partner_1');
    const p2 = staffPartners.find((m) => m.partnerSlot === 'partner_2' || m.id === 'partner_2');
    const list: {
      key: string;
      personId: string;
      personName: string;
      role: TeamRole;
      partnerSlot?: PartnerSlot;
      label: string;
    }[] = [
      { key: 'owner', personId: 'owner_me', personName: 'Me / Bhai (Owner)', role: 'owner', label: 'Me / Bhai (Owner)' },
      {
        key: 'partner_1',
        personId: p1?.id || 'partner_1',
        personName: p1?.personName || 'Salman',
        role: 'partner',
        partnerSlot: 'partner_1',
        label: `${p1?.personName || 'Salman'} (Partner)`,
      },
      {
        key: 'partner_2',
        personId: p2?.id || 'partner_2',
        personName: p2?.personName || 'Hafiz Akraam',
        role: 'partner',
        partnerSlot: 'partner_2',
        label: `${p2?.personName || 'Hafiz Akraam'} (Partner)`,
      },
    ];
    for (const w of staffPartners.filter((m) => m.role === 'staff')) {
      list.push({
        key: `staff:${w.id}`,
        personId: w.id,
        personName: w.personName,
        role: 'staff',
        label: `${w.personName} (Staff)`,
      });
    }
    return list;
  }, [staffPartners]);

  const resetFields = () => {
    setAmount('');
    setSecondaryAmount('');
    setNote('');
    setPersonName('');
    setSelectedId('');
    setPaymentMethod('cash');
    setDateKey(todayKey);
  };

  const toggleDrawer = (mode: 'in' | 'out') => {
    onError('');
    if (openDrawer === mode) {
      setOpenDrawer(null);
      return;
    }
    resetFields();
    setOpenDrawer(mode);
  };

  const handleSubmitCashIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetDate = dateKey || todayKey;
    setSaving(true);
    onError('');
    try {
      if (cashInType === 'naqad') {
        const dukaanAmt = Math.round(Number(amount || 0));
        const phadiAmt = Math.round(Number(secondaryAmount || 0));
        if (dukaanAmt <= 0 && phadiAmt <= 0) {
          throw new Error('Enter Dukaan and/or Phadi cash sale amount.');
        }
        if (dukaanAmt > 0) {
          await addChannelSale({
            channel: 'offline_dukaan',
            amount: dukaanAmt,
            dateKey: targetDate,
            paymentMethod,
            note: note.trim() || 'Dukaan Naqad Sale',
          });
        }
        if (phadiAmt > 0) {
          await addChannelSale({
            channel: 'mandi_phadi',
            amount: phadiAmt,
            dateKey: targetDate,
            paymentMethod,
            note: note.trim() || 'Phadi Naqad Sale',
          });
        }
        void recomputeAndSaveDailySummary(targetDate).catch(() => {});
        await onRefresh(
          `Naqad sale saved (${formatRs(dukaanAmt + phadiAmt)} · ${
            paymentMethod === 'bank' ? 'Bank Cash Flow' : 'Galla Cash'
          }).`
        );
      } else if (cashInType === 'vasooli') {
        const amt = Math.round(Number(amount));
        const ledger = openCustomerLedgers.find((c) => c.customerKey === selectedId);
        const custName = ledger?.customerName || personName.trim();
        const custPhone = ledger?.customerPhone || '';
        if (!custName || !Number.isFinite(amt) || amt <= 0) {
          throw new Error('Select a customer (or enter name) and a valid Vasooli amount.');
        }
        await recordCustomerVasooli({
          customerName: custName,
          customerPhone: custPhone,
          amount: amt,
          dateKey: targetDate,
          paymentMethod,
          note: note.trim() || 'Udhaar Vasooli',
        });
        await onRefresh(`Vasooli recorded (${custName} · ${formatRs(amt)}).`);
      } else if (cashInType === 'bank_deposit') {
        const amt = Math.round(Number(amount));
        if (!Number.isFinite(amt) || amt <= 0) {
          throw new Error('Enter a valid deposit amount.');
        }
        await addBankTransfer({
          amount: amt,
          dateKey: targetDate,
          note: note.trim() || 'Galla deposit to Business Bank (Cash Flow)',
        });
        await onRefresh(
          `Bank Deposit logged (${formatRs(amt)} moved from Galla Cash to Bank Cash Flow — NOT an Expense).`
        );
      } else if (cashInType === 'own_investment') {
        const amt = Math.round(Number(amount));
        if (!Number.isFinite(amt) || amt <= 0) {
          throw new Error('Enter a valid Owner Investment amount.');
        }
        await addInvestmentFundEntry({
          entryType: 'own_investment',
          amount: amt,
          dateKey: targetDate,
          purpose: note.trim() || 'Own Investment added to Business Bank Investment Bucket',
        });
        await onRefresh(`Own Investment added to Investment Bucket (${formatRs(amt)}).`);
      } else if (cashInType === 'owner_qarz') {
        const amt = Math.round(Number(amount));
        if (!personName.trim() || !Number.isFinite(amt) || amt <= 0) {
          throw new Error('Enter Lender Name and a valid Qarz amount.');
        }
        await addCapitalLoan({
          personName: personName.trim(),
          entryType: 'borrowed_loan',
          amount: amt,
          dateKey: targetDate,
          note: note.trim() || 'Owner Qarz',
        });
        await onRefresh(`Owner Qarz recorded (${personName.trim()} · ${formatRs(amt)}).`);
      }
      resetFields();
      setOpenDrawer(null);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save Cash In entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitCashOut = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetDate = dateKey || todayKey;
    const amt = Math.round(Number(amount));
    setSaving(true);
    onError('');
    try {
      if (cashOutType === 'expense') {
        if (!Number.isFinite(amt) || amt <= 0) throw new Error('Enter a valid expense amount.');
        const id = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await addExpense(id, {
          dateKey: targetDate,
          category: expenseCategory,
          amount: amt,
          paymentMethod,
          note: note.trim() || 'Daily expense',
          receiptImage: '',
        });
        void recomputeAndSaveDailySummary(targetDate).catch(() => {});
        await onRefresh(`Daily expense saved (${formatRs(amt)}).`);
      } else if (cashOutType === 'investment_purchase') {
        if (!Number.isFinite(amt) || amt <= 0) {
          throw new Error('Enter a valid Capital Purchase amount.');
        }
        if (amt > wallet.investmentBucketBalance) {
          throw new Error(
            `Amount exceeds available Investment Ka Hissa (${formatRs(wallet.investmentBucketBalance)}).`
          );
        }
        if (!note.trim()) {
          throw new Error('Enter Item / Purpose for Investment Se Khareed.');
        }
        await addInvestmentFundEntry({
          entryType: 'investment_purchase',
          amount: amt,
          dateKey: targetDate,
          purpose: note.trim(),
        });
        await onRefresh(
          `Investment Se Khareed saved (${formatRs(amt)} deducted from Investment Bucket only).`
        );
      } else if (cashOutType === 'mandi') {
        const supName = personName.trim();
        const paidNow = Math.round(Number(secondaryAmount || 0));
        if (!supName || !Number.isFinite(amt) || amt <= 0) {
          throw new Error('Enter Supplier Name and Total Bill amount.');
        }
        if (paidNow < 0 || paidNow > amt) {
          throw new Error('Paid Now must be between 0 and Total Bill.');
        }
        const existing = suppliers.find((s) => s.name.trim().toLowerCase() === supName.toLowerCase());
        let supplierId = existing?.id;
        if (!supplierId) {
          supplierId = `sup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          await saveSupplier(supplierId, {
            name: supName,
            phone: '',
            mandiLocation: 'Arifwala Mandi',
            totalBought: 0,
            totalPaid: 0,
            balance: 0,
          });
        }
        const purchaseId = `pur_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await addPurchaseAndUpdateSupplier(purchaseId, {
          supplierId,
          supplierName: supName,
          dateKey: targetDate,
          vegetableName: note.trim() || 'Mandi Maal',
          productId: '',
          kgBought: 1,
          ratePerKg: amt,
          totalAmount: amt,
          amountPaidNow: paidNow,
          paymentMethod,
          note: note.trim() || 'Mandi Maal',
        });
        void recomputeAndSaveDailySummary(targetDate).catch(() => {});
        await onRefresh(`Mandi purchase saved (${supName} · ${formatRs(amt)}).`);
      } else if (cashOutType === 'peshgi') {
        const rec = peshgiRecipients.find((r) => r.key === (selectedId || 'partner_1'));
        if (!rec || !Number.isFinite(amt) || amt <= 0) {
          throw new Error('Select a recipient and valid Peshgi amount.');
        }
        await addPeshgiAdvance({
          personId: rec.personId,
          personName: rec.personName,
          role: rec.role,
          partnerSlot: rec.partnerSlot,
          amount: amt,
          dateKey: targetDate,
          paymentMethod,
          note: note.trim() || 'Mid-week Peshgi',
        });
        await onRefresh(`Peshgi given (${rec.personName} · ${formatRs(amt)}).`);
      } else if (cashOutType === 'supplier_pay') {
        const sup = openSuppliers.find((s) => s.id === selectedId) || suppliers.find((s) => s.id === selectedId);
        if (!sup || !Number.isFinite(amt) || amt <= 0) {
          throw new Error('Select a Mandi Supplier and valid payment amount.');
        }
        const payId = `spay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await recordSupplierPayment(payId, {
          supplierId: sup.id,
          supplierName: sup.name,
          dateKey: targetDate,
          amount: amt,
          paymentMethod,
          note: note.trim() || 'Supplier Udhaar Payment',
        });
        await onRefresh(`Paid ${formatRs(amt)} to ${sup.name}.`);
      } else if (cashOutType === 'sadqah') {
        if (!Number.isFinite(amt) || amt <= 0) {
          throw new Error('Enter a valid Sadqah amount.');
        }
        await recordSadqahGiven({
          amount: amt,
          dateKey: targetDate,
          note: note.trim() || 'Sadqah distributed',
        });
        await onRefresh(`Sadqah recorded from Allah Fund (${formatRs(amt)}).`);
      }
      resetFields();
      setOpenDrawer(null);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save Cash Out entry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3" data-testid="khata-quick-actions">
      {/* Two Big Primary Action Buttons */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          data-testid="quick-action-cash-in"
          onClick={() => toggleDrawer('in')}
          aria-expanded={openDrawer === 'in'}
          className={`h-12 sm:h-13 rounded-2xl px-3 sm:px-4 font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors ${
            openDrawer === 'in'
              ? 'bg-[#145E37] text-white ring-2 ring-[#1B7F4B]/30'
              : 'bg-[#1B7F4B] hover:bg-[#15663C] text-white'
          }`}
        >
          <ArrowDownLeft className="w-4 h-4 shrink-0" />
          <span className="leading-tight text-left sm:text-center">
            + Paisa Aaya{' '}
            <span className="block sm:inline text-[10px] sm:text-xs font-semibold text-white/85">
              (Cash In)
            </span>
          </span>
        </button>

        <button
          type="button"
          data-testid="quick-action-cash-out"
          onClick={() => toggleDrawer('out')}
          aria-expanded={openDrawer === 'out'}
          className={`h-12 sm:h-13 rounded-2xl px-3 sm:px-4 font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors ${
            openDrawer === 'out'
              ? 'bg-rose-800 text-white ring-2 ring-rose-600/30'
              : 'bg-rose-600 hover:bg-rose-700 text-white'
          }`}
        >
          <ArrowUpRight className="w-4 h-4 shrink-0" />
          <span className="leading-tight text-left sm:text-center">
            − Paisa Gaya{' '}
            <span className="block sm:inline text-[10px] sm:text-xs font-semibold text-white/85">
              (Cash Out)
            </span>
          </span>
        </button>
      </div>

      {/* Expandable + Paisa Aaya Sheet */}
      {openDrawer === 'in' && (
        <form
          onSubmit={handleSubmitCashIn}
          data-testid="quick-sheet-cash-in"
          className="rounded-2xl bg-emerald-50/70 border border-emerald-200/70 p-4 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-[#1B7F4B]">+ Paisa Aaya (Cash In)</h3>
            <button
              type="button"
              onClick={() => setOpenDrawer(null)}
              aria-label="Close Cash In form"
              className="p-1.5 rounded-lg text-gray-500 hover:text-gray-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'naqad', label: 'Naqad Sale' },
                { id: 'vasooli', label: 'Customer Vasooli' },
                { id: 'bank_deposit', label: '+ Bank Mein Paisa Dalwaya' },
                { id: 'own_investment', label: '+ Add Own Investment' },
                { id: 'owner_qarz', label: '+ Owner Qarz Taken' },
              ] as { id: CashInType; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setCashInType(opt.id);
                  setAmount('');
                  setSecondaryAmount('');
                  setNote('');
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                  cashInType === opt.id
                    ? 'bg-[#1B7F4B] text-white'
                    : 'bg-white text-gray-700 hover:bg-emerald-100/60'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {cashInType === 'bank_deposit' && (
            <p className="text-[11px] font-semibold text-sky-900 bg-sky-50 px-3 py-2 rounded-xl">
              Internal transfer: Galla Cash (−) → Business Bank Daily Cash Flow (+). NEVER counts as an Expense or reduces Profit.
            </p>
          )}
          {cashInType === 'own_investment' && (
            <p className="text-[11px] font-semibold text-emerald-900 bg-white px-3 py-2 rounded-xl">
              Adds directly to Investment Ka Hissa inside Business Bank Account. Never counts as Sales or Partner Profit.
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {cashInType === 'naqad' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Dukaan Naqad (Rs.)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Phadi Naqad (Rs.)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={secondaryAmount}
                    onChange={(e) => setSecondaryAmount(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                  />
                </div>
                <ChannelPillToggle value={paymentMethod} onChange={setPaymentMethod} label="Received Into" />
              </>
            )}

            {cashInType === 'vasooli' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Customer *
                  </label>
                  {openCustomerLedgers.length > 0 ? (
                    <select
                      value={selectedId}
                      onChange={(e) => {
                        setSelectedId(e.target.value);
                        const c = openCustomerLedgers.find((x) => x.customerKey === e.target.value);
                        if (c) setAmount(String(c.remainingBalance));
                      }}
                      className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-xs font-bold"
                    >
                      <option value="">Select customer...</option>
                      {openCustomerLedgers.map((c) => (
                        <option key={c.customerKey} value={c.customerKey}>
                          {c.customerName} (Baqi {formatRs(c.remainingBalance)})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={personName}
                      onChange={(e) => setPersonName(e.target.value)}
                      placeholder="Customer Name"
                      className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Vasooli Amount (Rs.) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                  />
                </div>
                <ChannelPillToggle value={paymentMethod} onChange={setPaymentMethod} label="Received Into" />
              </>
            )}

            {(cashInType === 'bank_deposit' || cashInType === 'own_investment') && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Amount (Rs.) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-[11px] font-semibold text-gray-700 mb-1">Date</span>
                  <VisibleDateField
                    ariaLabel="Cash In Date"
                    value={dateKey}
                    placeholder="Date"
                    onChange={(v) => v && setDateKey(v)}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">Note</label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={
                      cashInType === 'bank_deposit' ? 'Meezan / JazzCash deposit' : 'Capital added...'
                    }
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                  />
                </div>
              </>
            )}

            {cashInType === 'owner_qarz' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Lender Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={personName}
                    onChange={(e) => setPersonName(e.target.value)}
                    placeholder="e.g. Chacha Tariq"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Qarz Amount (Rs.) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-[11px] font-semibold text-gray-700 mb-1">Date</span>
                  <VisibleDateField
                    ariaLabel="Qarz Date"
                    value={dateKey}
                    placeholder="Date"
                    onChange={(v) => v && setDateKey(v)}
                  />
                </div>
              </>
            )}
          </div>

          {(cashInType === 'naqad' || cashInType === 'vasooli' || cashInType === 'owner_qarz') && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
              {cashInType !== 'owner_qarz' && (
                <div>
                  <span className="block text-[11px] font-semibold text-gray-700 mb-1">Date</span>
                  <VisibleDateField
                    ariaLabel="Entry Date"
                    value={dateKey}
                    placeholder="Date"
                    onChange={(v) => v && setDateKey(v)}
                  />
                </div>
              )}
              <div className={cashInType === 'owner_qarz' ? 'sm:col-span-2' : 'sm:col-span-2'}>
                <label className="block text-[11px] font-semibold text-gray-700 mb-1">Note</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional note..."
                  className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                />
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save Cash In
            </button>
          </div>
        </form>
      )}

      {/* Expandable - Paisa Gaya Sheet */}
      {openDrawer === 'out' && (
        <form
          onSubmit={handleSubmitCashOut}
          data-testid="quick-sheet-cash-out"
          className="rounded-2xl bg-rose-50/70 border border-rose-200/70 p-4 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-rose-800">− Paisa Gaya (Cash Out)</h3>
            <button
              type="button"
              onClick={() => setOpenDrawer(null)}
              aria-label="Close Cash Out form"
              className="p-1.5 rounded-lg text-gray-500 hover:text-gray-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'expense', label: 'Daily Expense' },
                { id: 'mandi', label: 'Mandi Maal' },
                { id: 'investment_purchase', label: '− Investment Se Khareed' },
                { id: 'peshgi', label: 'Mid-Week Peshgi' },
                { id: 'supplier_pay', label: 'Pay Supplier' },
                { id: 'sadqah', label: 'Sadqah (Allah Fund)' },
              ] as { id: CashOutType; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setCashOutType(opt.id);
                  setAmount('');
                  setSecondaryAmount('');
                  setNote('');
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                  cashOutType === opt.id
                    ? 'bg-rose-700 text-white'
                    : 'bg-white text-gray-700 hover:bg-rose-100/60'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {cashOutType === 'investment_purchase' && (
            <p className="text-[11px] font-semibold text-indigo-900 bg-indigo-50 px-3 py-2 rounded-xl tabular-nums">
              Available Investment Ka Hissa: <strong>{formatRs(wallet.investmentBucketBalance)}</strong>. Deducts ONLY from Investment Bucket (does NOT touch Daily Expenses, Net Profit, Galla, or Daily Cash Flow).
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {cashOutType === 'expense' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">Category</label>
                  <select
                    value={expenseCategory}
                    onChange={(e) => setExpenseCategory(e.target.value as ExpenseCategory)}
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-xs font-bold"
                  >
                    <option value="mazdoori">Mazdoori / Load</option>
                    <option value="phadi_kiraya">Phadi Kiraya</option>
                    <option value="petrol">Petrol</option>
                    <option value="packing">Packing / Bags</option>
                    <option value="dukaan_bill">Dukaan Bill</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Amount (Rs.) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                  />
                </div>
                <ChannelPillToggle value={paymentMethod} onChange={setPaymentMethod} label="Paid From" />
              </>
            )}

            {cashOutType === 'investment_purchase' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Amount (Rs.) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, wallet.investmentBucketBalance)}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Item / Purpose *
                  </label>
                  <input
                    type="text"
                    required
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. Weighing scale, shop counter, crates..."
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                  />
                </div>
                <div>
                  <span className="block text-[11px] font-semibold text-gray-700 mb-1">Date</span>
                  <VisibleDateField
                    ariaLabel="Investment Purchase Date"
                    value={dateKey}
                    placeholder="Date"
                    onChange={(v) => v && setDateKey(v)}
                  />
                </div>
              </>
            )}

            {cashOutType === 'mandi' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Supplier Name *
                  </label>
                  <input
                    list="quick-suppliers-list"
                    type="text"
                    required
                    value={personName}
                    onChange={(e) => setPersonName(e.target.value)}
                    placeholder="Mandi Aarhti..."
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                  />
                  <datalist id="quick-suppliers-list">
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Total Bill (Rs.) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Paid Now (Rs.)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={secondaryAmount}
                    onChange={(e) => setSecondaryAmount(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                  />
                </div>
              </>
            )}

            {cashOutType === 'peshgi' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">Person *</label>
                  <select
                    value={selectedId || 'partner_1'}
                    onChange={(e) => setSelectedId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-xs font-bold"
                  >
                    {peshgiRecipients.map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Peshgi Amount (Rs.) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                  />
                </div>
                <ChannelPillToggle value={paymentMethod} onChange={setPaymentMethod} label="Paid From" />
              </>
            )}

            {cashOutType === 'supplier_pay' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Mandi Supplier *
                  </label>
                  <select
                    value={selectedId}
                    onChange={(e) => {
                      setSelectedId(e.target.value);
                      const s = suppliers.find((x) => x.id === e.target.value);
                      if (s && s.balance > 0) setAmount(String(s.balance));
                    }}
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-xs font-bold"
                  >
                    <option value="">Select supplier...</option>
                    {(openSuppliers.length > 0 ? openSuppliers : suppliers).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} (Baqi {formatRs(s.balance)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Payment Amount (Rs.) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                  />
                </div>
                <ChannelPillToggle value={paymentMethod} onChange={setPaymentMethod} label="Paid From" />
              </>
            )}

            {cashOutType === 'sadqah' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                    Sadqah Amount (Rs.) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-[11px] font-semibold text-gray-700 mb-1">Date</span>
                  <VisibleDateField
                    ariaLabel="Sadqah Date"
                    value={dateKey}
                    placeholder="Date"
                    onChange={(v) => v && setDateKey(v)}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-1">Note</label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Charity / needy family..."
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                  />
                </div>
              </>
            )}
          </div>

          {cashOutType !== 'investment_purchase' && cashOutType !== 'sadqah' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
              {cashOutType === 'mandi' ? (
                <ChannelPillToggle value={paymentMethod} onChange={setPaymentMethod} label="Paid From" />
              ) : (
                <div>
                  <span className="block text-[11px] font-semibold text-gray-700 mb-1">Date</span>
                  <VisibleDateField
                    ariaLabel="Cash Out Date"
                    value={dateKey}
                    placeholder="Date"
                    onChange={(v) => v && setDateKey(v)}
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                  {cashOutType === 'mandi' ? 'Maal Details' : 'Note'}
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional details..."
                  className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                />
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-xl bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {cashOutType === 'investment_purchase' ? 'Save Investment Khareed' : 'Save Cash Out'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
