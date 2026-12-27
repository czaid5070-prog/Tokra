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
import {
  ApiError,
  createOrder,
  fetchBusinessSettings,
  fetchProducts,
  updateCustomerProfile,
} from '../lib/apiService';
import { TurnstileWidget, getTurnstileSiteKey } from './TurnstileWidget';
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
  formatProductName,
  formatQtyLabel,
  formatRs,
  generateUnguessableOrderId,
  getActiveOnlinePaymentConfig,
  getTodayDateKey,
  isOnlinePaymentMethod,
  isWithinArifwalaDeliveryZone,
  joinHouseAndLandmark,
  normalizePakistaniPhone,
  resolveDeliverySlotSchedule,
  splitHouseAndLandmark,
} from '../utils/calculations';
import CartDrawerPanel from './CartDrawerPanel';
import { Footer } from './Footer';
import OnlinePaymentDetailsCard from './OnlinePaymentDetailsCard';
import { ModalPortal, useBodyScrollLock } from './ui/ModalPortal';

const LazyLeafletPinMap = React.lazy(() => import('./LeafletPinMap'));

// Default Arifwala, Punjab coordinates when dropping a pin without GPS
const ARIFWALA_DEFAULT_LAT = 30.2906;
const ARIFWALA_DEFAULT_LNG = 73.0652;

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
  const { user, role, customerProfile, signIn, signUpCustomer, refreshAuthRole } = useAuth();
  const {
    items,
    addOrUpdateItem,
    removeItem,
    clearCart,
    syncCartWithProducts,
    savedProfile,
    saveCustomerProfile,
    addOrderToHistory,
  } = useCart();

  const [liveSettings, setLiveSettings] = useState<BusinessSettings>(settings);
  useEffect(() => {
    setLiveSettings(settings);
  }, [settings]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    Promise.all([fetchProducts(false), fetchBusinessSettings(false)])
      .then(([prodRes, freshSettings]) => {
        if (cancelled) return;
        if (prodRes.products.length > 0) {
          syncCartWithProducts(prodRes.products);
        }
        if (freshSettings) {
          setLiveSettings(freshSettings);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, syncCartWithProducts]);

  // Two-step flow: 'cart' (Slide-over Cart Drawer) -> 'checkout' (Full Checkout View)
  const [step, setStep] = useState<'cart' | 'checkout'>('cart');

  // Inline returning customer login state
  const [showInlineLogin, setShowInlineLogin] = useState(false);
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginSubmitting, setLoginSubmitting] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginTurnstileToken, setLoginTurnstileToken] = useState('');
  const [loginTurnstileResetKey, setLoginTurnstileResetKey] = useState(0);

  // Separate single-use Turnstile tokens for inline signup vs order placement
  const [signupTurnstileToken, setSignupTurnstileToken] = useState('');
  const [signupTurnstileResetKey, setSignupTurnstileResetKey] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  // Billing details state (Full Name, Street/House Address, optional Nearby Landmark, Satellite Pin, Phone, Delivery Slot, Email optional)
  const [fullName, setFullName] = useState('');
  const [houseNo, setHouseNo] = useState('');
  const [landmark, setLandmark] = useState('');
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

  // Create an account? (Username + Password with eye toggle; email required)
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
  const checkoutScrollRef = useRef<HTMLDivElement | null>(null);

  useBodyScrollLock(open && step === 'checkout');

  // Reset to cart drawer whenever modal freshly opens
  useEffect(() => {
    if (open) {
      setStep('cart');
      setErrorMsg(null);
      setLoginError(null);
      lastHydratedKeyRef.current = '';
    }
  }, [open]);

  // Reset Checkout internal scroll to top whenever entering step 2
  useEffect(() => {
    if (open && step === 'checkout') {
      checkoutScrollRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [open, step]);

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
      setFullName(customerProfile.name || '');
      setHouseNo(parsedAddr.houseAddress || '');
      setLandmark(parsedAddr.landmark || '');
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
      setFullName(savedProfile.name || '');
      setHouseNo(parsedAddr.houseAddress || '');
      setLandmark(parsedAddr.landmark || '');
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
  const standardFee = Math.max(0, liveSettings.standardDeliveryFee ?? liveSettings.deliveryFee ?? 0);
  const urgentFeeAmount = Math.max(0, liveSettings.urgentDeliveryFee ?? 100);
  const onlineConfig = useMemo(() => getActiveOnlinePaymentConfig(liveSettings), [liveSettings]);
  const whatsappHelpUrl = useMemo(
    () => buildWhatsAppContactUrl(liveSettings.whatsappNumber),
    [liveSettings.whatsappNumber]
  );

  const summary = useMemo(
    () =>
      calculateCartTotals(
        items,
        standardFee,
        liveSettings.freeDeliveryAbove,
        isUrgent,
        urgentFeeAmount
      ),
    [items, standardFee, liveSettings.freeDeliveryAbove, isUrgent, urgentFeeAmount]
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
  const geofenceStatus =
    !shipDifferent && lat != null && lng != null
      ? isWithinArifwalaDeliveryZone(lat, lng)
      : { inside: true, distanceKm: 0 };
  const minOrderAmount = Math.max(0, Number(liveSettings.minimumOrderAmount ?? 0));
  const belowMinimumOrder = minOrderAmount > 0 && summary.subtotal < minOrderAmount;
  const totalDeliveryCharge = summary.deliveryFee + summary.urgentFee;

  const handleInlineLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    if (!loginUsername.trim() || !loginPassword) {
      setLoginError('Please enter your username and password.');
      return;
    }
    if (getTurnstileSiteKey() && !loginTurnstileToken) {
      setLoginError('Please complete the security verification check before signing in.');
      return;
    }
    setLoginSubmitting(true);
    try {
      await signIn(loginUsername.trim(), loginPassword, loginTurnstileToken || undefined);
      setLoginPassword('');
      setLoginTurnstileToken('');
      setShowInlineLogin(false);
    } catch (err) {
      setLoginTurnstileToken('');
      setLoginTurnstileResetKey((k) => k + 1);
      if (err instanceof ApiError && err.message) {
        setLoginError(err.message);
      } else {
        setLoginError('Invalid username or password.');
      }
    } finally {
      setLoginSubmitting(false);
    }
  };

  const handleUseCurrentLocation = () => {
    setGeoError(null);
    if (!navigator.geolocation) {
      setGeoError('GPS is not supported in this browser. Tap "Drop Pin" to place your pin manually.');
      return;
    }
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setGeoError('GPS requires HTTPS. You can tap "Drop Pin" to place your pin manually.');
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
        setGeoError('Location permission denied. Tap "Drop Pin" or type your street address above.');
      } else {
        setGeoError('Could not read GPS right now. Tap "Drop Pin" or type your address above.');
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
      setErrorMsg('Your cart is empty or contains invalid items.');
      return;
    }

    const cleanFullName = fullName.trim();
    if (cleanFullName.length < 2) {
      setErrorMsg('Please enter your Full Name.');
      return;
    }

    const cleanHouseNo = houseNo.trim();
    const combinedAddress = joinHouseAndLandmark(cleanHouseNo, landmark);
    if (!shipDifferent && !hasMapPin && cleanHouseNo.length === 0) {
      setErrorMsg('Please enter your Street / House Address OR drop a pin on the satellite map.');
      return;
    }

    const PHONE_REGEX = /^03\d{9}$/;
    const phoneClean = normalizePakistaniPhone(customerPhone);
    if (!PHONE_REGEX.test(phoneClean)) {
      setErrorMsg('Please enter a valid 11-digit mobile number (e.g. 03001234567 or +923001234567).');
      return;
    }
    if (phoneClean !== customerPhone) {
      setCustomerPhone(phoneClean);
    }

    if (belowMinimumOrder) {
      setErrorMsg(
        `Minimum order amount is ${formatRs(minOrderAmount)}. Please add ${formatRs(
          minOrderAmount - summary.subtotal
        )} more to place your order.`
      );
      return;
    }

    if (!shipDifferent && hasMapPin && !geofenceStatus.inside) {
      setErrorMsg(
        `Selected map pin is ${geofenceStatus.distanceKm} km from Arifwala — outside our 15 km Arifwala delivery area.`
      );
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Please enter a valid email address or leave it blank.');
      return;
    }

    if (!user && createAccount) {
      const uname = newUsername.trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
        setErrorMsg('Please enter a valid email address above to create an account.');
        return;
      }
      if (!/^[a-z0-9_.-]{3,50}$/.test(uname)) {
        setErrorMsg('Please enter a valid username (3–50 letters, numbers, or _ . -) to create an account.');
        return;
      }
      if (newPassword.length < 6) {
        setErrorMsg('Account password must be at least 6 characters.');
        return;
      }
      if (getTurnstileSiteKey() && !signupTurnstileToken) {
        setErrorMsg('Please complete the account security verification check before creating an account.');
        return;
      }
    }

    if (shipDifferent && shipAddress.trim().length === 0) {
      setErrorMsg('Please enter the alternate shipping street/house address or uncheck "Ship to a different address?".');
      return;
    }

    setSubmitting(true);
    const orderId = generateUnguessableOrderId();
    const dateKey = getTodayDateKey();
    const scheduleNow = resolveDeliverySlotSchedule(deliverySlot, new Date());
    const effectiveDeliveryDate = scheduleNow.deliveryDate;

    // Compose delivery address & notes cleanly when shipping to a different address
    const effectiveHouseNo = shipDifferent
      ? `Ship To: ${shipName.trim() ? `${shipName.trim()} — ` : ''}${shipAddress.trim()}${
          shipPhone.trim() ? ` (${shipPhone.trim()})` : ''
        }`.slice(0, 200)
      : combinedAddress;
    // Do not send the customer's billing GPS pin as the delivery pin when shipping to a different address
    const orderLat = shipDifferent ? null : lat;
    const orderLng = shipDifferent ? null : lng;

    const noteParts: string[] = [];
    if (note.trim()) noteParts.push(note.trim());
    if (shipDifferent && combinedAddress) {
      noteParts.push(`Billing Address: ${combinedAddress}`);
    }
    if (scheduleNow.isTomorrow && scheduleNow.badgeEn) {
      noteParts.push(`Scheduled: ${scheduleNow.badgeEn}`);
    }
    const finalNote = noteParts.join(' | ').slice(0, 500);

    const paymentStatus: PaymentStatus = activeMethod === 'cod' ? 'pending' : 'pending_verification';

    try {
      if (getTurnstileSiteKey() && !turnstileToken) {
        setErrorMsg('Please complete the security verification check before placing your order.');
        setSubmitting(false);
        return;
      }

      // 1. Optional customer account creation using its own dedicated Turnstile token
      if (!user && createAccount) {
        await signUpCustomer({
          name: cleanFullName,
          username: newUsername.trim().toLowerCase(),
          email: cleanEmail || undefined,
          phone: phoneClean,
          password: newPassword,
          houseNo: combinedAddress,
          lat,
          lng,
          ...(signupTurnstileToken ? { turnstileToken: signupTurnstileToken } : {}),
        });
        setSignupTurnstileToken('');
        setCreateAccount(false);
      }

      // 2. Submit order to backend D1 (server assigns sequential TK-MMDD-XXXX orderNumber)
      const serverOrder = await createOrder(orderId, {
        customerName: cleanFullName,
        customerPhone: phoneClean,
        houseNo: effectiveHouseNo,
        deliverySlot,
        deliveryDate: effectiveDeliveryDate,
        note: finalNote,
        lat: orderLat,
        lng: orderLng,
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
        ...(turnstileToken ? { turnstileToken } : {}),
      });

      // 3. Persist updated details back to logged-in customer profile (if customer)
      if (role === 'customer' && user) {
        try {
          await updateCustomerProfile({
            name: cleanFullName,
            phone: phoneClean,
            email: cleanEmail,
            houseNo: combinedAddress,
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
        orderNumber: serverOrder.orderNumber,
        customerName: cleanFullName,
        customerPhone: phoneClean,
        houseNo: effectiveHouseNo,
        deliverySlot: serverOrder.deliverySlot ?? deliverySlot,
        deliveryDate: serverOrder.deliveryDate ?? effectiveDeliveryDate,
        note: finalNote,
        lat: orderLat,
        lng: orderLng,
        items: serverOrder.items && serverOrder.items.length > 0 ? serverOrder.items : summary.items,
        subtotal: Number.isFinite(serverOrder.subtotal) ? serverOrder.subtotal : summary.subtotal,
        deliveryFee: Number.isFinite(serverOrder.deliveryFee) ? serverOrder.deliveryFee : summary.deliveryFee,
        total: Number.isFinite(serverOrder.total) ? serverOrder.total : summary.total,
        paymentMethod: activeMethod,
        paymentStatus,
        transactionId: '',
        senderNumber: '',
        isUrgent: serverOrder.isUrgent ?? isUrgent,
        urgentFee: Number.isFinite(serverOrder.urgentFee) ? serverOrder.urgentFee : summary.urgentFee,
        status: 'pending',
        dateKey,
        createdAtIso: new Date().toISOString(),
      };

      saveCustomerProfile({
        name: cleanFullName,
        phone: phoneClean,
        email: cleanEmail || undefined,
        houseNo: combinedAddress,
        deliverySlot,
        lat,
        lng,
      });
      addOrderToHistory(localRecord);
      clearCart();
      onOrderSuccess(localRecord);
    } catch (err) {
      console.error(err);
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      setSignupTurnstileToken('');
      setSignupTurnstileResetKey((k) => k + 1);
      if (err instanceof ApiError && err.message) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Could not place order. Please check your connection and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  // STEP 1: Slide-Over Cart Drawer (rendered in Portal with smooth open & close)
  if (step === 'cart') {
    return (
      <CartDrawerPanel
        open={open}
        items={items}
        subtotal={summary.subtotal}
        standardDeliveryFee={standardFee}
        freeDeliveryAbove={liveSettings.freeDeliveryAbove}
        minOrderAmount={minOrderAmount}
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

  if (!open) return null;

  // STEP 2: Full Smooth Checkout View (Portaled above all headers)
  return (
    <ModalPortal>
    <div className="fixed inset-0 z-[9999] bg-white flex flex-col overflow-hidden tokra-tab-panel">
      {/* Top Checkout Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-[#E5E7EB] px-3 sm:px-6 h-14 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setStep('cart')}
            aria-label="Back to cart"
            className="min-h-[36px] px-2.5 rounded-xl bg-gray-100/80 hover:bg-gray-100 text-xs sm:text-sm font-semibold text-[#1A201C] inline-flex items-center gap-1.5 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Shopping Cart</span>
          </button>
          <div className="flex items-center gap-2">
            <img
              src="/tokra-icon.png"
              alt="Tokra"
              width={24}
              height={24}
              className="w-6 h-6 object-contain shrink-0 select-none"
            />
            <h2 className="text-sm sm:text-base font-bold text-[#1A201C]">Checkout</h2>
          </div>
        </div>

        <button
          type="button"
          aria-label="Close checkout"
          onClick={onClose}
          className="w-9 h-9 rounded-xl flex items-center justify-center text-gray-500 hover:bg-gray-100 hover:text-[#1A201C] transition"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      <div ref={checkoutScrollRef} className="flex-1 min-h-0 overflow-y-auto flex flex-col">
        <div className="w-full max-w-5xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 flex-1">
          {items.length === 0 ? (
            <div className="bg-gray-50/70 rounded-2xl p-8 text-center space-y-3 max-w-md mx-auto mt-6">
              <ShoppingBasket className="w-10 h-10 text-gray-300 mx-auto" />
              <p className="font-bold text-[#1A201C]">Your cart is empty</p>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-6 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-sm font-bold transition"
              >
                Continue Shopping
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {!user ? (
                <div className="bg-gray-50/80 rounded-2xl overflow-hidden">
                  <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                    <div className="flex items-center gap-1.5 text-[#1A201C]">
                      <LogIn className="w-3.5 h-3.5 text-[#1B7F4B] shrink-0" />
                      <span>Returning customer?</span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowInlineLogin((v) => !v);
                          setLoginError(null);
                        }}
                        aria-expanded={showInlineLogin}
                        className="font-bold text-[#15803d] underline underline-offset-2 hover:text-[#166534]"
                      >
                        Click here to login
                      </button>
                    </div>
                  </div>

                  {showInlineLogin && (
                    <form
                      onSubmit={handleInlineLogin}
                      className="border-t border-stone-100 bg-[#FAF9F6] px-4 py-4 space-y-3"
                    >
                      <p className="text-xs text-[#5C665F]">
                        Sign in to auto-fill your saved address, phone number, and satellite map pin.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="checkout-login-username"
                            className="block text-xs font-semibold text-[#1A201C] mb-1"
                          >
                            Username *
                          </label>
                          <input
                            id="checkout-login-username"
                            type="text"
                            autoComplete="username"
                            value={loginUsername}
                            onChange={(e) => setLoginUsername(e.target.value)}
                            placeholder="Enter your username"
                            className="w-full min-h-[42px] rounded-lg border border-stone-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803d]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="checkout-login-password"
                            className="block text-xs font-semibold text-[#1A201C] mb-1"
                          >
                            Password *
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

                      <TurnstileWidget
                        onToken={setLoginTurnstileToken}
                        resetKey={loginTurnstileResetKey}
                        className="flex justify-start"
                      />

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
                          {loginSubmitting ? 'Signing in...' : 'Sign In'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowInlineLogin(false)}
                          className="min-h-[40px] px-3 text-xs font-semibold text-[#5C665F] hover:text-[#1A201C]"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2.5 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs sm:text-sm text-[#15803d] font-medium">
                  <UserCheck className="w-4 h-4 shrink-0" />
                  <span>Signed in as {user.username}. Your saved details have been filled in.</span>
                </div>
              )}

              {/* Main 2-Column Checkout Layout (Desktop: Billing Left, Your Order Right) */}
              <form
                id="tokra-checkout-form"
                onSubmit={handleSubmitOrder}
                noValidate
                className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-3 sm:gap-5 items-start"
              >
                {/* LEFT COLUMN: Flat Billing Details, Horizontal 3-Col Slots, Satellite Map, Account/Shipping, Notes */}
                <div className="space-y-5 divide-y divide-gray-100">
                  <section className="space-y-3">
                    <div className="pb-2 border-b border-gray-100">
                      <h3 className="text-sm sm:text-base font-bold text-[#1A201C]">Delivery Details</h3>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="checkout-full-name" className="block text-xs font-semibold text-[#1A201C] mb-1">
                          Full Name <span className="text-red-500">*</span>
                        </label>
                        <input
                          id="checkout-full-name"
                          type="text"
                          required
                          autoComplete="name"
                          placeholder="Enter your full name"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          className="w-full min-h-[38px] rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
                        />
                      </div>

                      <div>
                        <label htmlFor="checkout-phone" className="block text-xs font-semibold text-[#1A201C] mb-1">
                          Phone Number <span className="text-red-500">*</span>
                        </label>
                        <input
                          id="checkout-phone"
                          type="tel"
                          required
                          autoComplete="tel"
                          placeholder="03001234567"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          className="w-full min-h-[38px] rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm tabular-nums text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-xs font-semibold text-[#1A201C]">
                        Delivery Slot <span className="text-red-500">*</span>
                      </span>

                      <div className="grid grid-cols-3 gap-1.5" data-testid="delivery-slots-grid">
                        <button
                          type="button"
                          onClick={() => setDeliverySlot('morning')}
                          aria-pressed={deliverySlot === 'morning'}
                          className={`rounded-lg p-2 text-start border-2 transition flex flex-col justify-between gap-0.5 min-w-0 ${
                            deliverySlot === 'morning'
                              ? 'border-[#1B7F4B] bg-emerald-50/80'
                              : 'border-stone-200 bg-[#FAF9F6] hover:border-stone-300'
                          }`}
                        >
                          <div className="w-full flex items-center justify-between gap-0.5">
                            <span className="text-[11px] sm:text-xs font-bold text-[#1A201C] truncate inline-flex items-center gap-0.5">
                              <Clock className="w-3 h-3 text-[#1B7F4B] shrink-0 hidden sm:inline" />
                              <span>Morning</span>
                            </span>
                            <span className="text-[10px] sm:text-[11px] font-bold text-[#1B7F4B] tabular-nums shrink-0">
                              {liveSettings.freeDeliveryAbove > 0 && summary.subtotal >= liveSettings.freeDeliveryAbove
                                ? 'Free'
                                : standardFee === 0
                                ? 'Free'
                                : formatRs(standardFee)}
                            </span>
                          </div>
                          <span className="text-[10px] sm:text-[11px] text-[#5C665F] whitespace-nowrap">
                            9–1 PM
                          </span>
                          {slotSchedules.morning.isTomorrow ? (
                            <span className="mt-0.5 inline-flex items-center text-[9.5px] font-bold text-amber-900 bg-amber-100 rounded px-1 py-0.5 w-fit leading-none">
                              Tomorrow AM
                            </span>
                          ) : (
                            <span className="text-[9.5px] font-semibold text-[#1B7F4B] leading-tight">
                              Today
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => setDeliverySlot('evening')}
                          aria-pressed={deliverySlot === 'evening'}
                          className={`rounded-lg p-2 text-start border-2 transition flex flex-col justify-between gap-0.5 min-w-0 ${
                            deliverySlot === 'evening'
                              ? 'border-[#1B7F4B] bg-emerald-50/80'
                              : 'border-stone-200 bg-[#FAF9F6] hover:border-stone-300'
                          }`}
                        >
                          <div className="w-full flex items-center justify-between gap-0.5">
                            <span className="text-[11px] sm:text-xs font-bold text-[#1A201C] truncate inline-flex items-center gap-0.5">
                              <Clock className="w-3 h-3 text-[#1B7F4B] shrink-0 hidden sm:inline" />
                              <span>Evening</span>
                            </span>
                            <span className="text-[10px] sm:text-[11px] font-bold text-[#1B7F4B] tabular-nums shrink-0">
                              {liveSettings.freeDeliveryAbove > 0 && summary.subtotal >= liveSettings.freeDeliveryAbove
                                ? 'Free'
                                : standardFee === 0
                                ? 'Free'
                                : formatRs(standardFee)}
                            </span>
                          </div>
                          <span className="text-[10px] sm:text-[11px] text-[#5C665F] whitespace-nowrap">
                            3–6 PM
                          </span>
                          {slotSchedules.evening.isTomorrow ? (
                            <span className="mt-0.5 inline-flex items-center text-[9.5px] font-bold text-amber-900 bg-amber-100 rounded px-1 py-0.5 w-fit leading-none">
                              Tomorrow PM
                            </span>
                          ) : (
                            <span className="text-[9.5px] font-semibold text-[#1B7F4B] leading-tight">
                              Today
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => setDeliverySlot('urgent')}
                          aria-pressed={deliverySlot === 'urgent'}
                          data-testid="delivery-slot-urgent"
                          className={`rounded-lg p-2 text-start border-2 transition flex flex-col justify-between gap-0.5 min-w-0 ${
                            deliverySlot === 'urgent'
                              ? 'border-[#F97316] bg-[#FFF7ED]'
                              : 'border-[#F97316]/35 bg-[#FFF7ED]/50 hover:border-[#F97316]'
                          }`}
                        >
                          <div className="w-full flex items-center justify-between gap-0.5">
                            <span className="text-[11px] sm:text-xs font-bold text-[#9A3412] truncate inline-flex items-center gap-0.5">
                              <Zap className="w-3 h-3 text-[#F97316] shrink-0 hidden sm:inline" />
                              <span>Urgent</span>
                            </span>
                            <span className="text-[10px] sm:text-[11px] font-bold text-[#EA580C] tabular-nums shrink-0">
                              {urgentFeeAmount === 0 ? 'FREE' : formatRs(urgentFeeAmount)}
                            </span>
                          </div>
                          <span className="text-[10px] sm:text-[11px] text-[#9A3412]/80 whitespace-nowrap">
                            45–60m
                          </span>
                          <span className="inline-flex items-center w-fit rounded px-1 py-0.5 bg-[#F97316] text-white text-[9px] font-bold leading-none">
                            Express
                          </span>
                        </button>
                      </div>

                      {activeSlotSchedule.isTomorrow && (
                        <div className="flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900">
                          <CalendarClock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                          <span>
                            Scheduled for {activeSlotSchedule.badgeEn} ({activeSlotSchedule.deliveryDate}).
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="checkout-street" className="block text-xs font-semibold text-[#1A201C] mb-1">
                          House / Street Address{' '}
                          {hasMapPin ? (
                            <span className="text-[11px] font-medium text-[#1B7F4B]">
                              (Optional — pin set)
                            </span>
                          ) : (
                            <span className="text-red-500">*</span>
                          )}
                        </label>
                        <input
                          id="checkout-street"
                          type="text"
                          maxLength={140}
                          placeholder="House no., street & area"
                          value={houseNo}
                          onChange={(e) => setHouseNo(e.target.value)}
                          className="w-full min-h-[38px] rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
                        />
                      </div>

                      <div>
                        <label htmlFor="checkout-landmark" className="block text-xs font-semibold text-[#1A201C] mb-1">
                          Nearby Landmark{' '}
                          <span className="text-[11px] font-normal text-[#5C665F]">(optional)</span>
                        </label>
                        <input
                          id="checkout-landmark"
                          type="text"
                          maxLength={95}
                          placeholder="e.g. Near Masjid, School, or Chowk"
                          value={landmark}
                          onChange={(e) => setLandmark(e.target.value)}
                          className="w-full min-h-[38px] rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
                        />
                      </div>
                    </div>

                    <div className="rounded-lg border border-stone-200 bg-[#FAF9F6] p-2.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-xs font-bold text-[#1A201C] flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#1B7F4B] shrink-0" />
                          <span>Pin Location</span>
                          <span className="text-[11px] font-normal text-[#5C665F]">
                            ({hasWrittenAddress ? 'Optional' : 'or address above'})
                          </span>
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={handleUseCurrentLocation}
                          disabled={locating}
                          className="min-h-[36px] px-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-bold text-[#1B7F4B] hover:bg-emerald-100 transition inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                        >
                          <Crosshair className="w-3.5 h-3.5 shrink-0" />
                          <span>{locating ? 'Locating...' : 'My Location'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleDropPinOnSatelliteMap}
                          className="min-h-[36px] px-2.5 rounded-lg bg-white border border-stone-300 text-xs font-bold text-[#1A201C] hover:bg-stone-50 transition inline-flex items-center justify-center gap-1.5"
                        >
                          <MapPin className="w-3.5 h-3.5 text-[#1B7F4B] shrink-0" />
                          <span>Drop Pin</span>
                        </button>
                      </div>

                      {hasMapPin && (
                        <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg bg-white border border-emerald-200 px-2.5 py-1.5 text-[11px]">
                          <span className="text-[#1B7F4B] font-semibold inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Location captured</span>
                            <span className="font-mono text-[#5C665F]">
                              ({lat.toFixed(4)}, {lng.toFixed(4)})
                            </span>
                          </span>
                          <div className="flex items-center gap-2.5">
                            {!showMap && (
                              <button
                                type="button"
                                onClick={() => {
                                  setShowMap(true);
                                  setMapResizeTick((n) => n + 1);
                                }}
                                className="font-semibold text-[#1B7F4B] hover:underline"
                              >
                                Adjust on Map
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
                              Clear
                            </button>
                          </div>
                        </div>
                      )}

                      {geoError && (
                        <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                          {geoError}
                        </p>
                      )}

                      {showMap && lat != null && lng != null && (
                        <Suspense
                          fallback={
                            <div className="w-full h-36 rounded-xl border border-stone-200 bg-stone-200 animate-pulse flex items-center justify-center text-xs text-[#5C665F]">
                              Loading satellite map...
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

                    <div>
                      <label htmlFor="checkout-email" className="block text-xs font-semibold text-[#1A201C] mb-1">
                        Email{' '}
                        {!user && createAccount ? (
                          <span className="text-red-500">*</span>
                        ) : (
                          <span className="text-[11px] font-normal text-[#5C665F]">(optional)</span>
                        )}
                      </label>
                      <input
                        id="checkout-email"
                        type="email"
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full min-h-[38px] rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
                      />
                    </div>
                  </section>

                  <section className="pt-4 space-y-3">
                    {!user && (
                      <div className="space-y-2">
                        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={createAccount}
                            onChange={(e) => setCreateAccount(e.target.checked)}
                            className="w-4 h-4 rounded border-stone-300 text-[#1B7F4B] focus:ring-[#1B7F4B]"
                          />
                          <span className="text-xs sm:text-sm font-semibold text-[#1A201C]">
                            Create an account?
                          </span>
                        </label>

                        {createAccount && (
                          <div className="rounded-lg bg-[#FAF9F6] border border-stone-200 p-2.5 space-y-2">
                            <p className="text-[11px] text-[#5C665F] flex items-center gap-1.5">
                              <Lock className="w-3 h-3 text-[#1B7F4B] shrink-0" />
                              <span>Choose a username &amp; password (email above is required).</span>
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>
                                <label
                                  htmlFor="checkout-new-username"
                                  className="block text-[11px] font-semibold text-[#1A201C] mb-0.5"
                                >
                                  Username <span className="text-red-500">*</span>
                                </label>
                                <input
                                  id="checkout-new-username"
                                  type="text"
                                  autoComplete="username"
                                  placeholder="e.g. ali_arifwala"
                                  value={newUsername}
                                  onChange={(e) => setNewUsername(e.target.value)}
                                  className="w-full min-h-[36px] rounded-lg border border-stone-300 bg-white px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="checkout-new-password"
                                  className="block text-[11px] font-semibold text-[#1A201C] mb-0.5"
                                >
                                  Password <span className="text-red-500">*</span>
                                </label>
                                <div className="relative">
                                  <input
                                    id="checkout-new-password"
                                    type={showNewPassword ? 'text' : 'password'}
                                    autoComplete="new-password"
                                    placeholder="Min 6 characters"
                                    value={newPassword}
                                    onChange={(e) => setNewPassword(e.target.value)}
                                    className="w-full min-h-[36px] rounded-lg border border-stone-300 bg-white px-2.5 pe-9 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
                                  />
                                  <button
                                    type="button"
                                    aria-label={showNewPassword ? 'Hide account password' : 'Show account password'}
                                    onClick={() => setShowNewPassword((v) => !v)}
                                    className="absolute inset-y-0 end-0 px-2.5 flex items-center text-stone-500 hover:text-[#1A201C]"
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
                            <TurnstileWidget
                              onToken={setSignupTurnstileToken}
                              resetKey={signupTurnstileResetKey}
                              className="flex justify-start pt-1"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    <div className={!user ? 'pt-2 border-t border-stone-100 space-y-2' : 'space-y-2'}>
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={shipDifferent}
                          onChange={(e) => setShipDifferent(e.target.checked)}
                          className="w-4 h-4 rounded border-stone-300 text-[#1B7F4B] focus:ring-[#1B7F4B]"
                        />
                        <span className="text-xs sm:text-sm font-semibold text-[#1A201C]">
                          Ship to a different address?
                        </span>
                      </label>

                      {shipDifferent && (
                        <div className="rounded-lg bg-[#FAF9F6] border border-stone-200 p-2.5 space-y-2">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label
                                htmlFor="checkout-ship-name"
                                className="block text-[11px] font-semibold text-[#1A201C] mb-0.5"
                              >
                                Recipient Name (optional)
                              </label>
                              <input
                                id="checkout-ship-name"
                                type="text"
                                value={shipName}
                                onChange={(e) => setShipName(e.target.value)}
                                placeholder="Recipient name"
                                className="w-full min-h-[36px] rounded-lg border border-stone-300 bg-white px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="checkout-ship-phone"
                                className="block text-[11px] font-semibold text-[#1A201C] mb-0.5"
                              >
                                Recipient Phone (optional)
                              </label>
                              <input
                                id="checkout-ship-phone"
                                type="tel"
                                value={shipPhone}
                                onChange={(e) => setShipPhone(e.target.value)}
                                placeholder="03001234567"
                                className="w-full min-h-[36px] rounded-lg border border-stone-300 bg-white px-2.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
                              />
                            </div>
                          </div>
                          <div>
                            <label
                              htmlFor="checkout-ship-address"
                              className="block text-[11px] font-semibold text-[#1A201C] mb-0.5"
                            >
                              Shipping Street / House Address <span className="text-red-500">*</span>
                            </label>
                            <input
                              id="checkout-ship-address"
                              type="text"
                              value={shipAddress}
                              onChange={(e) => setShipAddress(e.target.value)}
                              placeholder="House number, street name, and mohalla"
                              className="w-full min-h-[36px] rounded-lg border border-stone-300 bg-white px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </section>

                  <section className="pt-4 space-y-1.5">
                    <label htmlFor="checkout-order-notes" className="block text-xs font-bold text-[#1A201C]">
                      Order Notes (optional)
                    </label>
                    <textarea
                      id="checkout-order-notes"
                      rows={2}
                      maxLength={300}
                      placeholder="Notes about your order, e.g. special delivery instructions."
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full rounded-xl border border-gray-200 bg-gray-50/60 focus:bg-white px-3 py-2 text-sm text-[#1A201C] focus:outline-none focus:ring-2 focus:ring-[#1B7F4B] resize-y"
                    />
                  </section>
                </div>

                <div className="space-y-3 lg:sticky lg:top-16">
                  <section className="bg-gray-50/70 rounded-2xl p-4 sm:p-5 space-y-3.5">
                    <h3 className="text-sm sm:text-base font-bold text-[#1A201C]">Your Order</h3>

                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-gray-500 pb-2 border-b border-gray-200/80">
                      <span>Product</span>
                      <span>Subtotal</span>
                    </div>

                    <div className="divide-y divide-gray-200/60">
                      {items.map((item) => {
                        const isKg = item.product.unit === 'kg';
                        const stepQty = isKg ? 0.25 : 1;
                        const lineTotal = Math.round(item.qty * item.product.pricePerUnit);
                        const maxStock =
                          item.product.stockQty != null && Number.isFinite(Number(item.product.stockQty))
                            ? Number(item.product.stockQty)
                            : null;
                        const atMaxStock = maxStock !== null && item.qty >= maxStock - 0.0001;
                        return (
                          <div key={item.product.id} className="py-3 flex items-center justify-between gap-3">
                            <div className="min-w-0 space-y-1.5">
                              <p className="text-sm font-semibold text-[#1A201C] leading-snug">
                                {formatProductName(item.product.nameEn)}
                              </p>
                              <div className="flex items-center gap-1.5">
                                <div className="inline-flex items-center rounded-lg bg-white">
                                  <button
                                    type="button"
                                    aria-label={`Decrease ${formatProductName(item.product.nameEn)} in order`}
                                    onClick={() =>
                                      addOrUpdateItem(item.product, Number((item.qty - stepQty).toFixed(3)))
                                    }
                                    className="w-7 h-7 flex items-center justify-center text-[#1A201C] hover:bg-stone-100 rounded-s-lg"
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  <span className="px-2 text-xs font-bold text-[#1A201C] tabular-nums min-w-[48px] text-center">
                                    {formatQtyLabel(item.qty, item.product.unit)}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={atMaxStock}
                                    aria-label={`Increase ${formatProductName(item.product.nameEn)} in order`}
                                    onClick={() => {
                                      const next = Number((item.qty + stepQty).toFixed(3));
                                      const clamped = maxStock !== null ? Math.min(maxStock, next) : next;
                                      addOrUpdateItem(item.product, clamped);
                                    }}
                                    className="w-7 h-7 flex items-center justify-center text-[#1A201C] hover:bg-stone-100 rounded-e-lg disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  aria-label={`Remove ${formatProductName(item.product.nameEn)} from order`}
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

                    <div className="border-t border-stone-200 pt-3.5 space-y-2.5 text-sm">
                      <div className="flex items-center justify-between text-[#5C665F]">
                        <span>Subtotal</span>
                        <span className="font-semibold text-[#1A201C] tabular-nums">
                          {formatRs(summary.subtotal)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[#5C665F]">
                        <span>
                          Delivery Fee{' '}
                          <span className="text-xs text-[#15803d] font-semibold">
                            ({isUrgent ? 'Urgent' : 'Standard'})
                          </span>
                        </span>
                        <span className="font-semibold text-[#1A201C] tabular-nums">
                          {totalDeliveryCharge === 0 ? 'Free' : formatRs(totalDeliveryCharge)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-base font-extrabold text-[#1A201C] pt-3 border-t border-stone-200">
                        <span>Total</span>
                        <span className="text-lg text-[#15803d] tabular-nums">{formatRs(summary.total)}</span>
                      </div>
                    </div>

                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-[#15803d] flex items-start gap-2">
                      <Truck className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p>Fresh handpicked produce delivered straight to your doorstep in Arifwala.</p>
                        {activeSlotSchedule.isTomorrow && (
                          <p className="text-[11px] text-amber-800">
                            {activeSlotSchedule.badgeEn} · {activeSlotSchedule.deliveryDate}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-gray-200/80 space-y-2.5">
                      <span className="block text-[11px] font-bold uppercase tracking-wide text-gray-500">
                        Payment Method
                      </span>

                      <div className="flex items-center justify-between gap-2 rounded-xl bg-white px-3.5 py-3">
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Banknote className="w-4 h-4 text-[#1B7F4B] shrink-0" />
                          <span className="text-[13px] sm:text-sm font-bold text-[#1A201C] leading-tight">
                            {activeMethod === 'online_on_delivery'
                              ? 'Online Bank Payment on Delivery'
                              : 'Cash on Delivery'}
                          </span>
                        </span>
                        <span className="text-[11px] font-bold text-[#1B7F4B] bg-emerald-50 px-2 py-0.5 rounded-md shrink-0">
                          Selected
                        </span>
                      </div>

                      {onlineConfig.enabled && (
                        <button
                          type="button"
                          data-testid="toggle-online-payment"
                          aria-expanded={activeMethod === 'online_on_delivery'}
                          onClick={() =>
                            setPaymentMethod((prev) =>
                              prev === 'online_on_delivery' ? 'cod' : 'online_on_delivery'
                            )
                          }
                          className="w-full min-h-[38px] px-3 py-2 rounded-xl text-xs font-semibold text-[#1B7F4B] bg-emerald-50/70 hover:bg-emerald-100/70 transition flex items-center justify-center gap-1.5"
                        >
                          <Truck className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {activeMethod === 'online_on_delivery'
                              ? 'Switch back to Cash on Delivery'
                              : 'Pay via Bank Transfer on Delivery instead'}
                          </span>
                        </button>
                      )}

                      {isOnlinePaymentMethod(activeMethod) && onlineConfig.enabled && (
                        <div className="space-y-2 pt-1">
                          <OnlinePaymentDetailsCard settings={liveSettings} />
                          <p className="text-xs font-medium text-[#1A201C] bg-white rounded-xl px-3.5 py-2.5 leading-relaxed">
                            You can transfer via bank when the rider arrives at your doorstep.
                          </p>
                        </div>
                      )}
                    </div>

                    <TurnstileWidget
                      onToken={setTurnstileToken}
                      resetKey={turnstileResetKey}
                      className="flex justify-center"
                    />

                    {!shipDifferent && hasMapPin && !geofenceStatus.inside && (
                      <div
                        role="alert"
                        className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-semibold text-red-700"
                      >
                        Selected map pin is {geofenceStatus.distanceKm} km from Arifwala — outside our 15 km Arifwala delivery area. Please move the pin inside Arifwala.
                      </div>
                    )}

                    {belowMinimumOrder && (
                      <div
                        role="status"
                        className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs font-semibold text-amber-900"
                      >
                        Minimum order is {formatRs(minOrderAmount)}. Add {formatRs(minOrderAmount - summary.subtotal)} more to place your order.
                      </div>
                    )}

                    {liveSettings.maintenanceMode && (
                      <div
                        role="alert"
                        className="tokra-toast-in rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs font-semibold text-amber-900 flex items-center gap-2.5"
                      >
                        <img
                          src="/tokra-icon.png"
                          alt="Tokra"
                          width={24}
                          height={24}
                          className="w-6 h-6 object-contain shrink-0 select-none"
                        />
                        <span>
                          {liveSettings.maintenanceMessage ||
                            'Tokra is temporarily paused for maintenance. New orders will resume shortly.'}
                        </span>
                      </div>
                    )}

                    {errorMsg && (
                      <div
                        role="alert"
                        className="tokra-toast-in rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700"
                      >
                        {errorMsg}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={
                        submitting ||
                        Boolean(liveSettings.maintenanceMode) ||
                        belowMinimumOrder ||
                        (!shipDifferent && hasMapPin && !geofenceStatus.inside)
                      }
                      className="w-full min-h-[48px] rounded-xl bg-[#0D6E3E] hover:bg-[#0A5A32] text-white text-sm sm:text-base font-bold transition disabled:opacity-60"
                    >
                      {liveSettings.maintenanceMode
                        ? 'Orders Temporarily Paused'
                        : submitting
                        ? 'Placing Order...'
                        : `Place Order · ${formatRs(summary.total)}`}
                    </button>

                    {whatsappHelpUrl && (
                      <a
                        href={whatsappHelpUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="lg:hidden w-full min-h-[42px] rounded-xl bg-[#25D366]/10 hover:bg-[#25D366]/15 text-[#15803d] text-xs font-bold flex items-center justify-center gap-2 transition"
                      >
                        <MessageCircle className="w-4 h-4 fill-current text-[#25D366]" />
                        <span>Need help? Chat on WhatsApp</span>
                      </a>
                    )}
                  </section>
                </div>
              </form>
            </div>
          )}
        </div>

        <Footer settings={liveSettings} />
      </div>

      {whatsappHelpUrl && (
        <a
          href={whatsappHelpUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Help on WhatsApp"
          title="Help on WhatsApp"
          className="hidden lg:flex fixed bottom-6 right-6 z-[10000] w-14 h-14 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-white items-center justify-center transition-transform active:scale-95"
        >
          <MessageCircle className="w-7 h-7 fill-current" />
        </a>
      )}
    </div>
    </ModalPortal>
  );
};

export default CheckoutModal;
