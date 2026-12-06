// v3 - Cloudflare D1 / Worker API client
import { DEFAULT_SETTINGS } from '../data/seedData';
import type {
  BusinessSettings,
  Colony,
  Customer,
  CustomerCredit,
  DailySummary,
  Expense,
  Order,
  OrderStatus,
  Product,
  Purchase,
  Rider,
  SubAdmin,
  Supplier,
  SupplierPayment,
} from '../types';

const LEGACY_CACHE_KEYS = [
  'tazasabzi_products_cache_v1',
  'tazasabzi_colonies_cache_v1',
  'tazasabzi_settings_cache_v1',
  'tazasabzi_customer_profile_v1',
];

const CACHE_KEYS = {
  PRODUCTS: 'tazasabzi_products_cache_v2',
  PRODUCTS_META: 'tazasabzi_products_meta_v1',
  COLONIES: 'tazasabzi_colonies_cache_v2',
  SETTINGS: 'tazasabzi_settings_cache_v2',
};

if (typeof window !== 'undefined') {
  try {
    for (const oldKey of LEGACY_CACHE_KEYS) {
      localStorage.removeItem(oldKey);
    }
  } catch {
    // ignore storage access issues
  }
}

export const STAFF_IDLE_TIMEOUT_MS = 60 * 60 * 1000; // 1 hour (60 minutes)
const STAFF_SESSION_KEY = 'tazasabzi_staff_session_v1';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export interface AuthUser {
  uid: string;
  username: string;
  email: string;
  role: 'admin' | 'sub_admin' | 'rider';
}

interface StoredStaffSession {
  token: string;
  lastActivity: number;
  user?: AuthUser;
  riderProfile?: Rider | null;
  subAdminProfile?: SubAdmin | null;
}

function decodeTokenUserFallback(token: string): AuthUser | undefined {
  try {
    const payloadB64 = token.split('.')[0];
    if (!payloadB64) return undefined;
    const padded = payloadB64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((payloadB64.length + 3) % 4);
    const json = atob(padded);
    const parsed = JSON.parse(json) as { uid?: string; username?: string; email?: string; role?: string };
    const uname = typeof parsed?.username === 'string' && parsed.username
      ? parsed.username
      : typeof parsed?.email === 'string'
      ? parsed.email
      : '';
    if (
      parsed &&
      typeof parsed.uid === 'string' &&
      uname &&
      (parsed.role === 'admin' || parsed.role === 'sub_admin' || parsed.role === 'rider')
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

function readStoredSession(): StoredStaffSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STAFF_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredStaffSession>;
    if (!parsed || typeof parsed.token !== 'string' || typeof parsed.lastActivity !== 'number') {
      localStorage.removeItem(STAFF_SESSION_KEY);
      return null;
    }
    return {
      token: parsed.token,
      lastActivity: parsed.lastActivity,
      user: parsed.user ?? decodeTokenUserFallback(parsed.token),
      riderProfile: parsed.riderProfile ?? null,
      subAdminProfile: parsed.subAdminProfile ?? null,
    };
  } catch {
    return null;
  }
}

function writeStoredSession(session: StoredStaffSession | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!session) {
      localStorage.removeItem(STAFF_SESSION_KEY);
    } else {
      localStorage.setItem(STAFF_SESSION_KEY, JSON.stringify(session));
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
    subAdminProfile?: SubAdmin | null;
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
      subAdminProfile: session.subAdminProfile !== undefined ? session.subAdminProfile : existing?.subAdminProfile ?? null,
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
  if (Date.now() - stored.lastActivity >= STAFF_IDLE_TIMEOUT_MS) {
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
    if (Date.now() - stored.lastActivity >= STAFF_IDLE_TIMEOUT_MS) {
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
  subAdminProfile?: SubAdmin | null;
} | null {
  const stored = readStoredSession();
  if (!stored) return null;
  const expired = Date.now() - stored.lastActivity >= STAFF_IDLE_TIMEOUT_MS;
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
    subAdminProfile: existing?.subAdminProfile ?? null,
  });
}

export function getStaffSessionStorageKey(): string {
  return STAFF_SESSION_KEY;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const activeToken = getApiAuthToken();
  if (activeToken) {
    headers.set('Authorization', `Bearer ${activeToken}`);
  }

  const res = await fetch(path, { ...init, headers, cache: 'no-store' });
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const errMsg =
      payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : `Request failed (${res.status})`;
    throw new ApiError(errMsg, res.status);
  }

  // Keep 1-hour idle timer fresh on successful authenticated API activity
  if (activeToken && !path.startsWith('/api/auth/')) {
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
    localStorage.removeItem(CACHE_KEYS.COLONIES);
    localStorage.removeItem(CACHE_KEYS.SETTINGS);
  } catch {
    // ignore
  }
}

