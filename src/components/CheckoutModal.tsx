// v2
import React, { Suspense, useMemo, useState } from 'react';
import {
  Banknote,
  Check,
  CheckCircle2,
  Copy,
  Crosshair,
  MapPin,
  Minus,
  Plus,
  ShoppingBasket,
  Smartphone,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import { useLanguage } from '../contexts/LanguageContext';
import { createOrder } from '../lib/apiService';
import type {
  BusinessSettings,
  Colony,
  DeliverySlot,
  LocalOrderRecord,
  PaymentMethod,
  PaymentStatus,
} from '../types';
import {
  calculateCartTotals,
  formatQtyLabel,
  formatRs,
  generateOrderNumber,
  generateUnguessableOrderId,
  getTodayDateKey,
} from '../utils/calculations';

const LazyLeafletPinMap = React.lazy(() => import('./LeafletPinMap'));

interface CheckoutModalProps {
  open: boolean;
  onClose: () => void;
  selectedColony: Colony | null;
  colonies: Colony[];
  onSelectColony: (colony: Colony) => void;
  settings: BusinessSettings;
  onOrderSuccess: (order: LocalOrderRecord) => void;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  open,
  onClose,
  selectedColony,
  colonies,
  onSelectColony,
  settings,
  onOrderSuccess,
}) => {
  const { lang, t } = useLanguage();
  const {
    items,
    addOrUpdateItem,
    removeItem,
    clearCart,
    savedProfile,
    saveCustomerProfile,
    addOrderToHistory,
  } = useCart();

  const [customerName, setCustomerName] = useState(savedProfile?.name ?? '');
  const [customerPhone, setCustomerPhone] = useState(savedProfile?.phone ?? '');
  const [houseNo, setHouseNo] = useState(savedProfile?.houseNo ?? '');
  const [deliverySlot, setDeliverySlot] = useState<DeliverySlot>(savedProfile?.deliverySlot ?? 'morning');
  const [isUrgent, setIsUrgent] = useState(false);
  const [note, setNote] = useState('');

  // Optional GPS coordinates — never defaulted to colony coords; map hidden until captured
  const [lat, setLat] = useState<number | null>(savedProfile?.lat ?? null);
  const [lng, setLng] = useState<number | null>(savedProfile?.lng ?? null);
  const [showMap, setShowMap] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  // Payment state
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [transactionId, setTransactionId] = useState('');
  const [senderNumber, setSenderNumber] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const urgentFeeAmount = Math.max(0, settings.urgentDeliveryFee ?? 50);

  const summary = useMemo(
    () =>
      calculateCartTotals(
        items,
        settings.deliveryFee,
        settings.freeDeliveryAbove,
        isUrgent,
        urgentFeeAmount
      ),
    [items, settings.deliveryFee, settings.freeDeliveryAbove, isUrgent, urgentFeeAmount]
  );

  if (!open) return null;

  const activeColonies = colonies.filter((c) => c.active);
  const activeMethod: PaymentMethod =
    (paymentMethod === 'jazzcash' && !settings.jazzcashEnabled) ||
    (paymentMethod === 'easypaisa' && !settings.easypaisaEnabled)
      ? 'cod'
      : paymentMethod;

  const handleUseCurrentLocation = () => {
    setGeoError(null);
    if (!navigator.geolocation) {
      setGeoError(
        lang === 'ur'
          ? 'آپ کے براؤزر میں GPS دستیاب نہیں۔ مکان/فلیٹ نمبر کافی ہے۔'
          : 'GPS is not supported in this browser. Flat/House number is enough.'
      );
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        setLat(nextLat);
        setLng(nextLng);
        setShowMap(true);
        setLocating(false);
      },
      () => {
        setGeoError(
          lang === 'ur'
            ? 'لوکیشن کی اجازت نہیں ملی۔ کوئی مسئلہ نہیں، مکان نمبر درج کر کے آرڈر کر دیں۔'
            : 'Location access denied. No problem — Flat/House number is enough.'
        );
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleCopyAccount = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!selectedColony) {
      setErrorMsg(lang === 'ur' ? 'براہِ کرم اپنی کالونی منتخب کریں۔' : 'Please select your delivery colony.');
      return;
    }
    if (summary.items.length === 0 || summary.items.some((i) => i.qty <= 0 || i.pricePerUnit <= 0)) {
      setErrorMsg(
        lang === 'ur'
          ? 'آپ کی ٹوکری میں درست اشیاء یا قیمتیں موجود نہیں ہیں۔'
          : 'Cart contains invalid items or prices.'
      );
      return;
    }
    if (customerName.trim().length < 2) {
      setErrorMsg(lang === 'ur' ? 'براہِ کرم اپنا پورا نام درج کریں۔' : 'Please enter your full name.');
      return;
    }

    const PHONE_REGEX = /^03\d{9}$/;
    const phoneClean = customerPhone.replace(/\D/g, '');
    if (!PHONE_REGEX.test(phoneClean)) {
      setErrorMsg(
        lang === 'ur'
          ? 'براہِ کرم درست 11 ہندسوں کا پاکستانی موبائل نمبر درج کریں جو 03 سے شروع ہو (مثلاً 03001234567)۔'
          : 'Please enter a valid 11-digit Pakistani mobile number starting with 03 (e.g. 03001234567).'
      );
      return;
    }
    if (houseNo.trim().length === 0) {
      setErrorMsg(
        lang === 'ur'
          ? 'براہِ کرم مکان یا فلیٹ کا پتہ درج کریں۔'
          : 'Flat or house address is required.'
      );
      return;
    }

    const cleanTid = transactionId.trim();
    const cleanSender = senderNumber.trim();
    if ((activeMethod === 'jazzcash' || activeMethod === 'easypaisa') && cleanTid.length < 4) {
      setErrorMsg(
        lang === 'ur'
          ? 'براہِ کرم ادائیگی کی ٹرانزیکشن آئی ڈی (TID) درج کریں۔'
          : 'Please enter the payment Transaction ID (TID) after sending.'
      );
      return;
    }

    setSubmitting(true);
    const orderId = generateUnguessableOrderId();
    const orderNumber = generateOrderNumber();
    const dateKey = getTodayDateKey();
    const colonyName = lang === 'ur' ? selectedColony.nameUr : selectedColony.nameEn;
    const paymentStatus: PaymentStatus = activeMethod === 'cod' ? 'pending' : 'pending_verification';

    try {
      await createOrder(orderId, {
        orderNumber,
        colonyId: selectedColony.id,
        colonySlug: selectedColony.slug,
        colonyName: selectedColony.nameEn,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        houseNo: houseNo.trim(),
        deliverySlot,
        note: note.trim(),
        lat,
        lng,
        items: summary.items,
        subtotal: summary.subtotal,
        deliveryFee: summary.deliveryFee,
        total: summary.total,
        paymentMethod: activeMethod,
        paymentStatus,
        transactionId: activeMethod === 'cod' ? '' : cleanTid,
        senderNumber: activeMethod === 'cod' ? '' : cleanSender,
        isUrgent,
        urgentFee: summary.urgentFee,
        status: 'new',
        riderId: '',
        riderName: '',
        dateKey,
      });

      const localRecord: LocalOrderRecord = {
        id: orderId,
        orderNumber,
        colonySlug: selectedColony.slug,
        colonyName,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        houseNo: houseNo.trim(),
        deliverySlot,
        note: note.trim(),
        lat,
        lng,
        items: summary.items,
        subtotal: summary.subtotal,
        deliveryFee: summary.deliveryFee,
        total: summary.total,
        paymentMethod: activeMethod,
        paymentStatus,
        transactionId: activeMethod === 'cod' ? '' : cleanTid,
        senderNumber: activeMethod === 'cod' ? '' : cleanSender,
        isUrgent,
        urgentFee: summary.urgentFee,
        status: 'new',
        dateKey,
        createdAtIso: new Date().toISOString(),
      };

      saveCustomerProfile({
        name: customerName.trim(),
        phone: customerPhone.trim(),
        houseNo: houseNo.trim(),
        deliverySlot,
        lat,
        lng,
        colonySlug: selectedColony.slug,
      });
      addOrderToHistory(localRecord);
      clearCart();
      onOrderSuccess(localRecord);
    } catch (err) {
      console.error(err);
      setErrorMsg(
        lang === 'ur'
          ? 'آرڈر بھیجنے میں مسئلہ آیا۔ انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔'
          : 'Could not submit order. Please check your connection and try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const selectedOnlineDetails =
    activeMethod === 'jazzcash'
      ? {
          label: t.jazzcashLabel,
          title: settings.jazzcashTitle,
          number: settings.jazzcashNumber,
          qr: settings.jazzcashQr,
        }
      : activeMethod === 'easypaisa'
      ? {
          label: t.easypaisaLabel,
          title: settings.easypaisaTitle,
          number: settings.easypaisaNumber,
          qr: settings.easypaisaQr,
        }
      : null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end md:items-center justify-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.checkout}
        className="w-full max-w-2xl max-h-[92vh] bg-[#FAF9F6] rounded-t-3xl md:rounded-3xl overflow-hidden flex flex-col shadow-2xl"
      >
        {/* Header */}
        <div className="bg-white px-5 py-4 border-b border-stone-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShoppingBasket className="w-5 h-5 text-[#15803d]" />
            <h2 className="text-lg font-bold text-[#1A201C]">{t.yourCart}</h2>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-stone-500 hover:bg-stone-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto p-5 space-y-5">
          {items.length === 0 ? (
            <div className="bg-white rounded-2xl border border-stone-200 p-8 text-center space-y-2">
              <p className="font-bold text-[#1A201C]">{t.emptyCart}</p>
              <p className="text-sm text-[#5C665F]">{t.emptyCartDesc}</p>
            </div>
          ) : (
            <>
              {/* Basket Items with compact lazy thumbnails */}
              <div className="bg-white rounded-2xl border border-stone-200 divide-y divide-stone-100">
                {items.map((item) => {
                  const isKg = item.product.unit === 'kg';
                  const step = isKg ? 0.25 : 1;
                  return (
                    <div key={item.product.id} className="p-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.product.imageUrl && (
                          <img
                            src={item.product.imageUrl}
                            alt={item.product.nameEn}
                            loading="lazy"
                            decoding="async"
                            width={40}
                            height={40}
                            className="w-10 h-10 rounded-lg object-cover bg-stone-100 shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#1A201C] truncate">
                            {lang === 'ur' ? item.product.nameUr : item.product.nameEn}
                          </p>
                          <p className="text-xs text-[#5C665F] tabular-nums">
                            {formatQtyLabel(item.qty, item.product.unit, lang)} ·{' '}
                            {formatRs(Math.round(item.qty * item.product.pricePerUnit))}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          aria-label={`Decrease ${item.product.nameEn}`}
                          onClick={() => addOrUpdateItem(item.product, Number((item.qty - step).toFixed(3)))}
                          className="w-9 h-9 rounded-lg border border-stone-200 flex items-center justify-center text-[#1A201C]"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Increase ${item.product.nameEn}`}
                          onClick={() => addOrUpdateItem(item.product, Number((item.qty + step).toFixed(3)))}
                          className="w-9 h-9 rounded-lg border border-stone-200 flex items-center justify-center text-[#1A201C]"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${item.product.nameEn}`}
                          onClick={() => removeItem(item.product.id)}
                          className="w-9 h-9 rounded-lg text-red-600 hover:bg-red-50 flex items-center justify-center"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Checkout Form */}
              <form id="checkout-form" onSubmit={handleSubmit} className="space-y-4">
                {savedProfile && (
                  <div className="flex items-center gap-2 text-xs font-medium text-[#15803d] bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{t.useSavedDetails}</span>
                  </div>
                )}

                {!selectedColony && activeColonies.length > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2">
                    <label htmlFor="checkout-colony" className="block text-xs font-bold text-amber-900">
                      {t.selectColony} *
                    </label>
                    <select
                      id="checkout-colony"
                      value=""
                      onChange={(e) => {
                        const found = activeColonies.find((c) => c.slug === e.target.value);
                        if (found) onSelectColony(found);
                      }}
                      className="w-full min-h-[44px] rounded-xl border border-amber-300 bg-white px-3 text-sm font-semibold"
                    >
                      <option value="" disabled>
                        {t.selectColony}
                      </option>
                      {activeColonies.map((c) => (
                        <option key={c.id} value={c.slug}>
                          {lang === 'ur' ? c.nameUr : c.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="bg-white rounded-2xl border border-stone-200 p-4 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="cust-name" className="block text-xs font-semibold text-[#5C665F] mb-1">
                        {t.customerName} *
                      </label>
                      <input
                        id="cust-name"
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                      />
                    </div>
                    <div>
                      <label htmlFor="cust-phone" className="block text-xs font-semibold text-[#5C665F] mb-1">
                        {t.customerPhone} *
                      </label>
                      <input
                        id="cust-phone"
                        type="tel"
                        required
                        placeholder="03001234567"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="cust-house" className="block text-xs font-semibold text-[#5C665F] mb-1">
                      {t.houseNo}
                      {selectedColony ? ` (${lang === 'ur' ? selectedColony.nameUr : selectedColony.nameEn})` : ''} *
                    </label>
                    <input
                      id="cust-house"
                      type="text"
                      required
                      placeholder={lang === 'ur' ? 'مثال: مکان نمبر 14، گلی 5' : 'e.g. House 14, Street 5'}
                      value={houseNo}
                      onChange={(e) => setHouseNo(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-[#5C665F] mb-1.5">{t.deliverySlot}</span>
                    <div className="grid grid-cols-2 gap-2.5">
                      {(['morning', 'evening'] as DeliverySlot[]).map((slot) => (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setDeliverySlot(slot)}
                          className={`min-h-[44px] rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold border transition ${
                            deliverySlot === slot
                              ? 'bg-[#15803d] text-white border-[#15803d]'
                              : 'bg-[#FAF9F6] text-[#1A201C] border-stone-200'
                          }`}
                        >
                          {slot === 'morning' ? t.morningSlot : t.eveningSlot}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-[#5C665F] mb-1.5">{t.deliverySpeed}</span>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setIsUrgent(false)}
                        className={`min-h-[44px] rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold border transition flex items-center justify-center gap-1.5 ${
                          !isUrgent
                            ? 'bg-[#15803d] text-white border-[#15803d]'
                            : 'bg-[#FAF9F6] text-[#1A201C] border-stone-200'
                        }`}
                      >
                        <span>{t.normalDelivery}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsUrgent(true)}
                        className={`min-h-[44px] rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold border transition flex items-center justify-center gap-1.5 ${
                          isUrgent
                            ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                            : 'bg-amber-50/50 text-[#1A201C] border-amber-200 hover:border-amber-400'
                        }`}
                      >
                        <Zap className="w-4 h-4 shrink-0" />
                        <span>
                          {t.urgentDelivery}
                          {urgentFeeAmount > 0 ? ` (+${formatRs(urgentFeeAmount)})` : ''}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="cust-note" className="block text-xs font-semibold text-[#5C665F] mb-1">
                      {t.orderNote}
                    </label>
                    <input
                      id="cust-note"
                      type="text"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                    />
                  </div>
                </div>

                {/* Optional GPS Location — Button first, map lazy-loaded only after location capture */}
                <div className="bg-white rounded-2xl border border-stone-200 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-semibold text-[#1A201C] flex items-center gap-1.5">
                        <MapPin className="w-4 h-4 text-[#15803d]" />
                        <span>{t.pinLocation}</span>
                      </span>
                      <p className="text-[11px] text-[#5C665F] mt-0.5">{t.locationOptionalHint}</p>
                    </div>

                    <button
                      type="button"
                      onClick={handleUseCurrentLocation}
                      disabled={locating}
                      className="min-h-[42px] px-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-[#15803d] hover:bg-emerald-100 transition inline-flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <Crosshair className="w-4 h-4" />
                      <span>{locating ? t.locating : t.useCurrentLocation}</span>
                    </button>
                  </div>

                  {lat != null && lng != null && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FAF9F6] border border-stone-200 px-3 py-2 text-xs">
                      <span className="text-[#15803d] font-semibold">
                        {t.locationCaptured}{' '}
                        <span className="font-mono text-[#5C665F]">
                          ({lat.toFixed(4)}, {lng.toFixed(4)})
                        </span>
                      </span>
                      <div className="flex items-center gap-2">
                        {!showMap && (
                          <button
                            type="button"
                            onClick={() => setShowMap(true)}
                            className="font-semibold text-[#15803d] hover:underline"
                          >
                            {t.adjustOnMap}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setLat(null);
                            setLng(null);
                            setShowMap(false);
                          }}
                          className="font-semibold text-stone-500 hover:text-red-600"
                        >
                          {lang === 'ur' ? 'ختم کریں' : 'Clear'}
                        </button>
                      </div>
                    </div>
                  )}

                  {geoError && <p className="text-xs text-amber-800 bg-amber-50 rounded-xl p-2.5">{geoError}</p>}

                  {showMap && lat != null && lng != null && (
                    <Suspense
                      fallback={
                        <div className="w-full h-44 rounded-2xl border border-stone-200 bg-stone-100 animate-pulse flex items-center justify-center text-xs text-[#5C665F]">
                          Loading map...
                        </div>
                      }
                    >
                      <LazyLeafletPinMap
                        lat={lat}
                        lng={lng}
                        onChange={(nextLat, nextLng) => {
                          setLat(nextLat);
                          setLng(nextLng);
                        }}
                      />
                    </Suspense>
                  )}
                </div>

                {/* Payment Method (COD + enabled JazzCash / Easypaisa) */}
                <div className="bg-white rounded-2xl border border-stone-200 p-4 space-y-3.5">
                  <span className="block text-xs font-semibold text-[#5C665F]">{t.paymentMethod}</span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('cod')}
                      className={`min-h-[44px] flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold border-2 transition ${
                        activeMethod === 'cod'
                          ? 'border-[#15803d] bg-emerald-50 text-[#15803d]'
                          : 'border-stone-200 bg-[#FAF9F6] text-[#1A201C]'
                      }`}
                    >
                      <Banknote className="w-4 h-4 shrink-0" />
                      <span>{t.codLabel}</span>
                    </button>

                    {settings.jazzcashEnabled && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('jazzcash')}
                        className={`min-h-[44px] flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold border-2 transition ${
                          activeMethod === 'jazzcash'
                            ? 'border-[#15803d] bg-emerald-50 text-[#15803d]'
                            : 'border-stone-200 bg-[#FAF9F6] text-[#1A201C]'
                        }`}
                      >
                        <Smartphone className="w-4 h-4 shrink-0 text-red-600" />
                        <span>{t.jazzcashLabel}</span>
                      </button>
                    )}

                    {settings.easypaisaEnabled && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('easypaisa')}
                        className={`min-h-[44px] flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold border-2 transition ${
                          activeMethod === 'easypaisa'
                            ? 'border-[#15803d] bg-emerald-50 text-[#15803d]'
                            : 'border-stone-200 bg-[#FAF9F6] text-[#1A201C]'
                        }`}
                      >
                        <Smartphone className="w-4 h-4 shrink-0 text-emerald-600" />
                        <span>{t.easypaisaLabel}</span>
                      </button>
                    )}
                  </div>

                  {selectedOnlineDetails && (
                    <div className="rounded-2xl bg-[#FAF9F6] border border-stone-200 p-4 space-y-3">
                      <div className="flex flex-col sm:flex-row gap-4 items-center sm:items-start">
                        {selectedOnlineDetails.qr && (
                          <img
                            src={selectedOnlineDetails.qr}
                            alt={`${selectedOnlineDetails.label} QR`}
                            loading="lazy"
                            decoding="async"
                            className="w-36 h-36 object-contain rounded-xl border border-stone-200 bg-white p-1.5 shrink-0"
                          />
                        )}
                        <div className="flex-1 w-full space-y-2 text-start">
                          <div className="text-xs font-bold text-[#1A201C]">
                            {selectedOnlineDetails.label}
                          </div>
                          {selectedOnlineDetails.title && (
                            <div className="text-xs text-[#5C665F]">
                              {lang === 'ur' ? 'اکاؤنٹ ٹائٹل:' : 'Account Title:'}{' '}
                              <span className="font-bold text-[#1A201C]">{selectedOnlineDetails.title}</span>
                            </div>
                          )}
                          {selectedOnlineDetails.number && (
                            <div className="flex items-center justify-between gap-2 bg-white border border-stone-200 rounded-xl px-3 py-2">
                              <span className="font-mono text-sm font-bold text-[#1A201C] tabular-nums">
                                {selectedOnlineDetails.number}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyAccount(activeMethod, selectedOnlineDetails.number)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-[#15803d] hover:bg-emerald-100"
                              >
                                {copiedKey === activeMethod ? (
                                  <>
                                    <Check className="w-3.5 h-3.5" />
                                    <span>{t.copied}</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>{t.copyNumber}</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <label htmlFor="pay-tid" className="block text-xs font-semibold text-[#5C665F] mb-1">
                            {t.transactionIdLabel} *
                          </label>
                          <input
                            id="pay-tid"
                            type="text"
                            required
                            minLength={4}
                            placeholder={lang === 'ur' ? 'مثال: 0123456789' : 'e.g. 0123456789'}
                            value={transactionId}
                            onChange={(e) => setTransactionId(e.target.value)}
                            className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                          />
                        </div>
                        <div>
                          <label htmlFor="pay-sender" className="block text-xs font-semibold text-[#5C665F] mb-1">
                            {t.senderNumberLabel}
                          </label>
                          <input
                            id="pay-sender"
                            type="tel"
                            placeholder="03001234567"
                            value={senderNumber}
                            onChange={(e) => setSenderNumber(e.target.value)}
                            className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                          />
                        </div>
                      </div>

                      <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                        {t.paymentVerificationNote}
                      </p>
                    </div>
                  )}
                </div>

                {/* Totals */}
                <div className="bg-white rounded-2xl border border-stone-200 p-4 space-y-2 text-sm">
                  <div className="flex justify-between text-[#5C665F]">
                    <span>{t.subtotal}</span>
                    <span className="tabular-nums font-semibold">{formatRs(summary.subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-[#5C665F]">
                    <span>{t.deliveryFee}</span>
                    <span className="tabular-nums font-semibold">
                      {summary.deliveryFee === 0 ? t.free : formatRs(summary.deliveryFee)}
                    </span>
                  </div>
                  {isUrgent && (
                    <div className="flex justify-between text-amber-700 font-semibold">
                      <span className="inline-flex items-center gap-1">
                        <Zap className="w-3.5 h-3.5" />
                        <span>{t.urgentFeeLabel}</span>
                      </span>
                      <span className="tabular-nums">+{formatRs(summary.urgentFee)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-base font-extrabold text-[#1A201C] pt-2 border-t border-stone-100">
                    <span>{t.total}</span>
                    <span className="tabular-nums text-[#15803d]">{formatRs(summary.total)}</span>
                  </div>
                </div>

                {errorMsg && (
                  <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-red-700">
                    {errorMsg}
                  </div>
                )}
              </form>
            </>
          )}
        </div>

        {/* Footer Submit */}
        {items.length > 0 && (
          <div className="bg-white p-4 border-t border-stone-200">
            <button
              type="submit"
              form="checkout-form"
              disabled={submitting || !selectedColony}
              className="w-full min-h-[50px] rounded-2xl bg-[#15803d] text-white text-base font-bold hover:bg-[#166534] transition disabled:opacity-60 shadow-sm"
            >
              {submitting ? t.placingOrder : `${t.placeOrder} · ${formatRs(summary.total)}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default CheckoutModal;
