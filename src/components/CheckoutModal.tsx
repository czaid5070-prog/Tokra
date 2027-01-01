// Cohesive 3-Step Cart -> Checkout -> Order Confirmed Popup Modal (No Footer, No Coupon, Read-Only Checkout Summary)
import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Crosshair,
  Eye,
  EyeOff,
  Lock,
  MapPin,
  PackageCheck,
  Plus,
  ShoppingBasket,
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
  calculateCartTotals,
  formatProductName,
  formatRs,
  generateUnguessableOrderId,
  getActiveOnlinePaymentConfig,
  getTodayDateKey,
  isOnlinePaymentMethod,
  isUrgentSlotAvailablePkt,
  isWithinArifwalaDeliveryZone,
  joinHouseAndLandmark,
  normalizePakistaniPhone,
  resolveDeliverySlotSchedule,
  splitHouseAndLandmark,
} from '../utils/calculations';
import {
  PACKING_MERGE_NOTE,
  calculatePackLineTotal,
  formatPackLineDisplay,
  formatPackShortLabel,
  makeCartLineKey,
} from '../utils/packSizes';
import CartDrawerPanel from './CartDrawerPanel';
import { CheckoutStepper } from './CheckoutStepper';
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
  onStepChange?: (step: 'cart' | 'checkout' | 'confirmed') => void;
  onOpenLogin?: () => void;
  onTrackOrder?: (orderId: string) => void;
}

