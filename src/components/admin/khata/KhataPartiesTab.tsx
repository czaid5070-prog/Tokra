import React, { useMemo, useState } from 'react';
import { ChevronRight, MessageCircle, Plus, Search, UserPlus, X } from 'lucide-react';
import type {
  CustomerCredit,
  CustomerCreditPayment,
  Purchase,
  Supplier,
  SupplierPayment,
} from '../../../types';
import {
  buildWhatsAppUdhaarReminderUrl,
  getTodayDateKey,
  isPuranaUdhaar,
  isWalkInCustomerPhone,
} from '../../../utils/calculations';
import { formatRs, formatShortDate } from '../../../utils/labels';
import { saveCustomerCredit, saveSupplier } from '../../../lib/apiService';
import { KhataPartyLedgerView, type SelectedParty } from './KhataPartyLedgerView';

interface KhataPartiesTabProps {
  credits: CustomerCredit[];
  creditPayments: CustomerCreditPayment[];
  suppliers: Supplier[];
  purchases: Purchase[];
  supplierPayments: SupplierPayment[];
  onRefresh: () => Promise<void>;
}

type PartyKind = 'customers' | 'suppliers';
type PartyFilter = 'all' | 'receivable' | 'payable' | 'overdue';

interface CustomerPartyRow {
  key: string;
  name: string;
  phone: string;
  balance: number;
  lastDateKey: string;
  oldestPendingDateKey: string;
  isOverdue: boolean;
  credits: CustomerCredit[];
  payments: CustomerCreditPayment[];
}

function normalizePartyKey(phone: string, name: string): string {
  const trimmed = String(phone || '').trim();
  if (isWalkInCustomerPhone(trimmed)) {
    return `walkin:${trimmed.toLowerCase()}`;
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 7) return digits.slice(-10);
  return String(name || '').trim().toLowerCase();
}

