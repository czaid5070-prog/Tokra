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
  buildWhatsAppCartOrderUrl,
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
  const whatsappOrderUrl = useMemo(() => {
    const effectiveHouse = shipDifferent
      ? `Ship To: ${shipName.trim() ? `${shipName.trim()} — ` : ''}${shipAddress.trim()}${
          shipPhone.trim() ? ` (${shipPhone.trim()})` : ''
        }`
      : houseNo;
    return buildWhatsAppCartOrderUrl({
      items,
      settings: liveSettings,
      deliverySlot,
      customerName: fullName,
      customerPhone,
      houseNo: effectiveHouse,
      landmark: shipDifferent ? '' : landmark,
      lat: shipDifferent ? null : lat,
      lng: shipDifferent ? null : lng,
      note,
    });
  }, [
    items,
    liveSettings,
    deliverySlot,
    fullName,
    customerPhone,
    houseNo,
    landmark,
    lat,
    lng,
    note,
    shipDifferent,
    shipName,
    shipAddress,
    shipPhone,
  ]);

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
      if (newPassword.length < 8) {
        setErrorMsg('Account password must be at least 8 characters.');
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

  // STEP 2: Full Smooth Silent Luxury Checkout View (Portaled above all headers)
  return (
    <ModalPortal>
    <div className="fixed inset-0 z-[9999] bg-[#F8F6F0] text-[#1E2420] flex flex-col overflow-hidden tokra-tab-panel">
      {/* Top Checkout Bar */}
      <header className="sticky top-0 z-30 bg-[#F8F6F0] border-b border-[#E4DFD3] px-3 sm:px-6 h-14 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setStep('cart')}
            aria-label="Back to cart"
            className="min-h-[36px] px-2.5 rounded-lg bg-[#F1EDE4] hover:bg-[#E4DFD3]/80 text-xs sm:text-sm font-semibold text-[#1E2420] inline-flex items-center gap-1.5 transition-colors"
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
            <h2 className="text-sm sm:text-base font-bold text-[#1E2420]">Checkout</h2>
          </div>
        </div>

        <button
          type="button"
          aria-label="Close checkout"
          onClick={onClose}
          className="w-9 h-9 rounded-lg flex items-center justify-center text-[#5B635D] hover:bg-[#F1EDE4] hover:text-[#1E2420] transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      <div ref={checkoutScrollRef} className="flex-1 min-h-0 overflow-y-auto flex flex-col">
        <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-7 flex-1">
          {items.length === 0 ? (
            <div className="border-y border-[#E4DFD3] py-10 text-center space-y-3 max-w-md mx-auto mt-6">
              <ShoppingBasket className="w-10 h-10 text-[#5B635D] mx-auto" />
              <p className="font-bold text-[#1E2420]">Your cart is empty</p>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-6 rounded-lg bg-[#1E2420] hover:bg-[#1E2420]/90 text-[#F8F6F0] text-sm font-bold transition-colors"
              >
                Continue Shopping
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {!user ? (
                <div className="border-y border-[#E4DFD3] py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                    <div className="flex items-center gap-1.5 text-[#1E2420]">
                      <LogIn className="w-3.5 h-3.5 text-[#2E7D32] shrink-0" />
                      <span>Returning customer?</span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowInlineLogin((v) => !v);
                          setLoginError(null);
                        }}
                        aria-expanded={showInlineLogin}
                        className="font-bold text-[#2E7D32] underline underline-offset-2 hover:text-[#256628]"
                      >
                        Click here to login
                      </button>
                    </div>
                  </div>

                  {showInlineLogin && (
                    <form
                      onSubmit={handleInlineLogin}
                      className="mt-3 pt-3 border-t border-[#E4DFD3] space-y-3"
                    >
                      <p className="text-xs text-[#5B635D]">
                        Sign in to auto-fill your saved address, phone number, and satellite map pin.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label
                            htmlFor="checkout-login-username"
                            className="block text-xs font-semibold text-[#5B635D] mb-1"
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
                            className="flat-input text-sm"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="checkout-login-password"
                            className="block text-xs font-semibold text-[#5B635D] mb-1"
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
                              className="flat-input pe-10 text-sm"
                            />
                            <button
                              type="button"
                              aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                              onClick={() => setShowLoginPassword((s) => !s)}
                              className="absolute inset-y-0 end-0 px-2 flex items-center text-[#5B635D] hover:text-[#1E2420]"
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
                        <p className="text-xs font-semibold text-[#A63A3A] bg-[#F9EFEF] rounded-lg px-3 py-2">
                          {loginError}
                        </p>
                      )}

                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={loginSubmitting}
                          className="min-h-[40px] px-5 rounded-lg bg-[#1E2420] hover:bg-[#1E2420]/90 text-[#F8F6F0] text-xs sm:text-sm font-bold transition-colors disabled:opacity-50"
                        >
                          {loginSubmitting ? 'Signing in...' : 'Sign In'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowInlineLogin(false)}
                          className="min-h-[40px] px-3 text-xs font-semibold text-[#5B635D] hover:text-[#1E2420]"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2.5 border-y border-[#E4DFD3] bg-[#EBF2EC]/70 px-4 py-3 text-xs sm:text-sm text-[#2E7D32] font-medium">
                  <UserCheck className="w-4 h-4 shrink-0" />
                  <span>Signed in as {user.username}. Your saved details have been filled in.</span>
                </div>
              )}

              {/* Main 2-Column Checkout Layout (Desktop: Billing Left, Your Order Right) */}
              <form
                id="tokra-checkout-form"
                onSubmit={handleSubmitOrder}
                noValidate
                className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-6 sm:gap-8 items-start"
              >
                {/* LEFT COLUMN: Flat Billing Details, Horizontal 3-Col Slots, Satellite Map, Account/Shipping, Notes */}
                <div className="space-y-6 divide-y divide-[#E4DFD3]">
                  <section className="space-y-4">
                    <div className="pb-2 border-b border-[#E4DFD3]">
                      <h3 className="text-sm sm:text-base font-bold text-[#1E2420]">Delivery Details</h3>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="checkout-full-name" className="block text-xs font-semibold text-[#5B635D] mb-1">
                          Full Name <span className="text-[#A63A3A]">*</span>
                        </label>
                        <input
                          id="checkout-full-name"
                          type="text"
                          required
                          autoComplete="name"
                          placeholder="Enter your full name"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          className="flat-input text-sm"
                        />
                      </div>

                      <div>
                        <label htmlFor="checkout-phone" className="block text-xs font-semibold text-[#5B635D] mb-1">
                          Phone Number <span className="text-[#A63A3A]">*</span>
                        </label>
                        <input
                          id="checkout-phone"
                          type="tel"
                          required
                          autoComplete="tel"
                          placeholder="03001234567"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          className="flat-input text-sm tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="space-y-2 pt-1">
                      <span className="block text-xs font-semibold text-[#5B635D]">
                        Delivery Slot <span className="text-[#A63A3A]">*</span>
                      </span>

                      <div className="grid grid-cols-3 gap-2" data-testid="delivery-slots-grid">
                        <button
                          type="button"
                          onClick={() => setDeliverySlot('morning')}
                          aria-pressed={deliverySlot === 'morning'}
                          className={`rounded-lg p-2.5 text-start border transition-colors flex flex-col justify-between gap-1 min-w-0 ${
                            deliverySlot === 'morning'
                              ? 'border-[#1E2420] bg-[#1E2420] text-[#F8F6F0]'
                              : 'border-[#E4DFD3] bg-transparent text-[#1E2420] hover:border-[#1E2420]'
                          }`}
                        >
                          <div className="w-full flex items-center justify-between gap-0.5">
                            <span className="text-[11px] sm:text-xs font-bold truncate inline-flex items-center gap-0.5">
                              <Clock className={`w-3 h-3 shrink-0 hidden sm:inline ${deliverySlot === 'morning' ? 'text-[#F8F6F0]' : 'text-[#2E7D32]'}`} />
                              <span>Morning</span>
                            </span>
                            <span className={`text-[10px] sm:text-[11px] font-bold tabular-nums whitespace-nowrap shrink-0 ${deliverySlot === 'morning' ? 'text-[#F8F6F0]' : 'text-[#2E7D32]'}`}>
                              {liveSettings.freeDeliveryAbove > 0 && summary.subtotal >= liveSettings.freeDeliveryAbove
                                ? 'Free'
                                : standardFee === 0
                                ? 'Free'
                                : formatRs(standardFee)}
                            </span>
                          </div>
                          <span className={`text-[10px] sm:text-[11px] whitespace-nowrap ${deliverySlot === 'morning' ? 'text-[#F8F6F0]/75' : 'text-[#5B635D]'}`}>
                            9–1 PM
                          </span>
                          {slotSchedules.morning.isTomorrow ? (
                            <span className={`mt-0.5 inline-flex items-center text-[9.5px] font-bold rounded px-1.5 py-0.5 w-fit leading-none ${deliverySlot === 'morning' ? 'bg-[#F8F6F0]/15 text-[#F8F6F0]' : 'bg-[#F1EDE4] text-[#1E2420]'}`}>
                              Tomorrow AM
                            </span>
                          ) : (
                            <span className={`text-[9.5px] font-semibold leading-tight ${deliverySlot === 'morning' ? 'text-[#F8F6F0]/85' : 'text-[#2E7D32]'}`}>
                              Today
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => setDeliverySlot('evening')}
                          aria-pressed={deliverySlot === 'evening'}
                          className={`rounded-lg p-2.5 text-start border transition-colors flex flex-col justify-between gap-1 min-w-0 ${
                            deliverySlot === 'evening'
                              ? 'border-[#1E2420] bg-[#1E2420] text-[#F8F6F0]'
                              : 'border-[#E4DFD3] bg-transparent text-[#1E2420] hover:border-[#1E2420]'
                          }`}
                        >
                          <div className="w-full flex items-center justify-between gap-0.5">
                            <span className="text-[11px] sm:text-xs font-bold truncate inline-flex items-center gap-0.5">
                              <Clock className={`w-3 h-3 shrink-0 hidden sm:inline ${deliverySlot === 'evening' ? 'text-[#F8F6F0]' : 'text-[#2E7D32]'}`} />
                              <span>Evening</span>
                            </span>
                            <span className={`text-[10px] sm:text-[11px] font-bold tabular-nums whitespace-nowrap shrink-0 ${deliverySlot === 'evening' ? 'text-[#F8F6F0]' : 'text-[#2E7D32]'}`}>
                              {liveSettings.freeDeliveryAbove > 0 && summary.subtotal >= liveSettings.freeDeliveryAbove
                                ? 'Free'
                                : standardFee === 0
                                ? 'Free'
                                : formatRs(standardFee)}
                            </span>
                          </div>
                          <span className={`text-[10px] sm:text-[11px] whitespace-nowrap ${deliverySlot === 'evening' ? 'text-[#F8F6F0]/75' : 'text-[#5B635D]'}`}>
                            3–6 PM
                          </span>
                          {slotSchedules.evening.isTomorrow ? (
                            <span className={`mt-0.5 inline-flex items-center text-[9.5px] font-bold rounded px-1.5 py-0.5 w-fit leading-none ${deliverySlot === 'evening' ? 'bg-[#F8F6F0]/15 text-[#F8F6F0]' : 'bg-[#F1EDE4] text-[#1E2420]'}`}>
                              Tomorrow PM
                            </span>
                          ) : (
                            <span className={`text-[9.5px] font-semibold leading-tight ${deliverySlot === 'evening' ? 'text-[#F8F6F0]/85' : 'text-[#2E7D32]'}`}>
                              Today
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => setDeliverySlot('urgent')}
                          aria-pressed={deliverySlot === 'urgent'}
                          data-testid="delivery-slot-urgent"
                          className={`rounded-lg p-2.5 text-start border transition-colors flex flex-col justify-between gap-1 min-w-0 ${
                            deliverySlot === 'urgent'
                              ? 'border-[#1E2420] bg-[#1E2420] text-[#F8F6F0]'
                              : 'border-[#E4DFD3] bg-transparent text-[#1E2420] hover:border-[#2E7D32]'
                          }`}
                        >
                          <div className="w-full flex items-center justify-between gap-0.5">
                            <span className="text-[11px] sm:text-xs font-bold truncate inline-flex items-center gap-0.5">
                              <Zap className={`w-3 h-3 shrink-0 hidden sm:inline ${deliverySlot === 'urgent' ? 'text-[#F8F6F0]' : 'text-[#2E7D32]'}`} />
                              <span>Urgent</span>
                            </span>
                            <span className={`text-[10px] sm:text-[11px] font-bold tabular-nums whitespace-nowrap shrink-0 ${deliverySlot === 'urgent' ? 'text-[#F8F6F0]' : 'text-[#2E7D32]'}`}>
                              {urgentFeeAmount === 0 ? 'FREE' : formatRs(urgentFeeAmount)}
                            </span>
                          </div>
                          <span className={`text-[10px] sm:text-[11px] whitespace-nowrap ${deliverySlot === 'urgent' ? 'text-[#F8F6F0]/75' : 'text-[#5B635D]'}`}>
                            45–60m
                          </span>
                          <span className={`inline-flex items-center w-fit rounded-full px-1.5 py-0.5 text-[9px] font-bold leading-none ${
                            deliverySlot === 'urgent'
                              ? 'bg-[#2E7D32] text-[#F8F6F0]'
                              : 'bg-[#EBF2EC] text-[#2E7D32]'
                          }`}>
                            Express
                          </span>
                        </button>
                      </div>

                      {activeSlotSchedule.isTomorrow && (
                        <div className="flex items-center gap-1.5 bg-[#F1EDE4] border border-[#E4DFD3] rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-[#1E2420]">
                          <CalendarClock className="w-3.5 h-3.5 text-[#2E7D32] shrink-0" />
                          <span>
                            Scheduled for {activeSlotSchedule.badgeEn} ({activeSlotSchedule.deliveryDate}).
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="checkout-street" className="block text-xs font-semibold text-[#5B635D] mb-1">
                          House / Street Address{' '}
                          {hasMapPin ? (
                            <span className="text-[11px] font-medium text-[#2E7D32]">
                              (Optional — pin set)
                            </span>
                          ) : (
                            <span className="text-[#A63A3A]">*</span>
                          )}
                        </label>
                        <input
                          id="checkout-street"
                          type="text"
                          maxLength={140}
                          placeholder="House no., street & area"
                          value={houseNo}
                          onChange={(e) => setHouseNo(e.target.value)}
                          className="flat-input text-sm"
                        />
                      </div>

                      <div>
                        <label htmlFor="checkout-landmark" className="block text-xs font-semibold text-[#5B635D] mb-1">
                          Nearby Landmark{' '}
                          <span className="text-[11px] font-normal text-[#5B635D]">(optional)</span>
                        </label>
                        <input
                          id="checkout-landmark"
                          type="text"
                          maxLength={95}
                          placeholder="e.g. Near Masjid, School, or Chowk"
                          value={landmark}
                          onChange={(e) => setLandmark(e.target.value)}
                          className="flat-input text-sm"
                        />
                      </div>
                    </div>

                    <div className="border-y border-[#E4DFD3] py-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-xs font-bold text-[#1E2420] flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#2E7D32] shrink-0" />
                          <span>Pin Location</span>
                          <span className="text-[11px] font-normal text-[#5B635D]">
                            ({hasWrittenAddress ? 'Optional' : 'or address above'})
                          </span>
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={handleUseCurrentLocation}
                          disabled={locating}
                          className="min-h-[38px] px-3 rounded-lg bg-[#EBF2EC] text-xs font-bold text-[#2E7D32] hover:bg-[#E4DFD3]/70 transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                          <Crosshair className="w-3.5 h-3.5 shrink-0" />
                          <span>{locating ? 'Locating...' : 'My Location'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleDropPinOnSatelliteMap}
                          className="min-h-[38px] px-3 rounded-lg bg-transparent border border-[#E4DFD3] text-xs font-bold text-[#1E2420] hover:bg-[#F1EDE4] transition-colors inline-flex items-center justify-center gap-1.5"
                        >
                          <MapPin className="w-3.5 h-3.5 text-[#2E7D32] shrink-0" />
                          <span>Drop Pin</span>
                        </button>
                      </div>

                      {hasMapPin && (
                        <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg bg-[#EBF2EC]/70 px-3 py-2 text-[11px]">
                          <span className="text-[#2E7D32] font-semibold inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Location captured</span>
                            <span className="font-mono text-[#5B635D]">
                              ({lat.toFixed(4)}, {lng.toFixed(4)})
                            </span>
                            {geoAccuracy ? (
                              <span className="text-[#5B635D]">±{geoAccuracy}m</span>
                            ) : null}
                          </span>
                          <div className="flex items-center gap-2.5">
                            {!showMap && (
                              <button
                                type="button"
                                onClick={() => {
                                  setShowMap(true);
                                  setMapResizeTick((n) => n + 1);
                                }}
                                className="font-semibold text-[#2E7D32] hover:underline"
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
                              className="font-semibold text-[#5B635D] hover:text-[#A63A3A]"
                            >
                              Clear
                            </button>
                          </div>
                        </div>
                      )}

                      {geoError && (
                        <p className="text-[11px] text-[#1E2420] bg-[#F1EDE4] border border-[#E4DFD3] rounded-lg px-2.5 py-1.5">
                          {geoError}
                        </p>
                      )}

                      {showMap && lat != null && lng != null && (
                        <Suspense
                          fallback={
                            <div className="w-full h-36 rounded-xl border border-[#E4DFD3] tokra-shimmer flex items-center justify-center text-xs text-[#5B635D]">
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
                      <label htmlFor="checkout-email" className="block text-xs font-semibold text-[#5B635D] mb-1">
                        Email{' '}
                        {!user && createAccount ? (
                          <span className="text-[#A63A3A]">*</span>
                        ) : (
                          <span className="text-[11px] font-normal text-[#5B635D]">(optional)</span>
                        )}
                      </label>
                      <input
                        id="checkout-email"
                        type="email"
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="flat-input text-sm"
                      />
                    </div>
                  </section>

                  <section className="pt-5 space-y-3">
                    {!user && (
                      <div className="space-y-2.5">
                        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={createAccount}
                            onChange={(e) => setCreateAccount(e.target.checked)}
                            className="w-4 h-4 rounded border-[#CFC8B8] accent-[#2E7D32]"
                          />
                          <span className="text-xs sm:text-sm font-semibold text-[#1E2420]">
                            Create an account?
                          </span>
                        </label>

                        {createAccount && (
                          <div className="border-s-2 border-[#2E7D32] ps-3.5 py-1 space-y-3">
                            <p className="text-[11px] text-[#5B635D] flex items-center gap-1.5">
                              <Lock className="w-3 h-3 text-[#2E7D32] shrink-0" />
                              <span>Choose a username &amp; password (email above is required).</span>
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label
                                  htmlFor="checkout-new-username"
                                  className="block text-[11px] font-semibold text-[#5B635D] mb-0.5"
                                >
                                  Username <span className="text-[#A63A3A]">*</span>
                                </label>
                                <input
                                  id="checkout-new-username"
                                  type="text"
                                  autoComplete="username"
                                  placeholder="e.g. ali_arifwala"
                                  value={newUsername}
                                  onChange={(e) => setNewUsername(e.target.value)}
                                  className="flat-input text-sm"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="checkout-new-password"
                                  className="block text-[11px] font-semibold text-[#5B635D] mb-0.5"
                                >
                                  Password <span className="text-[#A63A3A]">*</span>
                                </label>
                                <div className="relative">
                                  <input
                                    id="checkout-new-password"
                                    type={showNewPassword ? 'text' : 'password'}
                                    autoComplete="new-password"
                                    minLength={8}
                                    placeholder="Min 8 characters"
                                    value={newPassword}
                                    onChange={(e) => setNewPassword(e.target.value)}
                                    className="flat-input pe-9 text-sm"
                                  />
                                  <button
                                    type="button"
                                    aria-label={showNewPassword ? 'Hide account password' : 'Show account password'}
                                    onClick={() => setShowNewPassword((v) => !v)}
                                    className="absolute inset-y-0 end-0 px-2 flex items-center text-[#5B635D] hover:text-[#1E2420]"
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

                    <div className={!user ? 'pt-3 border-t border-[#E4DFD3] space-y-2.5' : 'space-y-2.5'}>
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={shipDifferent}
                          onChange={(e) => setShipDifferent(e.target.checked)}
                          className="w-4 h-4 rounded border-[#CFC8B8] accent-[#2E7D32]"
                        />
                        <span className="text-xs sm:text-sm font-semibold text-[#1E2420]">
                          Ship to a different address?
                        </span>
                      </label>

                      {shipDifferent && (
                        <div className="border-s-2 border-[#1E2420] ps-3.5 py-1 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label
                                htmlFor="checkout-ship-name"
                                className="block text-[11px] font-semibold text-[#5B635D] mb-0.5"
                              >
                                Recipient Name (optional)
                              </label>
                              <input
                                id="checkout-ship-name"
                                type="text"
                                value={shipName}
                                onChange={(e) => setShipName(e.target.value)}
                                placeholder="Recipient name"
                                className="flat-input text-sm"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="checkout-ship-phone"
                                className="block text-[11px] font-semibold text-[#5B635D] mb-0.5"
                              >
                                Recipient Phone (optional)
                              </label>
                              <input
                                id="checkout-ship-phone"
                                type="tel"
                                value={shipPhone}
                                onChange={(e) => setShipPhone(e.target.value)}
                                placeholder="03001234567"
                                className="flat-input text-sm tabular-nums"
                              />
                            </div>
                          </div>
                          <div>
                            <label
                              htmlFor="checkout-ship-address"
                              className="block text-[11px] font-semibold text-[#5B635D] mb-0.5"
                            >
                              Shipping Street / House Address <span className="text-[#A63A3A]">*</span>
                            </label>
                            <input
                              id="checkout-ship-address"
                              type="text"
                              value={shipAddress}
                              onChange={(e) => setShipAddress(e.target.value)}
                              placeholder="House number, street name, and mohalla"
                              className="flat-input text-sm"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </section>

                  <section className="pt-5 space-y-1.5">
                    <label htmlFor="checkout-order-notes" className="block text-xs font-semibold text-[#5B635D]">
                      Order Notes (optional)
                    </label>
                    <textarea
                      id="checkout-order-notes"
                      rows={2}
                      maxLength={300}
                      placeholder="Notes about your order, e.g. special delivery instructions."
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full bg-transparent border-0 border-b border-[#CFC8B8] focus:border-[#2E7D32] py-2 text-sm text-[#1E2420] placeholder:text-[#5B635D]/70 focus:outline-none resize-y"
                    />
                  </section>
                </div>

                {/* RIGHT COLUMN: Flat Hairline Order Summary & Place Order CTA */}
                <div className="space-y-4 lg:sticky lg:top-16 lg:border-s lg:border-[#E4DFD3] lg:ps-7">
                  <section className="space-y-4">
                    <h3 className="text-sm sm:text-base font-bold text-[#1E2420] pb-2 border-b border-[#E4DFD3]">
                      Your Order
                    </h3>

                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[#5B635D]">
                      <span>Product</span>
                      <span>Subtotal</span>
                    </div>

                    <div className="divide-y divide-[#E4DFD3] border-y border-[#E4DFD3]">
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
                              <p className="text-sm font-semibold text-[#1E2420] leading-snug">
                                {formatProductName(item.product.nameEn)}
                              </p>
                              <div className="flex items-center gap-1.5">
                                <div className="inline-flex items-center rounded-md bg-[#F1EDE4] border border-[#E4DFD3]">
                                  <button
                                    type="button"
                                    data-no-press="true"
                                    aria-label={`Decrease ${formatProductName(item.product.nameEn)} in order`}
                                    onClick={() =>
                                      addOrUpdateItem(item.product, Number((item.qty - stepQty).toFixed(3)))
                                    }
                                    className="w-7 h-7 flex items-center justify-center text-[#1E2420] hover:bg-[#E4DFD3]/70 rounded-s-md"
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  <span className="px-2 text-xs font-bold text-[#1E2420] tabular-nums min-w-[48px] text-center">
                                    {formatQtyLabel(item.qty, item.product.unit)}
                                  </span>
                                  <button
                                    type="button"
                                    data-no-press="true"
                                    disabled={atMaxStock}
                                    aria-label={`Increase ${formatProductName(item.product.nameEn)} in order`}
                                    onClick={() => {
                                      const next = Number((item.qty + stepQty).toFixed(3));
                                      const clamped = maxStock !== null ? Math.min(maxStock, next) : next;
                                      addOrUpdateItem(item.product, clamped);
                                    }}
                                    className="w-7 h-7 flex items-center justify-center text-[#1E2420] hover:bg-[#E4DFD3]/70 rounded-e-md disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  aria-label={`Remove ${formatProductName(item.product.nameEn)} from order`}
                                  onClick={() => removeItem(item.product.id)}
                                  className="w-7 h-7 rounded-md text-[#5B635D] hover:text-[#A63A3A] hover:bg-[#F9EFEF] flex items-center justify-center"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            <span className="text-sm font-bold text-[#1E2420] tabular-nums whitespace-nowrap shrink-0">
                              {formatRs(lineTotal)}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <div className="space-y-2 text-sm">
                      <div className="flex items-center justify-between text-[#5B635D]">
                        <span>Subtotal</span>
                        <span className="font-semibold text-[#1E2420] tabular-nums whitespace-nowrap">
                          {formatRs(summary.subtotal)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[#5B635D]">
                        <span>
                          Delivery Fee{' '}
                          <span className="text-xs text-[#2E7D32] font-semibold">
                            ({isUrgent ? 'Urgent' : 'Standard'})
                          </span>
                        </span>
                        <span className="font-semibold text-[#1E2420] tabular-nums whitespace-nowrap">
                          {totalDeliveryCharge === 0 ? 'Free' : formatRs(totalDeliveryCharge)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-base font-extrabold text-[#1E2420] pt-3 border-t border-[#E4DFD3]">
                        <span>Total</span>
                        <span className="text-lg text-[#2E7D32] tabular-nums whitespace-nowrap">{formatRs(summary.total)}</span>
                      </div>
                    </div>

                    <div className="border-y border-[#E4DFD3] py-2.5 text-xs font-medium text-[#5B635D] flex items-start gap-2">
                      <Truck className="w-4 h-4 shrink-0 mt-0.5 text-[#2E7D32]" />
                      <div className="space-y-0.5">
                        <p className="text-[#1E2420]">Fresh handpicked produce delivered straight to your doorstep in Arifwala.</p>
                        {activeSlotSchedule.isTomorrow && (
                          <p className="text-[11px] text-[#2E7D32] font-semibold">
                            {activeSlotSchedule.badgeEn} · {activeSlotSchedule.deliveryDate}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <span className="block text-[11px] font-bold uppercase tracking-wide text-[#5B635D]">
                        Payment Method
                      </span>

                      <div className="flex items-center justify-between gap-2 border border-[#E4DFD3] rounded-lg px-3.5 py-3">
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Banknote className="w-4 h-4 text-[#2E7D32] shrink-0" />
                          <span className="text-[13px] sm:text-sm font-bold text-[#1E2420] leading-tight">
                            {activeMethod === 'online_on_delivery'
                              ? 'Online Bank Payment on Delivery'
                              : 'Cash on Delivery'}
                          </span>
                        </span>
                        <span className="text-[11px] font-bold text-[#2E7D32] bg-[#EBF2EC] px-2 py-0.5 rounded-full shrink-0">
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
                          className="w-full min-h-[38px] px-3 py-2 rounded-lg text-xs font-semibold text-[#2E7D32] bg-[#EBF2EC] hover:bg-[#E4DFD3]/70 transition-colors flex items-center justify-center gap-1.5"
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
                          <p className="text-xs font-medium text-[#5B635D] leading-relaxed">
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
                        className="rounded-lg bg-[#F9EFEF] border border-[#A63A3A]/25 p-3 text-xs font-semibold text-[#A63A3A]"
                      >
                        Selected map pin is {geofenceStatus.distanceKm} km from Arifwala — outside our 15 km Arifwala delivery area. Please move the pin inside Arifwala.
                      </div>
                    )}

                    {belowMinimumOrder && (
                      <div
                        role="status"
                        className="rounded-lg bg-[#F1EDE4] border border-[#E4DFD3] p-3 text-xs font-semibold text-[#1E2420]"
                      >
                        Minimum order is {formatRs(minOrderAmount)}. Add {formatRs(minOrderAmount - summary.subtotal)} more to place your order.
                      </div>
                    )}

                    {liveSettings.maintenanceMode && (
                      <div
                        role="alert"
                        className="tokra-toast-in rounded-lg bg-[#F1EDE4] border border-[#E4DFD3] p-3 text-xs font-semibold text-[#1E2420] flex items-center gap-2.5"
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
                        className="tokra-toast-in rounded-lg bg-[#F9EFEF] p-3 text-xs font-semibold text-[#A63A3A]"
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
                      className="w-full min-h-[50px] rounded-lg bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-sm sm:text-base font-bold transition-colors disabled:opacity-50"
                    >
                      {liveSettings.maintenanceMode
                        ? 'Orders Temporarily Paused'
                        : submitting
                        ? 'Placing Order...'
                        : `Place Order · ${formatRs(summary.total)}`}
                    </button>

                    {whatsappOrderUrl && (
                      <div className="space-y-3 pt-1">
                        <div className="flex items-center gap-3" aria-hidden="true">
                          <span className="h-px flex-1 bg-[#E4DFD3]" />
                          <span className="text-[11px] font-semibold tracking-widest text-[#5B635D]">
                            OR
                          </span>
                          <span className="h-px flex-1 bg-[#E4DFD3]" />
                        </div>

                        <a
                          href={whatsappOrderUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="checkout-whatsapp-order-button"
                          className="w-full min-h-[50px] px-4 rounded-lg bg-transparent hover:bg-[#F1EDE4] border border-[#CFC8B8] text-[#1E2420] text-sm sm:text-base font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                        >
                          <MessageCircle className="w-4 h-4 text-[#2E7D32] shrink-0" aria-hidden="true" />
                          <span>Order on WhatsApp Instead</span>
                        </a>
                      </div>
                    )}
                  </section>
                </div>
              </form>
            </div>
          )}
        </div>

        <Footer settings={liveSettings} />
      </div>
    </div>
    </ModalPortal>
  );
};

export default CheckoutModal;