export function hasCachedProducts(): boolean {
  return readCache<Product[]>(CACHE_KEYS.PRODUCTS) !== null;
}

export function hasCachedColonies(): boolean {
  return readCache<Colony[]>(CACHE_KEYS.COLONIES) !== null;
}

export function getCachedProducts(): Product[] {
  return readCache<Product[]>(CACHE_KEYS.PRODUCTS) ?? [];
}

export function getCachedColonies(): Colony[] {
  return readCache<Colony[]>(CACHE_KEYS.COLONIES) ?? [];
}

export function getCachedSettings(): BusinessSettings {
  const cached = readCache<Partial<BusinessSettings>>(CACHE_KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...(cached ?? {}) };
}

// ---------- AUTHENTICATION ----------

export async function fetchAuthStatus(): Promise<{
  adminConfigured: boolean;
  mode: string;
  defaultUsername?: string;
}> {
  return apiRequest('/api/auth/status');
}

export async function setupFirstAdmin(
  username: string,
  password: string
): Promise<{ token: string; user: AuthUser }> {
  return apiRequest('/api/auth/setup-admin', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export async function loginStaff(
  username: string,
  password: string
): Promise<{ token: string; user: AuthUser; riderProfile?: Rider | null; subAdminProfile?: SubAdmin | null }> {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export async function fetchMainAdminAccount(): Promise<{
  username: string;
  source: string;
  updatedAt: string | null;
}> {
  return apiRequest('/api/admin/account');
}

export async function updateMainAdminAccount(data: {
  currentPassword: string;
  newUsername?: string;
  newPassword?: string;
}): Promise<{ ok: boolean; token: string; user: AuthUser }> {
  return apiRequest('/api/admin/account', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function fetchCurrentStaff(): Promise<{
  token?: string;
  user: AuthUser;
  riderProfile: Rider | null;
  subAdminProfile?: SubAdmin | null;
}> {
  return apiRequest('/api/auth/me');
}

export async function refreshStaffSession(): Promise<{
  token: string;
  user: AuthUser;
  riderProfile: Rider | null;
  subAdminProfile?: SubAdmin | null;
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
    const res = await fetch(url, {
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
  } catch (err) {
    console.warn('Using cached products:', err);
    return { products: getCachedProducts(), fromServer: false };
  }
}

export async function fetchColonies(): Promise<{ colonies: Colony[]; fromServer: boolean }> {
  try {
    const res = await apiRequest<{ colonies: Colony[] }>('/api/colonies');
    writeCache(CACHE_KEYS.COLONIES, res.colonies);
    return { colonies: res.colonies, fromServer: true };
  } catch (err) {
    console.warn('Using cached colonies:', err);
    return { colonies: getCachedColonies(), fromServer: false };
  }
}

export async function fetchBusinessSettings(): Promise<BusinessSettings> {
  try {
    const res = await apiRequest<{ settings: BusinessSettings }>('/api/settings');
    const settings: BusinessSettings = { ...DEFAULT_SETTINGS, ...res.settings };
    writeCache(CACHE_KEYS.SETTINGS, settings);
    return settings;
  } catch {
    return getCachedSettings();
  }
}

// ---------- CUSTOMER ORDERING & TRACKING ----------

export async function createOrder(
  orderId: string,
  payload: Omit<Order, 'id' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  await apiRequest('/api/orders', {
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

// ---------- ADMIN PRODUCTS & COLONIES ----------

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

export async function saveColony(
  id: string,
  data: Omit<Colony, 'id' | 'createdAt'>,
  _isNew?: boolean
): Promise<void> {
  await apiRequest(`/api/admin/colonies/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  const cached = getCachedColonies();
  const idx = cached.findIndex((c) => c.id === id);
  const nextItem: Colony = { id, ...data };
  const nextList = idx >= 0 ? cached.map((c) => (c.id === id ? nextItem : c)) : [...cached, nextItem];
  writeCache(CACHE_KEYS.COLONIES, nextList);
}

export async function deleteColony(id: string): Promise<void> {
  await apiRequest(`/api/admin/colonies/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const cached = getCachedColonies().filter((c) => c.id !== id);
  writeCache(CACHE_KEYS.COLONIES, cached);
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
  colonySlug?: string;
  status?: OrderStatus | 'all';
  pageSize?: number;
  offset?: number;
}): Promise<{ orders: Order[]; nextOffset: number; hasMore: boolean }> {
  const params = new URLSearchParams();
  if (options.dateKey) params.set('dateKey', options.dateKey);
  if (options.colonySlug && options.colonySlug !== 'all') params.set('colonySlug', options.colonySlug);
  if (options.status && options.status !== 'all') params.set('status', options.status);
  params.set('limit', String(options.pageSize ?? 25));
  params.set('offset', String(options.offset ?? 0));

  return apiRequest(`/api/admin/orders?${params.toString()}`);
}

export async function fetchOrdersByDate(dateKey: string): Promise<Order[]> {
  const res = await fetchOrdersPage({ dateKey, pageSize: 200, offset: 0 });
  return res.orders;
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

export async function fetchActiveRidersList(): Promise<{ uid: string; name: string; username?: string; active: boolean }[]> {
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

// ---------- SUB-ADMINS / STAFF (MAIN ADMIN ONLY) ----------

export async function fetchSubAdmins(): Promise<SubAdmin[]> {
  const res = await apiRequest<{ subAdmins: SubAdmin[] }>('/api/admin/sub-admins');
  return res.subAdmins;
}

export async function createSubAdminAccount(data: {
  name: string;
  username: string;
  password: string;
  phone?: string;
}): Promise<string> {
  const res = await apiRequest<{ ok: boolean; uid: string }>('/api/admin/sub-admins', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return res.uid;
}

export async function updateSubAdminAccount(
  uid: string,
  data: {
    name?: string;
    username?: string;
    phone?: string;
    password?: string;
    active?: boolean;
  }
): Promise<void> {
  await apiRequest(`/api/admin/sub-admins/${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export async function toggleSubAdminActive(uid: string, active: boolean): Promise<void> {
  await updateSubAdminAccount(uid, { active });
}

export async function resetSubAdminPassword(uid: string, password: string): Promise<void> {
  await updateSubAdminAccount(uid, { password });
}

export async function deleteSubAdminAccount(uid: string): Promise<void> {
  await apiRequest(`/api/admin/sub-admins/${encodeURIComponent(uid)}`, {
    method: 'DELETE',
  });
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

export async function fetchPurchasesByDate(dateKey: string): Promise<Purchase[]> {
  const res = await apiRequest<{ purchases: Purchase[] }>(
    `/api/admin/purchases?dateKey=${encodeURIComponent(dateKey)}`
  );
  return res.purchases;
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
  _supplier?: Supplier
): Promise<void> {
  await apiRequest('/api/admin/supplier-payments', {
    method: 'POST',
    body: JSON.stringify({ id: paymentId, payment }),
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
    } else if (collectionName === 'colonies') {
      writeCache(CACHE_KEYS.COLONIES, []);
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
