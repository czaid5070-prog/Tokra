// Slim Storefront & Auth API Client (HttpOnly Cookie Sessions — Zero localStorage Auth Tokens)
import { DEFAULT_SETTINGS } from '../data/seedData';
import type {
  BusinessSettings,
  Customer,
  CustomerReview,
  Order,
  Product,
  ReviewsResponse,
  Rider,
} from '../types';

export const CACHE_KEYS = {
  PRODUCTS: 'tokra_products_cache_v3',
  PRODUCTS_META: 'tokra_products_meta_v2',
  SETTINGS: 'tokra_settings_cache_v3',
  SETTINGS_META: 'tokra_settings_meta_v1',
};
const PUBLIC_CLIENT_FRESH_MS = 30_000;

export const STAFF_IDLE_TIMEOUT_MS = 60 * 60 * 1000; // 1 hour (60 minutes) for Admin security
export const RIDER_IDLE_TIMEOUT_MS = 12 * 60 * 60 * 1000; // 12 hours for active rider shifts
export const CUSTOMER_IDLE_TIMEOUT_MS = 24 * 60 * 60 * 1000; // 24 hours so shoppers don't lose session mid-order

export function getIdleTimeoutMsForRole(role?: string | null): number {
  if (role === 'rider') return RIDER_IDLE_TIMEOUT_MS;
  if (role === 'customer') return CUSTOMER_IDLE_TIMEOUT_MS;
  return STAFF_IDLE_TIMEOUT_MS;
}

const LEGACY_AUTH_STORAGE_KEYS = [
  'tokra_auth_session_v2',
  'tokra_staff_session_v2',
  'tokra_staff_token',
];

export function clearLegacyAuthStorage(): void {
  if (typeof window === 'undefined') return;
  for (const key of LEGACY_AUTH_STORAGE_KEYS) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore storage access errors
    }
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // ignore storage access errors
    }
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  retryable?: boolean;
  constructor(message: string, status: number, options?: { code?: string; retryable?: boolean }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = options?.code;
    this.retryable = options?.retryable;
  }
}

export interface AuthUser {
  uid: string;
  username: string;
  email: string;
  role: 'admin' | 'rider' | 'customer';
}

let clientSessionActive = false;
let lastActivityNotifier: ((ts: number) => void) | null = null;
let lastApiActivityTouch = 0;

export function setClientSessionActive(active: boolean): void {
  clientSessionActive = active;
}

export function registerApiActivityListener(listener: ((ts: number) => void) | null): void {
  lastActivityNotifier = listener;
}

const MAX_SILENT_RETRIES = 2;
const RETRY_BACKOFF_MS = 600;
const RETRYABLE_HTTP_STATUSES = new Set([502, 503, 504, 520, 522, 524]);

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

async function fetchWithSilentRetry(
  url: string,
  init: RequestInit,
  maxRetries = MAX_SILENT_RETRIES
): Promise<Response> {
  const method = String(init.method || 'GET').toUpperCase();
  const effectiveMaxRetries = IDEMPOTENT_METHODS.has(method) ? maxRetries : 0;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= effectiveMaxRetries; attempt++) {
    try {
      const res = await fetch(url, init);
      if (RETRYABLE_HTTP_STATUSES.has(res.status) && attempt < effectiveMaxRetries) {
        await delayMs(RETRY_BACKOFF_MS * (attempt + 1));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < effectiveMaxRetries) {
        await delayMs(RETRY_BACKOFF_MS * (attempt + 1));
        continue;
      }
    }
  }
  throw lastErr ?? new Error('Temporary connection hiccup');
}

function notifyApiConnectivity(online: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(online ? 'tokra:api-online' : 'tokra:api-offline'));
}