function formatConfirmedSlotLabel(slot: DeliverySlot): string {
  if (slot === 'urgent') return 'Urgent (9 AM – 5 PM · 45–60 mins)';
  if (slot === 'evening') return 'Evening (3 PM – 5 PM)';
  return 'Morning (10 AM – 1 PM)';
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  open,
  onClose,
  settings,
  onOrderSuccess,
  onStepChange,
  onOpenLogin,
  onTrackOrder,
}) => {
  const { user, role, customerProfile, signUpCustomer, refreshAuthRole } = useAuth();
  const {
    items,
    stepProductQty,
    setPackItemCount,
    removeLine,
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

  // Cohesive 3-step popup flow: 'cart' -> 'checkout' -> 'confirmed'
  const [step, setStep] = useState<'cart' | 'checkout' | 'confirmed'>('cart');
  const [confirmedOrder, setConfirmedOrder] = useState<LocalOrderRecord | null>(null);

  useEffect(() => {
    onStepChange?.(open ? step : 'cart');
  }, [open, step, onStepChange]);

  // Separate single-use Turnstile tokens + async slow-network waiters for signup vs order placement
  const [signupTurnstileToken, setSignupTurnstileToken] = useState('');
  const [signupTurnstileResetKey, setSignupTurnstileResetKey] = useState(0);
  const signupTurnstileTokenRef = useRef('');
  const signupTurnstileWaitersRef = useRef<Array<(token: string) => void>>([]);

  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const turnstileTokenRef = useRef('');
  const turnstileWaitersRef = useRef<Array<(token: string) => void>>([]);

  const handleOrderTurnstileToken = (token: string) => {
    turnstileTokenRef.current = token;
    setTurnstileToken(token);
    if (token && turnstileWaitersRef.current.length > 0) {
      const waiters = turnstileWaitersRef.current.splice(0);
      waiters.forEach((resolve) => resolve(token));
    }
  };

  const handleSignupTurnstileToken = (token: string) => {
    signupTurnstileTokenRef.current = token;
    setSignupTurnstileToken(token);
    if (token && signupTurnstileWaitersRef.current.length > 0) {
      const waiters = signupTurnstileWaitersRef.current.splice(0);
      waiters.forEach((resolve) => resolve(token));
    }
  };

  const waitForTurnstileToken = (
    tokenRef: React.MutableRefObject<string>,
    waitersRef: React.MutableRefObject<Array<(token: string) => void>>,
    timeoutMs = 11000
  ): Promise<string> => {
    if (tokenRef.current) {
      return Promise.resolve(tokenRef.current);
    }
    return new Promise<string>((resolve) => {
      let settled = false;
      const done = (tok: string) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timerId);
        const idx = waitersRef.current.indexOf(done);
        if (idx >= 0) waitersRef.current.splice(idx, 1);
        resolve(tok);
      };
      const timerId = window.setTimeout(() => done(''), timeoutMs);
      waitersRef.current.push(done);
    });
  };

  // Delivery details state
  const [fullName, setFullName] = useState('');
  const [houseNo, setHouseNo] = useState('');
  const [landmark, setLandmark] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [email, setEmail] = useState('');
  const [deliverySlot, setDeliverySlot] = useState<DeliverySlot>('morning');
  const [note, setNote] = useState('');
  const [showOrderNote, setShowOrderNote] = useState(false);

  // Satellite map pin state
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [mapResizeTick, setMapResizeTick] = useState(0);
  const [locating, setLocating] = useState(false);
  const [geoAccuracy, setGeoAccuracy] = useState<number | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);

  // Optional create account
  const [createAccount, setCreateAccount] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  // Optional ship to different address
  const [shipDifferent, setShipDifferent] = useState(false);
  const [shipName, setShipName] = useState('');
  const [shipAddress, setShipAddress] = useState('');
  const [shipPhone, setShipPhone] = useState('');

  // Payment method: both Cash on Delivery and Online on Delivery selectable cards
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');

  const [submitPhase, setSubmitPhase] = useState<'idle' | 'verifying' | 'submitting'>('idle');
  const submitting = submitPhase !== 'idle';
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const lastHydratedKeyRef = useRef<string>('');
  const checkoutScrollRef = useRef<HTMLDivElement | null>(null);
  const orderAttemptRef = useRef<{ fingerprint: string; key: string; orderId: string } | null>(null);

  useBodyScrollLock(open && (step === 'checkout' || step === 'confirmed'));

  // Reset to cart popup whenever modal freshly opens
  useEffect(() => {
    if (open) {
      setStep('cart');
      setConfirmedOrder(null);
      setErrorMsg(null);
      lastHydratedKeyRef.current = '';
      orderAttemptRef.current = null;
    }
  }, [open]);

  // Reset popup scroll to top when switching steps
  useEffect(() => {
    if (open && (step === 'checkout' || step === 'confirmed')) {
      checkoutScrollRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [open, step]);

  // Close on Escape for Step 2 / Step 3
  useEffect(() => {
    if (!open || step === 'cart') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, step, submitting, onClose]);

  // Auto-fill fields from logged-in customer profile or local savedProfile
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

  // Live PKT clock tick while checkout is open so Urgent (9 AM – 5 PM) and Today/Tomorrow stay accurate
  const [slotClockTick, setSlotClockTick] = useState(0);
  useEffect(() => {
    if (!open) return;
    setSlotClockTick((t) => t + 1);
    const timer = window.setInterval(() => {
      setSlotClockTick((t) => t + 1);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [open, step]);

  // Live PKT delivery slot schedule & Urgent 9 AM – 5 PM availability
  const { slotSchedules, urgentAvailable } = useMemo(() => {
    const now = new Date();
    return {
      slotSchedules: {
        morning: resolveDeliverySlotSchedule('morning', now),
        evening: resolveDeliverySlotSchedule('evening', now),
        urgent: resolveDeliverySlotSchedule('urgent', now),
      },
      urgentAvailable: isUrgentSlotAvailablePkt(now),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, step, slotClockTick]);

  // If saved or selected slot is Urgent outside 9 AM – 5 PM PKT, auto-fallback cleanly
  useEffect(() => {
    if (!open) return;
    if (deliverySlot === 'urgent' && !urgentAvailable) {
      setDeliverySlot(!slotSchedules.evening.isTomorrow && slotSchedules.morning.isTomorrow ? 'evening' : 'morning');
    }
  }, [open, deliverySlot, urgentAvailable, slotSchedules.evening.isTomorrow, slotSchedules.morning.isTomorrow]);

  const activeSlotSchedule = slotSchedules[deliverySlot];

  if (!open) return null;

  const activeMethod: PaymentMethod = paymentMethod;
  const hasMapPin = lat != null && lng != null;
  const hasWrittenAddress = houseNo.trim().length > 0;
  const geofenceStatus =
    !shipDifferent && lat != null && lng != null
      ? isWithinArifwalaDeliveryZone(lat, lng)
      : { inside: true, distanceKm: 0 };
  const minOrderAmount = Math.max(0, Number(liveSettings.minimumOrderAmount ?? 0));
  const belowMinimumOrder = minOrderAmount > 0 && summary.subtotal < minOrderAmount;
  const totalDeliveryCharge = summary.deliveryFee + summary.urgentFee;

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
    if (submitting) return;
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
      setErrorMsg('Please enter your House / Street / Flat Address OR drop a pin on the map.');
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
    }

    if (shipDifferent && shipAddress.trim().length === 0) {
      setErrorMsg('Please enter the alternate shipping street/house address or uncheck "Ship to a different address?".');
      return;
    }

    if (deliverySlot === 'urgent' && !isUrgentSlotAvailablePkt(new Date())) {
      setErrorMsg('Urgent delivery is available from 9:00 AM to 5:00 PM PKT. Please choose 10 AM – 1 PM or 3 PM – 5 PM.');
      setDeliverySlot('morning');
      return;
    }

    const turnstileEnabled = Boolean(getTurnstileSiteKey());
    const dateKey = getTodayDateKey();
    const scheduleNow = resolveDeliverySlotSchedule(deliverySlot, new Date());
    const effectiveDeliveryDate = scheduleNow.deliveryDate;

    const effectiveHouseNo = shipDifferent
      ? `Ship To: ${shipName.trim() ? `${shipName.trim()} — ` : ''}${shipAddress.trim()}${
          shipPhone.trim() ? ` (${shipPhone.trim()})` : ''
        }`.slice(0, 200)
      : combinedAddress;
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

    // Deterministic idempotency attempt: reuse the same Idempotency-Key & orderId across double-taps,
    // slow-network retries, and Turnstile auto-retries; rotate only when payload changes or succeeds.
    const attemptFingerprint = JSON.stringify({
      customerName: cleanFullName,
      customerPhone: phoneClean,
      houseNo: effectiveHouseNo,
      deliverySlot,
      deliveryDate: effectiveDeliveryDate,
      paymentMethod: activeMethod,
      note: finalNote,
      lat: orderLat,
      lng: orderLng,
      items: summary.items.map((it) => ({
        id: it.productId,
        qty: it.qty,
        pack: it.packLabel || '',
        packCount: it.packCount || 0,
      })),
    });

    if (!orderAttemptRef.current || orderAttemptRef.current.fingerprint !== attemptFingerprint) {
      const nextKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `tokra-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
      orderAttemptRef.current = {
        fingerprint: attemptFingerprint,
        key: nextKey,
        orderId: generateUnguessableOrderId(),
      };
    }

    const { orderId, key: idempotencyKey } = orderAttemptRef.current;

    const isRetryableTurnstileError = (err: unknown): boolean => {
      if (!(err instanceof ApiError)) return false;
      if (err.code === 'TURNSTILE_RETRY' || err.retryable === true) return true;
      return /turnstile|security verification|timeout-or-duplicate|expired/i.test(err.message);
    };

    try {
      // 1. Optional customer account creation
      if (!user && createAccount) {
        let activeSignupToken = signupTurnstileTokenRef.current || signupTurnstileToken;
        if (turnstileEnabled && !activeSignupToken) {
          setSubmitPhase('verifying');
          activeSignupToken = await waitForTurnstileToken(
            signupTurnstileTokenRef,
            signupTurnstileWaitersRef,
            11000
          );
          if (!activeSignupToken) {
            setErrorMsg(
              'Security verification is taking longer than usual on this connection. Your details are saved — please tap Place order again.'
            );
            setSubmitPhase('idle');
            return;
          }
        }
        setSubmitPhase('submitting');
        await signUpCustomer({
          name: cleanFullName,
          username: newUsername.trim().toLowerCase(),
          email: cleanEmail || undefined,
          phone: phoneClean,
          password: newPassword,
          houseNo: combinedAddress,
          lat,
          lng,
          ...(activeSignupToken ? { turnstileToken: activeSignupToken } : {}),
        });
        handleSignupTurnstileToken('');
        setCreateAccount(false);
      }

      // 2. Acquire fresh order Turnstile token (wait up to 11s if still verifying)
      let activeOrderToken = turnstileTokenRef.current || turnstileToken;
      if (turnstileEnabled && !activeOrderToken) {
        setSubmitPhase('verifying');
        activeOrderToken = await waitForTurnstileToken(turnstileTokenRef, turnstileWaitersRef, 11000);
        if (!activeOrderToken) {
          setTurnstileResetKey((k) => k + 1);
          setErrorMsg(
            'Security check is still refreshing on a slow connection. Your details are safe — please tap Place order again.'
          );
          setSubmitPhase('idle');
          return;
        }
      }

      const buildOrderPayload = (tokenValue: string) => ({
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
        status: 'pending' as const,
        riderId: '',
        riderName: '',
        dateKey,
        ...(tokenValue ? { turnstileToken: tokenValue } : {}),
      });

      // 3. Submit order to backend D1 with Idempotency-Key + transparent 1-time Turnstile auto-retry
      setSubmitPhase('submitting');
      let serverOrder;
      try {
        serverOrder = await createOrder(orderId, buildOrderPayload(activeOrderToken), {
          idempotencyKey,
        });
      } catch (firstErr) {
        if (turnstileEnabled && isRetryableTurnstileError(firstErr)) {
          handleOrderTurnstileToken('');
          setTurnstileResetKey((k) => k + 1);
          setSubmitPhase('verifying');
          const refreshedToken = await waitForTurnstileToken(
            turnstileTokenRef,
            turnstileWaitersRef,
            11000
          );
          if (!refreshedToken) {
            throw new ApiError(
              'Security verification refreshed on a slow network. Your details are saved — please tap Place order again.',
              400,
              { code: 'TURNSTILE_RETRY', retryable: true }
            );
          }
          setSubmitPhase('submitting');
          serverOrder = await createOrder(orderId, buildOrderPayload(refreshedToken), {
            idempotencyKey,
          });
        } else {
          throw firstErr;
        }
      }

      // Rotate idempotency attempt after confirmed success
      orderAttemptRef.current = null;

      // 4. Persist updated details back to logged-in customer profile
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
          // Order already succeeded
        }
      }

      const localRecord: LocalOrderRecord = {
        id: serverOrder.id || orderId,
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
      setConfirmedOrder(localRecord);
      setStep('confirmed');
      onOrderSuccess(localRecord);
    } catch (err) {
      console.error(err);
      handleOrderTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      handleSignupTurnstileToken('');
      setSignupTurnstileResetKey((k) => k + 1);
      if (err instanceof ApiError && err.message) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Could not place order. Please check your connection and try again.');
      }
    } finally {
      setSubmitPhase('idle');
    }
  };

  // STEP 1: Cohesive Cart Popup
  if (step === 'cart') {
    return (
      <CartDrawerPanel
        open={open}
        items={items}
        subtotal={summary.subtotal}
        standardDeliveryFee={standardFee}
        freeDeliveryAbove={liveSettings.freeDeliveryAbove}
        minOrderAmount={minOrderAmount}
        isSignedIn={Boolean(user)}
        onOpenLogin={onOpenLogin}
        onStepQty={stepProductQty}
        onSetPackCount={setPackItemCount}
        onRemoveLine={removeLine}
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

  const fieldInputClass =
    'w-full min-h-[42px] rounded-xl border border-[#DDD5C7] bg-[#FDFCF9] px-3.5 py-2 text-sm text-[#1E2420] placeholder:text-[#8A918B] focus:border-[#2E7D32] focus:bg-[#FFFFFF] focus:outline-none transition-colors';

  // STEP 3: Cohesive Order Confirmed Popup
  if (step === 'confirmed' && confirmedOrder) {
    const confirmedPaymentLabel = isOnlinePaymentMethod(confirmedOrder.paymentMethod)
      ? 'Online on Delivery'
      : 'Cash on Delivery';

    return (
      <ModalPortal>
        <div
          className="fixed inset-0 z-[9999] bg-black/45 touch-none backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4 no-print tokra-backdrop-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Order Confirmed"
            data-testid="order-confirmed-popup"
            className="relative z-[10000] w-full sm:max-w-[540px] max-h-[92vh] sm:max-h-[86vh] rounded-t-3xl sm:rounded-2xl bg-[#F8F6F0] border border-[#EAE4D8] shadow-[0_18px_48px_rgba(30,36,32,0.18)] flex flex-col overflow-hidden tokra-tab-panel"
          >
            <div className="px-4 sm:px-6 h-14 bg-[#FFFFFF] border-b border-[#EAE4D8] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <PackageCheck className="w-5 h-5 text-[#2E7D32]" aria-hidden="true" />
                <h2 className="text-base sm:text-lg font-bold text-[#1E2420]">Order Confirmed</h2>
              </div>
              <button
                type="button"
                aria-label="Close confirmation"
                onClick={onClose}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-[#5B635D] hover:bg-[#F3EFE6] hover:text-[#1E2420] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <CheckoutStepper activeStep={3} />

            <div
              ref={checkoutScrollRef}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch] px-4 sm:px-6 py-6 space-y-5"
            >
              <div className="text-center space-y-2.5">
                <div className="w-16 h-16 rounded-full bg-[#EBF2EC] text-[#2E7D32] mx-auto flex items-center justify-center tokra-check-pop">
                  <CheckCircle2 className="w-9 h-9 stroke-[2.2]" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-xl sm:text-2xl font-extrabold text-[#1E2420] tracking-tight">
                    Thank you, {confirmedOrder.customerName.split(' ')[0]}!
                  </h3>
                  <p className="text-xs sm:text-sm text-[#4A554E]">
                    Your fresh produce order has been received in Arifwala.
                  </p>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FFFFFF] border border-[#EAE4D8] px-3.5 py-1.5 text-xs font-bold text-[#1E2420] tabular-nums">
                  <span className="text-[#5B635D] font-semibold">Order ID</span>
                  <span data-testid="confirmed-order-number">
                    #{confirmedOrder.orderNumber ?? confirmedOrder.id.slice(0, 8).toUpperCase()}
                  </span>
                </div>
              </div>

              <div className="rounded-2xl bg-[#FFFFFF] border border-[#EAE4D8] p-4 space-y-3 text-xs sm:text-sm">
                <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-[#EAE4D8]">
                  <span className="text-[#5B635D] font-medium">Delivery Slot</span>
                  <span className="font-bold text-[#1E2420] text-end">
                    {formatConfirmedSlotLabel(confirmedOrder.deliverySlot)}
                    {confirmedOrder.deliveryDate ? (
                      <span className="block text-[11px] font-medium text-[#2E7D32]">
                        {confirmedOrder.deliveryDate}
                      </span>
                    ) : null}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-[#EAE4D8]">
                  <span className="text-[#5B635D] font-medium">Payment Method</span>
                  <span className="font-bold text-[#1E2420]">{confirmedPaymentLabel}</span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[#5B635D] font-medium">
                    Total ({confirmedOrder.items.length}{' '}
                    {confirmedOrder.items.length === 1 ? 'item' : 'items'})
                  </span>
                  <span className="text-base font-extrabold text-[#2E7D32] tabular-nums">
                    {formatRs(confirmedOrder.total)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  data-testid="confirmed-track-order-btn"
                  onClick={() => {
                    if (onTrackOrder) {
                      onTrackOrder(confirmedOrder.id);
                    } else {
                      onClose();
                    }
                  }}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-sm font-bold transition-colors"
                >
                  Track Order
                </button>
                <button
                  type="button"
                  data-testid="confirmed-continue-shopping-btn"
                  onClick={onClose}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#FFFFFF] border border-[#DDD5C7] hover:border-[#2E7D32] hover:text-[#2E7D32] text-[#1E2420] text-sm font-bold transition-colors"
                >
                  Continue Shopping
                </button>
              </div>
            </div>
          </div>
        </div>
      </ModalPortal>
    );
  }

  // STEP 2: Cohesive Checkout Popup (No Footer, No Coupon, 3 Horizontal Slots, Read-Only Summary, Sticky-Merge Bottom Bar)
  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[9999] bg-black/45 touch-none backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4 no-print tokra-backdrop-in"
        onClick={(e) => {
          if (e.target === e.currentTarget && !submitting) onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Checkout"
          data-testid="checkout-popup-dialog"
          className="relative z-[10000] w-full sm:max-w-[660px] max-h-[94vh] sm:max-h-[90vh] rounded-t-3xl sm:rounded-2xl bg-[#F8F6F0] border border-[#EAE4D8] shadow-[0_18px_48px_rgba(30,36,32,0.18)] flex flex-col overflow-hidden tokra-tab-panel"
        >
          {/* Popup Header */}
          <header className="px-4 sm:px-6 h-14 bg-[#FFFFFF] border-b border-[#EAE4D8] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setStep('cart')}
                aria-label="Back to cart"
                className="min-h-[34px] px-2.5 rounded-lg bg-[#F3EFE6] hover:bg-[#EAE4D8] text-xs font-semibold text-[#1E2420] inline-flex items-center gap-1 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Cart</span>
              </button>
              <h2 className="text-base sm:text-lg font-bold text-[#1E2420]">Checkout</h2>
            </div>

            <button
              type="button"
              aria-label="Close checkout"
              onClick={onClose}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[#5B635D] hover:bg-[#F3EFE6] hover:text-[#1E2420] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </header>

          {/* Shared Stepper: Step 2 Checkout active */}
          <CheckoutStepper activeStep={2} />

          {/* Scrollable Form Container with Sticky-Merge Bottom Bar */}
          <div
            ref={checkoutScrollRef}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch]"
          >
            {items.length === 0 ? (
              <div className="py-12 px-6 text-center space-y-3">
                <ShoppingBasket className="w-10 h-10 text-[#5B635D] mx-auto" />
                <p className="font-bold text-[#1E2420]">Your cart is empty</p>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] px-6 rounded-xl bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-sm font-bold transition-colors"
                >
                  Continue Shopping
                </button>
              </div>
            ) : (
              <form
                id="tokra-checkout-form"
                onSubmit={handleSubmitOrder}
                noValidate
                className="flex flex-col min-h-full"
              >
                <div className="px-4 sm:px-6 pt-4 pb-5 space-y-4 flex-1">
                  {user && (
                    <div className="flex items-center gap-2 rounded-xl border border-[#2E7D32]/20 bg-[#EBF2EC]/75 px-3.5 py-2 text-xs text-[#2E7D32] font-semibold">
                      <UserCheck className="w-4 h-4 shrink-0" />
                      <span>Signed in as {user.username}. Your saved details are ready.</span>
                    </div>
                  )}

                  {/* 1. Delivery Details */}
                  <section className="rounded-2xl bg-[#FFFFFF] border border-[#EAE4D8] p-4 sm:p-5 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#EAE4D8]">
                      <h3 className="text-sm sm:text-base font-bold text-[#1E2420]">
                        Delivery Details
                      </h3>
                      <span
                        data-testid="checkout-delivery-area"
                        className="inline-flex items-center gap-1 rounded-full bg-[#EBF2EC] px-2.5 py-1 text-[11px] font-semibold text-[#2E7D32]"
                      >
                        <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>Delivery area: Arifwala, Punjab, Pakistan</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="checkout-full-name"
                          className="block text-xs font-semibold text-[#4A554E] mb-1"
                        >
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
                          className={fieldInputClass}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="checkout-phone"
                          className="block text-xs font-semibold text-[#4A554E] mb-1"
                        >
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
                          className={`${fieldInputClass} tabular-nums`}
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="checkout-email"
                        className="block text-xs font-semibold text-[#4A554E] mb-1"
                      >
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
                        className={fieldInputClass}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="checkout-street"
                          className="block text-xs font-semibold text-[#4A554E] mb-1"
                        >
                          House / Street / Flat{' '}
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
                          placeholder="House no., street & mohalla"
                          value={houseNo}
                          onChange={(e) => setHouseNo(e.target.value)}
                          className={fieldInputClass}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="checkout-landmark"
                          className="block text-xs font-semibold text-[#4A554E] mb-1"
                        >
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
                          className={fieldInputClass}
                        />
                      </div>
                    </div>

                    {/* Existing GPS / Adjust on Map Pin Picker directly underneath */}
                    <div className="rounded-xl bg-[#F8F6F0] border border-[#EAE4D8] p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-xs font-bold text-[#1E2420] flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#2E7D32] shrink-0" />
                          <span>GPS / Map Pin</span>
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
                          className="min-h-[40px] px-3 rounded-xl bg-[#EBF2EC] text-xs font-bold text-[#2E7D32] hover:bg-[#DCE9DE] transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                          <Crosshair className="w-3.5 h-3.5 shrink-0" />
                          <span>{locating ? 'Locating...' : 'My Location'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleDropPinOnSatelliteMap}
                          className="min-h-[40px] px-3 rounded-xl bg-[#FFFFFF] border border-[#DDD5C7] text-xs font-bold text-[#1E2420] hover:border-[#2E7D32] hover:text-[#2E7D32] transition-colors inline-flex items-center justify-center gap-1.5"
                        >
                          <MapPin className="w-3.5 h-3.5 text-[#2E7D32] shrink-0" />
                          <span>Adjust on Map</span>
                        </button>
                      </div>

                      {hasMapPin && (
                        <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg bg-[#FFFFFF] border border-[#EAE4D8] px-3 py-1.5 text-[11px]">
                          <span className="text-[#2E7D32] font-semibold inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Pin saved</span>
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
                                Show Map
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
                        <p className="text-[11px] text-[#1E2420] bg-[#FFFFFF] border border-[#EAE4D8] rounded-lg px-2.5 py-1.5">
                          {geoError}
                        </p>
                      )}

                      {showMap && lat != null && lng != null && (
                        <Suspense
                          fallback={
                            <div className="w-full h-36 rounded-xl border border-[#EAE4D8] tokra-shimmer flex items-center justify-center text-xs text-[#5B635D]">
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

                    {/* Collapsible Delivery Note + Optional Checkout Preferences */}
                    <div className="pt-1 space-y-1.5 border-t border-[#EAE4D8]">
                      <div>
                        {!showOrderNote && !note ? (
                          <button
                            type="button"
                            data-testid="toggle-delivery-note"
                            onClick={() => setShowOrderNote(true)}
                            className="min-h-[36px] py-1 text-xs font-semibold text-[#2E7D32] hover:underline inline-flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5 shrink-0" />
                            <span>Add delivery note (optional)</span>
                          </button>
                        ) : (
                          <div className="pt-1">
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <label
                                htmlFor="checkout-order-notes"
                                className="block text-xs font-semibold text-[#4A554E]"
                              >
                                Delivery Note <span className="font-normal">(optional)</span>
                              </label>
                              {!note && (
                                <button
                                  type="button"
                                  onClick={() => setShowOrderNote(false)}
                                  className="text-[11px] font-semibold text-[#5B635D] hover:text-[#1E2420]"
                                >
                                  Hide
                                </button>
                              )}
                            </div>
                            <input
                              id="checkout-order-notes"
                              type="text"
                              maxLength={300}
                              placeholder="e.g. Call at gate, leave with watchman..."
                              value={note}
                              onChange={(e) => setNote(e.target.value)}
                              className={fieldInputClass}
                            />
                          </div>
                        )}
                      </div>

                      {!user && (
                        <div>
                          <label className="min-h-[34px] inline-flex items-center gap-2 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={createAccount}
                              onChange={(e) => setCreateAccount(e.target.checked)}
                              className="w-4 h-4 rounded border-[#CFC8B8] accent-[#2E7D32]"
                            />
                            <span className="text-xs font-semibold text-[#1E2420]">
                              Create an account for faster reorders?
                            </span>
                          </label>

                          {createAccount && (
                            <div className="mt-2 mb-1 border-s-2 border-[#2E7D32] ps-3.5 py-1 space-y-2.5">
                              <p className="text-[11px] text-[#5B635D] flex items-center gap-1.5">
                                <Lock className="w-3 h-3 text-[#2E7D32] shrink-0" />
                                <span>Choose a username &amp; password (email above is required).</span>
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label
                                    htmlFor="checkout-new-username"
                                    className="block text-[11px] font-semibold text-[#4A554E] mb-1"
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
                                    className={fieldInputClass}
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor="checkout-new-password"
                                    className="block text-[11px] font-semibold text-[#4A554E] mb-1"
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
                                      className={`${fieldInputClass} pe-10`}
                                    />
                                    <button
                                      type="button"
                                      aria-label={
                                        showNewPassword
                                          ? 'Hide account password'
                                          : 'Show account password'
                                      }
                                      onClick={() => setShowNewPassword((v) => !v)}
                                      className="absolute inset-y-0 end-0 px-2.5 flex items-center text-[#5B635D] hover:text-[#1E2420]"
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
                                onToken={handleSignupTurnstileToken}
                                resetKey={signupTurnstileResetKey}
                                className="items-start pt-0.5"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      <div>
                        <label className="min-h-[34px] inline-flex items-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={shipDifferent}
                            onChange={(e) => setShipDifferent(e.target.checked)}
                            className="w-4 h-4 rounded border-[#CFC8B8] accent-[#2E7D32]"
                          />
                          <span className="text-xs font-semibold text-[#1E2420]">
                            Deliver to a different address?
                          </span>
                        </label>

                        {shipDifferent && (
                          <div className="mt-2 mb-1 border-s-2 border-[#1E2420] ps-3.5 py-1 space-y-2.5">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label
                                  htmlFor="checkout-ship-name"
                                  className="block text-[11px] font-semibold text-[#4A554E] mb-1"
                                >
                                  Recipient Name (optional)
                                </label>
                                <input
                                  id="checkout-ship-name"
                                  type="text"
                                  value={shipName}
                                  onChange={(e) => setShipName(e.target.value)}
                                  placeholder="Recipient name"
                                  className={fieldInputClass}
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="checkout-ship-phone"
                                  className="block text-[11px] font-semibold text-[#4A554E] mb-1"
                                >
                                  Recipient Phone (optional)
                                </label>
                                <input
                                  id="checkout-ship-phone"
                                  type="tel"
                                  value={shipPhone}
                                  onChange={(e) => setShipPhone(e.target.value)}
                                  placeholder="03001234567"
                                  className={`${fieldInputClass} tabular-nums`}
                                />
                              </div>
                            </div>
                            <div>
                              <label
                                htmlFor="checkout-ship-address"
                                className="block text-[11px] font-semibold text-[#4A554E] mb-1"
                              >
                                Shipping Street / House Address <span className="text-[#A63A3A]">*</span>
                              </label>
                              <input
                                id="checkout-ship-address"
                                type="text"
                                value={shipAddress}
                                onChange={(e) => setShipAddress(e.target.value)}
                                placeholder="House number, street name, and mohalla"
                                className={fieldInputClass}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </section>

                  {/* 2. Delivery Slots: 3 Slots in ONE Horizontal Row (grid-cols-3) */}
                  <section className="rounded-2xl bg-[#FFFFFF] border border-[#EAE4D8] p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm sm:text-base font-bold text-[#1E2420]">
                        Delivery Slot
                      </h3>
                      <span className="text-[11px] text-[#5B635D]">Choose one</span>
                    </div>

                    <div className="grid grid-cols-3 gap-2" data-testid="delivery-slots-grid">
                      {/* Slot 1: 10 AM – 1 PM */}
                      <button
                        type="button"
                        onClick={() => setDeliverySlot('morning')}
                        aria-pressed={deliverySlot === 'morning'}
                        data-testid="delivery-slot-morning"
                        className={`rounded-xl p-2.5 text-start border transition-colors flex flex-col justify-between gap-1 min-w-0 ${
                          deliverySlot === 'morning'
                            ? 'border-[#2E7D32] bg-[#EBF2EC] text-[#1E2420] ring-1 ring-[#2E7D32]/25'
                            : 'border-[#EAE4D8] bg-[#FDFCF9] text-[#1E2420] hover:border-[#2E7D32]/50'
                        }`}
                      >
                        <div className="w-full flex items-center justify-between gap-1">
                          <span className="text-[11px] sm:text-xs font-bold truncate inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 shrink-0 text-[#2E7D32] hidden sm:inline" />
                            <span>10 AM – 1 PM</span>
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1 flex-wrap">
                          <span className="text-[10px] font-semibold text-[#2E7D32] tabular-nums">
                            {liveSettings.freeDeliveryAbove > 0 &&
                            summary.subtotal >= liveSettings.freeDeliveryAbove
                              ? 'Free'
                              : standardFee === 0
                              ? 'Free'
                              : formatRs(standardFee)}
                          </span>
                          <span className="text-[9.5px] font-medium text-[#5B635D]">
                            {slotSchedules.morning.isTomorrow ? 'Tomorrow' : 'Today'}
                          </span>
                        </div>
                      </button>

                      {/* Slot 2: 3 PM – 5 PM */}
                      <button
                        type="button"
                        onClick={() => setDeliverySlot('evening')}
                        aria-pressed={deliverySlot === 'evening'}
                        data-testid="delivery-slot-evening"
                        className={`rounded-xl p-2.5 text-start border transition-colors flex flex-col justify-between gap-1 min-w-0 ${
                          deliverySlot === 'evening'
                            ? 'border-[#2E7D32] bg-[#EBF2EC] text-[#1E2420] ring-1 ring-[#2E7D32]/25'
                            : 'border-[#EAE4D8] bg-[#FDFCF9] text-[#1E2420] hover:border-[#2E7D32]/50'
                        }`}
                      >
                        <div className="w-full flex items-center justify-between gap-1">
                          <span className="text-[11px] sm:text-xs font-bold truncate inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 shrink-0 text-[#2E7D32] hidden sm:inline" />
                            <span>3 PM – 5 PM</span>
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1 flex-wrap">
                          <span className="text-[10px] font-semibold text-[#2E7D32] tabular-nums">
                            {liveSettings.freeDeliveryAbove > 0 &&
                            summary.subtotal >= liveSettings.freeDeliveryAbove
                              ? 'Free'
                              : standardFee === 0
                              ? 'Free'
                              : formatRs(standardFee)}
                          </span>
                          <span className="text-[9.5px] font-medium text-[#5B635D]">
                            {slotSchedules.evening.isTomorrow ? 'Tomorrow' : 'Today'}
                          </span>
                        </div>
                      </button>

                      {/* Slot 3: Urgent (9 AM – 5 PM PKT) */}
                      <button
                        type="button"
                        disabled={!urgentAvailable}
                        onClick={() => {
                          if (urgentAvailable) setDeliverySlot('urgent');
                        }}
                        aria-pressed={deliverySlot === 'urgent' && urgentAvailable}
                        aria-disabled={!urgentAvailable}
                        data-testid="delivery-slot-urgent"
                        className={`rounded-xl p-2 sm:p-2.5 text-start border transition-colors flex flex-col justify-between gap-0.5 min-w-0 ${
                          !urgentAvailable
                            ? 'border-[#EAE4D8] bg-[#F8F6F0] text-[#5B635D] opacity-65 cursor-not-allowed'
                            : deliverySlot === 'urgent'
                            ? 'border-[#2E7D32] bg-[#EBF2EC] text-[#1E2420] ring-1 ring-[#2E7D32]/25'
                            : 'border-[#EAE4D8] bg-[#FDFCF9] text-[#1E2420] hover:border-[#2E7D32]/50'
                        }`}
                      >
                        <div className="w-full flex items-center justify-between gap-1 min-w-0">
                          <span className="text-[11px] sm:text-xs font-bold truncate inline-flex items-center gap-0.5 sm:gap-1">
                            <Zap
                              className={`w-3 h-3 shrink-0 ${
                                urgentAvailable ? 'text-[#2E7D32]' : 'text-[#8A928C]'
                              }`}
                            />
                            <span>Urgent</span>
                          </span>
                        </div>
                        <span className="text-[9.5px] sm:text-[10px] font-semibold text-[#5B635D] leading-tight truncate">
                          9 AM – 5 PM
                        </span>
                        <div className="flex items-center justify-between gap-1 flex-wrap pt-0.5">
                          <span
                            className={`text-[10px] font-semibold tabular-nums ${
                              urgentAvailable ? 'text-[#2E7D32]' : 'text-[#5B635D]'
                            }`}
                          >
                            {urgentFeeAmount === 0 ? 'Free' : formatRs(urgentFeeAmount)}
                          </span>
                          <span
                            className={`text-[9px] sm:text-[9.5px] font-semibold whitespace-nowrap ${
                              urgentAvailable ? 'text-[#5B635D]' : 'text-[#A63A3A]'
                            }`}
                          >
                            {urgentAvailable ? '45–60m' : 'Closed now'}
                          </span>
                        </div>
                      </button>
                    </div>

                    {activeSlotSchedule.isTomorrow && (
                      <div className="flex items-center gap-1.5 bg-[#F8F6F0] border border-[#EAE4D8] rounded-xl px-3 py-2 text-[11px] font-semibold text-[#1E2420]">
                        <CalendarClock className="w-3.5 h-3.5 text-[#2E7D32] shrink-0" />
                        <span>
                          Scheduled for {activeSlotSchedule.badgeEn} ({activeSlotSchedule.deliveryDate}).
                        </span>
                      </div>
                    )}
                  </section>

                  {/* 3. Read-Only Order Summary (NO adding/removing/editing quantities inside Checkout) */}
                  <section
                    data-testid="checkout-readonly-summary"
                    className="rounded-2xl bg-[#FFFFFF] border border-[#EAE4D8] p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-[#EAE4D8]">
                      <h3 className="text-sm sm:text-base font-bold text-[#1E2420]">
                        Order Summary
                      </h3>
                      <span className="text-xs font-semibold text-[#5B635D]">
                        {items.length} {items.length === 1 ? 'item' : 'items'}
                      </span>
                    </div>

                    <ul className="divide-y divide-[#EAE4D8]">
                      {items.map((item) => {
                        const packMultiplier =
                          typeof item.packMultiplier === 'number' && item.packMultiplier > 0
                            ? item.packMultiplier
                            : item.qty;
                        const packCount = Math.max(1, Math.round(item.packCount ?? 1));
                        const lineKey =
                          item.lineKey || makeCartLineKey(item.product.id, packMultiplier);
                        const packLabel =
                          item.packLabel?.trim() ||
                          formatPackShortLabel(packMultiplier, item.product.unit);
                        const lineTotal = calculatePackLineTotal(
                          item.product.pricePerUnit,
                          packMultiplier,
                          packCount
                        );
                        return (
                          <li
                            key={lineKey}
                            className="py-2 flex items-center justify-between gap-3 text-xs sm:text-sm"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-[#1E2420] truncate">
                                {formatProductName(item.product.nameEn)}
                              </p>
                              <p className="text-[11px] text-[#5B635D] tabular-nums">
                                {formatPackLineDisplay(
                                  packMultiplier,
                                  packCount,
                                  item.product.unit,
                                  packLabel
                                )}
                              </p>
                            </div>
                            <span className="font-bold text-[#1E2420] tabular-nums whitespace-nowrap shrink-0">
                              {formatRs(lineTotal)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>

                    <p
                      data-testid="checkout-packing-note"
                      className="text-[11px] text-[#5B635D] bg-[#F8F6F0] border border-[#EAE4D8] rounded-xl px-3 py-2 leading-relaxed"
                    >
                      {PACKING_MERGE_NOTE}
                    </p>

                    <div className="pt-2.5 border-t border-[#EAE4D8] space-y-1.5 text-xs sm:text-sm">
                      <div className="flex items-center justify-between text-[#5B635D]">
                        <span>Subtotal</span>
                        <span className="font-semibold text-[#1E2420] tabular-nums">
                          {formatRs(summary.subtotal)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[#5B635D]">
                        <span>
                          {isUrgent ? 'Urgent Delivery Fee' : 'Delivery Fee'}
                        </span>
                        <span className="font-semibold text-[#1E2420] tabular-nums">
                          {totalDeliveryCharge === 0 ? 'Free' : formatRs(totalDeliveryCharge)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-[#EAE4D8] text-sm sm:text-base font-extrabold text-[#1E2420]">
                        <span>Total</span>
                        <span className="text-[#2E7D32] tabular-nums">
                          {formatRs(summary.total)}
                        </span>
                      </div>
                    </div>
                  </section>

                  {/* 4. Payment Method: Both Cash on Delivery & Online on Delivery selectable cards */}
                  <section className="rounded-2xl bg-[#FFFFFF] border border-[#EAE4D8] p-4 sm:p-5 space-y-3">
                    <h3 className="text-sm sm:text-base font-bold text-[#1E2420]">
                      Payment Method
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        data-testid="payment-option-cod"
                        aria-pressed={activeMethod === 'cod'}
                        onClick={() => setPaymentMethod('cod')}
                        className={`rounded-xl p-3.5 text-start border transition-colors flex items-start justify-between gap-2.5 ${
                          activeMethod === 'cod'
                            ? 'border-[#2E7D32] bg-[#EBF2EC] ring-1 ring-[#2E7D32]/25'
                            : 'border-[#EAE4D8] bg-[#FDFCF9] hover:border-[#2E7D32]/50'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <Banknote className="w-4 h-4 text-[#2E7D32] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-[#1E2420]">
                              Cash on Delivery
                            </p>
                            <p className="text-[11px] text-[#5B635D] mt-0.5">
                              Pay cash at your doorstep
                            </p>
                          </div>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                            activeMethod === 'cod'
                              ? 'bg-[#2E7D32] text-[#F8F6F0]'
                              : 'border border-[#CFC8B8] bg-[#FFFFFF]'
                          }`}
                        >
                          {activeMethod === 'cod' && <Check className="w-3 h-3 stroke-[2.8]" />}
                        </span>
                      </button>

                      <button
                        type="button"
                        data-testid="payment-option-online"
                        aria-pressed={activeMethod === 'online_on_delivery'}
                        onClick={() => setPaymentMethod('online_on_delivery')}
                        className={`rounded-xl p-3.5 text-start border transition-colors flex items-start justify-between gap-2.5 ${
                          activeMethod === 'online_on_delivery'
                            ? 'border-[#2E7D32] bg-[#EBF2EC] ring-1 ring-[#2E7D32]/25'
                            : 'border-[#EAE4D8] bg-[#FDFCF9] hover:border-[#2E7D32]/50'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <CreditCard className="w-4 h-4 text-[#2E7D32] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-[#1E2420]">
                              Online on Delivery
                            </p>
                            <p className="text-[11px] text-[#5B635D] mt-0.5">
                              Bank / wallet transfer at delivery
                            </p>
                          </div>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                            activeMethod === 'online_on_delivery'
                              ? 'bg-[#2E7D32] text-[#F8F6F0]'
                              : 'border border-[#CFC8B8] bg-[#FFFFFF]'
                          }`}
                        >
                          {activeMethod === 'online_on_delivery' && (
                            <Check className="w-3 h-3 stroke-[2.8]" />
                          )}
                        </span>
                      </button>
                    </div>

                    {isOnlinePaymentMethod(activeMethod) && (
                      <div className="space-y-1.5 pt-0.5">
                        {onlineConfig.enabled ? (
                          <OnlinePaymentDetailsCard settings={liveSettings} />
                        ) : null}
                        <p className="text-[11px] font-medium text-[#5B635D] leading-relaxed">
                          Transfer via bank app, JazzCash, or EasyPaisa when our rider delivers your fresh order.
                        </p>
                      </div>
                    )}
                  </section>

                  {/* Lazy-Mounted Turnstile + Status/Validation Notices */}
                  <TurnstileWidget
                    onToken={handleOrderTurnstileToken}
                    resetKey={turnstileResetKey}
                    className="flex justify-center"
                  />

                  {!shipDifferent && hasMapPin && !geofenceStatus.inside && (
                    <div
                      role="alert"
                      className="rounded-xl bg-[#F9EFEF] border border-[#A63A3A]/25 p-3 text-xs font-semibold text-[#A63A3A]"
                    >
                      Selected map pin is {geofenceStatus.distanceKm} km from Arifwala — outside our 15 km Arifwala delivery area. Please move the pin inside Arifwala.
                    </div>
                  )}

                  {belowMinimumOrder && (
                    <div
                      role="status"
                      className="rounded-xl bg-[#FFFFFF] border border-[#EAE4D8] p-3 text-xs font-semibold text-[#1E2420]"
                    >
                      Minimum order is {formatRs(minOrderAmount)}. Add {formatRs(minOrderAmount - summary.subtotal)} more to place your order.
                    </div>
                  )}

                  {liveSettings.maintenanceMode && (
                    <div
                      role="alert"
                      className="tokra-toast-in rounded-xl bg-[#FFFFFF] border border-[#EAE4D8] p-3 text-xs font-semibold text-[#1E2420] flex items-center gap-2.5"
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
                      className="tokra-toast-in rounded-xl bg-[#F9EFEF] border border-[#A63A3A]/25 p-3 text-xs font-semibold text-[#A63A3A]"
                    >
                      {errorMsg}
                    </div>
                  )}
                </div>

                {/* Sticky-Merge Bottom Bar (merges seamlessly at form end, zero double buttons) */}
                <div className="sticky bottom-0 z-20 bg-[#FFFFFF]/98 backdrop-blur-sm border-t border-[#EAE4D8] px-4 sm:px-6 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:pb-3.5 flex items-center justify-between gap-3 shrink-0">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-[#5B635D] leading-none">
                      Order total
                    </p>
                    <p className="text-base sm:text-lg font-extrabold text-[#1E2420] tabular-nums whitespace-nowrap mt-1 leading-none">
                      {formatRs(summary.total)}
                    </p>
                  </div>

                  <button
                    type="submit"
                    data-testid="checkout-place-order-button"
                    disabled={
                      submitting ||
                      Boolean(liveSettings.maintenanceMode) ||
                      belowMinimumOrder ||
                      (!shipDifferent && hasMapPin && !geofenceStatus.inside)
                    }
                    className="min-h-[46px] px-6 rounded-xl bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-sm sm:text-base font-bold transition-colors disabled:opacity-50 shrink-0"
                  >
                    {liveSettings.maintenanceMode
                      ? 'Paused'
                      : submitPhase === 'verifying'
                      ? 'Verifying...'
                      : submitPhase === 'submitting'
                      ? 'Placing order...'
                      : 'Place order'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};

export default CheckoutModal;
