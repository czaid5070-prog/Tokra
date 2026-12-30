// Admin-only API helpers (imported exclusively by lazy-loaded AdminPanel & admin sub-modules)
import { DEFAULT_SETTINGS } from '../data/seedData';
import type {
  AdminReview,
  ArchivedOrdersDay,
  AuditLogEntry,
  BusinessSettings,
  Customer,
  DailySummary,
  Order,
  OrderStatus,
  Product,
  ReviewsResponse,
  Rider,
  RiderCashSettlement,
  SalesProfitOverview,
  SiteSecurityControls,
  WatchdogDispatchStatus,
  WatchdogReportPayload,
} from '../types';
import {
  CACHE_KEYS,
  apiRequest,
  getCachedProducts,
  writeCache,
  type AuthUser,
} from './apiService';

// ---------- ADMIN ACCOUNT ----------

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
}): Promise<{ ok: boolean; token?: string; user: AuthUser; recoveryCodes?: string[] }> {
  return apiRequest('/api/admin/account', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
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

// ---------- ADMIN ORDERS ----------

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

export async function adminResolveOrderCancelRequest(
  orderId: string,
  cancelAction: 'approve' | 'keep'
): Promise<void> {
  await apiRequest(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ cancelAction }),
  });
}

// ---------- ADMIN RIDERS & SETTLEMENTS ----------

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

// ---------- ADMIN CUSTOMERS ----------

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

// ---------- ADMIN ANALYTICS & DAILY SUMMARIES ----------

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

// ---------- ADMIN DATA EXPORT, BACKUP & DANGER ZONE RESET ----------

export async function fetchFullBackupPayload(): Promise<Record<string, unknown>> {
  return apiRequest<Record<string, unknown>>('/api/admin/backup/full');
}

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

// ---------- ADMIN REVIEWS ----------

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

export async function toggleAdminReviewFeatured(
  reviewId: string,
  featured: boolean
): Promise<{ review: AdminReview }> {
  return apiRequest(`/api/admin/reviews/${encodeURIComponent(reviewId)}/feature`, {
    method: 'PATCH',
    body: JSON.stringify({ featured }),
  });
}

// ---------- ADMIN AUDIT LOG, WATCHDOG & SECURITY CONTROLS ----------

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
  const res = await fetch('/api/health', { cache: 'no-store', credentials: 'same-origin' });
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
  token?: string;
  user: { uid: string; username: string; email: string; role: 'admin' };
  revokedOtherSessions: boolean;
}> {
  return apiRequest('/api/admin/sessions/revoke-all', {
    method: 'POST',
    body: JSON.stringify({}),
  });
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
