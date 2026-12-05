// v2
import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, Info, MapPin, Phone, Zap } from 'lucide-react';
import { adminUpdateOrder, fetchOrdersPage } from '../../lib/apiService';
import type { Colony, Order, OrderStatus, Rider } from '../../types';
import { buildGoogleMapsUrl, downloadCsv, formatQtyLabel, formatRs, getTodayDateKey } from '../../utils/calculations';

interface AdminOrdersProps {
  colonies: Colony[];
  riders: Rider[];
  syncVersion?: number;
  onOrderUpdated: () => Promise<void>;
}

const STATUS_OPTIONS: OrderStatus[] = ['new', 'preparing', 'out_for_delivery', 'delivered'];

function getPaymentBadge(ord: Order): { label: string; className: string } {
  const methodLabel =
    ord.paymentMethod === 'jazzcash'
      ? 'JazzCash'
      : ord.paymentMethod === 'easypaisa'
      ? 'Easypaisa'
      : 'COD';

  if (ord.paymentStatus === 'paid') {
    return {
      label: `${methodLabel} · Payment Received`,
      className: 'bg-emerald-50 text-[#15803d] border-emerald-200',
    };
  }
  if (ord.paymentStatus === 'pending_verification') {
    return {
      label: `${methodLabel} · Pending Verification`,
      className: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  return {
    label: `${methodLabel} · Collect on Delivery`,
    className: 'bg-stone-100 text-stone-700 border-stone-200',
  };
}

export const AdminOrders: React.FC<AdminOrdersProps> = ({
  colonies,
  riders,
  syncVersion = 0,
  onOrderUpdated,
}) => {
  const [dateFilter, setDateFilter] = useState(getTodayDateKey());
  const [colonyFilter, setColonyFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [orders, setOrders] = useState<Order[]>([]);
  const [nextOffset, setNextOffset] = useState<number>(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  const loadOrders = useCallback(
    async (append = false, offsetVal = 0) => {
      setLoading(true);
      try {
        const res = await fetchOrdersPage({
          dateKey: dateFilter || undefined,
          colonySlug: colonyFilter,
          status: statusFilter,
          pageSize: 20,
          offset: offsetVal,
        });
        setOrders((prev) => (append ? [...prev, ...res.orders] : res.orders));
        setNextOffset(res.nextOffset);
        setHasMore(res.hasMore);
      } finally {
        setLoading(false);
      }
    },
    [dateFilter, colonyFilter, statusFilter]
  );

  useEffect(() => {
    void loadOrders(false, 0);
  }, [loadOrders, syncVersion]);

  const handleStatusChange = async (orderId: string, status: OrderStatus) => {
    setSavingId(orderId);
    try {
      await adminUpdateOrder(orderId, {
        status,
        ...(status === 'delivered' ? { paymentStatus: 'paid' } : {}),
      });
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId ? { ...o, status, paymentStatus: status === 'delivered' ? 'paid' : o.paymentStatus } : o
        )
      );
      await onOrderUpdated();
    } finally {
      setSavingId(null);
    }
  };

  const handleMarkPaymentReceived = async (orderId: string) => {
    setSavingId(orderId);
    try {
      await adminUpdateOrder(orderId, { paymentStatus: 'paid' });
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, paymentStatus: 'paid' } : o))
      );
      await onOrderUpdated();
    } finally {
      setSavingId(null);
    }
  };

  const handleAssignRider = async (orderId: string, riderUid: string) => {
    const rider = riders.find((r) => r.uid === riderUid);
    setSavingId(orderId);
    try {
      await adminUpdateOrder(orderId, {
        riderId: rider ? rider.uid : '',
        riderName: rider ? rider.name : '',
      });
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId ? { ...o, riderId: rider ? rider.uid : '', riderName: rider ? rider.name : '' } : o
        )
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      `orders-${dateFilter || 'all'}.csv`,
      [
        'Order #',
        'Date',
        'Colony',
        'Customer',
        'Phone',
        'House/Flat',
        'Slot',
        'Speed',
        'Urgent Fee (Rs)',
        'Items',
        'Total (Rs)',
        'Payment Method',
        'Payment Status',
        'Transaction ID',
        'Status',
        'Rider',
      ],
      orders.map((o) => [
        o.orderNumber,
        o.dateKey,
        o.colonyName,
        o.customerName,
        o.customerPhone,
        o.houseNo,
        o.deliverySlot,
        o.isUrgent ? 'Urgent' : 'Normal',
        o.urgentFee ?? 0,
        o.items.map((i) => `${i.nameEn} ${formatQtyLabel(i.qty, i.unit)}`).join('; '),
        o.total,
        o.paymentMethod,
        o.paymentStatus,
        o.transactionId || '',
        o.status,
        o.riderName || 'Unassigned',
      ])
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold text-[#1A201C]">Orders Management</h2>
        <button
          type="button"
          onClick={handleExportCsv}
          className="min-h-[40px] px-3.5 rounded-xl border border-stone-300 bg-white text-xs font-semibold text-[#1A201C] flex items-center gap-1.5 hover:bg-stone-50"
        >
          <Download className="w-4 h-4 text-[#15803d]" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Manual Verification Notice */}
      <div className="rounded-2xl bg-blue-50 border border-blue-200 px-4 py-3 flex items-start gap-2.5 text-xs text-blue-900">
        <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
        <p>
          <strong>Manual Payment Verification:</strong> Automatic verification of JazzCash/Easypaisa transfers is not
          possible without paid gateway APIs. Please match the customer&apos;s Transaction ID (TID) against your
          JazzCash/Easypaisa SMS or app, then tap <strong>Mark payment received</strong> before dispatching.
        </p>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-stone-200 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label htmlFor="ord-date" className="block text-xs font-semibold text-[#5C665F] mb-1">
            Date
          </label>
          <input
            id="ord-date"
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
          />
        </div>

        <div>
          <label htmlFor="ord-colony" className="block text-xs font-semibold text-[#5C665F] mb-1">
            Colony
          </label>
          <select
            id="ord-colony"
            value={colonyFilter}
            onChange={(e) => setColonyFilter(e.target.value)}
            className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm bg-white"
          >
            <option value="all">All Colonies</option>
            {colonies.map((c) => (
              <option key={c.id} value={c.slug}>
                {c.nameEn}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="ord-status" className="block text-xs font-semibold text-[#5C665F] mb-1">
            Status
          </label>
          <select
            id="ord-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as OrderStatus | 'all')}
            className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm bg-white"
          >
            <option value="all">All Statuses</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Orders List */}
      {loading && orders.length === 0 ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="bg-white rounded-2xl border border-stone-200 p-5 h-28 animate-pulse" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-white rounded-2xl border border-stone-200 p-10 text-center text-sm text-[#5C665F]">
          No orders found for these filters.
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((ord) => {
            const payBadge = getPaymentBadge(ord);
            const hasPin = ord.lat != null && ord.lng != null;
            const isActiveUrgent = ord.isUrgent && ord.status !== 'delivered';
            return (
              <div
                key={ord.id}
                className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-3 shadow-sm ${
                  isActiveUrgent ? 'border-red-300 ring-1 ring-red-100 bg-red-50/15' : 'border-stone-200'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C665F] font-mono">
                      <span>
                        {ord.orderNumber} · {ord.dateKey} · {ord.deliverySlot}
                      </span>
                      {ord.isUrgent && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-red-600 text-white px-2 py-0.5 text-[11px] font-sans font-extrabold tracking-wide">
                          <Zap className="w-3 h-3" />
                          <span>
                            URGENT{ord.urgentFee > 0 ? ` (+${formatRs(ord.urgentFee)})` : ''}
                          </span>
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-bold text-[#1A201C] mt-0.5">
                      {ord.customerName} — {ord.houseNo}
                    </h3>
                    <p className="text-xs text-[#5C665F]">
                      {ord.colonyName} · {ord.customerPhone}
                    </p>
                  </div>
                  <div className="text-end space-y-1.5">
                    <div className="text-base font-extrabold text-[#15803d] tabular-nums">{formatRs(ord.total)}</div>
                    <div
                      className={`inline-block rounded-lg border px-2.5 py-0.5 text-[11px] font-bold ${payBadge.className}`}
                    >
                      {payBadge.label}
                    </div>
                  </div>
                </div>

                {(ord.transactionId || ord.senderNumber) && (
                  <div className="rounded-xl bg-amber-50/70 border border-amber-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="space-x-3">
                      {ord.transactionId && (
                        <span>
                          TID: <strong className="font-mono text-[#1A201C]">{ord.transactionId}</strong>
                        </span>
                      )}
                      {ord.senderNumber && (
                        <span>
                          Sender: <strong className="font-mono text-[#1A201C]">{ord.senderNumber}</strong>
                        </span>
                      )}
                    </div>
                    {ord.paymentStatus !== 'paid' && (
                      <button
                        type="button"
                        disabled={savingId === ord.id}
                        onClick={() => handleMarkPaymentReceived(ord.id)}
                        className="min-h-[34px] px-3 rounded-lg bg-[#15803d] text-white font-bold inline-flex items-center gap-1.5 hover:bg-[#166534] disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Mark payment received</span>
                      </button>
                    )}
                  </div>
                )}

                {!ord.transactionId && ord.paymentStatus !== 'paid' && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingId === ord.id}
                      onClick={() => handleMarkPaymentReceived(ord.id)}
                      className="min-h-[34px] px-3 rounded-lg border border-emerald-200 bg-emerald-50 text-[#15803d] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-100 disabled:opacity-60"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Mark payment received</span>
                    </button>
                  </div>
                )}

                <div className="bg-[#FAF9F6] rounded-xl p-3 text-xs space-y-1">
                  {ord.items.map((item) => (
                    <div key={item.productId} className="flex justify-between">
                      <span>
                        {item.nameEn} ({formatQtyLabel(item.qty, item.unit)})
                      </span>
                      <span className="tabular-nums font-semibold">{formatRs(item.lineTotal)}</span>
                    </div>
                  ))}
                  {ord.isUrgent && ord.urgentFee > 0 && (
                    <div className="flex justify-between text-amber-800 font-semibold pt-1 border-t border-stone-200">
                      <span>Urgent Delivery Fee</span>
                      <span className="tabular-nums">+{formatRs(ord.urgentFee)}</span>
                    </div>
                  )}
                  {ord.note && <div className="text-[#5C665F] pt-1 border-t border-stone-200">Note: {ord.note}</div>}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-center">
                  <select
                    aria-label={`Status for ${ord.orderNumber}`}
                    value={ord.status}
                    disabled={savingId === ord.id}
                    onChange={(e) => handleStatusChange(ord.id, e.target.value as OrderStatus)}
                    className="min-h-[42px] rounded-xl border border-stone-300 px-3 text-xs font-semibold bg-white"
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label={`Assign rider for ${ord.orderNumber}`}
                    value={ord.riderId}
                    disabled={savingId === ord.id}
                    onChange={(e) => handleAssignRider(ord.id, e.target.value)}
                    className="min-h-[42px] rounded-xl border border-stone-300 px-3 text-xs font-semibold bg-white"
                  >
                    <option value="">Unassigned Rider</option>
                    {riders
                      .filter((r) => r.active)
                      .map((r) => (
                        <option key={r.uid} value={r.uid}>
                          {r.name}
                        </option>
                      ))}
                  </select>

                  {hasPin ? (
                    <a
                      href={buildGoogleMapsUrl(ord.lat as number, ord.lng as number)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-[#1A201C] flex items-center justify-center gap-1.5 hover:bg-stone-50"
                    >
                      <MapPin className="w-4 h-4 text-[#15803d]" />
                      <span>Google Maps</span>
                    </a>
                  ) : (
                    <div className="min-h-[42px] rounded-xl border border-stone-200 bg-stone-50 px-3 text-[11px] text-stone-400 flex items-center justify-center">
                      No GPS pin shared
                    </div>
                  )}

                  <a
                    href={`tel:${ord.customerPhone}`}
                    className="min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-[#1A201C] flex items-center justify-center gap-1.5 hover:bg-stone-50"
                  >
                    <Phone className="w-4 h-4 text-[#15803d]" />
                    <span>Call Customer</span>
                  </a>
                </div>
              </div>
            );
          })}

          {hasMore && (
            <button
              type="button"
              onClick={() => loadOrders(true, nextOffset)}
              className="w-full min-h-[44px] rounded-xl border border-stone-300 bg-white text-sm font-semibold text-[#1A201C] hover:bg-stone-50"
            >
              Load More Orders
            </button>
          )}
        </div>
      )}
    </div>
  );
};