export const KhataPartiesTab: React.FC<KhataPartiesTabProps> = ({
  credits,
  creditPayments,
  suppliers,
  purchases,
  supplierPayments,
  onRefresh,
}) => {
  const today = getTodayDateKey();
  const [partyKind, setPartyKind] = useState<PartyKind>('customers');
  const [filter, setFilter] = useState<PartyFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedPartyRef, setSelectedPartyRef] = useState<{ kind: 'customer' | 'supplier'; id: string } | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);

  // Add party modal state
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newOpeningAmt, setNewOpeningAmt] = useState('');
  const [newNote, setNewNote] = useState('');
  const [savingNew, setSavingNew] = useState(false);
  const [addError, setAddError] = useState('');

  // Group customers cleanly by phone/name
  const customerParties: CustomerPartyRow[] = useMemo(() => {
    const map = new Map<string, CustomerPartyRow>();
    for (const c of credits) {
      const key = normalizePartyKey(c.customerPhone, c.customerName);
      if (!key) continue;
      let row = map.get(key);
      if (!row) {
        row = {
          key,
          name: c.customerName,
          phone: c.customerPhone,
          balance: 0,
          lastDateKey: c.dateKey,
          oldestPendingDateKey: '',
          isOverdue: false,
          credits: [],
          payments: [],
        };
        map.set(key, row);
      }
      row.credits.push(c);
      row.balance += Math.max(0, Math.round(c.balance));
      if (c.dateKey > row.lastDateKey) row.lastDateKey = c.dateKey;
      if (c.balance > 0) {
        if (!row.oldestPendingDateKey || c.dateKey < row.oldestPendingDateKey) {
          row.oldestPendingDateKey = c.dateKey;
        }
      }
    }
    for (const p of creditPayments) {
      const key = normalizePartyKey(p.customerPhone, p.customerName);
      const row = map.get(key);
      if (row) {
        row.payments.push(p);
        if (p.dateKey > row.lastDateKey) row.lastDateKey = p.dateKey;
      }
    }
    return Array.from(map.values())
      .map((r) => ({
        ...r,
        isOverdue: r.balance > 0 && isPuranaUdhaar(r.oldestPendingDateKey, today),
      }))
      .sort((a, b) => b.balance - a.balance || b.lastDateKey.localeCompare(a.lastDateKey));
  }, [credits, creditPayments, today]);

  const supplierRows = useMemo(() => {
    return suppliers
      .map((s) => {
        const sPurchases = purchases.filter((p) => p.supplierId === s.id);
        const sPayments = supplierPayments.filter((p) => p.supplierId === s.id);
        const allDates = [
          ...sPurchases.map((p) => p.dateKey),
          ...sPayments.map((p) => p.dateKey),
        ].sort();
        const lastDateKey = allDates[allDates.length - 1] || '';
        const oldestDateKey = sPurchases.length > 0 ? sPurchases[sPurchases.length - 1].dateKey : '';
        return {
          supplier: s,
          purchases: sPurchases,
          payments: sPayments,
          lastDateKey,
          isOverdue: s.balance > 0 && isPuranaUdhaar(oldestDateKey, today),
        };
      })
      .sort((a, b) => b.supplier.balance - a.supplier.balance || a.supplier.name.localeCompare(b.supplier.name));
  }, [suppliers, purchases, supplierPayments, today]);

  const totalToReceive = useMemo(
    () => customerParties.reduce((s, c) => s + Math.max(0, c.balance), 0),
    [customerParties]
  );
  const totalToPay = useMemo(
    () => supplierRows.reduce((s, r) => s + Math.max(0, Math.round(r.supplier.balance)), 0),
    [supplierRows]
  );

  const activeParty: SelectedParty | null = useMemo(() => {
    if (!selectedPartyRef) return null;
    if (selectedPartyRef.kind === 'customer') {
      const found = customerParties.find((c) => c.key === selectedPartyRef.id);
      if (!found) return null;
      return {
        kind: 'customer',
        key: found.key,
        name: found.name,
        phone: found.phone,
        credits: found.credits,
        payments: found.payments,
      };
    }
    const found = supplierRows.find((r) => r.supplier.id === selectedPartyRef.id);
    if (!found) return null;
    return {
      kind: 'supplier',
      supplier: found.supplier,
      purchases: found.purchases,
      payments: found.payments,
    };
  }, [selectedPartyRef, customerParties, supplierRows]);

  if (activeParty) {
    return (
      <KhataPartyLedgerView
        party={activeParty}
        onBack={() => setSelectedPartyRef(null)}
        onSaved={onRefresh}
      />
    );
  }

  const q = search.trim().toLowerCase();

  const filteredCustomers = customerParties.filter((c) => {
    if (q && !c.name.toLowerCase().includes(q) && !c.phone.toLowerCase().includes(q)) {
      return false;
    }
    if (filter === 'receivable') return c.balance > 0;
    if (filter === 'payable') return c.balance < 0;
    if (filter === 'overdue') return c.isOverdue;
    return true;
  });

  const filteredSuppliers = supplierRows.filter((r) => {
    if (q && !r.supplier.name.toLowerCase().includes(q) && !r.supplier.phone.toLowerCase().includes(q)) {
      return false;
    }
    if (filter === 'receivable') return r.supplier.balance < 0;
    if (filter === 'payable') return r.supplier.balance > 0;
    if (filter === 'overdue') return r.isOverdue;
    return true;
  });

  const handleAddParty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setAddError('Party name is required.');
      return;
    }
    setSavingNew(true);
    setAddError('');
    try {
      if (partyKind === 'customers') {
        const opening = Math.max(0, Math.round(Number(newOpeningAmt) || 0));
        const id = `cc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const walkInIdentifier = `walkin_${id.slice(-10)}`;
        await saveCustomerCredit(id, {
          customerName: newName.trim(),
          customerPhone: newPhone.trim() || walkInIdentifier,
          channel: 'offline_dukaan',
          amountDue: opening,
          amountPaid: 0,
          balance: opening,
          note: newNote.trim() || 'Opening Credit',
          dateKey: today,
        });
      } else {
        const id = `sup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const opening = Math.max(0, Math.round(Number(newOpeningAmt) || 0));
        await saveSupplier(id, {
          name: newName.trim(),
          phone: newPhone.trim(),
          mandiLocation: '',
          totalBought: opening,
          totalPaid: 0,
          balance: opening,
        });
      }
      setNewName('');
      setNewPhone('');
      setNewOpeningAmt('');
      setNewNote('');
      setShowAddModal(false);
      await onRefresh();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to add party.');
    } finally {
      setSavingNew(false);
    }
  };

  return (
    <div className="bg-white">
      {/* Top 2-Column Flat Summary Strip (To Receive vs To Pay) */}
      <div className="grid grid-cols-2 divide-x divide-gray-100 border-b border-gray-100">
        <button
          type="button"
          onClick={() => {
            setPartyKind('customers');
            setFilter('receivable');
          }}
          className="px-4 sm:px-6 py-4 text-left transition hover:bg-gray-50/70"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            To Receive (Customers)
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-extrabold text-[#16A34A] tabular-nums">
            {formatRs(totalToReceive)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {customerParties.filter((c) => c.balance > 0).length} customers
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setPartyKind('suppliers');
            setFilter('payable');
          }}
          className="px-4 sm:px-6 py-4 text-left transition hover:bg-gray-50/70"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            To Pay (Suppliers)
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-extrabold text-[#DC2626] tabular-nums">
            {formatRs(totalToPay)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {supplierRows.filter((s) => s.supplier.balance > 0).length} suppliers
          </p>
        </button>
      </div>

      {/* Customers / Suppliers Toggle + Add Party CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 py-3 border-b border-gray-100">
        <div className="inline-flex rounded-lg bg-gray-100 p-1">
          <button
            type="button"
            onClick={() => {
              setPartyKind('customers');
              setFilter('all');
            }}
            className={`min-h-[36px] rounded-md px-3.5 py-1.5 text-xs font-bold transition ${
              partyKind === 'customers'
                ? 'bg-white text-slate-900'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Customers ({customerParties.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setPartyKind('suppliers');
              setFilter('all');
            }}
            className={`min-h-[36px] rounded-md px-3.5 py-1.5 text-xs font-bold transition ${
              partyKind === 'suppliers'
                ? 'bg-white text-slate-900'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Suppliers ({supplierRows.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowAddModal(true);
            setAddError('');
          }}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
        >
          <UserPlus className="h-4 w-4" />
          {partyKind === 'customers' ? 'Add Customer' : 'Add Supplier'}
        </button>
      </div>

      {/* Search + Quick Filter Row */}
      <div className="px-4 sm:px-6 py-3 space-y-2.5 border-b border-gray-100">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or phone..."
            className="w-full rounded-lg bg-gray-100 py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#16A34A]"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'receivable', label: 'To Receive' },
              { id: 'payable', label: 'To Pay' },
              { id: 'overdue', label: '15d+ Overdue' },
            ] as const
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilter(chip.id)}
              className={`min-h-[32px] rounded-lg px-3 py-1 text-xs font-semibold transition ${
                filter === chip.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-gray-100 text-slate-600 hover:bg-gray-200'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Flat Hairline Party List */}
      <div className="divide-y divide-gray-100">
        {partyKind === 'customers' ? (
          filteredCustomers.length === 0 ? (
            <div className="px-4 sm:px-6 py-10 text-center text-sm text-slate-500">
              No matching customer accounts found.
            </div>
          ) : (
            filteredCustomers.map((c) => {
              const isWalkIn = isWalkInCustomerPhone(c.phone);
              const waUrl =
                c.balance > 0 && c.phone && !isWalkIn
                  ? buildWhatsAppUdhaarReminderUrl({
                      customerName: c.name,
                      phone: c.phone,
                      pendingAmount: c.balance,
                    })
                  : '';
              const initials = c.name.trim().slice(0, 2).toUpperCase() || 'CU';
              return (
                <div
                  key={c.key}
                  className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 hover:bg-gray-50/70 transition"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedPartyRef({ kind: 'customer', id: c.key })}
                    className="flex flex-1 items-center gap-3 text-left min-w-0"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-xs font-extrabold text-[#16A34A]">
                      {initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-bold text-slate-900">{c.name}</p>
                        {c.isOverdue && (
                          <span className="shrink-0 text-[10px] font-bold text-[#DC2626]">
                            15d+
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-slate-500 tabular-nums">
                        {isWalkIn ? 'Walk-in (no phone)' : c.phone || 'No phone'}
                        {c.lastDateKey ? ` · ${formatShortDate(c.lastDateKey)}` : ''}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedPartyRef({ kind: 'customer', id: c.key })}
                      className="text-right"
                    >
                      <p
                        className={`text-sm sm:text-base font-extrabold tabular-nums ${
                          c.balance > 0 ? 'text-[#16A34A]' : 'text-slate-500'
                        }`}
                      >
                        {formatRs(c.balance)}
                      </p>
                      <p className="text-[10px] font-medium text-slate-400">
                        {c.balance > 0 ? 'To Receive' : 'Settled'}
                      </p>
                    </button>

                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-[#16A34A] hover:bg-emerald-100"
                        title="Send WhatsApp Reminder"
                        aria-label={`WhatsApp reminder for ${c.name}`}
                      >
                        <MessageCircle className="h-4 w-4" />
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => setSelectedPartyRef({ kind: 'customer', id: c.key })}
                      className="text-slate-300 hover:text-slate-600"
                      aria-label={`Open ${c.name} ledger`}
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              );
            })
          )
        ) : filteredSuppliers.length === 0 ? (
          <div className="px-4 sm:px-6 py-10 text-center text-sm text-slate-500">
            No matching Mandi suppliers found.
          </div>
        ) : (
          filteredSuppliers.map((r) => {
            const bal = Math.round(r.supplier.balance);
            const initials = r.supplier.name.trim().slice(0, 2).toUpperCase() || 'SP';
            return (
              <button
                key={r.supplier.id}
                type="button"
                onClick={() => setSelectedPartyRef({ kind: 'supplier', id: r.supplier.id })}
                className="flex w-full items-center justify-between gap-2 px-4 sm:px-6 py-3.5 text-left hover:bg-gray-50/70 transition"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-xs font-extrabold text-[#DC2626]">
                    {initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-bold text-slate-900">{r.supplier.name}</p>
                      {r.isOverdue && (
                        <span className="shrink-0 text-[10px] font-bold text-[#DC2626]">15d+</span>
                      )}
                    </div>
                    <p className="truncate text-xs text-slate-500 tabular-nums">
                      {r.supplier.phone || 'Mandi Supplier'}
                      {r.lastDateKey ? ` · ${formatShortDate(r.lastDateKey)}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <p
                      className={`text-sm sm:text-base font-extrabold tabular-nums ${
                        bal > 0
                          ? 'text-[#DC2626]'
                          : bal < 0
                          ? 'text-[#16A34A]'
                          : 'text-slate-500'
                      }`}
                    >
                      {formatRs(Math.abs(bal))}
                    </p>
                    <p className="text-[10px] font-medium text-slate-400">
                      {bal > 0 ? 'To Pay' : bal < 0 ? 'Advance' : 'Settled'}
                    </p>
                  </div>
                  <ChevronRight className="h-5 w-5 text-slate-300" />
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Add Customer / Supplier Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <form
            onSubmit={handleAddParty}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-base font-extrabold text-slate-900">
                {partyKind === 'customers' ? 'Add Customer Account' : 'Add Mandi Supplier'}
              </h4>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {addError && (
              <div className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-medium text-[#DC2626]">
                {addError}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={partyKind === 'customers' ? 'e.g. Haji Rashid' : 'e.g. Bashir Mandi Supplier'}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#16A34A] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Phone (WhatsApp)
                </label>
                <input
                  type="tel"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="03001234567"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums focus:border-[#16A34A] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Opening Balance (Rs)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={newOpeningAmt}
                  onChange={(e) => setNewOpeningAmt(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums focus:border-[#16A34A] focus:outline-none"
                />
              </div>
            </div>

            {partyKind === 'customers' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Note</label>
                <input
                  type="text"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder="Optional note..."
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#16A34A] focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={savingNew}
              className="flex w-full min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-[#16A34A] py-3 text-sm font-bold text-white hover:bg-green-700 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {savingNew ? 'Saving...' : partyKind === 'customers' ? 'Add Customer' : 'Add Supplier'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
