// v2
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, LogOut, MapPin, Phone, RefreshCw, Truck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { fetchRiderAssignedOrders, riderMarkDelivered } from '../lib/apiService';
import type { Order } from '../types';
import { buildGoogleMapsUrl, formatQtyLabel, formatRs } from '../utils/calculations';
import { getOrderStatusLabel } from '../utils/i18n';

export const RiderPanel: React.FC = () => {
  const { user, riderProfile, signOut } = useAuth();
  const { lang, t } = useLanguage();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadDeliveries = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await fetchRiderAssignedOrders(user.uid);
      setOrders(list);
    } catch {
      setErrorMsg(lang === 'ur' ? 'ڈیلیوری لسٹ لوڈ نہیں ہو سکی۔' : 'Could not load assigned deliveries.');
    } finally {
      setLoading(false);
    }
  }, [user, lang]);

  useEffect(() => {
    void loadDeliveries();
  }, [loadDeliveries]);

  const groupedByColony = useMemo(() => {
    const groups = new Map<string, Order[]>();
    for (const o of orders) {
      const key = o.colonyName || o.colonySlug;
      const arr = groups.get(key) ?? [];
      arr.push(o);
      groups.set(key, arr);
    }
    return Array.from(groups.entries());
  }, [orders]);

  const handleMarkDelivered = async (orderId: string) => {
    setUpdatingId(orderId);
    try {
      await riderMarkDelivered(orderId);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: 'delivered' } : o)));
    } catch {
      setErrorMsg(lang === 'ur' ? 'اسٹیٹس اپڈیٹ نہیں ہو سکا۔' : 'Failed to mark delivered.');
    } finally {
      setUpdatingId(null);
    }
  };

  const getRiderPaymentBanner = (order: Order): { label: string; className: string } => {
    if (order.paymentStatus === 'paid') {
      return {
        label: lang === 'ur' ? 'پہلے سے ادا شدہ (Paid)' : 'Already paid',
        className: 'bg-emerald-50 text-[#15803d] border-emerald-200',
      };
    }
    if (order.paymentMethod === 'jazzcash' || order.paymentMethod === 'easypaisa') {
      return {
        label:
          lang === 'ur'
            ? 'آن لائن ادائیگی کی تصدیق جاری ہے'
            : 'Payment pending verification',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    }
    return {
      label:
        lang === 'ur'
          ? `نقد رقم وصول کریں: ${formatRs(order.total)}`
          : `Collect cash ${formatRs(order.total)}`,
      className: 'bg-stone-900 text-white border-stone-900',
    };
  };

  const pendingCount = orders.filter((o) => o.status !== 'delivered').length;

  return (
    <div className="max-w-3xl mx-auto py-4 px-4 pb-20 space-y-5">
      {/* Rider Header */}
      <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-50 text-[#15803d] flex items-center justify-center">
            <Truck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-[#1A201C]">{t.riderPanel}</h1>
            <p className="text-xs text-[#5C665F]">
              {riderProfile?.name ?? user?.email} · {pendingCount}{' '}
              {lang === 'ur' ? 'باقی ڈیلیوریز' : 'pending'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadDeliveries}
            className="min-h-[42px] px-3 rounded-xl border border-stone-200 text-xs font-semibold text-[#1A201C] flex items-center gap-1.5 hover:bg-stone-50"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{lang === 'ur' ? 'تازہ' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={signOut}
            className="min-h-[42px] px-3 rounded-xl bg-stone-100 text-xs font-semibold text-[#1A201C] flex items-center gap-1.5 hover:bg-stone-200"
          >
            <LogOut className="w-4 h-4" />
            <span>{t.signOut}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-red-700">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="bg-white rounded-2xl border border-stone-200 p-5 h-32 animate-pulse" />
          ))}
        </div>
      ) : groupedByColony.length === 0 ? (
        <div className="bg-white rounded-3xl border border-stone-200 p-10 text-center space-y-2">
          <Truck className="w-9 h-9 text-stone-300 mx-auto" />
          <p className="font-bold text-[#1A201C]">
            {lang === 'ur' ? 'ابھی کوئی ڈیلیوری تفویض نہیں ہوئی' : 'No deliveries assigned yet'}
          </p>
          <p className="text-xs text-[#5C665F]">
            {lang === 'ur'
              ? 'جب ایڈمن آپ کو آرڈر تفویض کرے گا تو وہ یہاں نظر آئے گا۔'
              : 'Orders assigned to you by admin will appear here grouped by colony.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedByColony.map(([colonyName, list]) => (
            <section key={colonyName} className="space-y-3">
              <h2 className="text-sm font-bold text-[#15803d] uppercase tracking-wider px-1">
                {colonyName} ({list.length})
              </h2>

              <div className="space-y-3">
                {list.map((order) => {
                  const isDelivered = order.status === 'delivered';
                  const payBanner = getRiderPaymentBanner(order);
                  const hasPin = order.lat != null && order.lng != null;
                  return (
                    <div
                      key={order.id}
                      className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-3.5 shadow-sm ${
                        isDelivered ? 'border-stone-200 opacity-75' : 'border-emerald-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs text-[#5C665F] font-mono">
                            {order.orderNumber} · {getOrderStatusLabel(order.status, lang)}
                          </div>
                          <h3 className="text-base font-extrabold text-[#1A201C] mt-0.5">{order.houseNo}</h3>
                          <p className="text-sm text-[#5C665F]">{order.customerName}</p>
                        </div>
                        <div className="text-end shrink-0 space-y-1">
                          <div className="text-base font-extrabold text-[#15803d] tabular-nums">
                            {formatRs(order.total)}
                          </div>
                          <span
                            className={`inline-block rounded-lg border px-2.5 py-0.5 text-[11px] font-bold ${payBanner.className}`}
                          >
                            {payBanner.label}
                          </span>
                        </div>
                      </div>

                      <div className="bg-[#FAF9F6] rounded-xl p-3 text-xs text-[#1A201C] space-y-1">
                        {order.items.map((item) => (
                          <div key={item.productId} className="flex justify-between">
                            <span>{lang === 'ur' ? item.nameUr : item.nameEn}</span>
                            <span className="font-semibold tabular-nums">
                              {formatQtyLabel(item.qty, item.unit, lang)}
                            </span>
                          </div>
                        ))}
                        {order.note && (
                          <p className="pt-1.5 mt-1.5 border-t border-stone-200 text-[#5C665F]">
                            Note: {order.note}
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {hasPin ? (
                          <a
                            href={buildGoogleMapsUrl(order.lat as number, order.lng as number)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-[#1A201C] flex items-center justify-center gap-1.5 hover:bg-stone-50"
                          >
                            <MapPin className="w-4 h-4 text-[#15803d]" />
                            <span>Google Maps</span>
                          </a>
                        ) : (
                          <div className="min-h-[44px] rounded-xl border border-stone-200 bg-stone-50 px-3 text-[11px] text-stone-400 flex items-center justify-center">
                            {lang === 'ur' ? 'پن دستیاب نہیں' : 'No GPS pin'}
                          </div>
                        )}
                        <a
                          href={`tel:${order.customerPhone}`}
                          className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-[#1A201C] flex items-center justify-center gap-1.5 hover:bg-stone-50"
                        >
                          <Phone className="w-4 h-4 text-[#15803d]" />
                          <span>{lang === 'ur' ? 'کال کریں' : 'Call'}</span>
                        </a>
                        <button
                          type="button"
                          disabled={isDelivered || updatingId === order.id}
                          onClick={() => handleMarkDelivered(order.id)}
                          className={`col-span-2 sm:col-span-1 min-h-[44px] rounded-xl px-4 text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                            isDelivered
                              ? 'bg-stone-100 text-stone-500 cursor-default'
                              : 'bg-[#15803d] text-white hover:bg-[#166534]'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {isDelivered
                              ? lang === 'ur'
                                ? 'پہنچا دیا'
                                : 'Delivered'
                              : updatingId === order.id
                              ? '...'
                              : lang === 'ur'
                              ? 'ڈیلیور ہو گیا'
                              : 'Delivered'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
