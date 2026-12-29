// v4 - Tokra Cloudflare D1 / Worker API client (Phase 1 optimized)
import { DEFAULT_SETTINGS } from '../data/seedData';
import type {
  AdminReview,
  AllahFundEntry,
  ArchivedOrdersDay,
  AuditLogEntry,
  BankTransfer,
  BusinessSettings,
  CapitalEntryType,
  CapitalLoan,
  CapitalRepayment,
  CapitalTransaction,
  CapitalTxType,
  CashbookDirection,
  CashbookEntry,
  ChannelSale,
  Customer,
  CustomerCredit,
  CustomerCreditPayment,
  CustomerReview,
  DailySummary,
  EquityPayout,
  EquityPayoutType,
  Expense,
  FridayHisabSummary,
  InvestmentFundEntry,
  InvestmentFundEntryType,
  LiveWalletSnapshot,
  Order,
  OrderStatus,
  OwnerLoan,
  OwnerLoanDepositMode,
  OwnerLoanRepayment,
  OwnerLoanRepaymentSource,
  OwnerSettlementDisposition,
  PartnerLedgerEntry,
  PartnerSlot,
  PartnerStatus,
  PaymentChannel,
  PaymentCollectedMethod,
  PeshgiAdvance,
  Product,
  Purchase,
  QarzFundingSource,
  RefundMode,
  RefundRecord,
  ReviewsResponse,
  Rider,
  RiderCashSettlement,
  SalesChannel,
  SalesProfitOverview,
  SiteSecurityControls,
  StaffAttendance,
  StaffAttendanceStatus,
  StaffPartner,
  StaffPayCycle,
  Supplier,
  SupplierPayment,
  TeamPayType,
  TeamRole,
  TijoriSummary,
  TijoriWorkspaceSnapshot,
  WatchdogDispatchStatus,
  WatchdogReportPayload,
} from '../types';

const CACHE_KEYS = {
  PRODUCTS: 'tokra_products_cache_v3',
  PRODUCTS_META: 'tokra_products_meta_v2',
  SETTINGS: 'tokra_settings_cache_v3',
};

export const STAFF_IDLE_TIMEOUT_MS = 60 * 60 * 1000; // 1 hour (60 minutes) for Admin security
export const RIDER_IDLE_TIMEOUT_MS = 12 * 60 * 60 * 1000; // 12 hours for active rider shifts
export const CUSTOMER_IDLE_TIMEOUT_MS = 24 * 60 * 60 * 1000; // 24 hours so shoppers don't lose session mid-order
export function getIdleTimeoutMsForRole(role?: string | null): number {
  if (role === 'rider') return RIDER_IDLE_TIMEOUT_MS;
  if (role === 'customer') return CUSTOMER_IDLE_TIMEOUT_MS;
  return STAFF_IDLE_TIMEOUT_MS;
}
const AUTH_SESSION_KEY = 'tokra_auth_session_v2';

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

interface StoredAuthSession {
  token: string;
  lastActivity: number;
  user?: AuthUser;
  riderProfile?: Rider | null;
  customerProfile?: Customer | null;
}

function decodeTokenUserFallback(token: string): AuthUser | undefined {
  try {
    const payloadB64 = token.split('.')[0];
    if (!payloadB64) return undefined;
    const padded = payloadB64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((payloadB64.length + 3) % 4);
    const json = atob(padded);
    const parsed = JSON.parse(json) as { uid?: string; username?: string; email?: string; role?: string };
    const uname =
      typeof parsed?.username === 'string' && parsed.username
        ? parsed.username
        : typeof parsed?.email === 'string'
        ? parsed.email
        : '';
    if (
      parsed &&
      typeof parsed.uid === 'string' &&
      uname &&
      (parsed.role === 'admin' || parsed.role === 'rider' || parsed.role === 'customer')
    ) {
      return {
        uid: parsed.uid,
        username: uname,
        email: parsed.email || uname,
        role: parsed.role,
      };
    }
  } catch {
    // ignore malformed token
  }
  return undefined;
}

function readStoredSession(): StoredAuthSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAuthSession>;
    if (!parsed || typeof parsed.token !== 'string' || typeof parsed.lastActivity !== 'number') {
      localStorage.removeItem(AUTH_SESSION_KEY);
      return null;
    }
    const decoded = parsed.user ?? decodeTokenUserFallback(parsed.token);
    if (!decoded || (decoded.role !== 'admin' && decoded.role !== 'rider' && decoded.role !== 'customer')) {
      localStorage.removeItem(AUTH_SESSION_KEY);
      return null;
    }
    return {
      token: parsed.token,
      lastActivity: parsed.lastActivity,
      user: decoded,
      riderProfile: parsed.riderProfile ?? null,
      customerProfile: parsed.customerProfile ?? null,
    };
  } catch {
    return null;
  }
}

function writeStoredSession(session: StoredAuthSession | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!session) {
      localStorage.removeItem(AUTH_SESSION_KEY);
    } else {
      localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore storage errors
  }
}

let authToken: string | null = null;
let lastApiActivityTouch = 0;

export function setApiAuthSession(
  session: {
    token: string;
    user?: AuthUser;
    riderProfile?: Rider | null;
    customerProfile?: Customer | null;
  } | null,
  lastActivityTimestamp: number = Date.now()
): void {
  authToken = session?.token ?? null;
  if (session?.token) {
    const existing = readStoredSession();
    writeStoredSession({
      token: session.token,
      lastActivity: lastActivityTimestamp,
      user: session.user ?? existing?.user ?? decodeTokenUserFallback(session.token),
      riderProfile: session.riderProfile !== undefined ? session.riderProfile : existing?.riderProfile ?? null,
      customerProfile:
        session.customerProfile !== undefined ? session.customerProfile : existing?.customerProfile ?? null,
    });
  } else {
    writeStoredSession(null);
  }
}

export function setApiAuthToken(token: string | null): void {
  setApiAuthSession(token ? { token } : null);
}