const AUTH_401_IGNORED_PATHS = new Set([
  '/api/auth/me',
  '/api/auth/status',
  '/api/login',
  '/api/auth/login',
  '/api/auth/register',
  '/api/register',
  '/api/auth/logout',
  '/api/auth/forgot-change-password',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/owner-vault-recovery',
]);

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const headers = new Headers(init.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetchWithSilentRetry(normalizedPath, {
      ...init,
      headers,
      cache: 'no-store',
      credentials: 'same-origin',
    });
  } catch {
    notifyApiConnectivity(false);
    throw new ApiError('Request timed out. Please try again in a moment.', 0);
  }

  if (RETRYABLE_HTTP_STATUSES.has(res.status)) {
    notifyApiConnectivity(false);
  } else {
    notifyApiConnectivity(true);
  }

  const contentType = res.headers.get('content-type') || '';
  let payload: unknown = null;
  if (contentType.includes('application/json') || res.status !== 204) {
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
  }

  if (!res.ok) {
    const basePath = normalizedPath.split('?')[0];
    if (
      res.status === 401 &&
      typeof window !== 'undefined' &&
      clientSessionActive &&
      !AUTH_401_IGNORED_PATHS.has(basePath)
    ) {
      // One-time trigger per expired session to prevent redirect/toast loops
      clientSessionActive = false;
      window.dispatchEvent(new CustomEvent('tokra:auth-401', { detail: { path: normalizedPath } }));
    }
    const errObj =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
    const errMsg =
      errObj && 'error' in errObj
        ? String(errObj.error)
        : `Request failed (${res.status})`;
    const errCode = typeof errObj?.code === 'string' ? errObj.code : undefined;
    const retryable = typeof errObj?.retryable === 'boolean' ? errObj.retryable : undefined;
    throw new ApiError(errMsg, res.status, { code: errCode, retryable });
  }

  if (payload === null && res.status !== 204) {
    throw new ApiError('Unexpected server response. Please try again.', res.status);
  }

  if (clientSessionActive && !normalizedPath.startsWith('/api/auth/') && normalizedPath !== '/api/login') {
    const now = Date.now();
    if (now - lastApiActivityTouch >= 5_000) {
      lastApiActivityTouch = now;
      lastActivityNotifier?.(now);
    }
  }

  return payload as T;
}

function readCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeCache<T>(key: string, val: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore storage quota errors
  }
}

export function clearCatalogCaches(): void {
  try {
    localStorage.removeItem(CACHE_KEYS.PRODUCTS);
    localStorage.removeItem(CACHE_KEYS.PRODUCTS_META);
    localStorage.removeItem(CACHE_KEYS.SETTINGS);
  } catch {
    // ignore
  }
}

export function hasCachedProducts(): boolean {
  return readCache<Product[]>(CACHE_KEYS.PRODUCTS) !== null;
}

export function getCachedProducts(): Product[] {
  return readCache<Product[]>(CACHE_KEYS.PRODUCTS) ?? [];
}

export function getCachedSettings(): BusinessSettings {
  const cached = readCache<Partial<BusinessSettings>>(CACHE_KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...(cached ?? {}) };
}

// ---------- AUTHENTICATION & PASSWORD RECOVERY ----------

export async function fetchAuthStatus(): Promise<{
  adminConfigured: boolean;
  mode: string;
}> {
  return apiRequest('/api/auth/status');
}

export async function setupFirstAdmin(
  username: string,
  password: string,
  setupSecret?: string
): Promise<{ token?: string; user: AuthUser; recoveryCodes?: string[] }> {
  return apiRequest('/api/auth/setup-admin', {
    method: 'POST',
    body: JSON.stringify({
      username,
      password,
      ...(setupSecret?.trim() ? { setupSecret: setupSecret.trim() } : {}),
    }),
  });
}

export async function loginAccount(
  username: string,
  password: string,
  turnstileToken?: string
): Promise<{
  token?: string;
  user: AuthUser;
  riderProfile?: Rider | null;
  customerProfile?: Customer | null;
}> {
  return apiRequest('/api/login', {
    method: 'POST',
    body: JSON.stringify({ username, password, ...(turnstileToken ? { turnstileToken } : {}) }),
  });
}

export const loginStaff = loginAccount;

