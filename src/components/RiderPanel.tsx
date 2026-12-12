// v5 - Tokra Rider Panel (No colonies, simplified statuses & 2 payment methods, PWA Web Audio alerts)
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  Bell,
  BellRing,
  BookOpen,
  CheckCircle2,
  LogOut,
  MapPin,
  Phone,
  RefreshCw,
  ShieldCheck,
  Truck,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import {
  fetchRiderAssignedOrders,
  riderMarkCreditDelivered,
  riderMarkDelivered,
  riderMarkPaymentReceived,
} from '../lib/apiService';
import type { Order } from '../types';
import {
  buildGoogleMapsUrl,
  formatQtyLabel,
  formatRs,
  getDeliverySlotDisplayLabel,
  isOnlinePaymentMethod,
  splitHouseAndLandmark,
} from '../utils/calculations';
import { getOrderStatusLabel } from '../utils/i18n';
import {
  getAlertsMuted,
  getBrowserNotificationPermission,
  isOrderAudioUnlocked,
  playOrderAlertSound,
  requestBrowserNotificationPermission,
  setAlertsMuted,
  triggerOrderBrowserNotification,
  unlockOrderAlertAudio,
} from '../utils/notifications';

export const RiderPanel: React.FC = () => {
  const { user, riderProfile, signOut } = useAuth();
  const { lang, t } = useLanguage();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [confirmCreditId, setConfirmCreditId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const knownOrderIdsRef = useRef<Set<string> | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const pendingSoundUrgentRef = useRef<boolean | null>(null);

  const [newOrderAlerts, setNewOrderAlerts] = useState<Order[]>([]);
  const [muted, setMuted] = useState<boolean>(() => getAlertsMuted());
  const [audioReady, setAudioReady] = useState<boolean>(() => isOrderAudioUnlocked());
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getBrowserNotificationPermission()
  );

  useEffect(() => {
    if (muted) return;

    const handleGestureUnlock = async () => {
      const unlocked = await unlockOrderAlertAudio();
      if (unlocked) {
        setAudioReady(true);
        if (pendingSoundUrgentRef.current !== null) {
          const urgent = pendingSoundUrgentRef.current;
          pendingSoundUrgentRef.current = null;
          void playOrderAlertSound(urgent);
        }
      }
    };

    const events: (keyof WindowEventMap)[] = ['pointerdown', 'touchstart', 'keydown', 'click'];
    for (const ev of events) {
      window.addEventListener(ev, handleGestureUnlock, { passive: true });
    }
    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, handleGestureUnlock);
      }
    };
  }, [muted]);

  const toggleMute = async () => {
    if (!muted && !audioReady) {
      const unlocked = await unlockOrderAlertAudio();
      setAudioReady(unlocked);
      if (unlocked) {
        await playOrderAlertSound(false);
      }
      return;
    }

    const nextMuted = !muted;
    setMuted(nextMuted);
    setAlertsMuted(nextMuted);
    if (!nextMuted) {
      const unlocked = await unlockOrderAlertAudio();
      setAudioReady(unlocked);
      if (unlocked) {
        await playOrderAlertSound(false);
      }
    }
  };

  const handleEnableBrowserNotifs = async () => {
    const res = await requestBrowserNotificationPermission();
    setNotifPermission(res);
  };

  const userUid = user?.uid ?? null;

  const loadDeliveries = useCallback(
    async (isBackground = false) => {
      if (!userUid || inFlightRef.current) return;
      inFlightRef.current = true;
      if (isBackground) setRefreshing(true);
      else setLoading(true);
      setErrorMsg(null);
      try {
        const list = await fetchRiderAssignedOrders(userUid);
        setOrders(list);

        if (knownOrderIdsRef.current === null) {
          knownOrderIdsRef.current = new Set(list.map((o) => o.id));
        } else {
          const freshlyAssigned = list.filter((o) => !knownOrderIdsRef.current!.has(o.id));
          if (freshlyAssigned.length > 0) {
            freshlyAssigned.forEach((o) => knownOrderIdsRef.current!.add(o.id));
            setNewOrderAlerts((prev) => {
              const seen = new Set<string>();
              const merged: Order[] = [];
              for (const o of [...freshlyAssigned, ...prev]) {
                if (!seen.has(o.id)) {
                  seen.add(o.id);
                  merged.push(o);
                }
              }
              return merged.slice(0, 6);
            });
            const hasUrgent = freshlyAssigned.some((o) => o.isUrgent);
            const played = await playOrderAlertSound(hasUrgent);
            setAudioReady(isOrderAudioUnlocked());
            if (!played && !getAlertsMuted()) {
              pendingSoundUrgentRef.current = hasUrgent;
            }
            freshlyAssigned.forEach((o) => triggerOrderBrowserNotification(o, lang));
          }
        }
      } catch {
        setErrorMsg(lang === 'ur' ? 'ڈیلیوری لسٹ لوڈ نہیں ہو سکی۔' : 'Could not load assigned deliveries.');
      } finally {
        inFlightRef.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [userUid, lang]
  );

  useEffect(() => {
    void loadDeliveries(false);

    let timer: number | null = null;

    const scheduleNext = () => {
      if (timer) window.clearInterval(timer);
      timer = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          void loadDeliveries(true);
        }
      }, 35_000);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void loadDeliveries(true);
        scheduleNext();
      } else if (timer) {
        window.clearInterval(timer);
        timer = null;
      }
    };

    scheduleNext();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (timer) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [loadDeliveries]);

  const activeDeliveries = useMemo(
    () => orders.filter((o) => o.status === 'pending' || o.status === 'confirmed'),
    [orders]
  );
  const completedDeliveries = useMemo(() => orders.filter((o) => o.status === 'delivered'), [orders]);

  const sections = useMemo(() => {
    const res: { key: string; title: string; list: Order[] }[] = [];
    if (activeDeliveries.length > 0) {
      res.push({
        key: 'active',
        title: lang === 'ur' ? 'فعال ڈیلیوریز' : 'Active Deliveries',
        list: activeDeliveries,
      });
    }
    if (completedDeliveries.length > 0) {
      res.push({
        key: 'completed',
        title: lang === 'ur' ? 'مکمل شدہ ڈیلیوریز' : 'Delivered Orders',
        list: completedDeliveries,
      });
    }
    return res;
  }, [activeDeliveries, completedDeliveries, lang]);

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

  const handleMarkPaymentReceived = async (orderId: string) => {
    setUpdatingId(orderId);
    setConfirmCreditId(null);
    setErrorMsg(null);
    try {
      await riderMarkPaymentReceived(orderId);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, paymentStatus: 'paid' } : o)));
    } catch {
      setErrorMsg('Failed to mark payment received.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleMarkCreditDelivered = async (orderId: string) => {
    setUpdatingId(orderId);
    setConfirmCreditId(null);
    setErrorMsg(null);
    try {
      await riderMarkCreditDelivered(orderId);
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                status: 'delivered',
                paymentStatus: 'credit',
                paymentMethod: 'Credit / Udhaar',
              }
            : o
        )
      );
      setStatusNotice('Order delivered on Credit / Udhaar and automatically added to Customer Udhaar Khata.');
      window.setTimeout(() => setStatusNotice(null), 5000);
    } catch {
      setErrorMsg('Failed to mark order as Credit / Udhaar.');
    } finally {
      setUpdatingId(null);
    }
  };

  const getRiderPaymentBanner = (order: Order): { label: string; className: string; isOnlineVerified: boolean } => {
    if (order.paymentStatus === 'credit' || order.paymentMethod === 'Credit / Udhaar') {
      return {
        label: `Credit / Udhaar (${formatRs(order.total)})`,
        className: 'bg-amber-50 text-amber-900 border-amber-300',
        isOnlineVerified: false,
      };
    }
    const isOnline = isOnlinePaymentMethod(order.paymentMethod);
    if (isOnline && order.paymentStatus === 'paid') {
      return {
        label: t.onlineVerifiedRiderNote,
        className: 'bg-emerald-50 text-[#15803d] border-emerald-300',
        isOnlineVerified: true,
      };
    }
    if (order.paymentMethod === 'online_on_delivery') {
      return {
        label: `${t.onlineOnDeliveryRiderNote} (${formatRs(order.total)})`,
        className: 'bg-blue-50 text-blue-900 border-blue-300',
        isOnlineVerified: false,
      };
    }
    if (order.paymentStatus === 'paid') {
      return {
        label: t.cashPaidRiderNote,
        className: 'bg-emerald-50 text-[#15803d] border-emerald-200',
        isOnlineVerified: false,
      };
    }
    return {
      label: `Collect Cash: ${formatRs(order.total)}`,
      className: 'bg-stone-900 text-white border-stone-900',
      isOnlineVerified: false,
    };
  };

  const pendingCount = activeDeliveries.length;

  return (
    <div className="max-w-3xl mx-auto py-4 px-4 pb-20 space-y-5">
      {/* Rider Header */}
      <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3">
          <img
            src="/tokra-icon.png"
            alt="Tokra"
            width={42}
            height={42}
            className="w-10 h-10 object-contain shrink-0 select-none"
          />
          <div>
            <h1 className="text-lg font-extrabold text-[#1A201C]">{t.riderPanel}</h1>
            <p className="text-xs text-[#5C665F]">
              {riderProfile?.name ?? (user?.username ? `@${user.username}` : user?.email)} · {pendingCount}{' '}
              {lang === 'ur' ? 'باقی ڈیلیوریز' : 'pending'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {notifPermission === 'default' && (
            <button
              type="button"
              onClick={handleEnableBrowserNotifs}
              className="min-h-[42px] px-3 rounded-xl border border-amber-300 bg-amber-50 text-xs font-semibold text-amber-900 flex items-center gap-1.5 hover:bg-amber-100"
            >
              <Bell className="w-4 h-4" />
              <span>{lang === 'ur' ? 'الرٹ آن کریں' : 'Alerts'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void toggleMute()}
            aria-label={muted ? 'Unmute order alerts' : 'Mute order alerts'}
            className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition ${
              muted
                ? 'border-stone-200 bg-stone-100 text-[#5C665F]'
                : !audioReady
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-emerald-200 bg-emerald-50 text-[#15803d]'
            }`}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            <span>
              {muted
                ? lang === 'ur'
                  ? 'خاموش'
                  : 'Muted'
                : !audioReady
                ? lang === 'ur'
                  ? 'آواز چالو کریں'
                  : 'Tap for Sound'
                : lang === 'ur'
                ? 'آواز آن'
                : 'Sound On'}
            </span>
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadDeliveries(true)}
            className="min-h-[42px] px-3 rounded-xl border border-stone-200 text-xs font-semibold text-[#1A201C] flex items-center gap-1.5 hover:bg-stone-50 disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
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

      {/* New Assigned Delivery Notifications */}
      {newOrderAlerts.length > 0 && (
        <div className="space-y-2" role="status" aria-live="polite">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold text-[#1A201C] flex items-center gap-1.5">
              <BellRing className="w-4 h-4 text-[#15803d]" />
              <span>
                {lang === 'ur'
                  ? `نئی تفویض کردہ ڈیلیوریز (${newOrderAlerts.length})`
                  : `New Assigned Deliveries (${newOrderAlerts.length})`}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setNewOrderAlerts([])}
              className="text-xs font-semibold text-[#5C665F] hover:text-[#1A201C] hover:underline"
            >
              {lang === 'ur' ? 'سب بند کریں' : 'Dismiss All'}
            </button>
          </div>
          {newOrderAlerts.map((ord) => (
            <div
              key={ord.id}
              className={`rounded-2xl border p-3.5 shadow-sm flex items-center justify-between gap-2 ${
                ord.isUrgent
                  ? 'bg-red-50 border-red-300 text-red-950'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-950'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-extrabold ${
                    ord.isUrgent ? 'bg-red-600 text-white' : 'bg-[#15803d] text-white'
                  }`}
                >
                  {ord.isUrgent && <Zap className="w-3 h-3" />}
                  <span>{ord.isUrgent ? t.urgentBadge : t.normalBadge}</span>
                </span>
                <span className="font-mono font-bold">{ord.orderNumber}</span>
                <span>·</span>
                <span className="font-bold">{ord.customerName}</span>
                {ord.houseNo && (
                  <>
                    <span>·</span>
                    <span className="truncate max-w-[160px]">{ord.houseNo}</span>
                  </>
                )}
                <span>·</span>
                <span className="font-extrabold tabular-nums">{formatRs(ord.total)}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setNewOrderAlerts((prev) => prev.filter((a) => a.id !== ord.id))}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-stone-500 hover:bg-white/70 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs font-semibold text-amber-900"
        >
          {statusNotice}
        </div>
      )}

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
      ) : sections.length === 0 ? (
        <div className="bg-white rounded-3xl border border-stone-200 p-10 text-center space-y-2">
          <Truck className="w-9 h-9 text-stone-300 mx-auto" />
          <p className="font-bold text-[#1A201C]">
            {lang === 'ur' ? 'ابھی کوئی ڈیلیوری تفویض نہیں ہوئی' : 'No deliveries assigned yet'}
          </p>
          <p className="text-xs text-[#5C665F]">
            {lang === 'ur'
              ? 'جب ایڈمن آپ کو آرڈر تفویض کرے گا تو وہ یہاں نظر آئے گا۔'
              : 'Orders assigned to you by admin will appear here.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {sections.map((section) => (
            <section key={section.key} className="space-y-3">
              <h2 className="text-sm font-bold text-[#15803d] uppercase tracking-wider px-1">
                {section.title} ({section.list.length})
              </h2>

              <div className="space-y-3">
                {section.list.map((order) => {
                  const isDelivered = order.status === 'delivered';
                  const isActiveUrgent = order.isUrgent && !isDelivered;
                  const payBanner = getRiderPaymentBanner(order);
                  const hasPin = order.lat != null && order.lng != null;
                  const { houseAddress, landmark } = splitHouseAndLandmark(order.houseNo);
                  return (
                    <div
                      key={order.id}
                      className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-3.5 shadow-sm ${
                        isDelivered
                          ? 'border-stone-200 opacity-75'
                          : isActiveUrgent
                          ? 'border-red-400 ring-1 ring-red-100 bg-red-50/15'
                          : 'border-emerald-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C665F] font-mono">
                            <span>
                              {order.orderNumber} · {getOrderStatusLabel(order.status, lang)}
                            </span>
                            {order.isUrgent && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-red-600 text-white px-2 py-0.5 text-[11px] font-sans font-extrabold">
                                <Zap className="w-3 h-3" />
                                <span>{t.urgentBadge}</span>
                              </span>
                            )}
                          </div>
                          <h3 className="text-base font-extrabold text-[#1A201C] mt-1">{order.customerName}</h3>
                          <p className="text-xs text-[#5C665F]">
                            {order.deliveryDate || order.dateKey} ·{' '}
                            {getDeliverySlotDisplayLabel(order.deliverySlot, lang)}
                          </p>
                        </div>
                        <div className="text-end shrink-0 space-y-1 max-w-[55%]">
                          <div className="text-base font-extrabold text-[#15803d] tabular-nums">
                            {formatRs(order.total)}
                          </div>
                          <span
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold text-start ${payBanner.className}`}
                          >
                            {payBanner.isOnlineVerified && <ShieldCheck className="w-3.5 h-3.5 shrink-0" />}
                            <span>{payBanner.label}</span>
                          </span>
                        </div>
                      </div>

                      {/* Written Address, Landmark & GPS Pin Status */}
                      <div className="rounded-xl border border-stone-200 bg-[#FAF9F6] p-3 space-y-1.5 text-xs">
                        <div className="flex items-start gap-2">
                          <MapPin className="w-4 h-4 text-[#15803d] shrink-0 mt-0.5" />
                          <div className="space-y-1 min-w-0">
                            <p className="text-sm font-bold text-[#1A201C] leading-snug break-words">
                              {houseAddress ||
                                (hasPin
                                  ? lang === 'ur'
                                    ? 'GPS پن مقام'
                                    : 'Pinned Map Location'
                                  : '—')}
                            </p>
                            {landmark && (
                              <p className="text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1 inline-block">
                                {t.landmarkBadgeLabel} {landmark}
                              </p>
                            )}
                            <p className={`text-[11px] font-semibold ${hasPin ? 'text-[#15803d]' : 'text-amber-800'}`}>
                              {hasPin ? t.gpsPinShared : t.gpsPinNotShared}
                            </p>
                          </div>
                        </div>
                        {order.note && (
                          <p className="pt-1.5 border-t border-stone-200 text-xs text-[#1A201C]">
                            <span className="font-bold text-[#5C665F]">{t.deliveryNoteLabel}</span> {order.note}
                          </p>
                        )}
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
                        {order.isUrgent && order.urgentFee > 0 && (
                          <div className="pt-1 border-t border-stone-200 flex justify-between font-semibold text-amber-800">
                            <span>{t.urgentFeeLabel}</span>
                            <span className="tabular-nums">+{formatRs(order.urgentFee)}</span>
                          </div>
                        )}
                      </div>

                      <div className="space-y-2">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {hasPin ? (
                            <a
                              href={buildGoogleMapsUrl(order.lat as number, order.lng as number)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-[42px] rounded-xl bg-gray-100 px-3 text-xs font-semibold text-gray-900 flex items-center justify-center gap-1.5 hover:bg-gray-200/70"
                            >
                              <MapPin className="w-4 h-4 text-[#1B7F4B]" />
                              <span>Google Maps</span>
                            </a>
                          ) : (
                            <div className="min-h-[42px] rounded-xl bg-gray-50 px-3 text-[11px] text-gray-500 flex items-center justify-center text-center">
                              No GPS pin
                            </div>
                          )}
                          <a
                            href={`tel:${order.customerPhone.replace(/[^\d+]/g, '')}`}
                            className="min-h-[42px] rounded-xl bg-gray-100 px-3 text-xs font-semibold text-gray-900 flex items-center justify-center gap-1.5 hover:bg-gray-200/70"
                          >
                            <Phone className="w-4 h-4 text-[#1B7F4B]" />
                            <span>Call</span>
                          </a>

                          {order.paymentStatus === 'credit' || order.paymentMethod === 'Credit / Udhaar' ? (
                            <div className="min-h-[42px] rounded-xl bg-amber-50 text-amber-900 px-3 text-xs font-bold flex items-center justify-center gap-1.5">
                              <BookOpen className="w-4 h-4 shrink-0" />
                              <span>Credit / Udhaar</span>
                            </div>
                          ) : order.paymentStatus !== 'paid' ? (
                            <button
                              type="button"
                              disabled={updatingId === order.id}
                              onClick={() => handleMarkPaymentReceived(order.id)}
                              className="min-h-[42px] rounded-xl bg-emerald-50 text-[#1B7F4B] px-3 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-emerald-100 disabled:opacity-60"
                            >
                              <Banknote className="w-4 h-4 shrink-0" />
                              <span>Payment Received (Paid)</span>
                            </button>
                          ) : (
                            <div className="min-h-[42px] rounded-xl bg-emerald-50/70 text-[#1B7F4B] px-3 text-xs font-bold flex items-center justify-center gap-1.5">
                              <ShieldCheck className="w-4 h-4 shrink-0" />
                              <span>Paid</span>
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={isDelivered || updatingId === order.id}
                            onClick={() => handleMarkDelivered(order.id)}
                            className={`min-h-[42px] rounded-xl px-4 text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                              isDelivered
                                ? 'bg-gray-100 text-gray-500 cursor-default'
                                : 'bg-[#1B7F4B] text-white hover:bg-[#15663C]'
                            }`}
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>
                              {isDelivered
                                ? 'Delivered'
                                : updatingId === order.id
                                ? '...'
                                : t.markDeliveredBtn}
                            </span>
                          </button>
                        </div>

                        {/* Rider-Only Credit / Udhaar Delivery Action */}
                        {order.paymentStatus !== 'paid' &&
                          order.paymentStatus !== 'credit' &&
                          order.paymentMethod !== 'Credit / Udhaar' && (
                            <div className="pt-1">
                              {confirmCreditId === order.id ? (
                                <div className="rounded-xl bg-amber-50 p-3 flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-xs font-semibold text-amber-950">
                                    Deliver {formatRs(order.total)} on Credit / Udhaar to {order.customerName}?
                                  </p>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={updatingId === order.id}
                                      onClick={() => void handleMarkCreditDelivered(order.id)}
                                      className="min-h-[36px] px-3 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold disabled:opacity-60"
                                    >
                                      Confirm Udhaar
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmCreditId(null)}
                                      className="min-h-[36px] px-3 rounded-lg bg-white text-gray-700 text-xs font-semibold hover:bg-gray-100"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={updatingId === order.id}
                                  onClick={() => setConfirmCreditId(order.id)}
                                  className="w-full min-h-[40px] rounded-xl bg-amber-50 hover:bg-amber-100/90 text-amber-900 px-3 text-xs font-bold flex items-center justify-center gap-1.5 transition disabled:opacity-60"
                                >
                                  <BookOpen className="w-4 h-4 shrink-0" />
                                  <span>Credit / Udhaar Delivery</span>
                                </button>
                              )}
                            </div>
                          )}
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
