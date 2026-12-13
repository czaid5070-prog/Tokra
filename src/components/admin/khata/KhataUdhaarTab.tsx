import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  addPeshgiAdvance,
  deleteCustomerCredit,
  payStaffSalaryWithPeshgi,
  recomputeAndSaveDailySummary,
  recordCustomerVasooli,
  recordSupplierPayment,
  saveCustomerCredit,
} from '../../../lib/apiService';
import type {
  CustomerCredit,
  CustomerCreditPayment,
  PartnerSlot,
  PaymentChannel,
  PeshgiAdvance,
  Purchase,
  StaffPartner,
  Supplier,
  SupplierPayment,
  TeamRole,
  UdhaarChannel,
} from '../../../types';
import {
  calculateRemainingUdhaar,
  formatRs,
  groupCustomerUdhaarKhatas,
} from '../../../utils/calculations';
import { VisibleDateField } from '../AdminSalesProfit';
import { ChannelPillToggle } from './KhataQuickActionSheet';

export interface KhataUdhaarTabProps {
  todayKey: string;
  customerCredits: CustomerCredit[];
  creditPayments: CustomerCreditPayment[];
  suppliers: Supplier[];
  purchases: Purchase[];
  supplierPayments: SupplierPayment[];
  staffPartners: StaffPartner[];
  peshgiAdvances: PeshgiAdvance[];
  onRefresh: (statusMessage?: string) => Promise<void>;
  onError: (msg: string) => void;
}

type UdhaarSubView = 'customers' | 'suppliers' | 'partners_owner' | 'staff_workers';

