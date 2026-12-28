import React, { useMemo, useState } from 'react';
import { Banknote, Check, FileText, MessageCircle, Plus, Search } from 'lucide-react';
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
import { formatRs } from '../../../utils/labels';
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

type PartyKindTab = 'all' | 'suppliers' | 'customers';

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

type UnifiedPartyRow =
  | {
      kind: 'supplier';
      id: string;
      name: string;
      phone: string;
      balance: number;
      lastDateKey: string;
      isOverdue: boolean;
    }
  | {
      kind: 'customer';
      id: string;
      name: string;
      phone: string;
      balance: number;
      lastDateKey: string;
      isOverdue: boolean;
    };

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
  const [partyTab, setPartyTab] = useState<PartyKindTab>('all');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedPartyRef, setSelectedPartyRef] = useState<{
    kind: 'customer' | 'supplier';
    id: string;
    initialDrawerSide?: 'gave' | 'got' | null;
  } | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [recentPartyName, setRecentPartyName] = useState<string | null>(null);

  // Add New Party bottom sheet state (Page 8)
  const [newPartyType, setNewPartyType] = useState<'customer' | 'supplier'>('customer');
  const [newBalanceType, setNewBalanceType] = useState<'receivable' | 'payable'>('receivable');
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

  const overdueCount = useMemo(
    () =>
      customerParties.filter((c) => c.isOverdue).length +
      supplierRows.filter((s) => s.isOverdue).length,
    [customerParties, supplierRows]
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
        initialDrawerSide={selectedPartyRef?.initialDrawerSide ?? null}
        onBack={() => setSelectedPartyRef(null)}
        onSaved={onRefresh}
      />
    );
  }

  const q = search.trim().toLowerCase();

  const unifiedRows: UnifiedPartyRow[] = [
    ...(partyTab === 'all' || partyTab === 'suppliers'
      ? supplierRows.map((r) => ({
          kind: 'supplier' as const,
          id: r.supplier.id,
          name: r.supplier.name,
          phone: r.supplier.phone,
          balance: Math.round(r.supplier.balance),
          lastDateKey: r.lastDateKey,
          isOverdue: r.isOverdue,
        }))
      : []),
    ...(partyTab === 'all' || partyTab === 'customers'
      ? customerParties.map((c) => ({
          kind: 'customer' as const,
          id: c.key,
          name: c.name,
          phone: c.phone,
          balance: c.balance,
          lastDateKey: c.lastDateKey,
          isOverdue: c.isOverdue,
        }))
      : []),
  ]
    .filter((row) => {
      if (q && !row.name.toLowerCase().includes(q) && !row.phone.toLowerCase().includes(q)) {
        return false;
      }
      if (onlyOverdue && !row.isOverdue) return false;
      return true;
    })
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance) || a.name.localeCompare(b.name));

  const openAddPartySheet = () => {
    const defaultType = partyTab === 'suppliers' ? 'supplier' : 'customer';
    setNewPartyType(defaultType);
    setNewBalanceType(defaultType === 'supplier' ? 'payable' : 'receivable');
    setNewName('');
    setNewPhone('');
    setNewOpeningAmt('');
    setNewAddress('');
    setNewNote('');
    setAddError('');
    setShowAddModal(true);
  };

  const handleAddParty = async () => {
    if (!newName.trim()) {
      setAddError('Party / Business Name is required.');
      return;
    }
    setSavingNew(true);
    setAddError('');
    try {
      const opening = Math.max(0, Math.round(Number(newOpeningAmt) || 0));
      if (newPartyType === 'customer') {
        const id = `cc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const walkInIdentifier = `walkin_${id.slice(-10)}`;
        const balTypeNote =
          newBalanceType === 'payable' && opening > 0 ? 'Opening Advance / Payable' : 'Opening Balance';
        const combinedNote =
          [newAddress.trim(), newNote.trim()].filter(Boolean).join(' · ') || balTypeNote;
        await saveCustomerCredit(id, {
          customerName: newName.trim(),
          customerPhone: newPhone.trim() || walkInIdentifier,
          channel: 'offline_dukaan',
          amountDue: newBalanceType === 'receivable' ? opening : 0,
          amountPaid: newBalanceType === 'payable' ? opening : 0,
          balance: newBalanceType === 'receivable' ? opening : 0,
          note: combinedNote,
          dateKey: today,
        });
      } else {
        const id = `sup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const locWithNote = [newAddress.trim(), newNote.trim()].filter(Boolean).join(' · ');
        await saveSupplier(id, {
          name: newName.trim(),
          phone: newPhone.trim(),
          mandiLocation: locWithNote,
          totalBought: newBalanceType === 'payable' ? opening : 0,
          totalPaid: newBalanceType === 'receivable' ? opening : 0,
          balance: newBalanceType === 'payable' ? opening : -opening,
        });
      }
      const addedName = newName.trim().toLowerCase();
      setShowAddModal(false);
      setRecentPartyName(addedName);
      window.setTimeout(() => setRecentPartyName((cur) => (cur === addedName ? null : cur)), 1350);
      await onRefresh();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to add party.');
    } finally {
      setSavingNew(false);
    }
  };

  return (
    <div className="bg-[#F8F6F0]">
      {/* Page 7: Top 2-Column Flat Summary Strip (YOU WILL GET | YOU WILL GIVE) */}
      <div className="grid grid-cols-2 divide-x divide-[#E4DFD3] border-b border-[#E4DFD3]">
        <button
          type="button"
          onClick={() => {
            setPartyTab('customers');
            setOnlyOverdue(false);
          }}
          className="pr-3 sm:pr-6 py-4 text-left transition hover:bg-[#EBF2EC]/25 min-w-0"
        >
          <p className="kpi-label">You Will Get</p>
          <p className="mt-1 kpi-value text-[#2E7D32]">{formatRs(totalToReceive)}</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setPartyTab('suppliers');
            setOnlyOverdue(false);
          }}
          className="pl-3 sm:pl-6 py-4 text-left transition hover:bg-[#F9EFEF] min-w-0"
        >
          <p className="kpi-label">You Will Give</p>
          <p className="mt-1 kpi-value text-[#A63A3A]">{formatRs(totalToPay)}</p>
        </button>
      </div>

      {/* Page 7: Suppliers & Customers Header + Add Party CTA */}
      <div className="flex items-center justify-between gap-3 pt-5 pb-3">
        <h3 className="text-base sm:text-lg font-extrabold text-[#1E2420] tracking-tight truncate">
          Suppliers &amp; Customers
        </h3>
        <button
          type="button"
          onClick={openAddPartySheet}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#2E7D32] hover:bg-[#256628] px-3 sm:px-3.5 py-1.5 text-xs font-bold text-[#F8F6F0] shrink-0 whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Party</span>
        </button>
      </div>

      {/* Page 7: Hairline Search + Scrollable All | Suppliers | Customers Tabs */}
      <div className="pb-2 border-b border-[#E4DFD3]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-4">
          <div className="flex items-center flex-1 min-w-0 py-1">
            <Search className="h-4 w-4 text-[#5B635D] shrink-0 me-2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search mandi, supplier, or customer..."
              aria-label="Search mandi, supplier, or customer"
              className="w-full py-1 bg-transparent text-sm text-[#1E2420] placeholder:text-[#5B635D] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-4 overflow-x-auto whitespace-nowrap no-scrollbar -mb-[9px]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'suppliers', label: 'Suppliers' },
                { id: 'customers', label: 'Customers' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setPartyTab(t.id);
                  setOnlyOverdue(false);
                }}
                className={`shrink-0 pb-2 text-xs sm:text-sm font-semibold border-b-2 transition whitespace-nowrap ${
                  partyTab === t.id && !onlyOverdue
                    ? 'border-[#2E7D32] text-[#1E2420] font-bold'
                    : 'border-transparent text-[#5B635D] hover:text-[#1E2420]'
                }`}
              >
                {t.label}
              </button>
            ))}
            {overdueCount > 0 && (
              <button
                type="button"
                onClick={() => setOnlyOverdue((v) => !v)}
                className={`shrink-0 pb-2 text-xs font-semibold border-b-2 transition whitespace-nowrap ${
                  onlyOverdue
                    ? 'border-[#A63A3A] text-[#A63A3A] font-bold'
                    : 'border-transparent text-[#A63A3A]/80 hover:text-[#A63A3A]'
                }`}
              >
                15d+ ({overdueCount})
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Page 7: Flat Hairline Unified Party Rows (2-col on desktop) */}
      <div>
        {unifiedRows.length === 0 ? (
          <div className="py-12 text-center text-sm text-[#5B635D]">
            No matching suppliers or customers found.
          </div>
        ) : (
          <div className="lg:grid lg:grid-cols-2 lg:gap-x-8">
            {unifiedRows.map((row) => {
              const isSupplier = row.kind === 'supplier';
              const isWalkIn = !isSupplier && isWalkInCustomerPhone(row.phone);
              const waUrl =
                !isSupplier && row.balance > 0 && row.phone && !isWalkIn
                  ? buildWhatsAppUdhaarReminderUrl({
                      customerName: row.name,
                      phone: row.phone,
                      pendingAmount: row.balance,
                    })
                  : '';

              const amountColor = isSupplier
                ? row.balance > 0
                  ? 'text-[#A63A3A]'
                  : row.balance < 0
                  ? 'text-[#2E7D32]'
                  : 'text-[#5B635D]'
                : row.balance > 0
                ? 'text-[#2E7D32]'
                : 'text-[#5B635D]';

              const balanceLabel = isSupplier
                ? row.balance > 0
                  ? 'To Pay'
                  : row.balance < 0
                  ? 'Advance'
                  : 'Settled'
                : row.balance > 0
                ? 'To Receive'
                : 'Settled';

              return (
                <div
                  key={`${row.kind}_${row.id}`}
                  className={`py-4 space-y-2.5 border-b border-[#E4DFD3] ${
                    recentPartyName && row.name.trim().toLowerCase() === recentPartyName
                      ? 'tokra-row-highlight'
                      : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedPartyRef({ kind: row.kind, id: row.id })}
                          className="truncate text-sm sm:text-base font-bold text-[#1E2420] hover:text-[#2E7D32] text-left"
                        >
                          {row.name}
                        </button>
                        {row.isOverdue && (
                          <span className="shrink-0 text-[10px] font-bold text-[#A63A3A] bg-[#F9EFEF] px-1.5 py-0.5 rounded whitespace-nowrap">
                            15d+
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#5B635D] tabular-nums truncate">
                        {isSupplier ? 'Supplier' : 'Customer'} ·{' '}
                        {isWalkIn ? 'Walk-in' : row.phone || 'No phone'}
                      </p>
                    </div>

                    <div className="text-right shrink-0 whitespace-nowrap">
                      <p className={`text-sm sm:text-base font-extrabold tabular-nums ${amountColor}`}>
                        {formatRs(Math.abs(row.balance))}
                      </p>
                      <p
                        className={`text-[11px] font-semibold ${
                          balanceLabel === 'To Pay'
                            ? 'text-[#A63A3A]'
                            : balanceLabel === 'To Receive'
                            ? 'text-[#2E7D32]'
                            : 'text-[#5B635D]'
                        }`}
                      >
                        {balanceLabel}
                      </p>
                    </div>
                  </div>

                  {/* Page 7 Inline Flat Actions */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-semibold">
                    {isSupplier ? (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedPartyRef({
                            kind: 'supplier',
                            id: row.id,
                            initialDrawerSide: 'gave',
                          })
                        }
                        className="inline-flex items-center gap-1.5 text-[#1E2420] hover:text-[#1E2420] whitespace-nowrap"
                      >
                        <Banknote className="h-3.5 w-3.5" />
                        <span>Give Payment</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedPartyRef({
                            kind: 'customer',
                            id: row.id,
                            initialDrawerSide: 'got',
                          })
                        }
                        className="inline-flex items-center gap-1.5 text-[#2E7D32] hover:text-[#256628] whitespace-nowrap"
                      >
                        <Banknote className="h-3.5 w-3.5" />
                        <span>Receive Payment</span>
                      </button>
                    )}

                    <span className="text-[#5B635D]" aria-hidden="true">
                      ·
                    </span>

                    <button
                      type="button"
                      onClick={() => setSelectedPartyRef({ kind: row.kind, id: row.id })}
                      className="inline-flex items-center gap-1.5 text-[#5B635D] hover:text-[#1E2420] whitespace-nowrap"
                    >
                      <FileText className="h-3.5 w-3.5 text-[#5B635D]" />
                      <span>View Ledger</span>
                    </button>

                    {waUrl && (
                      <>
                        <span className="text-[#5B635D]" aria-hidden="true">
                          ·
                        </span>
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#2E7D32] hover:underline whitespace-nowrap"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          <span>Remind</span>
                        </a>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <p className="py-5 text-center text-xs text-[#5B635D]">
        Khata balances auto-sync from party payments &amp; daily ledger.
      </p>

      {/* Page 8: Add New Party Flat Bottom Sheet */}
      <FlatBottomSheet
        open={showAddModal}
        title="Add New Party"
        onClose={() => setShowAddModal(false)}
        onSubmit={handleAddParty}
        submitLabel="+ Add Party to Khata"
        helperNote="Party will be instantly added to your Khata Book ledger."
        saving={savingNew}
      >
        <div className="space-y-4">
          {addError && (
            <div className="border-l-2 border-[#A63A3A] pl-3 py-1 text-xs font-semibold text-[#A63A3A]">
              {addError}
            </div>
          )}

          <div>
            <label className="flat-label">Party Type *</label>
            <div className="flex flex-wrap gap-2 mt-1.5">
              {(
                [
                  { id: 'customer', label: 'Customer' },
                  { id: 'supplier', label: 'Supplier' },
                ] as const
              ).map((opt) => {
                const active = newPartyType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setNewPartyType(opt.id);
                      setNewBalanceType(opt.id === 'supplier' ? 'payable' : 'receivable');
                    }}
                    className={`inline-flex items-center gap-1.5 min-h-[36px] rounded-full px-4 py-1.5 text-xs font-bold transition ${
                      active
                        ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]/40'
                        : 'border border-[#E4DFD3] text-[#5B635D] hover:border-[#CFC8B8]'
                    }`}
                  >
                    {active && <Check className="h-3.5 w-3.5" />}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="flat-label">Party / Business Name *</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Haji Aslam Sabzi Mandi, Al-Madina Hotel"
              className="flat-input"
            />
          </div>

          <div>
            <label className="flat-label">Contact Phone Number *</label>
            <input
              type="tel"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="e.g. 03001234567"
              className="flat-input tabular-nums"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div>
              <label className="flat-label">Opening Balance (Rs)</label>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={newOpeningAmt}
                onChange={(e) => setNewOpeningAmt(e.target.value)}
                placeholder="0  e.g. 5,000"
                className="flat-input tabular-nums"
              />
            </div>

            <div>
              <label className="flat-label">Balance Type</label>
              <div className="grid grid-cols-2 gap-2 mt-1.5">
                <button
                  type="button"
                  onClick={() => setNewBalanceType('receivable')}
                  className={`rounded-lg px-2 py-2 text-[11px] font-bold text-center leading-tight transition ${
                    newBalanceType === 'receivable'
                      ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]/40'
                      : 'border border-[#E4DFD3] text-[#5B635D]'
                  }`}
                >
                  To Receive
                  <span className="block font-medium text-[10px] opacity-80">(Receivable)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNewBalanceType('payable')}
                  className={`rounded-lg px-2 py-2 text-[11px] font-bold text-center leading-tight transition ${
                    newBalanceType === 'payable'
                      ? 'bg-[#F9EFEF] text-[#A63A3A] border border-[#A63A3A]/40'
                      : 'border border-[#E4DFD3] text-[#5B635D]'
                  }`}
                >
                  To Pay
                  <span className="block font-medium text-[10px] opacity-80">(Payable)</span>
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="flat-label">Address / Shop Location</label>
            <input
              type="text"
              value={newAddress}
              onChange={(e) => setNewAddress(e.target.value)}
              placeholder="e.g. Shop #14, Sabzi Mandi, Arifwala"
              className="flat-input"
            />
          </div>

          <div>
            <label className="flat-label">Notes / Remarks (Optional)</label>
            <input
              type="text"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="e.g. Vegetable wholesale supplier, weekly Friday settlement"
              className="flat-input"
            />
          </div>
        </div>
      </FlatBottomSheet>
    </div>
  );
};