export async function registerCustomer(data: {
  name: string;
  username: string;
  email?: string;
  phone: string;
  password: string;
  houseNo?: string;
  lat?: number | null;
  lng?: number | null;
  turnstileToken?: string;
}): Promise<{
  token?: string;
  user: AuthUser;
  customerProfile?: Customer | null;
}> {
  return apiRequest('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function forgotChangePassword(data: {
  username: string;
  oldPassword?: string;
  newPassword?: string;
  turnstileToken?: string;
}): Promise<{ ok: boolean; updated?: boolean; username?: string }> {
  return apiRequest('/api/auth/forgot-change-password', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function forgotPassword(
  payload:
    | string
    | {
        mode?: 'username_phone' | 'email_phone';
        username?: string;
        phone?: string;
        email?: string;
        turnstileToken?: string;
      },
  turnstileToken?: string
): Promise<{ ok: boolean; message: string }> {
  const body =
    typeof payload === 'string'
      ? { email: payload, ...(turnstileToken ? { turnstileToken } : {}) }
      : payload;
  return apiRequest('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function resetPasswordWithOtp(data: {
  mode?: 'username_phone' | 'email_phone';
  username?: string;
  phone?: string;
  email?: string;
  otp: string;
  newUsername?: string;
  newPassword: string;
}): Promise<{ ok: boolean; username?: string }> {
  return apiRequest('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function changeCustomerPassword(data: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ ok: boolean }> {
  return apiRequest('/api/customer/change-password', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function fetchCurrentStaff(): Promise<{
  user: AuthUser;
  riderProfile: Rider | null;
  customerProfile?: Customer | null;
}> {
  return apiRequest('/api/auth/me');
}

export async function refreshStaffSession(): Promise<{
  user: AuthUser;
  riderProfile: Rider | null;
  customerProfile?: Customer | null;
}> {
  return apiRequest('/api/auth/refresh', { method: 'POST' });
}

export async function logoutStaff(): Promise<void> {
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  } catch {
    // ignore network errors on logout
  }
}

export async function ownerVaultRecoverAdmin(payload: {
  username: string;
  recoveryCode: string;
  recoverySecret: string;
  newPassword: string;
  turnstileToken?: string;
}): Promise<{ ok: boolean; username: string; recoveryCodes: string[] }> {
  return apiRequest('/api/auth/owner-vault-recovery', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// ---------- CUSTOMER ACCOUNT & ORDERS ----------

export async function fetchCustomerOrders(includeArchived = false): Promise<Order[]> {
  const qs = includeArchived ? '?includeArchived=1' : '';
  const res = await apiRequest<{ orders: Order[] }>(`/api/customer/orders${qs}`);
  return res.orders;
}

export async function trackOrderByNumberAndPhone(data: {
  orderNumber: string;
  phone: string;
}): Promise<{ order: Order; isArchived: boolean }> {
  return apiRequest('/api/orders/track', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateCustomerProfile(data: {
  name?: string;
  phone?: string;
  email?: string;
  houseNo?: string;
  lat?: number | null;
  lng?: number | null;
}): Promise<Customer | null> {
  const res = await apiRequest<{ ok: boolean; customerProfile: Customer | null }>('/api/customer/profile', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  return res.customerProfile ?? null;
}

export async function requestOrderCancellation(payload: {
  orderId?: string;
  orderNumber?: string;
  phone?: string;
  reason: string;
}): Promise<{ ok: boolean; order: Order | null }> {
  return apiRequest('/api/orders/cancel-request', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// ---------- PUBLIC CATALOG & SETTINGS ----------

export async function fetchProducts(
  forceFresh = false
): Promise<{ products: Product[]; fromServer: boolean; notModified?: boolean }> {
  try {
    const cachedMeta = readCache<{ etag?: string; cachedAt?: number }>(CACHE_KEYS.PRODUCTS_META);
    const existingProducts = readCache<Product[]>(CACHE_KEYS.PRODUCTS);
    if (
      !forceFresh &&
      existingProducts !== null &&
      typeof cachedMeta?.cachedAt === 'number' &&
      Date.now() - cachedMeta.cachedAt < PUBLIC_CLIENT_FRESH_MS
    ) {
      return { products: existingProducts, fromServer: false, notModified: true };
    }
    const headers = new Headers();
    if (!forceFresh && cachedMeta?.etag && existingProducts !== null) {
      headers.set('If-None-Match', cachedMeta.etag);
    }

    const url = forceFresh ? `/api/products?fresh=1&_=${Date.now()}` : '/api/products';
    const res = await fetchWithSilentRetry(url, {
      headers,
      cache: forceFresh ? 'no-store' : 'no-cache',
      credentials: 'same-origin',
    });

    if (res.status === 304 && existingProducts !== null) {
      const nextEtag = res.headers.get('ETag') || cachedMeta?.etag || '';
      writeCache(CACHE_KEYS.PRODUCTS_META, { etag: nextEtag, cachedAt: Date.now() });
      return { products: existingProducts, fromServer: true, notModified: true };
    }

    if (!res.ok) {
      let errMsg = `Request failed (${res.status})`;
      try {
        const errBody = (await res.json()) as { error?: string };
        if (errBody?.error) errMsg = errBody.error;
      } catch {
        // ignore JSON parse failure
      }
      throw new ApiError(errMsg, res.status);
    }

    const data = (await res.json()) as { products: Product[] };
    const etag = res.headers.get('ETag') || '';
    writeCache(CACHE_KEYS.PRODUCTS, data.products);
    writeCache(CACHE_KEYS.PRODUCTS_META, { etag, cachedAt: Date.now() });
    return { products: data.products, fromServer: true };
  } catch {
    return { products: getCachedProducts(), fromServer: false };
  }
}

export async function fetchBusinessSettings(forceFresh = false): Promise<BusinessSettings> {
  try {
    const cachedSettings = readCache<BusinessSettings>(CACHE_KEYS.SETTINGS);
    const settingsMeta = readCache<{ cachedAt?: number }>(CACHE_KEYS.SETTINGS_META);
    if (
      !forceFresh &&
      cachedSettings !== null &&
      typeof settingsMeta?.cachedAt === 'number' &&
      Date.now() - settingsMeta.cachedAt < PUBLIC_CLIENT_FRESH_MS
    ) {
      return { ...DEFAULT_SETTINGS, ...cachedSettings };
    }
    const url = forceFresh ? `/api/settings?fresh=1&_=${Date.now()}` : '/api/settings';
    const res = await fetchWithSilentRetry(url, {
      cache: forceFresh ? 'no-store' : 'default',
      credentials: 'same-origin',
    });
    if (!res.ok) throw new ApiError(`Request failed (${res.status})`, res.status);
    const data = (await res.json()) as { settings: BusinessSettings };
    const settings: BusinessSettings = { ...DEFAULT_SETTINGS, ...data.settings };
    writeCache(CACHE_KEYS.SETTINGS, settings);
    writeCache(CACHE_KEYS.SETTINGS_META, { cachedAt: Date.now() });
    return settings;
  } catch {
    return getCachedSettings();
  }
}

// ---------- CUSTOMER ORDERING & TRACKING ----------

export interface CreateOrderResult {
  ok: boolean;
  id: string;
  orderNumber: string;
  status: string;
  subtotal: number;
  total: number;
  deliveryFee: number;
  urgentFee: number;
  isUrgent: boolean;
  deliverySlot: Order['deliverySlot'];
  deliveryDate: string;
  items?: Order['items'];
}

export async function createOrder(
  orderId: string,
  payload: Omit<Order, 'id' | 'orderNumber' | 'createdAt' | 'updatedAt'> & {
    orderNumber?: string;
    turnstileToken?: string;
  },
  options?: { idempotencyKey?: string }
): Promise<CreateOrderResult> {
  const headers: Record<string, string> = {};
  if (options?.idempotencyKey?.trim()) {
    headers['Idempotency-Key'] = options.idempotencyKey.trim();
  }
  return apiRequest<CreateOrderResult>('/api/orders', {
    method: 'POST',
    headers,
    body: JSON.stringify({ id: orderId, ...payload }),
  });
}

export async function fetchOrderById(orderId: string): Promise<Order | null> {
  try {
    const res = await apiRequest<{ order: Order }>(`/api/orders/${encodeURIComponent(orderId)}`);
    return res.order;
  } catch (err) {
    if (err instanceof Error && err.message.toLowerCase().includes('not found')) {
      return null;
    }
    throw err;
  }
}

// ---------- PUBLIC CUSTOMER REVIEWS ----------

export async function fetchPublicReviews(): Promise<ReviewsResponse<CustomerReview>> {
  return apiRequest<ReviewsResponse<CustomerReview>>('/api/reviews');
}

export async function submitCustomerReview(data: {
  rating: number;
  comment: string;
  turnstileToken?: string;
}): Promise<{ review: CustomerReview }> {
  return apiRequest<{ review: CustomerReview }>('/api/reviews', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

// ---------- LIGHTWEIGHT SESSION TELEMETRY BEACON ----------

const TELEMETRY_SESSION_KEY = 'tokra_telemetry_beacon_sent_v1';

export function sendSessionTelemetryBeacon(viewedProductIds: string[] = []): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.sessionStorage.getItem(TELEMETRY_SESSION_KEY) === '1') return;
    window.sessionStorage.setItem(TELEMETRY_SESSION_KEY, '1');
  } catch {
    if ((window as unknown as { __tokraBeaconSent?: boolean }).__tokraBeaconSent) return;
    (window as unknown as { __tokraBeaconSent?: boolean }).__tokraBeaconSent = true;
  }

  let loadTimeMs: number | undefined;
  try {
    const navEntries = window.performance?.getEntriesByType?.('navigation');
    const nav = navEntries && navEntries.length > 0 ? (navEntries[0] as PerformanceNavigationTiming) : undefined;
    if (nav) {
      const end = nav.loadEventEnd > 0 ? nav.loadEventEnd : nav.domContentLoadedEventEnd;
      if (end > 0 && end >= nav.startTime) {
        const diff = Math.round(end - nav.startTime);
        if (diff > 0 && diff <= 60_000) {
          loadTimeMs = diff;
        }
      }
    }
  } catch {
    // Navigation Timing API unavailable
  }

  const cleanIds = Array.from(
    new Set(
      viewedProductIds
        .map((id) => String(id || '').trim())
        .filter((id) => /^[A-Za-z0-9_-]{1,64}$/.test(id))
    )
  ).slice(0, 20);

  void fetch('/api/telemetry/beacon', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({
      ...(loadTimeMs !== undefined ? { loadTimeMs } : {}),
      viewedProductIds: cleanIds,
    }),
    keepalive: true,
  }).catch(() => {
    // Best-effort passive telemetry — never disturb customer shopping
  });
}

// ---------- STAFF WEB PUSH NOTIFICATIONS (ADMIN & RIDER ONLY) ----------

export async function fetchPushVapidPublicKey(): Promise<{
  configured: boolean;
  publicKey: string;
}> {
  return apiRequest('/api/push/vapid-public-key');
}

export async function subscribeStaffPush(data: {
  endpoint: string;
  p256dh: string;
  auth: string;
  deviceLabel?: string;
}): Promise<{ ok: boolean }> {
  return apiRequest('/api/push/subscribe', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function unsubscribeStaffPush(endpoint: string): Promise<{ ok: boolean }> {
  return apiRequest('/api/push/unsubscribe', {
    method: 'POST',
    body: JSON.stringify({ endpoint }),
  });
}

export async function sendPushTestAlert(): Promise<{
  ok: boolean;
  configured: boolean;
  attempted: number;
  sent: number;
  pruned: number;
}> {
  return apiRequest('/api/push/test', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}