export function syncApiAuthTokenFromStorage(): string | null {
  const stored = readStoredSession();
  if (!stored) {
    authToken = null;
    return null;
  }
  if (Date.now() - stored.lastActivity >= getIdleTimeoutMsForRole(stored.user?.role)) {
    authToken = null;
    writeStoredSession(null);
    return null;
  }
  authToken = stored.token;
  return authToken;
}

export function getApiAuthToken(): string | null {
  const stored = readStoredSession();
  if (stored) {
    if (Date.now() - stored.lastActivity >= getIdleTimeoutMsForRole(stored.user?.role)) {
      authToken = null;
      writeStoredSession(null);
      return null;
    }
    authToken = stored.token;
    return authToken;
  }
  return authToken;
}

export function getStoredStaffSessionInfo(): {
  token: string;
  lastActivity: number;
  expired: boolean;
  user?: AuthUser;
  riderProfile?: Rider | null;
  customerProfile?: Customer | null;
} | null {
  const stored = readStoredSession();
  if (!stored) return null;
  const expired = Date.now() - stored.lastActivity >= getIdleTimeoutMsForRole(stored.user?.role);
  return { ...stored, expired };
}

export function touchStaffSessionActivity(timestamp: number = Date.now()): void {
  const existing = readStoredSession();
  const token = existing?.token || authToken || null;
  if (!token) return;
  authToken = token;
  writeStoredSession({
    token,
    lastActivity: timestamp,
    user: existing?.user ?? decodeTokenUserFallback(token),
    riderProfile: existing?.riderProfile ?? null,
    customerProfile: existing?.customerProfile ?? null,
  });
}

