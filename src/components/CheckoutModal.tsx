// v4 - Tokra Phase 3 Unified Cart Drawer + Checkout Flow
import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  CalendarClock,
  CheckCircle2,
  Clock,
  Crosshair,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBasket,
  Trash2,
  Truck,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { useLanguage } from '../contexts/LanguageContext';
import { ApiError, createOrder, updateCustomerProfile } from '../lib/apiService';
import type {
  BusinessSettings,
  DeliverySlot,
  LocalOrderRecord,
  PaymentMethod,
  PaymentStatus,
} from '../types';
import {
  buildWhatsAppContactUrl,
  calculateCartTotals,
  formatQtyLabel,
  formatRs,
  generateOrderNumber,
  generateUnguessableOrderId,
  getActiveOnlinePaymentConfig,
  getTodayDateKey,
  isOnlinePaymentMethod,
  resolveDeliverySlotSchedule,
  splitHouseAndLandmark,
} from '../utils/calculations';
import CartDrawerPanel from './CartDrawerPanel';
import OnlinePaymentDetailsCard from './OnlinePaymentDetailsCard';

const LazyLeafletPinMap = React.lazy(() => import('./LeafletPinMap'));

// Default Arifwala, Punjab coordinates when dropping a pin without GPS
const ARIFWALA_DEFAULT_LAT = 30.2906;
const ARIFWALA_DEFAULT_LNG = 73.0658;