export const KhataUdhaarTab: React.FC<KhataUdhaarTabProps> = ({
  todayKey,
  customerCredits,
  creditPayments,
  suppliers,
  purchases,
  supplierPayments,
  staffPartners,
  peshgiAdvances,
  onRefresh,
  onError,
}) => {
  const [subView, setSubView] = useState<UdhaarSubView>('customers');
  const [saving, setSaving] = useState(false);

  // 1. Customer Udhaar state
  const [customerSearch, setCustomerSearch] = useState('');
  const [showAddCustomerForm, setShowAddCustomerForm] = useState(false);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custChannel, setCustChannel] = useState<UdhaarChannel>('offline_dukaan');
  const [custAmount, setCustAmount] = useState('');
  const [custDate, setCustDate] = useState(todayKey);
  const [custNote, setCustNote] = useState('');
  const [expandedCustomerKey, setExpandedCustomerKey] = useState<string | null>(null);
  const [vasooliTargetKey, setVasooliTargetKey] = useState<string | null>(null);
  const [vasooliAmount, setVasooliAmount] = useState('');
  const [vasooliDate, setVasooliDate] = useState(todayKey);
  const [vasooliMethod, setVasooliMethod] = useState<PaymentChannel>('cash');
  const [vasooliNote, setVasooliNote] = useState('');

  // 2. Mandi Supplier Khata state
  const [supplierSearch, setSupplierSearch] = useState('');
  const [expandedSupplierId, setExpandedSupplierId] = useState<string | null>(null);
  const [paySupplierId, setPaySupplierId] = useState<string | null>(null);
  const [paySupAmount, setPaySupAmount] = useState('');
  const [paySupDate, setPaySupDate] = useState(todayKey);
  const [paySupMethod, setPaySupMethod] = useState<PaymentChannel>('cash');
  const [paySupNote, setPaySupNote] = useState('');

  // 3 & 4. Partners/Owner & Staff Peshgi Quick Entry state
  const [expandedPersonKey, setExpandedPersonKey] = useState<string | null>(null);
  const [peshgiTargetKey, setPeshgiTargetKey] = useState<string | null>(null);
  const [quickPeshgiAmount, setQuickPeshgiAmount] = useState('');
  const [quickPeshgiMethod, setQuickPeshgiMethod] = useState<PaymentChannel>('cash');
  const [quickPeshgiNote, setQuickPeshgiNote] = useState('');

  // Staff Pay Salary quick inline state
  const [paySalaryWorkerId, setPaySalaryWorkerId] = useState<string | null>(null);
  const [paySalaryGross, setPaySalaryGross] = useState('');
  const [paySalaryNote, setPaySalaryNote] = useState('');

  const allCustomerLedgers = useMemo(
    () => groupCustomerUdhaarKhatas(customerCredits, creditPayments),
    [customerCredits, creditPayments]
  );

  const filteredCustomerLedgers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return allCustomerLedgers;
    return allCustomerLedgers.filter(
      (c) =>
        c.customerName.toLowerCase().includes(q) || c.customerPhone.toLowerCase().includes(q)
    );
  }, [allCustomerLedgers, customerSearch]);

  const supplierLedgers = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        phone: string;
        totalPurchased: number;
        totalPaid: number;
        remainingUdhaar: number;
        purchases: Purchase[];
        payments: SupplierPayment[];
      }
    >();

    for (const s of suppliers) {
      map.set(s.id, {
        id: s.id,
        name: s.name,
        phone: s.phone || '',
        totalPurchased: 0,
        totalPaid: 0,
        remainingUdhaar: Math.max(0, Math.round(Number(s.balance || 0))),
        purchases: [],
        payments: [],
      });
    }

    for (const p of purchases) {
      const existing = map.get(p.supplierId);
      if (existing) {
        existing.totalPurchased += p.totalAmount;
        existing.totalPaid += p.amountPaidNow;
        existing.purchases.push(p);
      } else {
        map.set(p.supplierId, {
          id: p.supplierId,
          name: p.supplierName,
          phone: '',
          totalPurchased: p.totalAmount,
          totalPaid: p.amountPaidNow,
          remainingUdhaar: calculateRemainingUdhaar(p.totalAmount, p.amountPaidNow),
          purchases: [p],
          payments: [],
        });
      }
    }

    for (const pay of supplierPayments) {
      const existing = map.get(pay.supplierId);
      if (existing) {
        existing.totalPaid += pay.amount;
        existing.payments.push(pay);
      }
    }

    const q = supplierSearch.trim().toLowerCase();
    return Array.from(map.values())
      .filter((s) => !q || s.name.toLowerCase().includes(q) || s.phone.toLowerCase().includes(q))
      .sort((a, b) => b.remainingUdhaar - a.remainingUdhaar || a.name.localeCompare(b.name));
  }, [suppliers, purchases, supplierPayments, supplierSearch]);

  // 3. Partners & Owner Peshgi / Carry-Forward Khata
  const partnerOwnerLedgers = useMemo(() => {
    const p1 = staffPartners.find((m) => m.partnerSlot === 'partner_1' || m.id === 'partner_1');
    const p2 = staffPartners.find((m) => m.partnerSlot === 'partner_2' || m.id === 'partner_2');
    const slots: {
      key: string;
      personId: string;
      personName: string;
      role: TeamRole;
      partnerSlot?: PartnerSlot;
      badge: string;
    }[] = [
      {
        key: 'owner',
        personId: 'owner_me',
        personName: 'Me / Bhai (Owner)',
        role: 'owner',
        badge: 'Owner',
      },
      {
        key: 'partner_1',
        personId: p1?.id || 'partner_1',
        personName: p1?.personName || 'Salman',
        role: 'partner',
        partnerSlot: 'partner_1',
        badge: `Partner · ${p1?.status === 'inactive' ? 'Inactive' : `${p1?.sharePercentOrSalary ?? 20}%`}`,
      },
      {
        key: 'partner_2',
        personId: p2?.id || 'partner_2',
        personName: p2?.personName || 'Hafiz Akraam',
        role: 'partner',
        partnerSlot: 'partner_2',
        badge: `Partner · ${p2?.status === 'inactive' ? 'Inactive' : `${p2?.sharePercentOrSalary ?? 20}%`}`,
      },
    ];

    return slots.map((slot) => {
      const entries = peshgiAdvances.filter((adv) => {
        if (slot.role === 'owner') return adv.role === 'owner';
        if (adv.role !== 'partner') return false;
        if (adv.personId && (adv.personId === slot.personId || adv.personId === slot.partnerSlot)) return true;
        return adv.personName.trim().toLowerCase() === slot.personName.trim().toLowerCase();
      });
      const openEntries = entries.filter((e) => !e.settledId);
      const openPeshgiTotal = openEntries.reduce((s, e) => s + e.amount, 0);
      const carryForwardTotal = openEntries
        .filter((e) => e.isCarryForward)
        .reduce((s, e) => s + e.amount, 0);
      return {
        ...slot,
        entries,
        openPeshgiTotal,
        carryForwardTotal,
      };
    });
  }, [staffPartners, peshgiAdvances]);

  // 4. Staff / Workers Peshgi Khata
  const staffLedgers = useMemo(() => {
    const workers = staffPartners.filter((m) => m.role === 'staff');
    return workers.map((w) => {
      const entries = peshgiAdvances.filter(
        (adv) =>
          adv.role === 'staff' &&
          (adv.personId === w.id ||
            adv.personName.trim().toLowerCase() === w.personName.trim().toLowerCase())
      );
      const openPeshgiTotal = entries
        .filter((e) => !e.settledId)
        .reduce((s, e) => s + e.amount, 0);
      return {
        worker: w,
        entries,
        openPeshgiTotal,
      };
    });
  }, [staffPartners, peshgiAdvances]);

  const handleAddCustomerUdhaar = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = custName.trim();
    const amt = Math.round(Number(custAmount));
    if (!name) {
      onError('Please enter Customer Name.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      onError('Please enter a valid Udhaar amount.');
      return;
    }
    setSaving(true);
    onError('');
    try {
      const id = `cred_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await saveCustomerCredit(id, {
        customerName: name,
        customerPhone: custPhone.trim(),
        channel: custChannel,
        dateKey: custDate || todayKey,
        amountDue: amt,
        amountPaid: 0,
        balance: amt,
        note: custNote.trim() || 'Manual Udhaar',
      });
      setCustName('');
      setCustPhone('');
      setCustAmount('');
      setCustNote('');
      setShowAddCustomerForm(false);
      await onRefresh(`Customer Udhaar added (${name} · ${formatRs(amt)}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to add customer udhaar.');
    } finally {
      setSaving(false);
    }
  };

  const handleRecordVasooli = async (
    customerName: string,
    customerPhone: string,
    maxRemaining: number
  ) => {
    const amt = Math.round(Number(vasooliAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      onError('Please enter a valid Vasooli amount.');
      return;
    }
    if (amt > maxRemaining && maxRemaining > 0) {
      onError(`Vasooli cannot exceed remaining balance (${formatRs(maxRemaining)}).`);
      return;
    }
    setSaving(true);
    onError('');
    try {
      await recordCustomerVasooli({
        customerName,
        customerPhone,
        amount: amt,
        dateKey: vasooliDate || todayKey,
        paymentMethod: vasooliMethod,
        note: vasooliNote.trim() || 'Udhaar Vasooli',
      });
      setVasooliTargetKey(null);
      setVasooliAmount('');
      setVasooliNote('');
      await onRefresh(
        `Vasooli recorded (${customerName} · ${formatRs(amt)} · ${
          vasooliMethod === 'bank' ? 'Bank Cash Flow' : 'Galla Cash'
        }).`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to record Vasooli.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCreditEntry = async (creditId: string) => {
    setSaving(true);
    onError('');
    try {
      await deleteCustomerCredit(creditId);
      await onRefresh('Udhaar entry deleted.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to delete Udhaar entry.');
    } finally {
      setSaving(false);
    }
  };

  const handlePaySupplier = async (supId: string, supName: string) => {
    const amt = Math.round(Number(paySupAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      onError('Please enter a valid supplier payment amount.');
      return;
    }
    setSaving(true);
    onError('');
    try {
      const paymentId = `spay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await recordSupplierPayment(paymentId, {
        supplierId: supId,
        supplierName: supName,
        dateKey: paySupDate || todayKey,
        amount: amt,
        paymentMethod: paySupMethod,
        note: paySupNote.trim() || 'Supplier Udhaar Payment',
      });
      void recomputeAndSaveDailySummary(paySupDate || todayKey).catch(() => {});
      setPaySupplierId(null);
      setPaySupAmount('');
      setPaySupNote('');
      await onRefresh(
        `Paid ${formatRs(amt)} to ${supName} (${
          paySupMethod === 'bank' ? 'Bank Cash Flow' : 'Galla Cash'
        }).`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to record supplier payment.');
    } finally {
      setSaving(false);
    }
  };

  const handleGiveQuickPeshgi = async (params: {
    personId: string;
    personName: string;
    role: TeamRole;
    partnerSlot?: PartnerSlot;
  }) => {
    const amt = Math.round(Number(quickPeshgiAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      onError('Enter a valid Peshgi amount.');
      return;
    }
    setSaving(true);
    onError('');
    try {
      await addPeshgiAdvance({
        personId: params.personId,
        personName: params.personName,
        role: params.role,
        partnerSlot: params.partnerSlot,
        amount: amt,
        dateKey: todayKey,
        paymentMethod: quickPeshgiMethod,
        note: quickPeshgiNote.trim() || 'Mid-week Peshgi',
      });
      setPeshgiTargetKey(null);
      setQuickPeshgiAmount('');
      setQuickPeshgiNote('');
      await onRefresh(`Peshgi given to ${params.personName} (${formatRs(amt)}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to record Peshgi.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickPaySalary = async (worker: StaffPartner) => {
    const gross = Math.round(Number(paySalaryGross));
    if (!Number.isFinite(gross) || gross <= 0) {
      onError('Enter a valid gross salary.');
      return;
    }
    setSaving(true);
    onError('');
    try {
      const res = await payStaffSalaryWithPeshgi({
        personId: worker.id,
        personName: worker.personName,
        grossSalary: gross,
        dateKey: todayKey,
        note: paySalaryNote.trim() || 'Salary payout',
      });
      setPaySalaryWorkerId(null);
      setPaySalaryGross('');
      setPaySalaryNote('');
      await onRefresh(
        `Paid ${worker.personName}: Gross ${formatRs(gross)} − Peshgi ${formatRs(
          res.peshgiDeducted
        )} = Net ${formatRs(res.netCashPaid)}.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to pay salary.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="khata-udhaar-tab">
      {/* 4-Part Udhaar Khata Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-100">
        <div
          className="flex flex-wrap gap-1 rounded-xl bg-gray-100 p-1"
          role="tablist"
          aria-label="4-part Udhaar Khata"
        >
          {(
            [
              { id: 'customers', label: `Customers (${allCustomerLedgers.length})` },
              { id: 'suppliers', label: `Mandi Suppliers (${supplierLedgers.length})` },
              { id: 'partners_owner', label: 'Partners & Owner' },
              { id: 'staff_workers', label: `Staff / Workers (${staffLedgers.length})` },
            ] as { id: UdhaarSubView; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={subView === tab.id}
              onClick={() => setSubView(tab.id)}
              className={`px-3 py-2 rounded-lg text-xs font-bold transition-colors ${
                subView === tab.id ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {subView === 'customers' && (
          <button
            type="button"
            onClick={() => setShowAddCustomerForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Customer Udhaar
          </button>
        )}
      </div>

      {/* 1. CUSTOMERS (LENA HAI) */}
      {subView === 'customers' && (
        <div className="space-y-4">
          {showAddCustomerForm && (
            <form
              onSubmit={handleAddCustomerUdhaar}
              className="p-4 rounded-2xl bg-gray-50 space-y-3"
              data-testid="form-add-customer-udhaar"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-gray-900">New Customer Udhaar</h3>
                <button
                  type="button"
                  onClick={() => setShowAddCustomerForm(false)}
                  className="text-xs font-semibold text-gray-500 hover:text-gray-800"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label htmlFor="udhaar-cust-name" className="block text-[11px] font-semibold text-gray-600 mb-1">
                    Customer Name *
                  </label>
                  <input
                    id="udhaar-cust-name"
                    type="text"
                    required
                    value={custName}
                    onChange={(e) => setCustName(e.target.value)}
                    placeholder="e.g. Bilal Ahmed"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm focus:outline-none focus:border-[#1B7F4B]"
                  />
                </div>
                <div>
                  <label htmlFor="udhaar-cust-phone" className="block text-[11px] font-semibold text-gray-600 mb-1">
                    Phone
                  </label>
                  <input
                    id="udhaar-cust-phone"
                    type="tel"
                    value={custPhone}
                    onChange={(e) => setCustPhone(e.target.value)}
                    placeholder="0300-1234567"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm focus:outline-none focus:border-[#1B7F4B]"
                  />
                </div>
                <div>
                  <label htmlFor="udhaar-channel" className="block text-[11px] font-semibold text-gray-600 mb-1">
                    Channel
                  </label>
                  <select
                    id="udhaar-channel"
                    value={custChannel}
                    onChange={(e) => setCustChannel(e.target.value as UdhaarChannel)}
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-semibold focus:outline-none focus:border-[#1B7F4B]"
                  >
                    <option value="offline_dukaan">Offline Dukaan</option>
                    <option value="mandi_phadi">Mandi Phadi</option>
                    <option value="online">Online Order</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label htmlFor="udhaar-amount" className="block text-[11px] font-semibold text-gray-600 mb-1">
                    Udhaar Amount (Rs.) *
                  </label>
                  <input
                    id="udhaar-amount"
                    type="number"
                    min={1}
                    required
                    value={custAmount}
                    onChange={(e) => setCustAmount(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-semibold tabular-nums focus:outline-none focus:border-[#1B7F4B]"
                  />
                </div>
                <div>
                  <span className="block text-[11px] font-semibold text-gray-600 mb-1">Date</span>
                  <VisibleDateField
                    ariaLabel="Customer Udhaar Date"
                    value={custDate}
                    placeholder="Select Date"
                    onChange={(v) => v && setCustDate(v)}
                  />
                </div>
                <div>
                  <label htmlFor="udhaar-note" className="block text-[11px] font-semibold text-gray-600 mb-1">
                    Items / Note
                  </label>
                  <input
                    id="udhaar-note"
                    type="text"
                    value={custNote}
                    onChange={(e) => setCustNote(e.target.value)}
                    placeholder="Sabzi / Fruit items..."
                    className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm focus:outline-none focus:border-[#1B7F4B]"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="h-10 px-5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  Save Customer Udhaar
                </button>
              </div>
            </form>
          )}

          <div className="relative">
            <Search className="w-4 h-4 text-gray-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Search Customers"
              value={customerSearch}
              onChange={(e) => setCustomerSearch(e.target.value)}
              placeholder="Search Customers by name or phone..."
              className="w-full h-10 ps-10 pe-3 rounded-xl bg-gray-50 border border-gray-200 text-sm focus:outline-none focus:border-[#1B7F4B]"
            />
          </div>

          {filteredCustomerLedgers.length === 0 ? (
            <p className="py-8 text-center text-xs text-gray-500">
              {customerSearch.trim()
                ? `No customer ledgers matched "${customerSearch.trim()}".`
                : 'No customer udhaar records yet.'}
            </p>
          ) : (
            <div className="divide-y divide-gray-100">
              {filteredCustomerLedgers.map((ledger) => {
                const isExpanded = expandedCustomerKey === ledger.customerKey;
                const isVasooliOpen = vasooliTargetKey === ledger.customerKey;
                return (
                  <div key={ledger.customerKey} className="py-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedCustomerKey(isExpanded ? null : ledger.customerKey)
                        }
                        aria-expanded={isExpanded}
                        className="flex items-center gap-2 text-start min-w-0 flex-1"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-extrabold text-gray-900 truncate">
                              {ledger.customerName}
                            </span>
                            {ledger.customerPhone && (
                              <span className="text-xs text-gray-500 tabular-nums">
                                {ledger.customerPhone}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-gray-500 tabular-nums">
                            <span>Total Udhaar: {formatRs(ledger.totalUdhaar)}</span>
                            <span>Vasooli: {formatRs(ledger.totalVasooli)}</span>
                          </div>
                        </div>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-gray-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />
                        )}
                      </button>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="text-end">
                          <p className="text-[10px] font-semibold uppercase text-gray-400">
                            Baqi Lena Hai
                          </p>
                          <p
                            className={`text-sm font-extrabold tabular-nums ${
                              ledger.remainingBalance > 0 ? 'text-amber-700' : 'text-[#1B7F4B]'
                            }`}
                          >
                            {formatRs(ledger.remainingBalance)}
                          </p>
                        </div>

                        {ledger.remainingBalance > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setVasooliTargetKey(isVasooliOpen ? null : ledger.customerKey);
                              setVasooliAmount(String(ledger.remainingBalance));
                              setVasooliDate(todayKey);
                              setVasooliMethod('cash');
                              setVasooliNote('');
                            }}
                            className="px-3 py-1.5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold transition-colors"
                          >
                            Vasooli
                          </button>
                        )}
                      </div>
                    </div>

                    {isVasooliOpen && (
                      <div className="p-3 rounded-xl bg-emerald-50/60 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                              Received Amount (Rs.)
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={ledger.remainingBalance}
                              value={vasooliAmount}
                              onChange={(e) => setVasooliAmount(e.target.value)}
                              className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                            />
                          </div>
                          <div>
                            <span className="block text-[11px] font-semibold text-gray-700 mb-1">
                              Date
                            </span>
                            <VisibleDateField
                              ariaLabel={`Vasooli date for ${ledger.customerName}`}
                              value={vasooliDate}
                              placeholder="Date"
                              onChange={(v) => v && setVasooliDate(v)}
                            />
                          </div>
                          <ChannelPillToggle
                            value={vasooliMethod}
                            onChange={setVasooliMethod}
                            label="Received Into"
                          />
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={vasooliNote}
                            onChange={(e) => setVasooliNote(e.target.value)}
                            placeholder="Cash / EasyPaisa / Bank note..."
                            className="flex-1 h-9 px-3 rounded-xl bg-white border border-gray-200 text-xs"
                          />
                          <div className="flex gap-1.5 justify-end">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() =>
                                void handleRecordVasooli(
                                  ledger.customerName,
                                  ledger.customerPhone,
                                  ledger.remainingBalance
                                )
                              }
                              className="h-9 px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
                            >
                              Receive
                            </button>
                            <button
                              type="button"
                              onClick={() => setVasooliTargetKey(null)}
                              className="h-9 px-3 rounded-xl bg-white text-gray-600 text-xs font-semibold"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {isExpanded && (
                      <div className="ps-3 border-s-2 border-gray-100 space-y-2 text-xs">
                        {ledger.history.map((item) =>
                          item.kind === 'udhaar' ? (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 py-1"
                            >
                              <div className="min-w-0">
                                <span className="font-semibold text-gray-800">
                                  {item.orderId
                                    ? `Rider Credit (${item.orderId})`
                                    : item.note || 'Udhaar'}
                                </span>
                                <span className="ms-2 text-[11px] text-gray-400 tabular-nums">
                                  {item.dateKey}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0 tabular-nums">
                                <span className="font-bold text-amber-800">
                                  +{formatRs(item.amount)}
                                </span>
                                {!item.orderId && (
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => void handleDeleteCreditEntry(item.id)}
                                    aria-label={`Delete udhaar entry ${item.id}`}
                                    className="p-1 text-gray-400 hover:text-rose-600"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 py-1 text-[#1B7F4B]"
                            >
                              <div>
                                <span className="font-semibold">
                                  Vasooli · {item.note || 'Received'}
                                </span>
                                <span className="ms-2 text-[11px] text-gray-400 tabular-nums">
                                  {item.dateKey}
                                </span>
                              </div>
                              <span className="font-bold tabular-nums">
                                −{formatRs(item.amount)}
                              </span>
                            </div>
                          )
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2. MANDI SUPPLIERS (DENA HAI) */}
      {subView === 'suppliers' && (
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-gray-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Search Mandi Suppliers"
              value={supplierSearch}
              onChange={(e) => setSupplierSearch(e.target.value)}
              placeholder="Search Mandi Suppliers..."
              className="w-full h-10 ps-10 pe-3 rounded-xl bg-gray-50 border border-gray-200 text-sm focus:outline-none focus:border-[#1B7F4B]"
            />
          </div>

          {supplierLedgers.length === 0 ? (
            <p className="py-8 text-center text-xs text-gray-500">
              No Mandi suppliers recorded yet. Add purchases in Roznamcha to track supplier udhaar.
            </p>
          ) : (
            <div className="divide-y divide-gray-100">
              {supplierLedgers.map((sup) => {
                const isExpanded = expandedSupplierId === sup.id;
                const isPayOpen = paySupplierId === sup.id;
                return (
                  <div key={sup.id} className="py-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setExpandedSupplierId(isExpanded ? null : sup.id)}
                        aria-expanded={isExpanded}
                        className="flex items-center gap-2 text-start min-w-0 flex-1"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-extrabold text-gray-900 truncate">
                              {sup.name}
                            </span>
                            {sup.phone && (
                              <span className="text-xs text-gray-500 tabular-nums">{sup.phone}</span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-gray-500 tabular-nums">
                            <span>Maal Bought: {formatRs(sup.totalPurchased)}</span>
                            <span>Paid: {formatRs(sup.totalPaid)}</span>
                          </div>
                        </div>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-gray-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />
                        )}
                      </button>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="text-end">
                          <p className="text-[10px] font-semibold uppercase text-gray-400">
                            Baqi Dena Hai
                          </p>
                          <p
                            className={`text-sm font-extrabold tabular-nums ${
                              sup.remainingUdhaar > 0 ? 'text-rose-700' : 'text-[#1B7F4B]'
                            }`}
                          >
                            {formatRs(sup.remainingUdhaar)}
                          </p>
                        </div>

                        {sup.remainingUdhaar > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setPaySupplierId(isPayOpen ? null : sup.id);
                              setPaySupAmount(String(sup.remainingUdhaar));
                              setPaySupDate(todayKey);
                              setPaySupMethod('cash');
                              setPaySupNote('');
                            }}
                            className="px-3 py-1.5 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold transition-colors"
                          >
                            Pay Supplier
                          </button>
                        )}
                      </div>
                    </div>

                    {isPayOpen && (
                      <div className="p-3 rounded-xl bg-rose-50/60 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                              Payment Amount (Rs.)
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={paySupAmount}
                              onChange={(e) => setPaySupAmount(e.target.value)}
                              className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                            />
                          </div>
                          <div>
                            <span className="block text-[11px] font-semibold text-gray-700 mb-1">
                              Date
                            </span>
                            <VisibleDateField
                              ariaLabel={`Payment date for ${sup.name}`}
                              value={paySupDate}
                              placeholder="Date"
                              onChange={(v) => v && setPaySupDate(v)}
                            />
                          </div>
                          <ChannelPillToggle
                            value={paySupMethod}
                            onChange={setPaySupMethod}
                            label="Paid From"
                          />
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={paySupNote}
                            onChange={(e) => setPaySupNote(e.target.value)}
                            placeholder="Cash / Bank transfer note..."
                            className="flex-1 h-9 px-3 rounded-xl bg-white border border-gray-200 text-xs"
                          />
                          <div className="flex gap-1.5 justify-end">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handlePaySupplier(sup.id, sup.name)}
                              className="h-9 px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
                            >
                              Pay Now
                            </button>
                            <button
                              type="button"
                              onClick={() => setPaySupplierId(null)}
                              className="h-9 px-3 rounded-xl bg-white text-gray-600 text-xs font-semibold"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {isExpanded && (
                      <div className="ps-3 border-s-2 border-gray-100 space-y-1.5 text-xs">
                        {sup.purchases.map((pur) => (
                          <div key={pur.id} className="flex items-center justify-between gap-2 py-1">
                            <div>
                              <span className="font-semibold text-gray-800">
                                {pur.vegetableName || pur.note || 'Mandi Maal'}
                              </span>
                              <span className="ms-2 text-[11px] text-gray-400 tabular-nums">
                                {pur.dateKey}
                              </span>
                            </div>
                            <span className="tabular-nums text-gray-700">
                              Bill <strong>{formatRs(pur.totalAmount)}</strong> · Paid{' '}
                              {formatRs(pur.amountPaidNow)}
                            </span>
                          </div>
                        ))}
                        {sup.payments.map((pay) => (
                          <div
                            key={pay.id}
                            className="flex items-center justify-between gap-2 py-1 text-[#1B7F4B]"
                          >
                            <div>
                              <span className="font-semibold">
                                Udhaar Paid · {pay.note || 'Payment'}
                              </span>
                              <span className="ms-2 text-[11px] text-gray-400 tabular-nums">
                                {pay.dateKey}
                              </span>
                            </div>
                            <span className="font-bold tabular-nums">−{formatRs(pay.amount)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. PARTNERS & OWNER (Peshgi & Oper Ke Paise Carry-Forward) */}
      {subView === 'partners_owner' && (
        <div className="space-y-3" data-testid="udhaar-partners-owner">
          <p className="text-xs text-gray-500">
            Tracks mid-week Peshgi and carried-forward <strong className="text-gray-800">Oper Ke Paise</strong> (when Peshgi exceeds a partner&apos;s Friday profit share, the deficit auto-rolls here and deducts next Friday).
          </p>
          <div className="divide-y divide-gray-100">
            {partnerOwnerLedgers.map((person) => {
              const isExpanded = expandedPersonKey === person.key;
              const isPeshgiOpen = peshgiTargetKey === person.key;
              return (
                <div key={person.key} className="py-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setExpandedPersonKey(isExpanded ? null : person.key)}
                      className="flex items-center gap-2 text-start min-w-0 flex-1"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-extrabold text-gray-900">
                            {person.personName}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 text-[10px] font-bold">
                            {person.badge}
                          </span>
                          {person.carryForwardTotal > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-extrabold tabular-nums">
                              Oper Ke Paise Carry-Forward: {formatRs(person.carryForwardTotal)}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-gray-500">
                          {person.entries.length} Peshgi record{person.entries.length === 1 ? '' : 's'}
                        </p>
                      </div>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-gray-400 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />
                      )}
                    </button>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="text-end">
                        <p className="text-[10px] font-semibold uppercase text-gray-400">
                          Baqi Lena Hai (Peshgi)
                        </p>
                        <p
                          className={`text-sm font-extrabold tabular-nums ${
                            person.openPeshgiTotal > 0 ? 'text-amber-700' : 'text-[#1B7F4B]'
                          }`}
                        >
                          {formatRs(person.openPeshgiTotal)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPeshgiTargetKey(isPeshgiOpen ? null : person.key);
                          setQuickPeshgiAmount('');
                          setQuickPeshgiMethod('cash');
                          setQuickPeshgiNote('');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold"
                      >
                        + Give Peshgi
                      </button>
                    </div>
                  </div>

                  {isPeshgiOpen && (
                    <div className="p-3 rounded-xl bg-amber-50/70 space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                            Peshgi Amount (Rs.)
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={quickPeshgiAmount}
                            onChange={(e) => setQuickPeshgiAmount(e.target.value)}
                            placeholder="0"
                            className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                          />
                        </div>
                        <ChannelPillToggle
                          value={quickPeshgiMethod}
                          onChange={setQuickPeshgiMethod}
                          label="Paid From"
                        />
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                            Note
                          </label>
                          <input
                            type="text"
                            value={quickPeshgiNote}
                            onChange={(e) => setQuickPeshgiNote(e.target.value)}
                            placeholder="Advance reason..."
                            className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-xs"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void handleGiveQuickPeshgi({
                              personId: person.personId,
                              personName: person.personName,
                              role: person.role,
                              partnerSlot: person.partnerSlot,
                            })
                          }
                          className="h-9 px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
                        >
                          Save Peshgi
                        </button>
                        <button
                          type="button"
                          onClick={() => setPeshgiTargetKey(null)}
                          className="h-9 px-3 rounded-xl bg-white text-gray-600 text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {isExpanded && (
                    <div className="ps-3 border-s-2 border-gray-100 space-y-1.5 text-xs">
                      {person.entries.length === 0 ? (
                        <p className="text-gray-400 py-1">No Peshgi history yet.</p>
                      ) : (
                        person.entries.slice(0, 15).map((adv) => (
                          <div key={adv.id} className="flex items-center justify-between gap-2 py-1">
                            <div className="min-w-0">
                              <span className="font-semibold text-gray-800">
                                {adv.isCarryForward ? 'Oper Ke Paise (Carry-Forward)' : adv.note || 'Peshgi'}
                              </span>
                              <span className="ms-2 text-[11px] text-gray-400 tabular-nums">
                                {adv.dateKey}
                              </span>
                              <span
                                className={`ms-2 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  adv.settledId
                                    ? 'bg-emerald-50 text-[#1B7F4B]'
                                    : adv.isCarryForward
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {adv.settledId ? 'Settled' : 'Open'}
                              </span>
                            </div>
                            <span className="font-bold text-gray-900 tabular-nums">
                              {formatRs(adv.amount)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. STAFF / WORKERS UDHAAR & SALARY */}
      {subView === 'staff_workers' && (
        <div className="space-y-3" data-testid="udhaar-staff-workers">
          {staffLedgers.length === 0 ? (
            <p className="py-8 text-center text-xs text-gray-500">
              No staff workers added yet. Add workers in the Team &amp; Peshgi tab.
            </p>
          ) : (
            <div className="divide-y divide-gray-100">
              {staffLedgers.map(({ worker, entries, openPeshgiTotal }) => {
                const isPeshgiOpen = peshgiTargetKey === `staff:${worker.id}`;
                const isPayOpen = paySalaryWorkerId === worker.id;
                return (
                  <div key={worker.id} className="py-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-extrabold text-gray-900">
                            {worker.personName}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 text-[10px] font-bold">
                            {worker.payCycle || 'monthly'} · {formatRs(worker.sharePercentOrSalary)}
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-500">
                          {entries.length} Peshgi record{entries.length === 1 ? '' : 's'}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-end me-1">
                          <p className="text-[10px] font-semibold uppercase text-gray-400">
                            Open Peshgi
                          </p>
                          <p
                            className={`text-sm font-extrabold tabular-nums ${
                              openPeshgiTotal > 0 ? 'text-amber-700' : 'text-[#1B7F4B]'
                            }`}
                          >
                            {formatRs(openPeshgiTotal)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setPeshgiTargetKey(isPeshgiOpen ? null : `staff:${worker.id}`);
                            setPaySalaryWorkerId(null);
                            setQuickPeshgiAmount('');
                            setQuickPeshgiMethod('cash');
                            setQuickPeshgiNote('');
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold"
                        >
                          + Peshgi
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPaySalaryWorkerId(isPayOpen ? null : worker.id);
                            setPeshgiTargetKey(null);
                            setPaySalaryGross(String(worker.sharePercentOrSalary));
                            setPaySalaryNote('');
                          }}
                          className="px-3 py-1.5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
                        >
                          Pay Salary
                        </button>
                      </div>
                    </div>

                    {isPeshgiOpen && (
                      <div className="p-3 rounded-xl bg-amber-50/70 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                              Peshgi Amount (Rs.)
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={quickPeshgiAmount}
                              onChange={(e) => setQuickPeshgiAmount(e.target.value)}
                              className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                            />
                          </div>
                          <ChannelPillToggle
                            value={quickPeshgiMethod}
                            onChange={setQuickPeshgiMethod}
                            label="Paid From"
                          />
                          <div>
                            <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                              Note
                            </label>
                            <input
                              type="text"
                              value={quickPeshgiNote}
                              onChange={(e) => setQuickPeshgiNote(e.target.value)}
                              placeholder="Advance..."
                              className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-xs"
                            />
                          </div>
                        </div>
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() =>
                              void handleGiveQuickPeshgi({
                                personId: worker.id,
                                personName: worker.personName,
                                role: 'staff',
                              })
                            }
                            className="h-9 px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
                          >
                            Save Peshgi
                          </button>
                          <button
                            type="button"
                            onClick={() => setPeshgiTargetKey(null)}
                            className="h-9 px-3 rounded-xl bg-white text-gray-600 text-xs font-semibold"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {isPayOpen && (
                      <div className="p-3 rounded-xl bg-emerald-50/70 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                              Gross Salary (Rs.)
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={paySalaryGross}
                              onChange={(e) => setPaySalaryGross(e.target.value)}
                              className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                              Note
                            </label>
                            <input
                              type="text"
                              value={paySalaryNote}
                              onChange={(e) => setPaySalaryNote(e.target.value)}
                              placeholder="Salary payout..."
                              className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-xs"
                            />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                          <span>
                            Net Cash after {formatRs(openPeshgiTotal)} Peshgi:{' '}
                            <strong className="text-[#1B7F4B]">
                              {formatRs(
                                Math.max(0, Math.round(Number(paySalaryGross || 0)) - openPeshgiTotal)
                              )}
                            </strong>
                          </span>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleQuickPaySalary(worker)}
                              className="h-9 px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
                            >
                              Confirm Salary
                            </button>
                            <button
                              type="button"
                              onClick={() => setPaySalaryWorkerId(null)}
                              className="h-9 px-3 rounded-xl bg-white text-gray-600 text-xs font-semibold"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
