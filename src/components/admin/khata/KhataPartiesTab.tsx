import React, { useMemo, useState } from 'react';
import { ChevronRight, MessageCircle, Search, UserPlus } from 'lucide-react';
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
  normalizeCustomerKhataKey,
} from '../../../utils/calculations';
import { formatRs, formatShortDate } from '../../../utils/labels';
import { saveCustomerCredit, saveSupplier } from '../../../lib/apiService';
import { KhataPartyLedgerView, type SelectedParty } from './KhataPartyLedgerView';
import { FlatBottomSheet } from '../../ui/FlatBottomSheet';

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
  return normalizeCustomerKhataKey(phone, name);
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

  // Add party bottom sheet state (Page 8)
  const [newPartyType, setNewPartyType] = useState<'customer' | 'supplier'>('customer');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newOpeningAmt, setNewOpeningAmt] = useState('');
  const [newAddress, setNewAddress] = useState('');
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

  const handleAddParty = async () => {
    if (!newName.trim()) {
      setAddError('Party name is required.');
      return;
    }
    setSavingNew(true);
    setAddError('');
    try {
      const opening = Math.max(0, Math.round(Number(newOpeningAmt) || 0));
      if (newPartyType === 'customer') {
        const id = `cc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const walkInIdentifier = `walkin_${id.slice(-10)}`;
        const combinedNote = [newAddress.trim(), newNote.trim()].filter(Boolean).join(' · ') || 'Opening Credit';
        await saveCustomerCredit(id, {
          customerName: newName.trim(),
          customerPhone: newPhone.trim() || walkInIdentifier,
          channel: 'offline_dukaan',
          amountDue: opening,
          amountPaid: 0,
          balance: opening,
          note: combinedNote,
          dateKey: today,
        });
        setPartyKind('customers');
      } else {
        const id = `sup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await saveSupplier(id, {
          name: newName.trim(),
          phone: newPhone.trim(),
          mandiLocation: newAddress.trim(),
          totalBought: opening,
          totalPaid: 0,
          balance: opening,
        });
        setPartyKind('suppliers');
      }
      setNewName('');
      setNewPhone('');
      setNewOpeningAmt('');
      setNewAddress('');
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
      {/* Top 2-Column Flat Summary Strip (You Will Get vs You Will Give) */}
      <div className="grid grid-cols-2 divide-x divide-[#E5E7EB] border-b border-[#E5E7EB]">
        <button
          type="button"
          onClick={() => {
            setPartyKind('customers');
            setFilter('receivable');
          }}
          className="px-4 sm:px-6 py-4 text-left transition hover:bg-[#E8F5EE]/30"
        >
          <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
            You Will Get
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-extrabold text-[#0D6E3E] tabular-nums">
            {formatRs(totalToReceive)}
          </p>
          <p className="mt-0.5 text-[11px] text-gray-500">
            {customerParties.filter((c) => c.balance > 0).length} customers
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setPartyKind('suppliers');
            setFilter('payable');
          }}
          className="px-4 sm:px-6 py-4 text-left transition hover:bg-red-50/30"
        >
          <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
            You Will Give
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-extrabold text-[#C62828] tabular-nums">
            {formatRs(totalToPay)}
          </p>
          <p className="mt-0.5 text-[11px] text-gray-500">
            {supplierRows.filter((s) => s.supplier.balance > 0).length} suppliers
          </p>
        </button>
      </div>

      {/* Customers / Suppliers Flat Underline Toggle + Add Party CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 py-3 border-b border-[#E5E7EB]">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => {
              setPartyKind('customers');
              setFilter('all');
            }}
            className={`pb-1 text-xs sm:text-sm font-bold border-b-2 transition ${
              partyKind === 'customers'
                ? 'border-[#0D6E3E] text-[#0D6E3E]'
                : 'border-transparent text-gray-500 hover:text-gray-900'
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
            className={`pb-1 text-xs sm:text-sm font-bold border-b-2 transition ${
              partyKind === 'suppliers'
                ? 'border-[#0D6E3E] text-[#0D6E3E]'
                : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            Suppliers ({supplierRows.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setNewPartyType(partyKind === 'suppliers' ? 'supplier' : 'customer');
            setShowAddModal(true);
            setAddError('');
          }}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#0D6E3E] hover:bg-[#0A5A32] px-4 py-1.5 text-xs font-bold text-white"
        >
          <UserPlus className="h-3.5 w-3.5" />
          + Add Party
        </button>
      </div>

      {/* Hairline Search + Filter Pills */}
      <div className="px-4 sm:px-6 py-3 space-y-2.5 border-b border-[#E5E7EB]">
        <div className="flex items-center border-b border-[#E5E7EB] pb-1">
          <Search className="h-4 w-4 text-gray-400 shrink-0 me-2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or phone..."
            className="w-full py-1.5 bg-transparent text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none"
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
              className={`min-h-[30px] rounded-full px-3 py-1 text-xs font-semibold transition ${
                filter === chip.id
                  ? 'bg-[#E8F5EE] text-[#0D6E3E]'
                  : 'border border-[#E5E7EB] text-gray-600 hover:border-gray-400'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Flat Hairline Party List */}
      <div className="divide-y divide-[#E5E7EB]">
        {partyKind === 'customers' ? (
          filteredCustomers.length === 0 ? (
            <div className="px-4 sm:px-6 py-10 text-center text-sm text-gray-500">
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
                  className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 transition"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedPartyRef({ kind: 'customer', id: c.key })}
                    className="flex flex-1 items-center gap-3 text-left min-w-0"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E8F5EE] text-xs font-extrabold text-[#0D6E3E]">
                      {initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-bold text-gray-900">{c.name}</p>
                        {c.isOverdue && (
                          <span className="shrink-0 text-[10px] font-bold text-[#C62828]">
                            15d+
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-gray-500 tabular-nums">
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
                          c.balance > 0 ? 'text-[#0D6E3E]' : 'text-gray-500'
                        }`}
                      >
                        {formatRs(c.balance)}
                      </p>
                      <p className="text-[10px] font-medium text-gray-400">
                        {c.balance > 0 ? 'To Receive' : 'Settled'}
                      </p>
                    </button>

                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E8F5EE] text-[#0D6E3E] hover:bg-[#d6ede0]"
                        title="Send WhatsApp Reminder"
                        aria-label={`WhatsApp reminder for ${c.name}`}
                      >
                        <MessageCircle className="h-4 w-4" />
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => setSelectedPartyRef({ kind: 'customer', id: c.key })}
                      className="text-gray-300 hover:text-gray-600"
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
          <div className="px-4 sm:px-6 py-10 text-center text-sm text-gray-500">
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
                className="flex w-full items-center justify-between gap-2 px-4 sm:px-6 py-3.5 text-left transition"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-xs font-extrabold text-[#C62828]">
                    {initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-bold text-gray-900">{r.supplier.name}</p>
                      {r.isOverdue && (
                        <span className="shrink-0 text-[10px] font-bold text-[#C62828]">15d+</span>
                      )}
                    </div>
                    <p className="truncate text-xs text-gray-500 tabular-nums">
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
                          ? 'text-[#C62828]'
                          : bal < 0
                          ? 'text-[#0D6E3E]'
                          : 'text-gray-500'
                      }`}
                    >
                      {formatRs(Math.abs(bal))}
                    </p>
                    <p className="text-[10px] font-medium text-gray-400">
                      {bal > 0 ? 'To Pay' : bal < 0 ? 'Advance' : 'Settled'}
                    </p>
                  </div>
                  <ChevronRight className="h-5 w-5 text-gray-300" />
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Add New Party Flat Bottom Sheet (Page 8) */}
      <FlatBottomSheet
        open={showAddModal}
        title="Add New Party"
        onClose={() => setShowAddModal(false)}
        onSubmit={handleAddParty}
        submitLabel={newPartyType === 'customer' ? 'Save Customer' : 'Save Supplier'}
        saving={savingNew}
      >
        <div className="space-y-4">
          {addError && (
            <div className="border-l-2 border-[#C62828] pl-3 py-1 text-xs font-semibold text-[#C62828]">
              {addError}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-2">
              Party Type
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setNewPartyType('customer')}
                className={`min-h-[38px] rounded-full text-xs font-bold transition ${
                  newPartyType === 'customer'
                    ? 'bg-[#E8F5EE] text-[#0D6E3E] border border-[#0D6E3E]'
                    : 'border border-[#E5E7EB] text-gray-600'
                }`}
              >
                Customer (To Receive)
              </button>
              <button
                type="button"
                onClick={() => setNewPartyType('supplier')}
                className={`min-h-[38px] rounded-full text-xs font-bold transition ${
                  newPartyType === 'supplier'
                    ? 'bg-[#E8F5EE] text-[#0D6E3E] border border-[#0D6E3E]'
                    : 'border border-[#E5E7EB] text-gray-600'
                }`}
              >
                Supplier (To Pay)
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              Full Name *
            </label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={newPartyType === 'customer' ? 'e.g. Haji Rashid' : 'e.g. Bashir Mandi Supplier'}
              className="flat-input"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                Phone (WhatsApp)
              </label>
              <input
                type="tel"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="03001234567"
                className="flat-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                Opening Balance (Rs)
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={newOpeningAmt}
                onChange={(e) => setNewOpeningAmt(e.target.value)}
                placeholder="0"
                className="flat-input tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              Shop / Mandi Address (Optional)
            </label>
            <input
              type="text"
              value={newAddress}
              onChange={(e) => setNewAddress(e.target.value)}
              placeholder="e.g. Sabzi Mandi Stall #12, Arifwala"
              className="flat-input"
            />
          </div>

          {newPartyType === 'customer' && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                Notes (Optional)
              </label>
              <input
                type="text"
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="Optional note..."
                className="flat-input"
              />
            </div>
          )}
        </div>
      </FlatBottomSheet>
    </div>
  );
};

