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
  deleteCustomerCredit,
  recomputeAndSaveDailySummary,
  recordCustomerVasooli,
  recordSupplierPayment,
  saveCustomerCredit,
} from '../../../lib/apiService';
import type {
  CustomerCredit,
  CustomerCreditPayment,
  Purchase,
  Supplier,
  SupplierPayment,
  UdhaarChannel,
} from '../../../types';
import { calculateRemainingUdhaar, formatRs, groupCustomerUdhaarKhatas } from '../../../utils/calculations';
import { VisibleDateField } from '../AdminSalesProfit';

export interface KhataUdhaarTabProps {
  todayKey: string;
  customerCredits: CustomerCredit[];
  creditPayments: CustomerCreditPayment[];
  suppliers: Supplier[];
  purchases: Purchase[];
  supplierPayments: SupplierPayment[];
  onRefresh: (statusMessage?: string) => Promise<void>;
  onError: (msg: string) => void;
}

export const KhataUdhaarTab: React.FC<KhataUdhaarTabProps> = ({
  todayKey,
  customerCredits,
  creditPayments,
  suppliers,
  purchases,
  supplierPayments,
  onRefresh,
  onError,
}) => {
  const [subView, setSubView] = useState<'customers' | 'suppliers'>('customers');
  const [saving, setSaving] = useState(false);

  // Customer Udhaar state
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
  const [vasooliNote, setVasooliNote] = useState('');

  // Mandi Supplier Khata state
  const [supplierSearch, setSupplierSearch] = useState('');
  const [expandedSupplierId, setExpandedSupplierId] = useState<string | null>(null);
  const [paySupplierId, setPaySupplierId] = useState<string | null>(null);
  const [paySupAmount, setPaySupAmount] = useState('');
  const [paySupDate, setPaySupDate] = useState(todayKey);
  const [paySupNote, setPaySupNote] = useState('');

  const allCustomerLedgers = useMemo(
    () => groupCustomerUdhaarKhatas(customerCredits, creditPayments),
    [customerCredits, creditPayments]
  );

  const filteredCustomerLedgers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return allCustomerLedgers;
    return allCustomerLedgers.filter(
      (c) =>
        c.customerName.toLowerCase().includes(q) ||
        c.customerPhone.toLowerCase().includes(q)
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
        note: vasooliNote.trim() || 'Udhaar Vasooli',
      });
      setVasooliTargetKey(null);
      setVasooliAmount('');
      setVasooliNote('');
      await onRefresh(`Vasooli recorded (${customerName} · ${formatRs(amt)}).`);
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
        note: paySupNote.trim() || 'Supplier Udhaar Payment',
      });
      void recomputeAndSaveDailySummary(paySupDate || todayKey).catch(() => {});
      setPaySupplierId(null);
      setPaySupAmount('');
      setPaySupNote('');
      await onRefresh(`Paid ${formatRs(amt)} to ${supName}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to record supplier payment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="khata-udhaar-tab">
      {/* Sub-view Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-100">
        <div className="inline-flex rounded-xl bg-gray-100 p-0.5" role="tablist" aria-label="Udhaar ledger type">
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'customers'}
            onClick={() => setSubView('customers')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
              subView === 'customers' ? 'bg-white text-gray-900' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Customer Udhaar ({allCustomerLedgers.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'suppliers'}
            onClick={() => setSubView('suppliers')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
              subView === 'suppliers' ? 'bg-white text-gray-900' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Mandi Suppliers ({supplierLedgers.length})
          </button>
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

      {/* CUSTOMER UDHAAR SECTION */}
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

          {/* Live Search Customers Input */}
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
                      <div className="p-3 rounded-xl bg-emerald-50/60 flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
                        <div className="flex-1">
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
                        <div className="sm:w-36">
                          <span className="block text-[11px] font-semibold text-gray-700 mb-1">Date</span>
                          <VisibleDateField
                            ariaLabel={`Vasooli date for ${ledger.customerName}`}
                            value={vasooliDate}
                            placeholder="Date"
                            onChange={(v) => v && setVasooliDate(v)}
                          />
                        </div>
                        <div className="flex-1">
                          <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                            Note
                          </label>
                          <input
                            type="text"
                            value={vasooliNote}
                            onChange={(e) => setVasooliNote(e.target.value)}
                            placeholder="Cash / EasyPaisa..."
                            className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                          />
                        </div>
                        <div className="flex gap-1.5">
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

      {/* MANDI SUPPLIER KHATA SECTION */}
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
                      <div className="p-3 rounded-xl bg-rose-50/60 flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
                        <div className="flex-1">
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
                        <div className="sm:w-36">
                          <span className="block text-[11px] font-semibold text-gray-700 mb-1">Date</span>
                          <VisibleDateField
                            ariaLabel={`Payment date for ${sup.name}`}
                            value={paySupDate}
                            placeholder="Date"
                            onChange={(v) => v && setPaySupDate(v)}
                          />
                        </div>
                        <div className="flex-1">
                          <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                            Note
                          </label>
                          <input
                            type="text"
                            value={paySupNote}
                            onChange={(e) => setPaySupNote(e.target.value)}
                            placeholder="Cash / Bank transfer..."
                            className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                          />
                        </div>
                        <div className="flex gap-1.5">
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
                    )}

                    {isExpanded && (
                      <div className="ps-3 border-s-2 border-gray-100 space-y-1.5 text-xs">
                        {sup.purchases.map((pur) => (
                          <div key={pur.id} className="flex items-center justify-between gap-2 py-1">
                            <div>
                              <span className="font-semibold text-gray-800">{pur.vegetableName || pur.note || 'Mandi Maal'}</span>
                              <span className="ms-2 text-[11px] text-gray-400 tabular-nums">{pur.dateKey}</span>
                            </div>
                            <span className="tabular-nums text-gray-700">
                              Bill <strong>{formatRs(pur.totalAmount)}</strong> · Paid {formatRs(pur.amountPaidNow)}
                            </span>
                          </div>
                        ))}
                        {sup.payments.map((pay) => (
                          <div key={pay.id} className="flex items-center justify-between gap-2 py-1 text-[#1B7F4B]">
                            <div>
                              <span className="font-semibold">Udhaar Paid · {pay.note || 'Payment'}</span>
                              <span className="ms-2 text-[11px] text-gray-400 tabular-nums">{pay.dateKey}</span>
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
    </div>
  );
};