export function getStaffSessionStorageKey(): string {
  return AUTH_SESSION_KEY;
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

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const headers = new Headers(init.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const activeToken = getApiAuthToken();
  if (activeToken) {
    headers.set('Authorization', `Bearer ${activeToken}`);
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
    if (
      res.status === 401 &&
      typeof window !== 'undefined' &&
      normalizedPath.startsWith('/api/admin/')
    ) {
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

  if (activeToken && !normalizedPath.startsWith('/api/auth/') && normalizedPath !== '/api/login') {
    const now = Date.now();
    if (now - lastApiActivityTouch >= 5_000) {
      lastApiActivityTouch = now;
      touchStaffSessionActivity(now);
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

function writeCache<T>(key: string, val: T): void {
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
): Promise<{ token: string; user: AuthUser; recoveryCodes?: string[] }> {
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
  token: string;
  user: AuthUser;
  riderProfile?: Rider | null;
  customerProfile?: Customer | null;
}> {
  return apiRequest('/api/login', {
    method: 'POST',
    body: JSON.stringify({ username, password, ...(turnstileToken ? { turnstileToken } : {}) }),
  });
}

// Backward-compatible alias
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
  token: string;
  user: AuthUser;
  customerProfile?: Customer | null;
}> {
  return apiRequest('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function resetCustomerPassword(data: {
  username?: string;
  email: string;
  phone: string;
  newPassword: string;
  forgotUsername?: boolean;
}): Promise<{ ok: boolean; username?: string }> {
  return apiRequest('/api/auth/customer-reset-password', {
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
}): Promise<{ ok: boolean; token?: string }> {
  return apiRequest('/api/customer/change-password', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function fetchMainAdminAccount(): Promise<{
  username: string;
  source: string;
  updatedAt: string | null;
  recoveryCodesRemaining?: number;
  recoverySecretEnabled?: boolean;
}> {
  return apiRequest('/api/admin/account');
}

export async function updateMainAdminAccount(data: {
  currentPassword: string;
  newUsername?: string;
  newPassword?: string;
  regenerateRecoveryCodes?: boolean;
}): Promise<{ ok: boolean; token: string; user: AuthUser; recoveryCodes?: string[] }> {
  return apiRequest('/api/admin/account', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function fetchCurrentStaff(): Promise<{
  token?: string;
  user: AuthUser;
  riderProfile: Rider | null;
  customerProfile?: Customer | null;
}> {
  return apiRequest('/api/auth/me');
}

export async function refreshStaffSession(): Promise<{
  token: string;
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

// ---------- PUBLIC CATALOG & SETTINGS ----------

export async function fetchProducts(
  forceFresh = false
): Promise<{ products: Product[]; fromServer: boolean; notModified?: boolean }> {
  try {
    const cachedMeta = readCache<{ etag?: string; cachedAt?: number }>(CACHE_KEYS.PRODUCTS_META);
    const existingProducts = readCache<Product[]>(CACHE_KEYS.PRODUCTS);
    const headers = new Headers();
    if (!forceFresh && cachedMeta?.etag && existingProducts !== null) {
      headers.set('If-None-Match', cachedMeta.etag);
    }

    const url = forceFresh ? `/api/products?fresh=1&_=${Date.now()}` : '/api/products';
    const res = await fetchWithSilentRetry(url, {
      headers,
      cache: forceFresh ? 'no-store' : 'no-cache',
    });

    if (res.status === 304 && existingProducts !== null) {
      const nextEtag = res.headers.get('ETag') || cachedMeta?.etag || '';
      if (nextEtag) {
        writeCache(CACHE_KEYS.PRODUCTS_META, { etag: nextEtag, cachedAt: Date.now() });
      }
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
    const url = forceFresh ? `/api/settings?fresh=1&_=${Date.now()}` : '/api/settings';
    const res = await fetchWithSilentRetry(url, { cache: forceFresh ? 'no-store' : 'default' });
    if (!res.ok) throw new ApiError(`Request failed (${res.status})`, res.status);
    const data = (await res.json()) as { settings: BusinessSettings };
    const settings: BusinessSettings = { ...DEFAULT_SETTINGS, ...data.settings };
    writeCache(CACHE_KEYS.SETTINGS, settings);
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
  }
): Promise<CreateOrderResult> {
  return apiRequest<CreateOrderResult>('/api/orders', {
    method: 'POST',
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

// ---------- ADMIN PRODUCTS & SETTINGS ----------

export async function saveProduct(id: string, data: Omit<Product, 'id' | 'updatedAt'>): Promise<void> {
  await apiRequest(`/api/admin/products/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  const cached = getCachedProducts();
  const idx = cached.findIndex((p) => p.id === id);
  const nextItem: Product = { id, ...data };
  const nextList = idx >= 0 ? cached.map((p) => (p.id === id ? nextItem : p)) : [...cached, nextItem];
  writeCache(CACHE_KEYS.PRODUCTS, nextList);
  try {
    localStorage.removeItem(CACHE_KEYS.PRODUCTS_META);
  } catch {
    // ignore
  }
}

export async function deleteProduct(id: string): Promise<void> {
  await apiRequest(`/api/admin/products/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const cached = getCachedProducts().filter((p) => p.id !== id);
  writeCache(CACHE_KEYS.PRODUCTS, cached);
  try {
    localStorage.removeItem(CACHE_KEYS.PRODUCTS_META);
  } catch {
    // ignore
  }
}

export async function saveBusinessSettings(settings: Omit<BusinessSettings, 'updatedAt'>): Promise<void> {
  await apiRequest('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
  writeCache(CACHE_KEYS.SETTINGS, settings);
}

// ---------- ADMIN & RIDER ORDERS ----------

export async function fetchOrdersPage(options: {
  dateKey?: string;
  status?: OrderStatus | 'all';
  since?: string;
  pageSize?: number;
  offset?: number;
}): Promise<{ orders: Order[]; nextOffset: number; hasMore: boolean; serverTime?: string; incremental?: boolean }> {
  const params = new URLSearchParams();
  if (options.dateKey) params.set('dateKey', options.dateKey);
  if (options.status && options.status !== 'all') params.set('status', options.status);
  if (options.since) params.set('since', options.since);
  params.set('limit', String(options.pageSize ?? 25));
  params.set('offset', String(options.offset ?? 0));

  return apiRequest(`/api/admin/orders?${params.toString()}`);
}

export async function fetchOrdersByDate(dateKey: string): Promise<Order[]> {
  const res = await fetchOrdersPage({ dateKey, pageSize: 200, offset: 0 });
  return res.orders;
}

export async function fetchArchivedOrders(dateKey?: string): Promise<ArchivedOrdersDay[]> {
  if (dateKey) {
    const res = await apiRequest<{ archive: ArchivedOrdersDay | null }>(
      `/api/admin/orders/archived?dateKey=${encodeURIComponent(dateKey)}`
    );
    return res.archive ? [res.archive] : [];
  }
  const res = await apiRequest<{ archives: ArchivedOrdersDay[] }>('/api/admin/orders/archived');
  return res.archives ?? [];
}

export async function triggerOrdersArchive(): Promise<{ archivedOrdersCount: number; archivedDays: number }> {
  return apiRequest('/api/admin/orders/archive', { method: 'POST' });
}

export async function adminUpdateOrder(
  orderId: string,
  updates: Partial<Pick<Order, 'status' | 'riderId' | 'riderName' | 'paymentStatus'>>
): Promise<void> {
  await apiRequest(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

export async function fetchRiderAssignedOrders(_riderUid?: string): Promise<Order[]> {
  const res = await apiRequest<{ orders: Order[] }>('/api/rider/orders');
  return res.orders;
}

export async function riderCompleteDelivery(
  orderId: string,
  method: Exclude<PaymentCollectedMethod, ''>,
  note?: string,
  transactionId?: string
): Promise<{ ok: boolean; paymentCollectedMethod: PaymentCollectedMethod; creditId?: string; transactionId?: string }> {
  return apiRequest(`/api/rider/orders/${encodeURIComponent(orderId)}/complete-delivery`, {
    method: 'PATCH',
    body: JSON.stringify({
      method,
      note: note?.trim() || '',
      ...(transactionId ? { transactionId: transactionId.trim() } : {}),
    }),
  });
}

export async function riderMarkFailedDelivery(
  orderId: string,
  reason: string
): Promise<{ ok: boolean; status: 'failed'; failedReason: string }> {
  return apiRequest(`/api/rider/orders/${encodeURIComponent(orderId)}/failed-delivery`, {
    method: 'PATCH',
    body: JSON.stringify({ reason: reason.trim() }),
  });
}

export async function fetchRiderSettlements(): Promise<{
  unsettledCashTotal: number;
  unsettledOrders: Array<{ id: string; orderNumber: string; customerName: string; total: number; dateKey: string }>;
  settlements: RiderCashSettlement[];
}> {
  return apiRequest('/api/rider/settlements');
}

export async function fetchAdminRiderSettlements(): Promise<{
  unsettledByRider: Array<{
    riderId: string;
    riderName: string;
    unsettledCashTotal: number;
    orderIds: string[];
    orderCount: number;
  }>;
  settlements: RiderCashSettlement[];
}> {
  return apiRequest('/api/admin/rider-settlements');
}

export async function settleRiderCash(
  riderId: string,
  noteOrOpts?:
    | string
    | {
        note?: string;
        amount?: number;
        receivedIn?: 'cash' | 'bank';
        receivedBy?: string;
      }
): Promise<{ ok: boolean; settlement: RiderCashSettlement }> {
  const payload =
    typeof noteOrOpts === 'string'
      ? { riderId, note: noteOrOpts.trim() }
      : {
          riderId,
          note: noteOrOpts?.note?.trim() || '',
          ...(noteOrOpts?.amount !== undefined ? { amount: noteOrOpts.amount } : {}),
          ...(noteOrOpts?.receivedIn ? { receivedIn: noteOrOpts.receivedIn } : {}),
          ...(noteOrOpts?.receivedBy ? { receivedBy: noteOrOpts.receivedBy } : {}),
        };
  return apiRequest('/api/admin/rider-settlements', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function riderMarkDelivered(orderId: string): Promise<void> {
  await apiRequest(`/api/rider/orders/${encodeURIComponent(orderId)}/delivered`, {
    method: 'PATCH',
  });
}

export async function riderMarkPaymentReceived(orderId: string): Promise<void> {
  await apiRequest(`/api/rider/orders/${encodeURIComponent(orderId)}/payment-received`, {
    method: 'PATCH',
  });
}

export async function riderMarkCreditDelivered(orderId: string): Promise<{ ok: boolean; creditId: string }> {
  return apiRequest(`/api/rider/orders/${encodeURIComponent(orderId)}/credit-delivered`, {
    method: 'PATCH',
  });
}

// ---------- ADMIN RIDERS ----------

export async function fetchRiders(): Promise<Rider[]> {
  const res = await apiRequest<{ riders: Rider[] }>('/api/admin/riders');
  return res.riders;
}

export async function createRiderAccount(data: {
  name: string;
  username: string;
  password: string;
  phone?: string;
  cnic?: string;
  vehicleType?: string;
  vehiclePlate?: string;
  zone?: string;
  emergencyContact?: string;
  cnicPhoto?: string;
  licensePhoto?: string;
}): Promise<string> {
  const res = await apiRequest<{ ok: boolean; uid: string }>('/api/admin/riders', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return res.uid;
}

export async function updateRiderAccount(
  uid: string,
  data: {
    name?: string;
    username?: string;
    phone?: string;
    password?: string;
    active?: boolean;
    cnic?: string;
    vehicleType?: string;
    vehiclePlate?: string;
    zone?: string;
    emergencyContact?: string;
  }
): Promise<void> {
  await apiRequest(`/api/admin/riders/${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export async function toggleRiderActive(uid: string, active: boolean): Promise<void> {
  await updateRiderAccount(uid, { active });
}

export async function deleteRiderProfile(uid: string): Promise<void> {
  await apiRequest(`/api/admin/riders/${encodeURIComponent(uid)}`, {
    method: 'DELETE',
  });
}

export async function fetchActiveRidersList(): Promise<
  { uid: string; name: string; username?: string; active: boolean }[]
> {
  const res = await apiRequest<{ riders: { uid: string; name: string; username?: string; active?: boolean }[] }>(
    '/api/admin/orders/active-riders'
  );
  return (res.riders ?? []).map((r) => ({
    uid: r.uid,
    name: r.name,
    username: r.username,
    active: r.active !== false,
  }));
}

// ---------- CUSTOMERS & SUMMARIES (ADMIN ONLY) ----------

export async function fetchCustomers(maxCount = 50): Promise<Customer[]> {
  const res = await apiRequest<{ customers: Customer[] }>(
    `/api/admin/customers?limit=${encodeURIComponent(String(maxCount))}`
  );
  return res.customers;
}

export async function syncCustomersFromOrders(orders: Order[]): Promise<void> {
  await apiRequest('/api/admin/customers/sync', {
    method: 'POST',
    body: JSON.stringify({ orders }),
  });
}

// ---------- CATEGORY 1: MANDI ACCOUNTS ----------

export async function fetchSuppliers(): Promise<Supplier[]> {
  const res = await apiRequest<{ suppliers: Supplier[] }>('/api/admin/suppliers');
  return res.suppliers;
}

export async function saveSupplier(id: string, data: Omit<Supplier, 'id' | 'updatedAt'>): Promise<void> {
  await apiRequest(`/api/admin/suppliers/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function fetchPurchases(dateKey?: string): Promise<Purchase[]> {
  const queryStr = dateKey ? `?dateKey=${encodeURIComponent(dateKey)}` : '';
  const res = await apiRequest<{ purchases: Purchase[] }>(`/api/admin/purchases${queryStr}`);
  return res.purchases;
}

export async function fetchPurchasesByDate(dateKey: string): Promise<Purchase[]> {
  return fetchPurchases(dateKey);
}

export async function addPurchaseAndUpdateSupplier(
  purchaseId: string,
  purchase: Omit<Purchase, 'id' | 'createdAt'>,
  _supplier?: Supplier
): Promise<void> {
  await apiRequest('/api/admin/purchases', {
    method: 'POST',
    body: JSON.stringify({ id: purchaseId, purchase }),
  });
}

export async function fetchSupplierPayments(dateKey?: string): Promise<SupplierPayment[]> {
  const queryStr = dateKey ? `?dateKey=${encodeURIComponent(dateKey)}` : '';
  const res = await apiRequest<{ payments: SupplierPayment[] }>(`/api/admin/supplier-payments${queryStr}`);
  return res.payments;
}

export async function recordSupplierPayment(
  paymentId: string,
  payment: Omit<SupplierPayment, 'id' | 'createdAt'>,
  _supplier?: Supplier,
  logToCashbook = true
): Promise<void> {
  await apiRequest('/api/admin/supplier-payments', {
    method: 'POST',
    body: JSON.stringify({ id: paymentId, payment, logToCashbook }),
  });
}

// ---------- CATEGORY 2: OTHER EXPENSES, UDHAAR & SUMMARIES ----------

export async function fetchExpenses(dateKey?: string): Promise<Expense[]> {
  const queryStr = dateKey ? `?dateKey=${encodeURIComponent(dateKey)}` : '';
  const res = await apiRequest<{ expenses: Expense[] }>(`/api/admin/expenses${queryStr}`);
  return res.expenses;
}

export async function addExpense(expenseId: string, expense: Omit<Expense, 'id' | 'createdAt'>): Promise<void> {
  await apiRequest('/api/admin/expenses', {
    method: 'POST',
    body: JSON.stringify({ id: expenseId, expense }),
  });
}

export async function updateExpense(
  expenseId: string,
  expense: Partial<Omit<Expense, 'id' | 'createdAt'>>
): Promise<void> {
  await apiRequest(`/api/admin/expenses/${encodeURIComponent(expenseId)}`, {
    method: 'PUT',
    body: JSON.stringify({ expense }),
  });
}

export async function deleteExpense(expenseId: string): Promise<void> {
  await apiRequest(`/api/admin/expenses/${encodeURIComponent(expenseId)}`, {
    method: 'DELETE',
  });
}

export async function fetchCustomerCredits(): Promise<CustomerCredit[]> {
  const res = await apiRequest<{ credits: CustomerCredit[] }>('/api/admin/credits');
  return res.credits;
}

export async function saveCustomerCredit(
  creditId: string,
  data: Omit<CustomerCredit, 'id' | 'updatedAt'>
): Promise<void> {
  await apiRequest(`/api/admin/credits/${encodeURIComponent(creditId)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function deleteCustomerCredit(creditId: string): Promise<void> {
  await apiRequest(`/api/admin/credits/${encodeURIComponent(creditId)}`, {
    method: 'DELETE',
  });
}

export async function fetchCustomerCreditPayments(): Promise<CustomerCreditPayment[]> {
  const res = await apiRequest<{ payments: CustomerCreditPayment[] }>('/api/admin/credit-payments');
  return res.payments;
}

export async function recordCustomerVasooli(data: {
  customerName: string;
  customerPhone: string;
  creditId?: string;
  amount: number;
  paymentMethod?: PaymentChannel;
  dateKey: string;
  note?: string;
  receiptImage?: string;
  logToCashbook?: boolean;
}): Promise<{ ok: boolean; payment: CustomerCreditPayment }> {
  return apiRequest('/api/admin/credits/vasooli', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

// ---------- 3-CHANNEL NAQAD SALES (OFFLINE DUKAAN & MANDI PHADI) ----------

export async function fetchChannelSales(dateKey?: string): Promise<ChannelSale[]> {
  const queryStr = dateKey ? `?dateKey=${encodeURIComponent(dateKey)}` : '';
  const res = await apiRequest<{ sales: ChannelSale[] }>(`/api/admin/channel-sales${queryStr}`);
  return res.sales;
}

export async function addChannelSale(data: {
  channel: SalesChannel;
  amount: number;
  paymentMethod?: PaymentChannel;
  dateKey: string;
  note?: string;
  receiptImage?: string;
}): Promise<{ ok: boolean; sale: ChannelSale }> {
  return apiRequest('/api/admin/channel-sales', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteChannelSale(id: string): Promise<void> {
  await apiRequest(`/api/admin/channel-sales/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ---------- CAPITAL, LOANS, STAFF, PARTNERS & OWNER KHATA ----------

export async function fetchCapitalAndRepayments(): Promise<{
  loans: CapitalLoan[];
  repayments: CapitalRepayment[];
}> {
  return apiRequest('/api/admin/capital');
}

export async function addCapitalLoan(data: {
  personName: string;
  phone?: string;
  entryType: CapitalEntryType;
  amount: number;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; loan: CapitalLoan }> {
  return apiRequest('/api/admin/capital', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function repayCapitalLoan(
  capitalId: string,
  data: { amount: number; dateKey: string; note?: string; fundingSource?: QarzFundingSource }
): Promise<{ ok: boolean; repayment: CapitalRepayment; loan: CapitalLoan }> {
  return apiRequest(`/api/admin/capital/${encodeURIComponent(capitalId)}/repay`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteCapitalLoan(capitalId: string): Promise<void> {
  await apiRequest(`/api/admin/capital/${encodeURIComponent(capitalId)}`, {
    method: 'DELETE',
  });
}

export async function fetchStaffPartners(): Promise<StaffPartner[]> {
  const res = await apiRequest<{ members: StaffPartner[] }>('/api/admin/staff-partners');
  return res.members;
}

export async function saveStaffPartner(
  data: {
    id?: string;
    personName: string;
    role: TeamRole;
    payType: TeamPayType;
    sharePercentOrSalary: number;
    payCycle?: StaffPayCycle;
    status?: PartnerStatus;
    partnerSlot?: PartnerSlot;
    phone?: string;
  }
): Promise<{ ok: boolean; member: StaffPartner }> {
  if (data.id) {
    return apiRequest(`/api/admin/staff-partners/${encodeURIComponent(data.id)}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }
  return apiRequest('/api/admin/staff-partners', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteStaffPartner(id: string): Promise<void> {
  await apiRequest(`/api/admin/staff-partners/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function fetchEquityPayouts(): Promise<EquityPayout[]> {
  const res = await apiRequest<{ payouts: EquityPayout[] }>('/api/admin/equity-payouts');
  return res.payouts;
}

export async function addEquityPayout(data: {
  personId?: string;
  personName: string;
  role: TeamRole;
  payoutType: EquityPayoutType;
  amount: number;
  paymentMethod?: PaymentChannel;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; payout: EquityPayout }> {
  return apiRequest('/api/admin/equity-payouts', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteEquityPayout(id: string): Promise<void> {
  await apiRequest(`/api/admin/equity-payouts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ---------- BUSINESS BANK TRANSFERS (ROZNAMCHA) ----------

export async function fetchBankTransfers(dateKey?: string): Promise<BankTransfer[]> {
  const queryStr = dateKey ? `?dateKey=${encodeURIComponent(dateKey)}` : '';
  const res = await apiRequest<{ transfers: BankTransfer[] }>(`/api/admin/bank-transfers${queryStr}`);
  return res.transfers;
}

export async function addBankTransfer(data: {
  amount: number;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; transfer: BankTransfer }> {
  return apiRequest('/api/admin/bank-transfers', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteBankTransfer(id: string): Promise<void> {
  await apiRequest(`/api/admin/bank-transfers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ---------- LIVE BUSINESS WALLET & TIJORI ----------

export async function fetchLiveWallet(): Promise<LiveWalletSnapshot> {
  const res = await apiRequest<{ wallet: LiveWalletSnapshot }>('/api/admin/wallet');
  return res.wallet;
}

export async function fetchTijoriSnapshot(): Promise<{
  summary: TijoriSummary;
  investmentEntries: InvestmentFundEntry[];
  allahEntries: AllahFundEntry[];
  loans: CapitalLoan[];
  repayments: CapitalRepayment[];
  liveWallet?: LiveWalletSnapshot;
}> {
  return apiRequest('/api/admin/tijori');
}

export async function addInvestmentFundEntry(data: {
  entryType: Extract<InvestmentFundEntryType, 'own_investment' | 'profit_deposit' | 'investment_purchase' | 'withdrawal'>;
  amount: number;
  dateKey: string;
  purpose?: string;
}): Promise<{ ok: boolean; entry: InvestmentFundEntry }> {
  return apiRequest('/api/admin/investment-fund', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteInvestmentFundEntry(id: string): Promise<void> {
  await apiRequest(`/api/admin/investment-fund/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function recordSadqahGiven(data: {
  amount: number;
  paymentMethod?: PaymentChannel;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; entry: AllahFundEntry }> {
  return apiRequest('/api/admin/allah-fund/give', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteAllahFundEntry(id: string): Promise<void> {
  await apiRequest(`/api/admin/allah-fund/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ---------- PESHGI (MID-WEEK ADVANCES) & STAFF SALARY SETTLEMENT ----------

export async function fetchPeshgiAdvances(): Promise<PeshgiAdvance[]> {
  const res = await apiRequest<{ advances: PeshgiAdvance[] }>('/api/admin/peshgi');
  return res.advances;
}

export async function addPeshgiAdvance(data: {
  personId?: string;
  personName: string;
  role: TeamRole;
  partnerSlot?: PartnerSlot;
  amount: number;
  paymentMethod?: PaymentChannel;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; advance: PeshgiAdvance }> {
  return apiRequest('/api/admin/peshgi', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deletePeshgiAdvance(id: string): Promise<void> {
  await apiRequest(`/api/admin/peshgi/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function payStaffSalaryWithPeshgi(data: {
  personId?: string;
  personName: string;
  grossSalary: number;
  paymentMethod?: PaymentChannel;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; payout: EquityPayout; peshgiDeducted: number; netCashPaid: number }> {
  return apiRequest('/api/admin/staff-salary-pay', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

// ---------- UNIFIED CASHBOOK (ROZNAMCHA) & STAFF ATTENDANCE ----------

export async function fetchCashbook(options?: {
  dateKey?: string;
  start?: string;
  end?: string;
  paymentMode?: PaymentChannel | '';
}): Promise<{
  entries: CashbookEntry[];
  cashIn: number;
  cashOut: number;
  netBalance: number;
  liveWallet: LiveWalletSnapshot;
}> {
  const params = new URLSearchParams();
  if (options?.dateKey) params.set('dateKey', options.dateKey);
  if (options?.start) params.set('start', options.start);
  if (options?.end) params.set('end', options.end);
  if (options?.paymentMode) params.set('paymentMode', options.paymentMode);
  const qs = params.toString();
  return apiRequest(`/api/admin/cashbook${qs ? `?${qs}` : ''}`);
}

export async function addManualCashbookEntry(data: {
  direction: CashbookDirection;
  amount: number;
  paymentMode: PaymentChannel;
  category: string;
  dateKey: string;
  partyName?: string;
  note?: string;
  receiptImage?: string;
}): Promise<{ ok: boolean; entry: CashbookEntry }> {
  return apiRequest('/api/admin/cashbook', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteManualCashbookEntry(id: string): Promise<void> {
  await apiRequest(`/api/admin/cashbook/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function fetchStaffAttendance(options?: {
  dateKey?: string;
  month?: string;
  start?: string;
  end?: string;
}): Promise<StaffAttendance[]> {
  const params = new URLSearchParams();
  if (options?.dateKey) params.set('dateKey', options.dateKey);
  if (options?.month) params.set('month', options.month);
  if (options?.start) params.set('start', options.start);
  if (options?.end) params.set('end', options.end);
  const qs = params.toString();
  const res = await apiRequest<{ records: StaffAttendance[] }>(
    `/api/admin/staff-attendance${qs ? `?${qs}` : ''}`
  );
  return res.records ?? [];
}

export async function fetchFullBackupPayload(): Promise<Record<string, unknown>> {
  return apiRequest<Record<string, unknown>>('/api/admin/backup/full');
}

export async function saveStaffAttendance(data: {
  personId: string;
  personName: string;
  dateKey: string;
  status: StaffAttendanceStatus;
  note?: string;
}): Promise<{ ok: boolean; record: StaffAttendance }> {
  return apiRequest('/api/admin/staff-attendance', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

// ---------- TIJORI WORKSPACE (CAPITAL, PARTNERS RUNNING LEDGER, OWNER LOANS / QARZ) ----------

export async function fetchTijoriWorkspace(endDate?: string): Promise<TijoriWorkspaceSnapshot> {
  const q = endDate ? `?endDate=${encodeURIComponent(endDate)}` : '';
  return apiRequest(`/api/admin/tijori-workspace${q}`);
}

export async function createCapitalTransaction(data: {
  personId?: string;
  personName?: string;
  role?: 'owner' | 'partner';
  txType: CapitalTxType;
  amount: number;
  paymentMethod?: PaymentChannel;
  title?: string;
  receiptImageUrl?: string;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; transaction: CapitalTransaction }> {
  return apiRequest('/api/admin/capital-transactions', {
    method: 'POST',
    body: JSON.stringify({ ...data, paymentMethod: 'bank' }),
  });
}

export async function deleteCapitalTransaction(id: string): Promise<void> {
  await apiRequest(`/api/admin/capital-transactions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function createPartnerWithdrawal(data: {
  personId: string;
  personName: string;
  role: 'owner' | 'partner';
  amount: number;
  paymentMethod: PaymentChannel;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; entry: PartnerLedgerEntry }> {
  return apiRequest('/api/admin/partner-withdrawals', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deletePartnerWithdrawal(id: string): Promise<void> {
  await apiRequest(`/api/admin/partner-withdrawals/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function createOwnerLoan(data: {
  lenderName: string;
  phone?: string;
  totalAmount: number;
  depositMode: OwnerLoanDepositMode;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; loan: OwnerLoan }> {
  return apiRequest('/api/admin/owner-loans', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function repayOwnerLoan(
  loanId: string,
  data: {
    amount: number;
    source: OwnerLoanRepaymentSource;
    paymentMethod?: PaymentChannel;
    dateKey: string;
    note?: string;
  }
): Promise<{ ok: boolean; repayment: OwnerLoanRepayment; loan: OwnerLoan }> {
  return apiRequest(`/api/admin/owner-loans/${encodeURIComponent(loanId)}/repay`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteOwnerLoan(loanId: string): Promise<void> {
  await apiRequest(`/api/admin/owner-loans/${encodeURIComponent(loanId)}`, {
    method: 'DELETE',
  });
}

// ---------- FRIDAY HISAB (WEEKLY SETTLEMENT & RUNNING CARRY-FORWARD) ----------

export async function fetchFridayHisab(endDate?: string): Promise<FridayHisabSummary> {
  const q = endDate ? `?endDate=${encodeURIComponent(endDate)}` : '';
  return apiRequest(`/api/admin/friday-hisab${q}`);
}

export async function settleFridayHisab(data: {
  periodEnd: string;
  ownerDisposition?: OwnerSettlementDisposition;
  ownerTakeHome?: number;
  ownerQarzRepayment?: number;
  ownerQarzLoanId?: string;
  ownerQarzPayMode?: PaymentChannel;
  payoutMethod?: PaymentChannel;
  partnerDispositions?: Record<string, 'payout' | 'reinvest' | 'carry_forward'>;
  note?: string;
}): Promise<{
  ok: boolean;
  settlementId: string;
  ownerTakeHome?: number;
  ownerDepositedToFund?: number;
  totalNewInvestmentAddition?: number;
  transferredFromBank?: number;
  transferredFromGalla?: number;
  partner1CarryForward?: number;
  partner2CarryForward?: number;
  summary: FridayHisabSummary;
  workspace?: TijoriWorkspaceSnapshot;
}> {
  return apiRequest('/api/admin/friday-hisab/settle', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function fetchAnalyticsRange(
  startDate: string,
  endDate: string
): Promise<{ days: DailySummary[]; pendingSupplierUdhaar: number; overview?: SalesProfitOverview }> {
  return apiRequest(
    `/api/admin/analytics?start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}`
  );
}

export async function fetchDailySummaries(maxDays = 31): Promise<DailySummary[]> {
  const res = await apiRequest<{ summaries: DailySummary[] }>(
    `/api/admin/daily-summaries?limit=${encodeURIComponent(String(maxDays))}`
  );
  return res.summaries;
}

export async function recomputeAndSaveDailySummary(dateKey: string): Promise<DailySummary> {
  const res = await apiRequest<{ summary: DailySummary }>(
    `/api/admin/daily-summaries/${encodeURIComponent(dateKey)}/recompute`,
    { method: 'POST' }
  );
  return res.summary;
}

// ---------- ADMIN DATA EXPORT & DANGER ZONE RESET ----------

export async function exportCollectionDocs(
  collectionName: string,
  maxDocs = 2000
): Promise<Record<string, unknown>[]> {
  const res = await apiRequest<{ rows: Record<string, unknown>[] }>(
    `/api/admin/export/${encodeURIComponent(collectionName)}?limit=${encodeURIComponent(String(maxDocs))}`
  );
  return res.rows;
}

export async function batchDeleteCollection(
  collectionName: string,
  onProgress?: (deletedInCollection: number) => void
): Promise<{ deleted: number; quotaExceeded: boolean; errorMessage?: string }> {
  try {
    const res = await apiRequest<{ ok: boolean; deleted: number }>(
      `/api/admin/reset/${encodeURIComponent(collectionName)}`,
      { method: 'DELETE' }
    );
    onProgress?.(res.deleted);

    if (collectionName === 'products') {
      writeCache(CACHE_KEYS.PRODUCTS, []);
      try {
        localStorage.removeItem(CACHE_KEYS.PRODUCTS_META);
      } catch {
        // ignore
      }
    } else if (collectionName === 'settings') {
      writeCache(CACHE_KEYS.SETTINGS, DEFAULT_SETTINGS);
    }

    return { deleted: res.deleted, quotaExceeded: false };
  } catch (err) {
    return {
      deleted: 0,
      quotaExceeded: false,
      errorMessage: err instanceof Error ? err.message : `Failed while deleting ${collectionName}.`,
    };
  }
}

export async function resetSupplierBalancesInBatches(): Promise<{
  updated: number;
  quotaExceeded: boolean;
  errorMessage?: string;
}> {
  try {
    const res = await apiRequest<{ ok: boolean; updated: number }>('/api/admin/suppliers/reset-balances', {
      method: 'POST',
    });
    return { updated: res.updated, quotaExceeded: false };
  } catch (err) {
    return {
      updated: 0,
      quotaExceeded: false,
      errorMessage: err instanceof Error ? err.message : 'Failed to reset supplier balances.',
    };
  }
}

// ---------- ADMIN AUTO-BACKUP WEBHOOK (GMAIL / GOOGLE DRIVE VIA APPS SCRIPT) ----------

export async function fetchBackupWebhookConfig(): Promise<{ webhookUrl: string }> {
  return apiRequest('/api/admin/backup/config');
}

export async function saveBackupWebhookConfig(webhookUrl: string): Promise<{ ok: boolean; webhookUrl: string }> {
  return apiRequest('/api/admin/backup/config', {
    method: 'PUT',
    body: JSON.stringify({ webhookUrl }),
  });
}

export async function sendBackupNow(
  webhookUrl?: string
): Promise<{ ok: boolean; status: number; sentAt: string; summary: Record<string, number> }> {
  return apiRequest('/api/admin/backup/send', {
    method: 'POST',
    body: JSON.stringify(webhookUrl !== undefined ? { webhookUrl } : {}),
  });
}

// ---------- CUSTOMER REVIEWS & ADMIN REPLIES ----------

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

export async function fetchAdminReviews(): Promise<ReviewsResponse<AdminReview>> {
  return apiRequest<ReviewsResponse<AdminReview>>('/api/admin/reviews');
}

export async function replyToAdminReview(
  reviewId: string,
  reply: string
): Promise<{ review: AdminReview }> {
  return apiRequest<{ review: AdminReview }>(
    `/api/admin/reviews/${encodeURIComponent(reviewId)}/reply`,
    {
      method: 'POST',
      body: JSON.stringify({ reply }),
    }
  );
}

export async function deleteAdminReview(reviewId: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/api/admin/reviews/${encodeURIComponent(reviewId)}`, {
    method: 'DELETE',
  });
}

// ---------- REFUNDS & RETURNS (KHATA) ----------

export async function fetchRefunds(): Promise<RefundRecord[]> {
  const res = await apiRequest<{ refunds: RefundRecord[] }>('/api/admin/refunds');
  return res.refunds ?? [];
}

export async function createRefund(data: {
  orderId?: string;
  orderNumber?: string;
  customerName: string;
  customerPhone?: string;
  amount: number;
  refundMode: RefundMode;
  reason?: string;
  dateKey?: string;
}): Promise<{ ok: boolean; refund: RefundRecord }> {
  return apiRequest('/api/admin/refunds', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteRefund(id: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/admin/refunds/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ---------- ADMIN ACTIVITY / AUDIT LOG ----------

export async function fetchAuditLogs(opts?: {
  limit?: number;
  entityType?: string;
}): Promise<AuditLogEntry[]> {
  const params = new URLSearchParams();
  if (opts?.limit) params.set('limit', String(opts.limit));
  if (opts?.entityType) params.set('entityType', opts.entityType);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiRequest<{ logs: AuditLogEntry[] }>(`/api/admin/audit-log${qs}`);
  return res.logs ?? [];
}

// ---------- SITE HEALTH, TELEMETRY BEACON & 8 PM WATCHDOG REPORTER ----------

const TELEMETRY_SESSION_KEY = 'tokra_telemetry_beacon_sent_v1';

export function sendSessionTelemetryBeacon(viewedProductIds: string[] = []): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.sessionStorage.getItem(TELEMETRY_SESSION_KEY) === '1') return;
    window.sessionStorage.setItem(TELEMETRY_SESSION_KEY, '1');
  } catch {
    // If sessionStorage is blocked in private mode, still send at most once via module flag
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
    body: JSON.stringify({
      ...(loadTimeMs !== undefined ? { loadTimeMs } : {}),
      viewedProductIds: cleanIds,
    }),
    keepalive: true,
  }).catch(() => {
    // Best-effort passive telemetry — never disturb customer shopping
  });
}

export async function fetchWatchdogReport(forceFresh = false): Promise<WatchdogReportPayload> {
  const qs = forceFresh ? '?fresh=1' : '';
  return apiRequest<WatchdogReportPayload>(`/api/admin/watchdog-report${qs}`);
}

export async function sendWatchdogReportNow(): Promise<{
  ok: boolean;
  delivery: WatchdogDispatchStatus;
  report: WatchdogReportPayload;
}> {
  return apiRequest('/api/admin/watchdog-report/send', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function fetchSiteHealthPing(): Promise<{
  status: 'ok' | 'degraded';
  db_ok: boolean;
  latency_ms: number;
  timestamp: string;
}> {
  const res = await fetch('/api/health', { cache: 'no-store' });
  const data = (await res.json()) as {
    status: 'ok' | 'degraded';
    db_ok: boolean;
    latency_ms: number;
    timestamp: string;
  };
  return data;
}

export async function fetchSecurityControls(): Promise<SiteSecurityControls> {
  return apiRequest<SiteSecurityControls>('/api/admin/security-controls');
}

export async function saveSecurityControls(
  controls: Partial<SiteSecurityControls>
): Promise<{ ok: boolean; controls: SiteSecurityControls }> {
  return apiRequest('/api/admin/security-controls', {
    method: 'PUT',
    body: JSON.stringify(controls),
  });
}

export async function revokeAllAdminSessions(): Promise<{
  ok: boolean;
  token: string;
  user: { uid: string; username: string; email: string; role: 'admin' };
  revokedOtherSessions: boolean;
}> {
  const res = await apiRequest<{
    ok: boolean;
    token: string;
    user: { uid: string; username: string; email: string; role: 'admin' };
    revokedOtherSessions: boolean;
  }>('/api/admin/sessions/revoke-all', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  if (res.token && res.user) {
    setApiAuthSession({ token: res.token, user: res.user });
  }
  return res;
}

export async function clearWatchdogSecurityLogsApi(): Promise<{ ok: boolean; deleted: number }> {
  return apiRequest('/api/admin/watchdog-logs', {
    method: 'DELETE',
  });
}

export async function runWatchdogSystemDiagnostic(): Promise<{
  ok: boolean;
  ranAt: string;
  report: WatchdogReportPayload;
}> {
  return apiRequest('/api/admin/watchdog-diagnostics', {
    method: 'POST',
    body: JSON.stringify({}),
  });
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

export async function adminResolveOrderCancelRequest(
  orderId: string,
  cancelAction: 'approve' | 'keep'
): Promise<void> {
  await apiRequest(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ cancelAction }),
  });
}

export async function toggleCustomerBlocked(
  customerId: string,
  blocked: boolean,
  reason = ''
): Promise<{ ok: boolean; blocked: boolean; blockedReason: string }> {
  return apiRequest(`/api/admin/customers/${encodeURIComponent(customerId)}/block`, {
    method: 'PATCH',
    body: JSON.stringify({ blocked, reason }),
  });
}

export async function fetchCustomerOrdersByAdmin(customerId: string): Promise<Order[]> {
  const res = await apiRequest<{ orders: Order[] }>(
    `/api/admin/customers/${encodeURIComponent(customerId)}/orders`
  );
  return res.orders ?? [];
}

export async function toggleAdminReviewFeatured(
  reviewId: string,
  featured: boolean
): Promise<{ review: AdminReview }> {
  return apiRequest(`/api/admin/reviews/${encodeURIComponent(reviewId)}/feature`, {
    method: 'PATCH',
    body: JSON.stringify({ featured }),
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

// ---------- HIDDEN OWNER VAULT RECOVERY ----------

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
