// NEW Dedicated Admin Customers Directory Page (Page 28 — 100% Flat Zero-Dabba)
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  ClipboardList,
  MessageCircle,
  Phone,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  fetchCustomerOrdersByAdmin,
  fetchCustomers,
  toggleCustomerBlocked,
} from '../../lib/apiService';
import type { Customer, Order } from '../../types';
import { formatQtyLabel, formatRs } from '../../utils/calculations';
import { formatShortDate, getOrderStatusLabel } from '../../utils/labels';
import { FlatBottomSheet } from '../ui/FlatBottomSheet';

interface AdminCustomersProps {
  refreshNonce?: number;
}

type CustomerFilterTab = 'all' | 'vip' | 'blocked';

function isVipCustomer(c: Customer): boolean {
  return !c.blocked && (c.totalOrders >= 3 || c.totalSpent >= 5000);
}

function buildWhatsAppCustomerUrl(phone: string, name: string): string {
  const digits = phone.replace(/\D/g, '');
  const intl = digits.startsWith('0') ? `92${digits.slice(1)}` : digits;
  const text = encodeURIComponent(`Assalam-o-Alaikum ${name}, greetings from Tokra Fresh Arifwala!`);
  return `https://wa.me/${intl}?text=${text}`;
}

function formatRelativeOrderDate(isoOrSql?: unknown): string {
  if (typeof isoOrSql !== 'string' || !isoOrSql) return '';
  const normalized = isoOrSql.includes('T') ? isoOrSql : `${isoOrSql.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return '';
  const diffDays = Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 30) return `${diffDays}d ago`;
  return d.toLocaleDateString('en-PK', { day: 'numeric', month: 'short' });
}

export const AdminCustomers: React.FC<AdminCustomersProps> = ({ refreshNonce = 0 }) => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<CustomerFilterTab>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmBlockId, setConfirmBlockId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Customer Order History Bottom Sheet
  const [historyCustomer, setHistoryCustomer] = useState<Customer | null>(null);
  const [historyOrders, setHistoryOrders] = useState<Order[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const loadCustomers = useCallback(async () => {
    setErrorMsg('');
    try {
      const list = await fetchCustomers();
      setCustomers(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load customers directory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers, refreshNonce]);

  const kpis = useMemo(() => {
    const total = customers.length;
    const weekAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const newThisWeekCount = customers.filter((c) => {
      const raw = c.lastOrderAt ?? c.updatedAt;
      if (typeof raw !== 'string' || !raw) return false;
      const norm = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
      const ts = new Date(norm).getTime();
      return Number.isFinite(ts) && ts >= weekAgoMs;
    }).length;
    const repeatCount = customers.filter((c) => c.totalOrders >= 2).length;
    const repeatPct = total > 0 ? Math.round((repeatCount / total) * 100) : 0;
    const sumOrders = customers.reduce((s, c) => s + Math.max(0, c.totalOrders), 0);
    const sumSpent = customers.reduce((s, c) => s + Math.max(0, c.totalSpent), 0);
    const avgOrderValue = sumOrders > 0 ? Math.round(sumSpent / sumOrders) : 0;
    const vipCount = customers.filter(isVipCustomer).length;
    const blockedCount = customers.filter((c) => c.blocked).length;
    return {
      total,
      newThisWeekCount,
      repeatCount,
      repeatPct,
      sumOrders,
      avgOrderValue,
      vipCount,
      blockedCount,
    };
  }, [customers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (filterTab === 'vip' && !isVipCustomer(c)) return false;
      if (filterTab === 'blocked' && !c.blocked) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.zone || '').toLowerCase().includes(q) ||
        (c.lastHouseNo || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q)
      );
    });
  }, [customers, search, filterTab]);

  const handleOpenHistory = async (customer: Customer) => {
    setHistoryCustomer(customer);
    setHistoryOrders([]);
    setHistoryLoading(true);
    try {
      const list = await fetchCustomerOrdersByAdmin(customer.id);
      setHistoryOrders(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load customer orders.');
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleToggleBlock = async (customer: Customer, nextBlocked: boolean) => {
    setBusyId(customer.id);
    setErrorMsg('');
    setStatusMsg('');
    try {
      await toggleCustomerBlocked(
        customer.id,
        nextBlocked,
        nextBlocked ? 'Blocked by store admin' : ''
      );
      setCustomers((prev) =>
        prev.map((c) =>
          c.id === customer.id
            ? { ...c, blocked: nextBlocked, blockedReason: nextBlocked ? 'Blocked by store admin' : '' }
            : c
        )
      );
      setConfirmBlockId(null);
      setStatusMsg(
        nextBlocked
          ? `${customer.name} has been blocked from placing orders.`
          : `${customer.name} has been unblocked.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update customer status.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-white pb-12">
      {/* Page Header */}
      <div className="px-4 sm:px-6 pt-4 pb-3 border-b border-[#E5E7EB]">
        <p className="text-[11px] font-bold uppercase tracking-wider text-[#0D6E3E]">
          Tokra Admin
        </p>
        <h2 className="text-xl font-extrabold text-gray-900 mt-0.5">Customers</h2>
      </div>

      {/* 3-Column Flat Hairline KPI Strip (Page 28) */}
      <div className="grid grid-cols-3 divide-x divide-[#E5E7EB] border-b border-[#E5E7EB]">
        <div className="px-3 sm:px-5 py-4">
          <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-gray-500">
            Total Customers
          </p>
          <p className="mt-1 text-lg sm:text-xl font-extrabold text-gray-900 tabular-nums">
            {kpis.total}
          </p>
          <p className="mt-0.5 text-[10px] text-gray-400 tabular-nums">
            +{kpis.newThisWeekCount} this week
          </p>
        </div>
        <div className="px-3 sm:px-5 py-4">
          <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-gray-500">
            Repeat Buyers
          </p>
          <p className="mt-1 text-lg sm:text-xl font-extrabold text-[#0D6E3E] tabular-nums">
            {kpis.repeatPct}%
          </p>
          <p className="mt-0.5 text-[10px] text-gray-400 tabular-nums">
            {kpis.repeatCount} returning
          </p>
        </div>
        <div className="px-3 sm:px-5 py-4">
          <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-gray-500">
            Avg Order Value
          </p>
          <p className="mt-1 text-base sm:text-xl font-extrabold text-gray-900 tabular-nums">
            {formatRs(kpis.avgOrderValue)}
          </p>
          <p className="mt-0.5 text-[10px] text-gray-400 tabular-nums">
            {kpis.sumOrders} total orders
          </p>
        </div>
      </div>

      {/* Search + Underline Filter Tabs (All | VIP | Blocked) */}
      <div className="px-4 sm:px-6 pt-3 space-y-3 border-b border-[#E5E7EB]">
        <div className="flex items-center border-b border-[#E5E7EB] pb-1">
          <Search className="w-4 h-4 text-gray-400 shrink-0 me-2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone, area..."
            className="w-full py-1.5 bg-transparent text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-5">
          {(
            [
              { id: 'all', label: `All (${kpis.total})` },
              { id: 'vip', label: `VIP (${kpis.vipCount})` },
              { id: 'blocked', label: `Blocked (${kpis.blockedCount})` },
            ] as { id: CustomerFilterTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilterTab(t.id)}
              className={`pb-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors ${
                filterTab === t.id
                  ? 'border-[#0D6E3E] text-[#0D6E3E]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Alerts */}
      {errorMsg && (
        <div
          role="alert"
          className="mx-4 sm:mx-6 mt-3 flex items-center justify-between gap-2 border-l-2 border-[#C62828] pl-3 py-1.5 text-xs font-semibold text-[#C62828]"
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg('')} aria-label="Dismiss error">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          className="mx-4 sm:mx-6 mt-3 flex items-center justify-between gap-2 border-l-2 border-[#0D6E3E] pl-3 py-1.5 text-xs font-semibold text-[#0D6E3E]"
        >
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {statusMsg}
          </span>
          <button type="button" onClick={() => setStatusMsg('')} aria-label="Dismiss status">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Flat Borderless Customer Directory Rows */}
      {loading ? (
        <div className="divide-y divide-[#E5E7EB] px-4 sm:px-6 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="py-4 space-y-2">
              <div className="h-4 bg-gray-100 rounded w-40" />
              <div className="h-3 bg-gray-100 rounded w-56" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-4 sm:px-6 py-12 text-center text-sm text-gray-400">
          No customers match this search or filter.
        </div>
      ) : (
        <div className="divide-y divide-[#E5E7EB]" data-testid="admin-customers-list">
          {filtered.map((c) => {
            const vip = isVipCustomer(c);
            const repeat = !c.blocked && !vip && c.totalOrders >= 2;
            const isBusy = busyId === c.id;
            return (
              <article key={c.id} className="px-4 sm:px-6 py-4 space-y-3 bg-white">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm sm:text-base font-bold text-gray-900 truncate">
                        {c.name}
                      </h3>
                      {c.blocked && (
                        <span className="px-2 py-0.5 rounded-full bg-red-50 text-[#C62828] text-[10px] font-bold">
                          Flagged / Blocked
                        </span>
                      )}
                      {vip && (
                        <span className="px-2 py-0.5 rounded-full bg-[#E8F5EE] text-[#0D6E3E] text-[10px] font-bold">
                          VIP
                        </span>
                      )}
                      {repeat && (
                        <span className="px-2 py-0.5 rounded-full border border-[#E5E7EB] text-gray-600 text-[10px] font-semibold">
                          Repeat
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5 tabular-nums truncate">
                      {c.phone}
                      {c.zone || c.lastHouseNo ? ` · ${c.zone || c.lastHouseNo}` : ''}
                    </p>
                  </div>

                  <div className="text-right shrink-0">
                    <p className="text-sm sm:text-base font-extrabold text-gray-900 tabular-nums">
                      {formatRs(c.totalSpent)}
                    </p>
                    <p className="text-[11px] text-gray-400 tabular-nums">
                      {c.totalOrders} {c.totalOrders === 1 ? 'Order' : 'Orders'}
                      {formatRelativeOrderDate(c.lastOrderAt)
                        ? ` · ${formatRelativeOrderDate(c.lastOrderAt)}`
                        : ''}
                    </p>
                  </div>
                </div>

                {/* Quick Actions: Call | WhatsApp | Orders | Block / Unblock */}
                <div className="flex flex-wrap items-center gap-2">
                  {c.phone && (
                    <a
                      href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}
                      className="min-h-[34px] px-3 rounded-full border border-[#E5E7EB] hover:border-gray-400 text-xs font-semibold text-gray-800 inline-flex items-center gap-1.5"
                    >
                      <Phone className="w-3.5 h-3.5 text-[#0D6E3E]" />
                      <span>Call</span>
                    </a>
                  )}
                  {c.phone && (
                    <a
                      href={buildWhatsAppCustomerUrl(c.phone, c.name)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[34px] px-3 rounded-full bg-[#E8F5EE] hover:bg-[#d6ede0] text-xs font-semibold text-[#0D6E3E] inline-flex items-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleOpenHistory(c)}
                    className="min-h-[34px] px-3 rounded-full border border-[#E5E7EB] hover:border-[#0D6E3E] text-xs font-semibold text-gray-800 inline-flex items-center gap-1.5"
                  >
                    <ClipboardList className="w-3.5 h-3.5 text-[#0D6E3E]" />
                    <span>Orders</span>
                  </button>

                  <div className="ms-auto">
                    {c.blocked ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleBlock(c, false)}
                        className="min-h-[34px] px-3 rounded-full bg-[#E8F5EE] text-[#0D6E3E] hover:bg-[#d6ede0] text-xs font-bold inline-flex items-center gap-1"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Unblock</span>
                      </button>
                    ) : confirmBlockId === c.id ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleBlock(c, true)}
                          className="min-h-[32px] px-3 rounded-full bg-[#C62828] text-white text-xs font-bold"
                        >
                          Confirm Block
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmBlockId(null)}
                          className="min-h-[32px] px-2.5 rounded-full border border-[#E5E7EB] text-xs font-semibold text-gray-600"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmBlockId(c.id)}
                        className="min-h-[34px] px-3 rounded-full text-[#C62828] hover:bg-red-50 text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Block</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <p className="px-4 sm:px-6 pt-5 text-center text-[11px] text-gray-400 border-t border-[#E5E7EB]">
        Customer profiles auto-sync from Tokra Buyer app &amp; WhatsApp orders.
      </p>

      {/* Customer Order History Slide-Up Bottom Sheet */}
      <FlatBottomSheet
        open={Boolean(historyCustomer)}
        title={historyCustomer ? `${historyCustomer.name} · Orders` : 'Customer Orders'}
        subtitle={
          historyCustomer
            ? `${historyCustomer.phone} · ${historyCustomer.totalOrders} orders · ${formatRs(
                historyCustomer.totalSpent
              )} lifetime`
            : undefined
        }
        onClose={() => setHistoryCustomer(null)}
        hideFooter
      >
        {historyLoading ? (
          <p className="py-8 text-center text-xs text-gray-400">Loading order history...</p>
        ) : historyOrders.length === 0 ? (
          <p className="py-8 text-center text-xs text-gray-400">
            No active or recent orders found for this customer.
          </p>
        ) : (
          <div className="divide-y divide-[#E5E7EB]">
            {historyOrders.map((ord) => (
              <div key={ord.id} className="py-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-extrabold text-gray-900">
                    #{ord.orderNumber}
                  </span>
                  <span className="text-xs font-extrabold text-[#0D6E3E] tabular-nums">
                    {formatRs(ord.total)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-gray-500">
                  <span>{formatShortDate(ord.deliveryDate || ord.dateKey)}</span>
                  <span className="font-semibold text-gray-700">
                    {getOrderStatusLabel(ord.status)}
                  </span>
                </div>
                {ord.items.length > 0 && (
                  <p className="text-xs text-gray-600">
                    {ord.items
                      .map((it) => `${it.nameEn} × ${formatQtyLabel(it.qty, it.unit)}`)
                      .join(', ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </FlatBottomSheet>
    </div>
  );
};

export default AdminCustomers;