interface CheckoutModalProps {
  open: boolean;
  onClose: () => void;
  settings: BusinessSettings;
  onOrderSuccess: (order: LocalOrderRecord) => void;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  open,
  onClose,
  settings,
  onOrderSuccess,
}) => {
  const { lang, t } = useLanguage();
  const { user, role, customerProfile, signIn, signUpCustomer, refreshAuthRole } = useAuth();
  const {
    items,
    addOrUpdateItem,
    removeItem,
    clearCart,
    savedProfile,
    saveCustomerProfile,
    addOrderToHistory,
  } = useCart();

  // Two-step flow: 'cart' (Slide-over Cart Drawer) -> 'checkout' (Full Checkout View)
  const [step, setStep] = useState<'cart' | 'checkout'>('cart');

  // Inline returning customer login state
  const [showInlineLogin, setShowInlineLogin] = useState(false);
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginSubmitting, setLoginSubmitting] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Billing details state (First Name only, Street/House Address, Satellite Pin, Phone, Delivery Slot, Email optional)
  const [firstName, setFirstName] = useState('');
  const [houseNo, setHouseNo] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [email, setEmail] = useState('');
  const [deliverySlot, setDeliverySlot] = useState<DeliverySlot>('morning');
  const [note, setNote] = useState('');

  // Satellite map pin state
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [mapResizeTick, setMapResizeTick] = useState(0);
  const [locating, setLocating] = useState(false);
  const [geoAccuracy, setGeoAccuracy] = useState<number | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);

  // Create an account? (Username + Password with eye toggle; no email required)
  const [createAccount, setCreateAccount] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  // Ship to a different address?
  const [shipDifferent, setShipDifferent] = useState(false);
  const [shipName, setShipName] = useState('');
  const [shipAddress, setShipAddress] = useState('');
  const [shipPhone, setShipPhone] = useState('');

  // Payment method: strictly 2 options ('cod' | 'online_on_delivery')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Track which profile source has been hydrated so user edits aren't clobbered
  const lastHydratedKeyRef = useRef<string>('');

  // Reset to cart drawer whenever modal freshly opens
  useEffect(() => {
    if (open) {
      setStep('cart');
      setErrorMsg(null);
      setLoginError(null);
      lastHydratedKeyRef.current = '';
    }
  }, [open]);

  // Auto-fill fields from logged-in customer profile (priority) or local savedProfile
  useEffect(() => {
    if (!open) return;

    const hydrationKey =
      role === 'customer' && customerProfile
        ? `auth:${customerProfile.id}:${customerProfile.updatedAt ?? ''}`
        : savedProfile
        ? `local:${savedProfile.phone}:${savedProfile.name}`
        : 'guest';

    if (lastHydratedKeyRef.current === hydrationKey) return;
    lastHydratedKeyRef.current = hydrationKey;

    if (role === 'customer' && customerProfile) {
      const parsedAddr = splitHouseAndLandmark(customerProfile.lastHouseNo || '');
      setFirstName(customerProfile.name || '');
      setHouseNo(parsedAddr.houseAddress || '');
      setCustomerPhone(customerProfile.phone || '');
      setEmail(customerProfile.email || '');
      setLat(customerProfile.lastLat ?? null);
      setLng(customerProfile.lastLng ?? null);
      setShowInlineLogin(false);
      setCreateAccount(false);
      if (savedProfile?.deliverySlot) {
        setDeliverySlot(savedProfile.deliverySlot);
      }
    } else if (savedProfile) {
      const parsedAddr = splitHouseAndLandmark(savedProfile.houseNo || '');
      setFirstName(savedProfile.name || '');
      setHouseNo(parsedAddr.houseAddress || '');
      setCustomerPhone(savedProfile.phone || '');
      setEmail(savedProfile.email || '');
      setLat(savedProfile.lat ?? null);
      setLng(savedProfile.lng ?? null);
      setDeliverySlot(savedProfile.deliverySlot || 'morning');
    }
  }, [open, role, customerProfile, savedProfile]);

  useEffect(() => {
    if (open && step === 'checkout' && showMap) {
      setMapResizeTick((n) => n + 1);
    }
  }, [open, step, showMap]);

  const isUrgent = deliverySlot === 'urgent';
  const standardFee = Math.max(0, settings.standardDeliveryFee ?? settings.deliveryFee ?? 0);
  const urgentFeeAmount = Math.max(0, settings.urgentDeliveryFee ?? 50);
  const onlineConfig = useMemo(() => getActiveOnlinePaymentConfig(settings), [settings]);
  const whatsappHelpUrl = useMemo(
    () => buildWhatsAppContactUrl(settings.whatsappNumber),
    [settings.whatsappNumber]
  );

  const summary = useMemo(
    () =>
      calculateCartTotals(
        items,
        standardFee,
        settings.freeDeliveryAbove,
        isUrgent,
        urgentFeeAmount
      ),
    [items, standardFee, settings.freeDeliveryAbove, isUrgent, urgentFeeAmount]
  );

  // Live PKT delivery slot schedule calculation (recomputed whenever slot or checkout view opens)
  const slotSchedules = useMemo(() => {
    const now = new Date();
    return {
      morning: resolveDeliverySlotSchedule('morning', now),
      evening: resolveDeliverySlotSchedule('evening', now),
      urgent: resolveDeliverySlotSchedule('urgent', now),
    };
    // Re-evaluate when modal opens or switches to checkout
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, step]);

  const activeSlotSchedule = slotSchedules[deliverySlot];

  if (!open) return null;

  const activeMethod: PaymentMethod =
    !onlineConfig.enabled && isOnlinePaymentMethod(paymentMethod) ? 'cod' : paymentMethod;

  const hasMapPin = lat != null && lng != null;
  const hasWrittenAddress = houseNo.trim().length > 0;
  const totalDeliveryCharge = summary.deliveryFee + summary.urgentFee;

  const handleInlineLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    if (!loginUsername.trim() || !loginPassword) {
      setLoginError(
        lang === 'ur' ? 'یوزر نیم اور پاس ورڈ درج کریں۔' : 'Please enter your username and password.'
      );
      return;
    }
    setLoginSubmitting(true);
    try {
      await signIn(loginUsername.trim(), loginPassword);
      setLoginPassword('');
      setShowInlineLogin(false);
    } catch (err) {
      if (err instanceof ApiError && err.message) {
        setLoginError(err.message);
      } else {
        setLoginError(lang === 'ur' ? 'غلط یوزر نیم یا پاس ورڈ۔' : 'Invalid username or password.');
      }
    } finally {
      setLoginSubmitting(false);
    }
  };

  const handleUseCurrentLocation = () => {
    setGeoError(null);
    if (!navigator.geolocation) {
      setGeoError(
        lang === 'ur'
          ? 'اس براؤزر میں GPS دستیاب نہیں۔ آپ "سیٹلائٹ نقشے پر پن لگائیں" سے خود پن رکھ سکتے ہیں۔'
          : 'GPS is not supported in this browser. Tap "Drop Pin on Satellite Map" to place your pin manually.'
      );
      return;
    }
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setGeoError(
        lang === 'ur'
          ? 'GPS کے لیے محفوظ HTTPS کنکشن ضروری ہے۔ آپ سیٹلائٹ نقشے پر خود پن لگا سکتے ہیں۔'
          : 'GPS requires HTTPS. You can tap "Drop Pin on Satellite Map" to place your pin manually.'
      );
      return;
    }

    const onGeoSuccess = (pos: GeolocationPosition) => {
      const nextLat = Number(pos.coords.latitude.toFixed(6));
      const nextLng = Number(pos.coords.longitude.toFixed(6));
      setLat(nextLat);
      setLng(nextLng);
      setGeoAccuracy(Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null);
      setShowMap(true);
      setMapResizeTick((n) => n + 1);
      setLocating(false);
    };

    const handleFinalGeoError = (err: GeolocationPositionError) => {
      setLocating(false);
      if (err.code === 1) {
        setGeoError(
          lang === 'ur'
            ? 'لوکیشن کی اجازت بند ہے۔ آپ سیٹلائٹ نقشے پر خود پن لگا سکتے ہیں یا اوپر پتہ لکھ دیں۔'
            : 'Location permission denied. Tap "Drop Pin on Satellite Map" or type your street address above.'
        );
      } else {
        setGeoError(
          lang === 'ur'
            ? 'GPS سگنل نہیں ملا۔ سیٹلائٹ نقشے پر خود پن لگائیں یا پتہ درج کریں۔'
            : 'Could not read GPS right now. Tap "Drop Pin on Satellite Map" or type your address above.'
        );
      }
    };

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      onGeoSuccess,
      (err) => {
        if (err.code === 3) {
          navigator.geolocation.getCurrentPosition(onGeoSuccess, handleFinalGeoError, {
            enableHighAccuracy: false,
            timeout: 10000,
            maximumAge: 120000,
          });
          return;
        }
        handleFinalGeoError(err);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  };

  const handleDropPinOnSatelliteMap = () => {
    setGeoError(null);
    if (lat == null || lng == null) {
      setLat(ARIFWALA_DEFAULT_LAT);
      setLng(ARIFWALA_DEFAULT_LNG);
    }
    setShowMap(true);
    setMapResizeTick((n) => n + 1);
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (summary.items.length === 0 || summary.items.some((i) => i.qty <= 0 || i.pricePerUnit <= 0)) {
      setErrorMsg(
        lang === 'ur'
          ? 'آپ کی ٹوکری میں درست اشیاء یا قیمتیں موجود نہیں ہیں۔'
          : 'Your cart is empty or contains invalid items.'
      );
      return;
    }

    const cleanFirstName = firstName.trim();
    if (cleanFirstName.length < 2) {
      setErrorMsg(
        lang === 'ur' ? 'براہِ کرم اپنا نام (First Name) درج کریں۔' : 'Please enter your First Name.'
      );
      return;
    }

    // Conditional Smart Map Rule: require at least one of Street Address OR Satellite Map Pin
    const cleanHouseNo = houseNo.trim();
    if (!hasMapPin && cleanHouseNo.length === 0) {
      setErrorMsg(
        lang === 'ur'
          ? 'گلی / مکان کا پتہ درج کریں یا سیٹلائٹ نقشے پر اپنا مقام پن کریں (کم از کم ایک ضروری ہے)۔'
          : 'Please enter your Street / House Address OR drop a pin on the satellite map.'
      );
      return;
    }

    const PHONE_REGEX = /^03\d{9}$/;
    const phoneClean = customerPhone.replace(/\D/g, '');
    if (!PHONE_REGEX.test(phoneClean)) {
      setErrorMsg(
        lang === 'ur'
          ? 'براہِ کرم درست 11 ہندسوں کا موبائل نمبر درج کریں جو 03 سے شروع ہو (مثلاً 03001234567)۔'
          : 'Please enter a valid 11-digit mobile number starting with 03 (e.g. 03001234567).'
      );
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg(
        lang === 'ur'
          ? 'براہِ کرم درست ای میل ایڈریس درج کریں یا خالی چھوڑ دیں۔'
          : 'Please enter a valid email address or leave it blank.'
      );
      return;
    }

    if (!user && createAccount) {
      const uname = newUsername.trim().toLowerCase();
      if (!/^[a-z0-9_.-]{3,50}$/.test(uname)) {
        setErrorMsg(
          lang === 'ur'
            ? 'اکاؤنٹ بنانے کے لیے درست یوزر نیم (کم از کم 3 حروف یا اعداد) درج کریں۔'
            : 'Please enter a valid username (3–50 letters, numbers, or _ . -) to create an account.'
        );
        return;
      }
      if (newPassword.length < 6) {
        setErrorMsg(
          lang === 'ur'
            ? 'اکاؤنٹ کا پاس ورڈ کم از کم 6 حروف کا ہونا چاہیے۔'
            : 'Account password must be at least 6 characters.'
        );
        return;
      }
    }

    if (shipDifferent && shipAddress.trim().length === 0) {
      setErrorMsg(
        lang === 'ur'
          ? 'دوسرے پتے کی تفصیل درج کریں یا "کسی دوسرے پتے پر ڈیلیور کروائیں" ان چیک کریں۔'
          : 'Please enter the alternate shipping street/house address or uncheck "Ship to a different address?".'
      );
      return;
    }

    setSubmitting(true);
    const orderId = generateUnguessableOrderId();
    const orderNumber = generateOrderNumber();
    const dateKey = getTodayDateKey();
    const scheduleNow = resolveDeliverySlotSchedule(deliverySlot, new Date());
    const effectiveDeliveryDate = scheduleNow.deliveryDate;

    // Compose delivery address & notes cleanly when shipping to a different address
    const effectiveHouseNo = shipDifferent
      ? `Ship To: ${shipName.trim() ? `${shipName.trim()} — ` : ''}${shipAddress.trim()}${
          shipPhone.trim() ? ` (${shipPhone.trim()})` : ''
        }`.slice(0, 200)
      : cleanHouseNo;

    const noteParts: string[] = [];
    if (note.trim()) noteParts.push(note.trim());
    if (shipDifferent && cleanHouseNo) {
      noteParts.push(`Billing Address: ${cleanHouseNo}`);
    }
    if (scheduleNow.isTomorrow && scheduleNow.badgeEn) {
      noteParts.push(`Scheduled: ${scheduleNow.badgeEn}`);
    }
    const finalNote = noteParts.join(' | ').slice(0, 500);

    const paymentStatus: PaymentStatus = activeMethod === 'cod' ? 'pending' : 'pending_verification';

    try {
      // 1. Optional customer account creation (Username + Password only; no email required)
      if (!user && createAccount) {
        await signUpCustomer({
          name: cleanFirstName,
          username: newUsername.trim().toLowerCase(),
          email: cleanEmail || undefined,
          phone: phoneClean,
          password: newPassword,
          houseNo: cleanHouseNo,
          lat,
          lng,
        });
      }

      // 2. Submit order to backend D1
      await createOrder(orderId, {
        orderNumber,
        customerName: cleanFirstName,
        customerPhone: phoneClean,
        houseNo: effectiveHouseNo,
        deliverySlot,
        deliveryDate: effectiveDeliveryDate,
        note: finalNote,
        lat,
        lng,
        items: summary.items,
        subtotal: summary.subtotal,
        deliveryFee: summary.deliveryFee,
        total: summary.total,
        paymentMethod: activeMethod,
        paymentStatus,
        transactionId: '',
        senderNumber: '',
        isUrgent,
        urgentFee: summary.urgentFee,
        status: 'pending',
        riderId: '',
        riderName: '',
        dateKey,
      });

      // 3. Persist updated details back to logged-in customer profile (if customer)
      if (role === 'customer' && user) {
        try {
          await updateCustomerProfile({
            name: cleanFirstName,
            phone: phoneClean,
            email: cleanEmail,
            houseNo: cleanHouseNo,
            lat,
            lng,
          });
          await refreshAuthRole();
        } catch {
          // Order already succeeded; do not block confirmation if profile sync fails
        }
      }

      const localRecord: LocalOrderRecord = {
        id: orderId,
        orderNumber,
        customerName: cleanFirstName,
        customerPhone: phoneClean,
        houseNo: effectiveHouseNo,
        deliverySlot,
        deliveryDate: effectiveDeliveryDate,
        note: finalNote,
        lat,
        lng,
        items: summary.items,
        subtotal: summary.subtotal,
        deliveryFee: summary.deliveryFee,
        total: summary.total,
        paymentMethod: activeMethod,
        paymentStatus,
        transactionId: '',
        senderNumber: '',
        isUrgent,
        urgentFee: summary.urgentFee,
        status: 'pending',
        dateKey,
        createdAtIso: new Date().toISOString(),
      };

      saveCustomerProfile({
        name: cleanFirstName,
        phone: phoneClean,
        email: cleanEmail || undefined,
        houseNo: cleanHouseNo,
        deliverySlot,
        lat,
        lng,
      });
      addOrderToHistory(localRecord);
      clearCart();
      onOrderSuccess(localRecord);
    } catch (err) {
      console.error(err);
      if (err instanceof ApiError && err.message) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          lang === 'ur'
            ? 'آرڈر بھیجنے میں مسئلہ آیا۔ انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔'
            : 'Could not place order. Please check your connection and try again.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  // STEP 1: Slide-Over Cart Drawer
  if (step === 'cart') {
    return (
      <CartDrawerPanel
        items={items}
        subtotal={summary.subtotal}
        onUpdateQty={addOrUpdateItem}
        onRemoveItem={removeItem}
        onClose={onClose}
        onProceedToCheckout={() => {
          setErrorMsg(null);
          setStep('checkout');
        }}
      />
    );
  }

  // STEP 2: Full Smooth Checkout View
  return (
    <div className="fixed inset-0 z-50 bg-[#F7F8F7] flex flex-col overflow-hidden">
      {/* Top Checkout Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-stone-200 px-4 sm:px-6 h-16 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setStep('cart')}
            aria-label={lang === 'ur' ? 'کارٹ پر واپس جائیں' : 'Back to cart'}
            className="min-h-[40px] px-3 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-xs sm:text-sm font-semibold text-[#1A201C] inline-flex items-center gap-1.5 transition"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            <span className="hidden sm:inline">{t.shoppingCartTitle}</span>
          </button>
          <h2 className="text-base sm:text-lg font-bold text-[#1A201C]">{t.checkout}</h2>
        </div>

        <button
          type="button"
          aria-label={lang === 'ur' ? 'چیک آؤٹ بند کریں' : 'Close checkout'}
          onClick={onClose}
          className="w-10 h-10 rounded-xl flex items-center justify-center text-stone-500 hover:bg-stone-100 hover:text-[#1A201C] transition"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* Scrollable Checkout Body */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-7 pb-28">
          {items.length === 0 ? (
            <div className="bg-white rounded-2xl border border-stone-200 p-10 text-center space-y-4 max-w-md mx-auto mt-8">
              <ShoppingBasket className="w-10 h-10 text-stone-300 mx-auto" />
              <p className="font-bold text-[#1A201C]">{t.noProductsInCart}</p>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-6 rounded-xl bg-[#76b72a] text-white text-sm font-bold hover:bg-[#65a120] transition"
              >
                {t.continueShopping}
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Top Banner: Returning customer login (NO coupon banner anywhere) */}
              {!user ? (
                <div className="bg-white rounded-xl border border-stone-200 border-t-[3px] border-t-[#76b72a] overflow-hidden shadow-xs">
                  <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                    <div className="flex items-center gap-2 text-[#1A201C]">
                      <LogIn className="w-4 h-4 text-[#15803d] shrink-0" />
                      <span>{t.returningCustomerPrompt}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowInlineLogin((v) => !v);
                          setLoginError(null);
                        }}
                        aria-expanded={showInlineLogin}
                        className="font-bold text-[#15803d] underline underline-offset-2 hover:text-[#166534]"
                      >
                        {t.returningCustomerAction}
                      </button>
                    </div>
                  </div>

                  {showInlineLogin && (
                    <form
                      onSubmit={handleInlineLogin}
                      className="border-t border-stone-100 bg-[#FAF9F6] px-4 py-4 space-y-3"
                    >
                      <p className="text-xs text-[#5C665F]">
                        {lang === 'ur'
                          ? 'اپنے محفوظ کردہ پتے اور معلومات خودکار بھرنے کے لیے لاگ ان کریں۔'
                          : 'Sign in to auto-fill your saved address, phone number, and satellite map pin.'}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="checkout-login-username"
                            className="block text-xs font-semibold text-[#1A201C] mb-1"
                          >
                            {t.username} *
                          </label>
                          <input
                            id="checkout-login-username"
                            type="text"
                            autoComplete="username"
                            value={loginUsername}
                            onChange={(e) => setLoginUsername(e.target.value)}
                            placeholder={lang === 'ur' ? 'یوزر نیم درج کریں' : 'Enter your username'}
                            className="w-full min-h-[42px] rounded-lg border border-stone-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="checkout-login-password"
                            className="block text-xs font-semibold text-[#1A201C] mb-1"
                          >
                            {t.password} *
                          </label>
                          <div className="relative">
                            <input
                              id="checkout-login-password"
                              type={showLoginPassword ? 'text' : 'password'}
                              autoComplete="current-password"
                              value={loginPassword}
                              onChange={(e) => setLoginPassword(e.target.value)}
                              placeholder="••••••••"
                              className="w-full min-h-[42px] rounded-lg border border-stone-300 bg-white px-3 pe-10 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                            />
                            <button
                              type="button"
                              aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                              onClick={() => setShowLoginPassword((s) => !s)}
                              className="absolute inset-y-0 end-0 px-3 flex items-center text-stone-500 hover:text-[#1A201C]"
                            >
                              {showLoginPassword ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>

                      {loginError && (
                        <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                          {loginError}
                        </p>
                      )}

                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={loginSubmitting}
                          className="min-h-[40px] px-5 rounded-lg bg-[#15803d] hover:bg-[#166534] text-white text-xs sm:text-sm font-bold transition disabled:opacity-60"
                        >
                          {loginSubmitting
                            ? lang === 'ur'
                              ? 'لاگ ان ہو رہا ہے...'
                              : 'Signing in...'
                            : t.signIn}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowInlineLogin(false)}
                          className="min-h-[40px] px-3 text-xs font-semibold text-[#5C665F] hover:text-[#1A201C]"
                        >
                          {lang === 'ur' ? 'منسوخ کریں' : 'Cancel'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2.5 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs sm:text-sm text-[#15803d] font-medium">
                  <UserCheck className="w-4 h-4 shrink-0" />
                  <span>
                    {lang === 'ur'
                      ? `لاگ ان: ${user.username} — ${t.useSavedDetails}`
                      : `Signed in as ${user.username}. ${t.useSavedDetails}`}
                  </span>
                </div>
              )}

              {/* Main 2-Column Checkout Layout (Desktop: Billing Left, Your Order Right) */}
              <form
                id="tokra-checkout-form"
                onSubmit={handleSubmitOrder}
                noValidate
                className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-6 items-start"
              >
                {/* LEFT COLUMN: Billing Details, Smart Satellite Map, Slot, Account, Shipping, Notes */}
                <div className="space-y-5">
                  <section className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 space-y-4">
                    <div className="pb-3 border-b border-stone-100">
                      <h3 className="text-lg font-bold text-[#1A201C]">{t.addressSectionTitle}</h3>
                    </div>

                    {/* First Name ONLY (no Last Name field) */}
                    <div>
                      <label htmlFor="checkout-first-name" className="block text-xs sm:text-sm font-semibold text-[#1A201C] mb-1.5">
                        {t.customerName} <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="checkout-first-name"
                        type="text"
                        required
                        autoComplete="given-name"
                        placeholder={lang === 'ur' ? 'اپنا نام درج کریں' : 'Enter your first name'}
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-stone-300 bg-white px-3.5 text-sm text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                      />
                    </div>

                    {/* Street / House Address (Optional if Satellite Pin is set) */}
                    <div>
                      <label htmlFor="checkout-street" className="block text-xs sm:text-sm font-semibold text-[#1A201C] mb-1.5">
                        {t.houseNo}{' '}
                        {hasMapPin ? (
                          <span className="text-xs font-medium text-[#15803d]">
                            ({lang === 'ur' ? 'اختیاری — سیٹلائٹ پن سیٹ ہے' : 'Optional — map pin selected'})
                          </span>
                        ) : (
                          <span className="text-red-500">*</span>
                        )}
                      </label>
                      <input
                        id="checkout-street"
                        type="text"
                        maxLength={200}
                        placeholder={
                          lang === 'ur'
                            ? 'مکان نمبر، گلی اور محلہ (عارف والا)'
                            : 'House no., street name & mohalla'
                        }
                        value={houseNo}
                        onChange={(e) => setHouseNo(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-stone-300 bg-white px-3.5 text-sm text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                      />
                    </div>

                    {/* Satellite Map Pin Section (Satellite imagery ONLY; optional when address entered) */}
                    <div className="rounded-xl border border-stone-200 bg-[#FAF9F6] p-3.5 sm:p-4 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <span className="text-xs sm:text-sm font-bold text-[#1A201C] flex items-center gap-1.5">
                            <MapPin className="w-4 h-4 text-[#15803d] shrink-0" />
                            <span>
                              {t.pinLocation}{' '}
                              {hasWrittenAddress ? (
                                <span className="text-xs font-medium text-[#5C665F]">
                                  ({lang === 'ur' ? 'اختیاری' : 'Optional'})
                                </span>
                              ) : (
                                <span className="text-xs font-semibold text-[#15803d]">
                                  ({lang === 'ur' ? 'یا اوپر پتہ لکھیں' : 'or enter address above'})
                                </span>
                              )}
                            </span>
                          </span>
                          <p className="text-[11px] text-[#5C665F]">{t.locationOptionalHint}</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handleUseCurrentLocation}
                          disabled={locating}
                          className="min-h-[40px] px-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-[#15803d] hover:bg-emerald-100 transition inline-flex items-center gap-1.5 disabled:opacity-60"
                        >
                          <Crosshair className="w-3.5 h-3.5" />
                          <span>{locating ? t.locating : t.useCurrentLocation}</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleDropPinOnSatelliteMap}
                          className="min-h-[40px] px-3.5 rounded-xl bg-white border border-stone-300 text-xs font-bold text-[#1A201C] hover:bg-stone-50 transition inline-flex items-center gap-1.5"
                        >
                          <MapPin className="w-3.5 h-3.5 text-[#15803d]" />
                          <span>{t.dropPinOnMap}</span>
                        </button>
                      </div>

                      {hasMapPin && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-emerald-200 px-3 py-2 text-xs">
                          <span className="text-[#15803d] font-semibold inline-flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{t.locationCaptured}</span>
                            <span className="font-mono text-[#5C665F]">
                              ({lat.toFixed(4)}, {lng.toFixed(4)}
                              {geoAccuracy != null ? ` · ±${geoAccuracy}m` : ''})
                            </span>
                          </span>
                          <div className="flex items-center gap-3">
                            {!showMap && (
                              <button
                                type="button"
                                onClick={() => {
                                  setShowMap(true);
                                  setMapResizeTick((n) => n + 1);
                                }}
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
                                setGeoAccuracy(null);
                                setShowMap(false);
                              }}
                              className="font-semibold text-stone-500 hover:text-red-600"
                            >
                              {lang === 'ur' ? 'پن ہٹائیں' : 'Clear Pin'}
                            </button>
                          </div>
                        </div>
                      )}

                      {geoError && (
                        <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                          {geoError}
                        </p>
                      )}

                      {showMap && lat != null && lng != null && (
                        <Suspense
                          fallback={
                            <div className="w-full h-56 rounded-2xl border border-stone-200 bg-stone-200 animate-pulse flex items-center justify-center text-xs text-[#5C665F]">
                              {lang === 'ur' ? 'سیٹلائٹ نقشہ لوڈ ہو رہا ہے...' : 'Loading satellite map...'}
                            </div>
                          }
                        >
                          <LazyLeafletPinMap
                            lat={lat}
                            lng={lng}
                            resizeTrigger={mapResizeTick}
                            onChange={(nextLat, nextLng) => {
                              setLat(nextLat);
                              setLng(nextLng);
                            }}
                          />
                        </Suspense>
                      )}
                    </div>

                    {/* Phone Number (Required, no Colony/Town dropdowns) */}
                    <div>
                      <label htmlFor="checkout-phone" className="block text-xs sm:text-sm font-semibold text-[#1A201C] mb-1.5">
                        {t.customerPhone} <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="checkout-phone"
                        type="tel"
                        required
                        autoComplete="tel"
                        placeholder="03001234567"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-stone-300 bg-white px-3.5 text-sm tabular-nums text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                      />
                    </div>

                    {/* Delivery Time Slot directly below Phone Number */}
                    <div className="pt-1 space-y-2.5">
                      <span className="block text-xs sm:text-sm font-semibold text-[#1A201C]">
                        {t.deliverySlot} <span className="text-red-500">*</span>
                      </span>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {/* Morning */}
                        <button
                          type="button"
                          onClick={() => setDeliverySlot('morning')}
                          aria-pressed={deliverySlot === 'morning'}
                          className={`rounded-xl p-3 text-start border-2 transition flex flex-col justify-start gap-1.5 ${
                            deliverySlot === 'morning'
                              ? 'border-[#15803d] bg-emerald-50/70'
                              : 'border-stone-200 bg-[#FAF9F6] hover:border-stone-300'
                          }`}
                        >
                          <div className="w-full flex items-center justify-between gap-1">
                            <span className="text-xs font-bold text-[#1A201C] inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 text-[#15803d]" />
                              <span>{lang === 'ur' ? 'صبح' : 'Morning'}</span>
                            </span>
                            <span className="text-[11px] font-bold text-[#15803d] tabular-nums">
                              {settings.freeDeliveryAbove > 0 && summary.subtotal >= settings.freeDeliveryAbove
                                ? t.free
                                : standardFee === 0
                                ? t.free
                                : formatRs(standardFee)}
                            </span>
                          </div>
                          <span className="text-[11px] text-[#5C665F]">9:00 AM – 1:00 PM</span>
                          {slotSchedules.morning.isTomorrow ? (
                            <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-100 rounded-md px-1.5 py-0.5 w-fit">
                              <CalendarClock className="w-3 h-3 shrink-0" />
                              <span>
                                {lang === 'ur'
                                  ? slotSchedules.morning.badgeUr
                                  : slotSchedules.morning.badgeEn}
                              </span>
                            </span>
                          ) : (
                            <span className="mt-0.5 text-[10px] font-semibold text-[#15803d]">
                              {lang === 'ur' ? 'آج دستیاب' : 'Today · Standard'}
                            </span>
                          )}
                        </button>

                        {/* Evening */}
                        <button
                          type="button"
                          onClick={() => setDeliverySlot('evening')}
                          aria-pressed={deliverySlot === 'evening'}
                          className={`rounded-xl p-3 text-start border-2 transition flex flex-col justify-start gap-1.5 ${
                            deliverySlot === 'evening'
                              ? 'border-[#15803d] bg-emerald-50/70'
                              : 'border-stone-200 bg-[#FAF9F6] hover:border-stone-300'
                          }`}
                        >
                          <div className="w-full flex items-center justify-between gap-1">
                            <span className="text-xs font-bold text-[#1A201C] inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 text-[#15803d]" />
                              <span>{lang === 'ur' ? 'شام' : 'Evening'}</span>
                            </span>
                            <span className="text-[11px] font-bold text-[#15803d] tabular-nums">
                              {settings.freeDeliveryAbove > 0 && summary.subtotal >= settings.freeDeliveryAbove
                                ? t.free
                                : standardFee === 0
                                ? t.free
                                : formatRs(standardFee)}
                            </span>
                          </div>
                          <span className="text-[11px] text-[#5C665F]">3:00 PM – 6:00 PM</span>
                          {slotSchedules.evening.isTomorrow ? (
                            <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-100 rounded-md px-1.5 py-0.5 w-fit">
                              <CalendarClock className="w-3 h-3 shrink-0" />
                              <span>
                                {lang === 'ur'
                                  ? slotSchedules.evening.badgeUr
                                  : slotSchedules.evening.badgeEn}
                              </span>
                            </span>
                          ) : (
                            <span className="mt-0.5 text-[10px] font-semibold text-[#15803d]">
                              {lang === 'ur' ? 'آج دستیاب' : 'Today · Standard'}
                            </span>
                          )}
                        </button>

                        {/* Urgent */}
                        <button
                          type="button"
                          onClick={() => setDeliverySlot('urgent')}
                          aria-pressed={deliverySlot === 'urgent'}
                          className={`rounded-xl p-3 text-start border-2 transition flex flex-col justify-start gap-1.5 ${
                            deliverySlot === 'urgent'
                              ? 'border-amber-600 bg-amber-50'
                              : 'border-amber-200 bg-amber-50/35 hover:border-amber-400'
                          }`}
                        >
                          <div className="w-full flex items-center justify-between gap-1">
                            <span className="text-xs font-bold text-amber-900 inline-flex items-center gap-1">
                              <Zap className="w-3.5 h-3.5 text-amber-600" />
                              <span>{lang === 'ur' ? 'ارجنٹ' : 'Urgent'}</span>
                            </span>
                            <span className="text-[11px] font-bold text-amber-800 tabular-nums">
                              {formatRs(
                                (settings.freeDeliveryAbove > 0 && summary.subtotal >= settings.freeDeliveryAbove
                                  ? 0
                                  : standardFee) + urgentFeeAmount
                              )}
                            </span>
                          </div>
                          <span className="text-[11px] text-amber-900/80">
                            {lang === 'ur' ? '45 تا 60 منٹ' : '45 – 60 mins'}
                          </span>
                          <span className="mt-0.5 text-[10px] font-semibold text-amber-800">
                            {lang === 'ur' ? 'فوری ڈیلیوری' : 'Fastest Express'}
                          </span>
                        </button>
                      </div>

                      {activeSlotSchedule.isTomorrow && (
                        <div className="flex items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                          <CalendarClock className="w-4 h-4 text-amber-700 shrink-0" />
                          <span>
                            {lang === 'ur'
                              ? `آج کا یہ وقت گزر چکا ہے — آپ کا آرڈر خودکار طور پر ${activeSlotSchedule.badgeUr} (${activeSlotSchedule.deliveryDate}) کے لیے شیڈول ہو گا۔`
                              : `Today's window has passed — scheduled automatically for ${activeSlotSchedule.badgeEn} (${activeSlotSchedule.deliveryDate}).`}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Email Address (Optional) */}
                    <div>
                      <label htmlFor="checkout-email" className="block text-xs sm:text-sm font-semibold text-[#1A201C] mb-1.5">
                        {t.email}{' '}
                        <span className="text-xs font-normal text-[#5C665F]">
                          ({lang === 'ur' ? 'اختیاری' : 'optional'})
                        </span>
                      </label>
                      <input
                        id="checkout-email"
                        type="email"
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-stone-300 bg-white px-3.5 text-sm text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                      />
                    </div>

                    {/* Create an account? (Only when guest — ONLY Username + Password with eye toggle) */}
                    {!user && (
                      <div className="pt-2 border-t border-stone-100 space-y-3">
                        <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={createAccount}
                            onChange={(e) => setCreateAccount(e.target.checked)}
                            className="w-4 h-4 rounded border-stone-300 text-[#15803d] focus:ring-[#15803d]"
                          />
                          <span className="text-sm font-semibold text-[#1A201C]">
                            {t.createAccountLabel}
                          </span>
                        </label>

                        {createAccount && (
                          <div className="rounded-xl bg-[#FAF9F6] border border-stone-200 p-4 space-y-3">
                            <p className="text-xs text-[#5C665F] flex items-center gap-1.5">
                              <Lock className="w-3.5 h-3.5 text-[#15803d] shrink-0" />
                              <span>
                                {lang === 'ur'
                                  ? 'صرف یوزر نیم اور پاس ورڈ سیٹ کریں — آئندہ آرڈر پر تفصیلات خودکار بھر جائیں گی۔'
                                  : 'Choose a username & password — no email required. Your details will auto-fill next time.'}
                              </span>
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label
                                  htmlFor="checkout-new-username"
                                  className="block text-xs font-semibold text-[#1A201C] mb-1"
                                >
                                  {t.username} <span className="text-red-500">*</span>
                                </label>
                                <input
                                  id="checkout-new-username"
                                  type="text"
                                  autoComplete="username"
                                  placeholder="e.g. ali_arifwala"
                                  value={newUsername}
                                  onChange={(e) => setNewUsername(e.target.value)}
                                  className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="checkout-new-password"
                                  className="block text-xs font-semibold text-[#1A201C] mb-1"
                                >
                                  {t.password} <span className="text-red-500">*</span>
                                </label>
                                <div className="relative">
                                  <input
                                    id="checkout-new-password"
                                    type={showNewPassword ? 'text' : 'password'}
                                    autoComplete="new-password"
                                    placeholder={lang === 'ur' ? 'کم از کم 6 حروف' : 'Min 6 characters'}
                                    value={newPassword}
                                    onChange={(e) => setNewPassword(e.target.value)}
                                    className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 pe-10 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                                  />
                                  <button
                                    type="button"
                                    aria-label={showNewPassword ? 'Hide account password' : 'Show account password'}
                                    onClick={() => setShowNewPassword((v) => !v)}
                                    className="absolute inset-y-0 end-0 px-3 flex items-center text-stone-500 hover:text-[#1A201C]"
                                  >
                                    {showNewPassword ? (
                                      <EyeOff className="w-4 h-4" />
                                    ) : (
                                      <Eye className="w-4 h-4" />
                                    )}
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Ship to a different address? */}
                    <div className="pt-2 border-t border-stone-100 space-y-3">
                      <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={shipDifferent}
                          onChange={(e) => setShipDifferent(e.target.checked)}
                          className="w-4 h-4 rounded border-stone-300 text-[#15803d] focus:ring-[#15803d]"
                        />
                        <span className="text-sm font-bold text-[#1A201C]">
                          {t.shipDifferentAddressLabel}
                        </span>
                      </label>

                      {shipDifferent && (
                        <div className="rounded-xl bg-[#FAF9F6] border border-stone-200 p-4 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label
                                htmlFor="checkout-ship-name"
                                className="block text-xs font-semibold text-[#1A201C] mb-1"
                              >
                                {lang === 'ur' ? 'وصول کنندہ کا نام (اختیاری)' : 'Recipient Name (optional)'}
                              </label>
                              <input
                                id="checkout-ship-name"
                                type="text"
                                value={shipName}
                                onChange={(e) => setShipName(e.target.value)}
                                placeholder={lang === 'ur' ? 'نام' : 'Recipient name'}
                                className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="checkout-ship-phone"
                                className="block text-xs font-semibold text-[#1A201C] mb-1"
                              >
                                {lang === 'ur' ? 'وصول کنندہ کا فون (اختیاری)' : 'Recipient Phone (optional)'}
                              </label>
                              <input
                                id="checkout-ship-phone"
                                type="tel"
                                value={shipPhone}
                                onChange={(e) => setShipPhone(e.target.value)}
                                placeholder="03001234567"
                                className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                              />
                            </div>
                          </div>
                          <div>
                            <label
                              htmlFor="checkout-ship-address"
                              className="block text-xs font-semibold text-[#1A201C] mb-1"
                            >
                              {lang === 'ur' ? 'ڈیلیوری کا دوسرا پتہ' : 'Shipping Street / House Address'}{' '}
                              <span className="text-red-500">*</span>
                            </label>
                            <input
                              id="checkout-ship-address"
                              type="text"
                              value={shipAddress}
                              onChange={(e) => setShipAddress(e.target.value)}
                              placeholder={
                                lang === 'ur'
                                  ? 'مکان نمبر، گلی اور محلہ درج کریں'
                                  : 'House number, street name, and mohalla'
                              }
                              className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </section>

                  {/* Additional Information / Order Notes */}
                  <section className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 space-y-3">
                    <h3 className="text-lg font-bold text-[#1A201C] pb-2 border-b border-stone-100">
                      {t.additionalInfoTitle}
                    </h3>
                    <div>
                      <label htmlFor="checkout-order-notes" className="block text-xs sm:text-sm font-semibold text-[#1A201C] mb-1.5">
                        {t.orderNote}
                      </label>
                      <textarea
                        id="checkout-order-notes"
                        rows={3}
                        maxLength={400}
                        placeholder={
                          lang === 'ur'
                            ? 'اپنے آرڈر یا ڈیلیوری کے بارے میں خصوصی ہدایت لکھیں...'
                            : 'Notes about your order, e.g. special notes for delivery.'
                        }
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#15803d] resize-y"
                      />
                    </div>
                  </section>
                </div>

                {/* RIGHT COLUMN: Your Order Summary (with +/- buttons) & Two Payment Options */}
                <div className="space-y-5 lg:sticky lg:top-20">
                  <section className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 space-y-4">
                    <h3 className="text-lg font-bold text-[#1A201C]">{t.yourOrderTitle}</h3>

                    {/* Table Header */}
                    <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wide text-[#5C665F] pb-2.5 border-b border-stone-200">
                      <span>{lang === 'ur' ? 'آئٹم' : 'Product'}</span>
                      <span>{t.subtotal}</span>
                    </div>

                    {/* Items List with +/- quantity buttons right inside Checkout */}
                    <div className="divide-y divide-stone-100">
                      {items.map((item) => {
                        const isKg = item.product.unit === 'kg';
                        const stepQty = isKg ? 0.25 : 1;
                        const lineTotal = Math.round(item.qty * item.product.pricePerUnit);
                        return (
                          <div key={item.product.id} className="py-3 flex items-center justify-between gap-3">
                            <div className="min-w-0 space-y-1.5">
                              <p className="text-sm font-semibold text-[#1A201C] leading-snug">
                                {lang === 'ur' ? item.product.nameUr : item.product.nameEn}
                              </p>
                              <div className="flex items-center gap-1.5">
                                <div className="inline-flex items-center border border-stone-200 rounded-lg bg-[#FAF9F6]">
                                  <button
                                    type="button"
                                    aria-label={`Decrease ${item.product.nameEn} in order`}
                                    onClick={() =>
                                      addOrUpdateItem(item.product, Number((item.qty - stepQty).toFixed(3)))
                                    }
                                    className="w-7 h-7 flex items-center justify-center text-[#1A201C] hover:bg-stone-100 rounded-s-lg"
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  <span className="px-2 text-xs font-bold text-[#1A201C] tabular-nums min-w-[48px] text-center">
                                    {formatQtyLabel(item.qty, item.product.unit, lang)}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Increase ${item.product.nameEn} in order`}
                                    onClick={() =>
                                      addOrUpdateItem(item.product, Number((item.qty + stepQty).toFixed(3)))
                                    }
                                    className="w-7 h-7 flex items-center justify-center text-[#1A201C] hover:bg-stone-100 rounded-e-lg"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  aria-label={`Remove ${item.product.nameEn} from order`}
                                  onClick={() => removeItem(item.product.id)}
                                  className="w-7 h-7 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            <span className="text-sm font-bold text-[#1A201C] tabular-nums shrink-0">
                              {formatRs(lineTotal)}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* Totals */}
                    <div className="border-t border-stone-200 pt-3.5 space-y-2.5 text-sm">
                      <div className="flex items-center justify-between text-[#5C665F]">
                        <span>{t.subtotal}</span>
                        <span className="font-semibold text-[#1A201C] tabular-nums">
                          {formatRs(summary.subtotal)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[#5C665F]">
                        <span>
                          {t.deliveryFee}{' '}
                          <span className="text-xs text-[#15803d] font-semibold">
                            ({isUrgent ? t.urgentDelivery : t.normalDelivery})
                          </span>
                        </span>
                        <span className="font-semibold text-[#1A201C] tabular-nums">
                          {totalDeliveryCharge === 0 ? t.free : formatRs(totalDeliveryCharge)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-base font-extrabold text-[#1A201C] pt-3 border-t border-stone-200">
                        <span>{t.total}</span>
                        <span className="text-lg text-[#15803d] tabular-nums">{formatRs(summary.total)}</span>
                      </div>
                    </div>

                    {/* Delivery Time Assurance Message */}
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-[#15803d] flex items-start gap-2">
                      <Truck className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p>{t.deliveryGuaranteeNote}</p>
                        {activeSlotSchedule.isTomorrow && (
                          <p className="text-[11px] text-amber-800">
                            {lang === 'ur' ? activeSlotSchedule.badgeUr : activeSlotSchedule.badgeEn} ·{' '}
                            {activeSlotSchedule.deliveryDate}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Payment Methods: ONLY 2 options */}
                    <div className="pt-2 border-t border-stone-200 space-y-3">
                      <span className="block text-xs font-bold uppercase tracking-wide text-[#5C665F]">
                        {t.paymentMethod}
                      </span>

                      <div className="space-y-2.5" role="radiogroup" aria-label={t.paymentMethod}>
                        {/* Option 1: Cash on Delivery */}
                        <label
                          className={`flex items-center gap-3 rounded-xl px-3.5 py-3 border-2 cursor-pointer transition ${
                            activeMethod === 'cod'
                              ? 'border-[#15803d] bg-emerald-50/70'
                              : 'border-stone-200 bg-[#FAF9F6] hover:border-stone-300'
                          }`}
                        >
                          <input
                            type="radio"
                            name="paymentMethod"
                            value="cod"
                            checked={activeMethod === 'cod'}
                            onChange={() => setPaymentMethod('cod')}
                            className="w-4 h-4 text-[#15803d] focus:ring-[#15803d]"
                          />
                          <Banknote className="w-4 h-4 text-[#15803d] shrink-0" />
                          <span className="text-sm font-bold text-[#1A201C]">{t.codLabel}</span>
                        </label>

                        {/* Option 2: Online Payment on Delivery */}
                        <label
                          className={`flex items-center justify-between gap-3 rounded-xl px-3.5 py-3 border-2 transition ${
                            !onlineConfig.enabled
                              ? 'border-stone-200 bg-stone-50 opacity-60 cursor-not-allowed'
                              : activeMethod === 'online_on_delivery'
                              ? 'border-[#15803d] bg-emerald-50/70 cursor-pointer'
                              : 'border-stone-200 bg-[#FAF9F6] hover:border-stone-300 cursor-pointer'
                          }`}
                        >
                          <span className="flex items-center gap-3">
                            <input
                              type="radio"
                              name="paymentMethod"
                              value="online_on_delivery"
                              disabled={!onlineConfig.enabled}
                              checked={activeMethod === 'online_on_delivery'}
                              onChange={() => setPaymentMethod('online_on_delivery')}
                              className="w-4 h-4 text-[#15803d] focus:ring-[#15803d]"
                            />
                            <Truck className="w-4 h-4 text-[#15803d] shrink-0" />
                            <span className="text-sm font-bold text-[#1A201C]">
                              {t.onlineOnDeliveryLabel}
                            </span>
                          </span>
                          {!onlineConfig.enabled && (
                            <span className="text-[10px] font-semibold text-stone-500 shrink-0">
                              {lang === 'ur' ? 'جلد دستیاب' : 'Unavailable'}
                            </span>
                          )}
                        </label>
                      </div>

                      {isOnlinePaymentMethod(activeMethod) && onlineConfig.enabled && (
                        <div className="space-y-2.5 pt-1">
                          <OnlinePaymentDetailsCard settings={settings} />
                          <p className="text-xs font-medium text-[#1A201C] bg-emerald-50/70 border border-emerald-200 rounded-xl px-3.5 py-2.5 leading-relaxed">
                            {t.onlineOnDeliveryHint}
                          </p>
                        </div>
                      )}
                    </div>

                    {errorMsg && (
                      <div
                        role="alert"
                        className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-semibold text-red-700"
                      >
                        {errorMsg}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full min-h-[52px] rounded-xl bg-[#76b72a] hover:bg-[#65a120] text-white text-base font-bold transition disabled:opacity-60 shadow-md"
                    >
                      {submitting ? t.placingOrder : `${t.placeOrder} · ${formatRs(summary.total)}`}
                    </button>
                  </section>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>

      {/* Floating Bottom-Right WhatsApp Help Icon (ONLY inside Checkout view when WhatsApp number is configured) */}
      {whatsappHelpUrl && (
        <a
          href={whatsappHelpUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t.helpOnWhatsApp}
          title={t.helpOnWhatsApp}
          className="fixed bottom-5 right-5 z-[60] w-14 h-14 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-white shadow-xl flex items-center justify-center transition-transform active:scale-95"
        >
          <MessageCircle className="w-7 h-7 fill-current" />
        </a>
      )}
    </div>
  );
};

export default CheckoutModal;
