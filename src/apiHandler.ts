import { DEFAULT_SETTINGS, normalizeCategoryAvailability } from './data/defaultSettings';
import {
  dispatchPushToTargets,
  hasVapidConfig,
  isSafePushEndpoint,
} from './api/webPush';
import {
  calculatePackLineTotal,
  formatPackShortLabel,
  isValidPackMultiplier,
  isValidSteppedQty,
  normalizeProductUnit,
} from './utils/packSizes';
import type {
  AdminReview,
  AllahFundEntry,
  AllahFundEntryType,
  ArchivedOrdersDay,
  AttendanceStatus,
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
  DeliverySlot,
  EquityPayout,
  EquityPayoutType,
  Expense,
  ExpenseCategory,
  FridayHisabSummary,
  FridaySettlement,
  InvestmentFundEntry,
  InvestmentFundEntryType,
  LiveWalletSnapshot,
  OnlinePaymentMode,
  Order,
  OrderItem,
  OrderStatus,
  OwnerLoan,
  OwnerLoanDepositMode,
  OwnerLoanRepayment,
  OwnerLoanRepaymentSource,
  OwnerSettlementDisposition,
  PartnerAccountSummary,
  PartnerLedgerEntry,
  PartnerLedgerEntryType,
  PartnerSlot,
  PartnerStatus,
  PaymentChannel,
  PaymentCollectedMethod,
  PaymentMethod,
  PaymentStatus,
  PersonCapitalSummary,
  PeshgiAdvance,
  Product,
  ProductCategory,
  ProductUnit,
  Purchase,
  QarzFundingSource,
  Rider,
  RiderCashSettlement,
  SalesChannel,
  StaffAttendance,
  StaffPartner,
  StaffPayCycle,
  Supplier,
  SupplierPayment,
  TeamPayType,
  TeamRole,
  TijoriSummary,
  TijoriWorkspaceSnapshot,
  UdhaarChannel,
  WatchdogDispatchStatus,
  WatchdogReportPayload,
} from './types';
import {
  buildPartnerRunningLedger,
  calculateFridayCashFlowTransfer,
  calculateFridaySplit,
  calculateLiveWalletSnapshot,
  calculatePartnerCarryForwardSettlement,
  calculateSalesProfitOverview,
  calculateTijoriSummary,
  computeCapitalSummary,
  computeCategorySalesBreakdown,
  computeChannelComparison,
  computeItemWiseProfit,
  computeReviewSummary,
  getNextDateKey,
  getTodayDateKey,
  getYesterdayDateKey,
  isUrgentSlotAvailablePkt,
  isWithinArifwalaDeliveryZone,
  normalizeCustomerKhataKey,
  normalizePakistaniPhone,
  sanitizePhone,
} from './utils/calculations';
import {
  extractRequestGeo,
  getExternalTimeoutSignal,
  isAuthTokenRevoked,
  isProductionRuntime,
  isSafeImageUrl,
  resolveClientIp,
  revokeAuthToken,
  validateAdminPassword,
  validateUserPassword,
  verifyTurnstileIfConfigured,
} from './api/security';
import { listAuditLogs, recordAuditLog } from './api/audit';
import { handleAdminRefundRoutes } from './api/routes/refunds';
import {
  clearWatchdogSecurityLogs,
  compileWatchdogReport,
  dispatchWatchdogReport,
  maskEmailForDisplay,
  normalizeEndpointRoute,
  pruneWatchdogTables,
  recordApiRequestMetrics,
  recordRateLimitBlockEvent,
  recordSecurityAuditEvent,
  recordTelemetryBeacon,
  sanitizeSecurityText,
} from './api/watchdog';

export interface D1ResultLike<T = Record<string, unknown>> {
  results?: T[];
  success: boolean;
  meta?: {
    changes?: number;
  };
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<D1ResultLike<T>>;
  all<T = Record<string, unknown>>(): Promise<D1ResultLike<T>>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = unknown>(statements: D1PreparedStatementLike[]): Promise<D1ResultLike<T>[]>;
}

export interface WorkerEnv {
  DB: D1DatabaseLike;
  ADMIN_USERNAME?: string;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  ADMIN_ALERT_EMAIL?: string;
  SESSION_SECRET?: string;
  ADMIN_RECOVERY_SECRET?: string;
  SETUP_SECRET?: string;
  TURNSTILE_SECRET_KEY?: string;
  BREVO_API_KEY?: string;
  BREVO_FROM_EMAIL?: string;
  BREVO_FROM_NAME?: string;
  DISCORD_WEBHOOK_URL?: string;
  UPTIMEROBOT_API_KEY?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  ENVIRONMENT?: string;
  NODE_ENV?: string;
}

export interface AuthTokenPayload {
  uid: string;
  username: string;
  email: string;
  role: 'admin' | 'rider' | 'customer';
  exp: number;
  tv?: number;
  jti?: string;
}

interface HashedRecoveryCode {
  salt: string;
  hash: string;
  used: boolean;
  usedAt?: string;
}

interface SchemaCapabilities {
  ordersHasLegacyColonyCols: boolean;
  customersHasLegacyColonyCol: boolean;
}

interface CompactArchivedOrder {
  id: string;
  n: string; // orderNumber
  cid?: string; // customerId
  cn: string; // customerName
  cp: string; // customerPhone
  h: string; // houseNo
  sl: DeliverySlot; // deliverySlot
  dd: string; // deliveryDate
  nt?: string; // note
  it: OrderItem[]; // items
  sub: number; // subtotal
  df: number; // deliveryFee
  uf: number; // urgentFee
  t: number; // total
  pm: PaymentMethod; // paymentMethod
  pcm?: PaymentCollectedMethod; // paymentCollectedMethod
  ps: PaymentStatus; // paymentStatus
  u: 0 | 1; // isUrgent
  st: OrderStatus; // status
  rid?: string; // riderId
  rn?: string; // riderName
  dk: string; // dateKey
  ca?: string; // createdAt
}

// Ephemeral fallback signing key used ONLY in local development / unit tests when SESSION_SECRET is unset
let ephemeralSecretHex: string | null = null;

// Per-database migration tracking (WeakSet so fresh test DBs always run migrations cleanly)
const migratedDbs = new WeakMap<D1DatabaseLike, SchemaCapabilities>();
const lastArchiveRunByDb = new WeakMap<D1DatabaseLike, number>();

const ARCHIVE_CHECK_INTERVAL_MS = 10 * 60 * 1000; // Check archival at most once per 10 minutes per isolate
const USERNAME_REGEX = /^[a-z0-9_.-]{3,50}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_REGEX = /^03\d{9}$/;
const ORDER_ID_REGEX = /^ord_[A-Za-z0-9_-]{18,64}$/;
const ORDER_NUMBER_REGEX = /^[A-Za-z0-9-]{4,24}$/;
const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_PRODUCT_CATEGORIES = new Set<ProductCategory>([
  'everyday',
  'leafy',
  'root',
  'herbs',
  'seasonal',
  'fruits',
  'meat',
  'dairy_eggs',
]);
const VALID_PRODUCT_UNITS = new Set<ProductUnit>(['kg', 'dozen', 'bunch', 'litre', 'piece']);
const VALID_EXPENSE_CATEGORIES = new Set<ExpenseCategory>([
  'phadi_kiraya',
  'mazdoori',
  'petrol',
  'packing',
  'dukaan_bill',
  'rider_salary',
  'mobile_load',
  'other',
]);
const VALID_ORDER_STATUSES = new Set<OrderStatus>(['pending', 'confirmed', 'delivered', 'failed', 'cancelled']);
const VALID_PAYMENT_METHODS = new Set<PaymentMethod>(['cod', 'online_on_delivery']);
const VALID_PAYMENT_STATUSES = new Set<PaymentStatus>(['pending', 'pending_verification', 'paid', 'credit']);
const VALID_DELIVERY_SLOTS = new Set<DeliverySlot>(['morning', 'evening', 'urgent']);
const VALID_SALES_CHANNELS = new Set<SalesChannel>(['offline_dukaan', 'mandi_phadi']);
const VALID_UDHAAR_CHANNELS = new Set<UdhaarChannel>(['offline_dukaan', 'mandi_phadi', 'online']);
const VALID_CAPITAL_ENTRY_TYPES = new Set<CapitalEntryType>(['own_capital', 'borrowed_loan']);
const VALID_TEAM_ROLES = new Set<TeamRole>(['staff', 'partner', 'owner']);
const VALID_TEAM_PAY_TYPES = new Set<TeamPayType>(['fixed_salary', 'profit_share', 'owner_drawing']);
const VALID_EQUITY_PAYOUT_TYPES = new Set<EquityPayoutType>(['salary', 'profit_share', 'owner_drawing']);
const VALID_STAFF_PAY_CYCLES = new Set<StaffPayCycle>(['daily', 'weekly', 'monthly']);
const VALID_PARTNER_STATUSES = new Set<PartnerStatus>(['active', 'inactive']);
const VALID_PARTNER_SLOTS = new Set<PartnerSlot>(['partner_1', 'partner_2', '']);
const VALID_INVESTMENT_ENTRY_TYPES = new Set<InvestmentFundEntryType>([
  'own_investment',
  'profit_deposit',
  'friday_allocation',
  'investment_purchase',
  'withdrawal',
]);
const VALID_QARZ_FUNDING_SOURCES = new Set<QarzFundingSource>(['galla', 'owner_profit', 'investment_fund']);

function normalizePaymentChannel(raw: unknown): PaymentChannel {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'bank' || v === 'online_bank' || v === 'jazzcash' || v === 'easypaisa') return 'bank';
  return 'cash';
}

function normalizePaymentCollectedMethod(raw: unknown): PaymentCollectedMethod {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'cash' || v === 'online_bank' || v === 'udhaar') {
    return v;
  }
  if (v === 'bank' || v === 'jazzcash' || v === 'easypaisa') {
    return 'online_bank';
  }
  return '';
}

function buildUpsertCashbookStmt(
  db: D1DatabaseLike,
  entry: {
    refId: string;
    dateKey: string;
    direction: CashbookDirection;
    amount: number;
    paymentMode: PaymentChannel;
    category: string;
    sourceType: string;
    sourceId: string;
    partyName?: string;
    note?: string;
    receiptImage?: string;
  }
): D1PreparedStatementLike {
  const id = `cb_${entry.refId}`.slice(0, 110);
  const sourceType = String(entry.sourceType || 'manual').slice(0, 40);
  const storedReceipt = sourceType === 'manual' ? String(entry.receiptImage || '').trim() : '';
  return db
    .prepare(
      `INSERT INTO cashbook_entries (
         id, ref_id, date_key, direction, amount, payment_mode,
         category, source_type, source_id, party_name, note, receipt_image, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(ref_id) DO UPDATE SET
         date_key = excluded.date_key,
         direction = excluded.direction,
         amount = excluded.amount,
         payment_mode = excluded.payment_mode,
         category = excluded.category,
         party_name = excluded.party_name,
         note = excluded.note,
         receipt_image = excluded.receipt_image`
    )
    .bind(
      id,
      entry.refId.slice(0, 100),
      entry.dateKey,
      entry.direction,
      Math.max(0, Math.round(entry.amount)),
      normalizePaymentChannel(entry.paymentMode),
      String(entry.category || 'other').slice(0, 60),
      sourceType,
      String(entry.sourceId || '').slice(0, 100),
      String(entry.partyName || '').trim().slice(0, 120),
      String(entry.note || '').trim().slice(0, 300),
      storedReceipt
    );
}

function buildDeleteCashbookStmt(db: D1DatabaseLike, refId: string): D1PreparedStatementLike {
  return db.prepare('DELETE FROM cashbook_entries WHERE ref_id = ?').bind(refId.slice(0, 100));
}

const SESSION_TOKEN_TTL_MS = 75 * 60 * 1000; // 75m ceiling for 60m Admin idle timeout + sliding refresh
const RIDER_SESSION_TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12h shift duration for active riders
const CUSTOMER_SESSION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24h persistent customer shopping session
const PUBLIC_JSON_MAX_BYTES = 64 * 1024;
const AUTH_JSON_MAX_BYTES = 16 * 1024;
const ADMIN_JSON_MAX_BYTES = 1536 * 1024; // 1.5 MB ceiling to accommodate compressed document receipts
const MAX_IMAGE_DATA_LEN = 450_000; // ~320 KB binary (product / logo / QR)
const MAX_DOCUMENT_IMAGE_DATA_LEN = 880_000; // ~640 KB binary (Khata bills, receipts, rider CNIC/license)

function turnstileErrorResponse(check: { error?: string; retryable?: boolean; errorCode?: string }): Response {
  return jsonResponse(
    {
      error: check.error || 'Security verification failed.',
      ...(check.retryable ? { code: 'TURNSTILE_RETRY', retryable: true } : { code: 'TURNSTILE_FAILED', retryable: false }),
      ...(check.errorCode ? { turnstileErrorCode: check.errorCode } : {}),
    },
    400
  );
}

interface PublicCacheEntry {
  etag: string;
  bodyJson: string;
  expiresAt: number;
}
const PUBLIC_CACHE_TTL_MS = 120_000; // 2m isolate memory cache
const PUBLIC_CACHE_CONTROL = 'public, max-age=120, s-maxage=300, stale-while-revalidate=600';
const PUBLIC_CDN_CACHE_CONTROL = 'public, max-age=300, stale-while-revalidate=600';

// Per-DB memory caches so different test DB instances never bleed cached payloads
const productsMemoryCacheByDb = new WeakMap<D1DatabaseLike, PublicCacheEntry>();
const settingsMemoryCacheByDb = new WeakMap<D1DatabaseLike, PublicCacheEntry>();

function normalizeUsername(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function normalizeEmail(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function getEnvAdminUsername(env: WorkerEnv): string {
  const raw = env.ADMIN_USERNAME?.trim() || env.ADMIN_EMAIL?.trim() || 'admintokra';
  return raw.toLowerCase();
}

async function sendBrevoOtpEmail(
  env: WorkerEnv,
  targetEmail: string,
  otp: string
): Promise<boolean> {
  const brevoKey = (env.BREVO_API_KEY ?? '').trim();
  const fromEmail = (env.BREVO_FROM_EMAIL ?? '').trim();
  const fromName = (env.BREVO_FROM_NAME ?? '').trim() || 'Tokra Fresh';

  if (!brevoKey || !fromEmail) {
    console.error(
      `[Brevo OTP] Skipping email delivery: missing env config (hasApiKey=${Boolean(brevoKey)}, hasFromEmail=${Boolean(fromEmail)}).`
    );
    return false;
  }

  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': brevoKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        sender: { name: fromName, email: fromEmail },
        to: [{ email: targetEmail }],
        subject: 'Tokra Account Recovery Code',
        htmlContent: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:520px;margin:0 auto;background:#F8F6F0;color:#1E2420;padding:28px 22px;border:1px solid #E4DFD3;border-radius:12px;"><div style="text-align:center;padding-bottom:16px;border-bottom:1px solid #E4DFD3;margin-bottom:20px;"><img src="https://tokra.arifwala.workers.dev/tokra-icon.png" alt="Tokra" width="52" height="52" style="display:block;margin:0 auto;width:52px;height:52px;object-fit:contain;" /><div style="margin-top:8px;font-size:18px;font-weight:800;color:#1E2420;">Tokra</div><div style="font-size:10px;font-weight:700;letter-spacing:0.22em;color:#2E7D32;">FRESH &amp; CLEAN</div></div><p style="margin:0 0 12px;font-size:14px;color:#1E2420;">Your Tokra verification code is:</p><div style="margin:14px 0 18px;text-align:center;padding:14px;background:#EBF2EC;border:1px solid #E4DFD3;border-radius:10px;"><strong style="font-size:26px;letter-spacing:5px;color:#2E7D32;">${otp}</strong></div><p style="margin:0;font-size:12px;color:#5B635D;line-height:1.55;">This code expires in 15 minutes. If you did not request this, you can safely ignore this email.</p></div>`,
        textContent: `Your Tokra verification code is: ${otp}. It expires in 15 minutes.`,
      }),
      signal: getExternalTimeoutSignal(),
    });

    if (!res.ok) {
      let errCode = '';
      try {
        const parsed = (await res.json()) as { code?: unknown };
        if (typeof parsed?.code === 'string' && parsed.code.trim()) {
          errCode = ` (${parsed.code.trim().slice(0, 40)})`;
        }
      } catch {
        // omit raw body to prevent accidental PII/token leakage in logs
      }
      console.error(`[Brevo OTP] Brevo API returned HTTP ${res.status}${errCode}`);
      return false;
    }
    return true;
  } catch (err) {
    const safeName = err instanceof Error ? err.name : 'Error';
    const safeMsg = (err instanceof Error ? err.message : String(err)).slice(0, 120);
    console.error(`[Brevo OTP] Network error calling Brevo API: ${safeName}: ${safeMsg}`);
    return false;
  }
}

async function sendAdminRecoveryAlertEmail(
  env: WorkerEnv,
  username: string,
  clientIp: string,
  geoLabel: string
): Promise<boolean> {
  const brevoKey = (env.BREVO_API_KEY ?? '').trim();
  const fromEmail = (env.BREVO_FROM_EMAIL ?? '').trim();
  const fromName = (env.BREVO_FROM_NAME ?? '').trim() || 'Tokra Security';
  const targetEmail = (env.ADMIN_ALERT_EMAIL ?? env.ADMIN_EMAIL ?? '').trim();

  if (!brevoKey || !fromEmail || !targetEmail || !EMAIL_REGEX.test(targetEmail)) {
    return false;
  }

  const timestampIso = new Date().toISOString();
  const safeUser = username.replace(/[<>&"']/g, '');
  const safeIp = clientIp.replace(/[<>&"']/g, '');
  const safeGeo = geoLabel.replace(/[<>&"']/g, '');

  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': brevoKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        sender: { name: fromName, email: fromEmail },
        to: [{ email: targetEmail }],
        subject: 'Security Alert: Tokra Admin Password Reset via Vault Recovery',
        htmlContent: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:520px;margin:0 auto;background:#F8F6F0;color:#1E2420;padding:24px;border:1px solid #E4DFD3;border-radius:12px;"><h2 style="margin:0 0 12px;font-size:18px;color:#1E2420;">Tokra Security Alert</h2><p style="margin:0 0 10px;font-size:14px;">The Main Admin password for <strong>${safeUser}</strong> was just reset using a one-time recovery code.</p><p style="margin:0 0 6px;font-size:12px;color:#5B635D;">Time (UTC): ${timestampIso}</p><p style="margin:0 0 6px;font-size:12px;color:#5B635D;">Source IP: ${safeIp}${safeGeo ? ` (${safeGeo})` : ''}</p><p style="margin:12px 0 0;font-size:12px;color:#A63A3A;">All previous admin sessions have been invalidated and recovery codes rotated. If you did not perform this reset, revoke sessions and rotate credentials immediately.</p></div>`,
        textContent: `Security Alert: Tokra Admin password for ${safeUser} was reset via Vault Recovery at ${timestampIso} from IP ${safeIp}${safeGeo ? ` (${safeGeo})` : ''}. All previous sessions were invalidated.`,
      }),
      signal: getExternalTimeoutSignal(),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function normalizeLegacyOrderStatus(raw: unknown): OrderStatus {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'confirmed' || s === 'preparing' || s === 'out_for_delivery') return 'confirmed';
  if (s === 'delivered') return 'delivered';
  if (s === 'failed') return 'failed';
  if (s === 'cancelled') return 'cancelled';
  return 'pending';
}

function normalizeLegacyPaymentMethod(raw: unknown): PaymentMethod {
  const m = String(raw ?? '').trim().toLowerCase();
  if (m === 'credit / udhaar' || m === 'credit') {
    return 'Credit / Udhaar';
  }
  if (m === 'online_on_delivery' || m === 'online_now' || m === 'jazzcash' || m === 'easypaisa') {
    return 'online_on_delivery';
  }
  return 'cod';
}

function normalizeDeliverySlot(raw: unknown, isUrgentFlag?: boolean): DeliverySlot {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'urgent' || isUrgentFlag) return 'urgent';
  if (s === 'evening') return 'evening';
  return 'morning';
}

function normalizeSinceTimestamp(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 40) return null;
  // Already SQLite UTC format: YYYY-MM-DD HH:MM:SS
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  // Convert to SQLite datetime('now') UTC format: 'YYYY-MM-DD HH:MM:SS'
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
}

// Strip ASCII control characters (optionally preserving newlines) and Unicode bidi override chars
const CONTROL_CHARS_NO_NEWLINE_RE = /[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;
const CONTROL_CHARS_KEEP_NEWLINE_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;

function sanitizePlainText(
  raw: unknown,
  maxLen: number,
  options?: { preserveNewlines?: boolean }
): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    .replace(
      options?.preserveNewlines ? CONTROL_CHARS_KEEP_NEWLINE_RE : CONTROL_CHARS_NO_NEWLINE_RE,
      options?.preserveNewlines ? '' : ' '
    )
    .replace(options?.preserveNewlines ? /[ \t]{2,}/g : /\s+/g, ' ')
    .trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen).trim() : cleaned;
}

function safeDecodePathParam(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    throw new RequestValidationError('Invalid URL parameter encoding.', 400);
  }
}

function isSafeUrlOrEmpty(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 300 || CONTROL_CHARS_NO_NEWLINE_RE.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isValidGoogleAppsScriptWebhookUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'script.google.com' || host === 'script.googleusercontent.com';
  } catch {
    return false;
  }
}

async function safeRun(db: D1DatabaseLike, sql: string): Promise<void> {
  try {
    await db.prepare(sql).run();
  } catch {
    // Idempotent migration: column/index/table already exists or cannot be altered
  }
}

const CURRENT_SCHEMA_VERSION = 9;

async function ensureSchemaMigrations(db: D1DatabaseLike): Promise<SchemaCapabilities> {
  const cached = migratedDbs.get(db);
  if (cached) return cached;

  try {
    const meta = await db
      .prepare('SELECT version, orders_legacy_colony, customers_legacy_colony FROM schema_meta WHERE id = ? LIMIT 1')
      .bind('tokra')
      .first<{ version?: number; orders_legacy_colony?: number; customers_legacy_colony?: number }>();
    if (Number(meta?.version ?? 0) === CURRENT_SCHEMA_VERSION) {
      const fastCaps: SchemaCapabilities = {
        ordersHasLegacyColonyCols: Boolean(meta?.orders_legacy_colony),
        customersHasLegacyColonyCol: Boolean(meta?.customers_legacy_colony),
      };
      migratedDbs.set(db, fastCaps);
      return fastCaps;
    }
  } catch {
    // schema_meta does not exist yet — run migrations below
  }

  // 1. Archive tables (always non-destructive)
  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS archived_orders (
      date_key TEXT PRIMARY KEY,
      compressed_payload TEXT NOT NULL,
      order_count INTEGER NOT NULL DEFAULT 0,
      total_sales REAL NOT NULL DEFAULT 0,
      archived_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS archived_customer_orders (
      id TEXT PRIMARY KEY,
      customer_key TEXT NOT NULL,
      date_key TEXT NOT NULL,
      compressed_payload TEXT NOT NULL,
      order_count INTEGER NOT NULL DEFAULT 0,
      total_spent REAL NOT NULL DEFAULT 0,
      archived_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(
    db,
    'CREATE INDEX IF NOT EXISTS idx_archived_cust_orders_key ON archived_customer_orders(customer_key, date_key DESC)'
  );
  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL DEFAULT '',
      order_id TEXT NOT NULL DEFAULT '',
      customer_name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
      comment TEXT NOT NULL,
      admin_reply TEXT NOT NULL DEFAULT '',
      replied_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(
    db,
    'CREATE INDEX IF NOT EXISTS idx_reviews_created_at ON reviews(created_at DESC)'
  );
  await safeRun(
    db,
    'CREATE INDEX IF NOT EXISTS idx_reviews_customer_id ON reviews(customer_id)'
  );

  // 1b. Smart 3-Channel Khata, Customer Udhaar Vasooli, Capital/Loans, Staff/Partners & Payouts
  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS channel_sales (
      id TEXT PRIMARY KEY,
      channel TEXT NOT NULL CHECK (channel IN ('offline_dukaan', 'mandi_phadi')),
      amount REAL NOT NULL,
      date_key TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_channel_sales_date_key ON channel_sales(date_key DESC)');

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS customer_credit_payments (
      id TEXT PRIMARY KEY,
      credit_id TEXT NOT NULL DEFAULT '',
      customer_key TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL,
      date_key TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(
    db,
    'CREATE INDEX IF NOT EXISTS idx_credit_payments_date_key ON customer_credit_payments(date_key DESC)'
  );
  await safeRun(
    db,
    'CREATE INDEX IF NOT EXISTS idx_credit_payments_customer_key ON customer_credit_payments(customer_key)'
  );

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS capital_loans (
      id TEXT PRIMARY KEY,
      person_name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      entry_type TEXT NOT NULL CHECK (entry_type IN ('own_capital', 'borrowed_loan')),
      amount REAL NOT NULL,
      repaid_amount REAL NOT NULL DEFAULT 0,
      date_key TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_capital_loans_date_key ON capital_loans(date_key DESC)');

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS capital_repayments (
      id TEXT PRIMARY KEY,
      capital_id TEXT NOT NULL,
      person_name TEXT NOT NULL,
      amount REAL NOT NULL,
      date_key TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(
    db,
    'CREATE INDEX IF NOT EXISTS idx_capital_repayments_date_key ON capital_repayments(date_key DESC)'
  );

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS staff_partners (
      id TEXT PRIMARY KEY,
      person_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('staff', 'partner', 'owner')),
      pay_type TEXT NOT NULL CHECK (pay_type IN ('fixed_salary', 'profit_share', 'owner_drawing')),
      share_percent_or_salary REAL NOT NULL DEFAULT 0,
      phone TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS equity_payouts (
      id TEXT PRIMARY KEY,
      person_id TEXT NOT NULL DEFAULT '',
      person_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('staff', 'partner', 'owner')),
      payout_type TEXT NOT NULL CHECK (payout_type IN ('salary', 'profit_share', 'owner_drawing')),
      amount REAL NOT NULL,
      date_key TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_equity_payouts_date_key ON equity_payouts(date_key DESC)');

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS bank_transfers (
      id TEXT PRIMARY KEY,
      amount REAL NOT NULL,
      date_key TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_bank_transfers_date_key ON bank_transfers(date_key DESC)');

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS investment_fund_entries (
      id TEXT PRIMARY KEY,
      entry_type TEXT NOT NULL,
      amount REAL NOT NULL,
      purpose TEXT NOT NULL DEFAULT '',
      settlement_id TEXT NOT NULL DEFAULT '',
      date_key TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_investment_fund_date_key ON investment_fund_entries(date_key DESC)');

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS allah_fund_entries (
      id TEXT PRIMARY KEY,
      entry_type TEXT NOT NULL,
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      note TEXT NOT NULL DEFAULT '',
      settlement_id TEXT NOT NULL DEFAULT '',
      date_key TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, "ALTER TABLE allah_fund_entries ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'cash'");
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_allah_fund_date_key ON allah_fund_entries(date_key DESC)');

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS peshgi_advances (
      id TEXT PRIMARY KEY,
      person_id TEXT NOT NULL DEFAULT '',
      person_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'staff',
      amount REAL NOT NULL,
      date_key TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      settled_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_peshgi_date_key ON peshgi_advances(date_key DESC)');
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_peshgi_settled ON peshgi_advances(settled_id)');

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS friday_settlements (
      id TEXT PRIMARY KEY,
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      combined_sales REAL NOT NULL DEFAULT 0,
      mandi_purchases REAL NOT NULL DEFAULT 0,
      daily_expenses REAL NOT NULL DEFAULT 0,
      staff_salaries REAL NOT NULL DEFAULT 0,
      net_profit REAL NOT NULL DEFAULT 0,
      partner1_name TEXT NOT NULL DEFAULT 'Partner 1',
      partner1_percent REAL NOT NULL DEFAULT 20,
      partner1_gross REAL NOT NULL DEFAULT 0,
      partner1_peshgi REAL NOT NULL DEFAULT 0,
      partner1_net_payable REAL NOT NULL DEFAULT 0,
      partner2_name TEXT NOT NULL DEFAULT 'Partner 2',
      partner2_percent REAL NOT NULL DEFAULT 20,
      partner2_gross REAL NOT NULL DEFAULT 0,
      partner2_peshgi REAL NOT NULL DEFAULT 0,
      partner2_net_payable REAL NOT NULL DEFAULT 0,
      investment_fund_share REAL NOT NULL DEFAULT 0,
      allah_fund_share REAL NOT NULL DEFAULT 0,
      owner_percent REAL NOT NULL DEFAULT 40,
      owner_gross REAL NOT NULL DEFAULT 0,
      owner_peshgi REAL NOT NULL DEFAULT 0,
      owner_net_available REAL NOT NULL DEFAULT 0,
      owner_disposition TEXT NOT NULL DEFAULT 'personal',
      owner_deposited_to_fund REAL NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      settled_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_friday_settlements_end ON friday_settlements(period_end DESC)');
  await safeRun(
    db,
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_friday_settlements_period ON friday_settlements(period_start, period_end)'
  );
  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS staff_attendance (
      id TEXT PRIMARY KEY,
      person_id TEXT NOT NULL,
      person_name TEXT NOT NULL DEFAULT '',
      date_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'present',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(person_id, date_key)
    )`
  );
  await safeRun(db, "ALTER TABLE staff_attendance ADD COLUMN person_name TEXT NOT NULL DEFAULT ''");
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_staff_attendance_person_date ON staff_attendance(person_id, date_key DESC)');
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_staff_attendance_date ON staff_attendance(date_key DESC)');
  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS cashbook_entries (
      id TEXT PRIMARY KEY,
      ref_id TEXT NOT NULL UNIQUE,
      date_key TEXT NOT NULL,
      direction TEXT NOT NULL DEFAULT 'out',
      amount REAL NOT NULL DEFAULT 0,
      payment_mode TEXT NOT NULL DEFAULT 'cash',
      category TEXT NOT NULL DEFAULT 'other',
      source_type TEXT NOT NULL DEFAULT 'manual',
      source_id TEXT NOT NULL DEFAULT '',
      party_name TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      receipt_image TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_cashbook_date_created ON cashbook_entries(date_key DESC, created_at DESC)');
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_cashbook_source ON cashbook_entries(source_type, source_id)');

  // 1c. Investment Capital, Partner Running Carry-Forward Ledger, and Owner Loans / Qarz
  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS capital_transactions (
      id TEXT PRIMARY KEY,
      person_id TEXT NOT NULL DEFAULT '',
      person_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'owner',
      tx_type TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'bank',
      title TEXT NOT NULL DEFAULT '',
      receipt_image_url TEXT NOT NULL DEFAULT '',
      date_key TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, "ALTER TABLE capital_transactions ADD COLUMN title TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE capital_transactions ADD COLUMN receipt_image_url TEXT NOT NULL DEFAULT ''");
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_capital_tx_date ON capital_transactions(date_key DESC, created_at DESC)');
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_capital_tx_person ON capital_transactions(person_id)');

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS partner_ledger_entries (
      id TEXT PRIMARY KEY,
      person_id TEXT NOT NULL,
      person_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'partner',
      entry_type TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      settlement_id TEXT NOT NULL DEFAULT '',
      date_key TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(
    db,
    'CREATE INDEX IF NOT EXISTS idx_partner_ledger_person_date ON partner_ledger_entries(person_id, date_key ASC, created_at ASC)'
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_partner_ledger_settlement ON partner_ledger_entries(settlement_id)');

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS owner_loans (
      id TEXT PRIMARY KEY,
      lender_name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      total_amount REAL NOT NULL DEFAULT 0,
      repaid_amount REAL NOT NULL DEFAULT 0,
      deposit_mode TEXT NOT NULL DEFAULT 'cash',
      date_key TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_owner_loans_date ON owner_loans(date_key DESC, created_at DESC)');

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS owner_loan_repayments (
      id TEXT PRIMARY KEY,
      loan_id TEXT NOT NULL,
      lender_name TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'profit_share',
      payment_method TEXT NOT NULL DEFAULT 'cash',
      settlement_id TEXT NOT NULL DEFAULT '',
      date_key TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, "ALTER TABLE owner_loan_repayments ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'cash'");
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_owner_loan_repayments_loan ON owner_loan_repayments(loan_id, date_key DESC)');
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_owner_loan_repayments_date ON owner_loan_repayments(date_key DESC, created_at DESC)');

  // 1d. Security & Operations Tables (revoked tokens, audit log, refunds)
  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS revoked_tokens (
      token_hash TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL,
      revoked_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_revoked_tokens_exp ON revoked_tokens(expires_at)');

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      actor_role TEXT NOT NULL DEFAULT 'admin',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at DESC)');
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_audit_log_entity ON audit_log(entity_type, created_at DESC)');

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS refunds (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL DEFAULT '',
      order_number TEXT NOT NULL DEFAULT '',
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL DEFAULT 0,
      refund_mode TEXT NOT NULL DEFAULT 'cash',
      reason TEXT NOT NULL DEFAULT '',
      date_key TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_refunds_date ON refunds(date_key DESC, created_at DESC)');

  // 2. Idempotent column additions for existing D1 tables (never drops tables or data)
  await safeRun(db, 'ALTER TABLE products ADD COLUMN show_on_home INTEGER NOT NULL DEFAULT 1');
  await safeRun(db, 'ALTER TABLE products ADD COLUMN stock_qty REAL DEFAULT NULL');
  await safeRun(db, 'ALTER TABLE admin_credentials ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1');
  await safeRun(db, 'ALTER TABLE riders ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1');
  await safeRun(db, 'ALTER TABLE customers ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1');
  await safeRun(db, "ALTER TABLE customer_credit ADD COLUMN channel TEXT NOT NULL DEFAULT 'offline_dukaan'");
  await safeRun(db, "ALTER TABLE customer_credit ADD COLUMN order_id TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE customer_credit ADD COLUMN receipt_image TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE capital_repayments ADD COLUMN funding_source TEXT NOT NULL DEFAULT 'galla'");
  await safeRun(db, "ALTER TABLE staff_partners ADD COLUMN pay_cycle TEXT NOT NULL DEFAULT 'monthly'");
  await safeRun(db, "ALTER TABLE staff_partners ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
  await safeRun(db, "ALTER TABLE staff_partners ADD COLUMN partner_slot TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE orders ADD COLUMN payment_collected_method TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE orders ADD COLUMN payment_collected_note TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE purchases ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'cash'");
  await safeRun(db, "ALTER TABLE purchases ADD COLUMN receipt_image TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE supplier_payments ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'cash'");
  await safeRun(db, "ALTER TABLE supplier_payments ADD COLUMN receipt_image TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE expenses ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'cash'");
  await safeRun(db, "ALTER TABLE channel_sales ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'cash'");
  await safeRun(db, "ALTER TABLE channel_sales ADD COLUMN receipt_image TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE customer_credit_payments ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'cash'");
  await safeRun(db, "ALTER TABLE customer_credit_payments ADD COLUMN receipt_image TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE equity_payouts ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'cash'");
  await safeRun(db, "ALTER TABLE peshgi_advances ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'cash'");
  await safeRun(db, 'ALTER TABLE peshgi_advances ADD COLUMN is_carry_forward INTEGER NOT NULL DEFAULT 0');
  await safeRun(db, 'ALTER TABLE friday_settlements ADD COLUMN owner_qarz_repayment REAL NOT NULL DEFAULT 0');
  await safeRun(db, 'ALTER TABLE friday_settlements ADD COLUMN owner_take_home REAL NOT NULL DEFAULT 0');
  await safeRun(db, 'ALTER TABLE friday_settlements ADD COLUMN transferred_from_bank REAL NOT NULL DEFAULT 0');
  await safeRun(db, 'ALTER TABLE friday_settlements ADD COLUMN transferred_from_galla REAL NOT NULL DEFAULT 0');
  await safeRun(db, 'ALTER TABLE friday_settlements ADD COLUMN partner1_carry_forward REAL NOT NULL DEFAULT 0');
  await safeRun(db, 'ALTER TABLE friday_settlements ADD COLUMN partner2_carry_forward REAL NOT NULL DEFAULT 0');

  await safeRun(db, 'ALTER TABLE orders ADD COLUMN is_urgent INTEGER NOT NULL DEFAULT 0');
  await safeRun(db, 'ALTER TABLE orders ADD COLUMN urgent_fee REAL NOT NULL DEFAULT 0');
  await safeRun(db, "ALTER TABLE orders ADD COLUMN delivery_date TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE orders ADD COLUMN customer_id TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "UPDATE orders SET delivery_date = date_key WHERE delivery_date = ''");
  await safeRun(db, "UPDATE orders SET status = 'pending' WHERE status = 'new'");
  await safeRun(db, "UPDATE orders SET status = 'confirmed' WHERE status IN ('preparing', 'out_for_delivery')");
  await safeRun(
    db,
    "UPDATE orders SET payment_method = 'online_on_delivery' WHERE payment_method IN ('online_now', 'jazzcash', 'easypaisa')"
  );
  await safeRun(
    db,
    'CREATE INDEX IF NOT EXISTS idx_orders_rider_status_created ON orders(rider_id, status, created_at DESC)'
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_orders_updated_at ON orders(updated_at DESC)');

  await safeRun(db, "ALTER TABLE customers ADD COLUMN last_order_at TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE customers ADD COLUMN username TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE customers ADD COLUMN email TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE customers ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''");
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_customers_username ON customers(username)');

  await safeRun(db, 'ALTER TABLE business_settings ADD COLUMN standard_delivery_fee REAL NOT NULL DEFAULT 50');
  await safeRun(db, 'ALTER TABLE business_settings ADD COLUMN urgent_delivery_fee REAL NOT NULL DEFAULT 100');
  await safeRun(db, "ALTER TABLE business_settings ADD COLUMN facebook_url TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE business_settings ADD COLUMN tiktok_url TEXT NOT NULL DEFAULT ''");
  await safeRun(db, 'ALTER TABLE business_settings ADD COLUMN online_payment_enabled INTEGER NOT NULL DEFAULT 0');
  await safeRun(db, "ALTER TABLE business_settings ADD COLUMN online_payment_mode TEXT NOT NULL DEFAULT 'personal'");
  await safeRun(db, "ALTER TABLE business_settings ADD COLUMN online_account_name TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE business_settings ADD COLUMN online_account_number TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE business_settings ADD COLUMN online_business_name TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE business_settings ADD COLUMN online_qr_code TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE business_settings ADD COLUMN online_till_id TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE business_settings ADD COLUMN backup_webhook_url TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE business_settings ADD COLUMN admin_recovery_codes_json TEXT NOT NULL DEFAULT '[]'");

  await safeRun(db, "ALTER TABLE riders ADD COLUMN username TEXT NOT NULL DEFAULT ''");
  await safeRun(
    db,
    "UPDATE riders SET username = LOWER(CASE WHEN INSTR(email, '@') > 0 THEN SUBSTR(email, 1, INSTR(email, '@') - 1) ELSE email END) WHERE username = ''"
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_riders_username ON riders(username)');

  await safeRun(db, "ALTER TABLE admin_credentials ADD COLUMN username TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE admin_credentials ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE admin_credentials ADD COLUMN recovery_codes_json TEXT NOT NULL DEFAULT '[]'");
  await safeRun(
    db,
    "UPDATE admin_credentials SET username = CASE WHEN email != '' AND INSTR(email, '@') = 0 THEN LOWER(email) ELSE 'admintokra' END WHERE username = ''"
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_admin_credentials_username ON admin_credentials(username)');

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      email TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_password_resets_email ON password_resets(email, created_at DESC)');

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS order_sequences (
      month_key TEXT PRIMARY KEY,
      last_seq INTEGER NOT NULL
    )`
  );

  await safeRun(db, "ALTER TABLE orders ADD COLUMN failed_reason TEXT NOT NULL DEFAULT ''");
  await safeRun(db, 'ALTER TABLE orders ADD COLUMN rider_settled_at TEXT');
  await safeRun(db, 'ALTER TABLE business_settings ADD COLUMN minimum_order_amount REAL NOT NULL DEFAULT 0');
  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS rider_cash_settlements (
      id TEXT PRIMARY KEY,
      rider_id TEXT NOT NULL,
      rider_name TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL DEFAULT 0,
      date_key TEXT NOT NULL,
      order_ids_json TEXT NOT NULL DEFAULT '[]',
      note TEXT NOT NULL DEFAULT '',
      settled_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(
    db,
    'CREATE INDEX IF NOT EXISTS idx_rider_settlements_rider ON rider_cash_settlements(rider_id, created_at DESC)'
  );

  // v4 Pre-launch performance & integrity migrations
  await safeRun(db, "ALTER TABLE products ADD COLUMN image_version TEXT NOT NULL DEFAULT ''");
  await safeRun(db, 'ALTER TABLE archived_orders ADD COLUMN cash_in REAL NOT NULL DEFAULT 0');
  await safeRun(db, 'ALTER TABLE archived_orders ADD COLUMN bank_in REAL NOT NULL DEFAULT 0');
  await safeRun(db, 'ALTER TABLE archived_orders ADD COLUMN refund_cash REAL NOT NULL DEFAULT 0');
  await safeRun(db, 'ALTER TABLE archived_orders ADD COLUMN refund_bank REAL NOT NULL DEFAULT 0');
  await safeRun(db, 'ALTER TABLE supplier_payments ADD COLUMN sync_wallet INTEGER NOT NULL DEFAULT 1');
  await safeRun(db, 'ALTER TABLE customer_credit_payments ADD COLUMN sync_wallet INTEGER NOT NULL DEFAULT 1');

  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email)');
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_purchases_date_created ON purchases(date_key DESC, created_at DESC)');
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders(customer_id, created_at DESC)');
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_orders_customer_phone ON orders(customer_phone)');
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_orders_order_number ON orders(order_number)');
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_customer_credit_date ON customer_credit(date_key)');
  await safeRun(db, 'CREATE INDEX IF NOT EXISTS idx_partner_ledger_date ON partner_ledger_entries(date_key)');
  await safeRun(
    db,
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_order_id_unique ON reviews(order_id) WHERE order_id != ''"
  );
  await safeRun(
    db,
    "UPDATE customers SET username = LOWER(TRIM(username)), email = LOWER(TRIM(email)) WHERE username != LOWER(TRIM(username)) OR email != LOWER(TRIM(email))"
  );
  await safeRun(
    db,
    "UPDATE riders SET username = LOWER(TRIM(username)) WHERE username != LOWER(TRIM(username))"
  );
  try {
    const legacyArchives = await db
      .prepare('SELECT date_key, compressed_payload FROM archived_orders WHERE cash_in = 0 AND bank_in = 0 AND total_sales > 0 LIMIT 200')
      .all<{ date_key: string; compressed_payload: string }>();
    const backfillStmts: D1PreparedStatementLike[] = [];
    for (const row of legacyArchives.results ?? []) {
      const totals = computeCompactArchiveCashBankTotals(row.compressed_payload);
      if (totals.cashIn > 0 || totals.bankIn > 0) {
        backfillStmts.push(
          db
            .prepare('UPDATE archived_orders SET cash_in = ?, bank_in = ? WHERE date_key = ?')
            .bind(totals.cashIn, totals.bankIn, row.date_key)
        );
      }
    }
    if (backfillStmts.length > 0) {
      await db.batch(backfillStmts);
    }
  } catch {
    // non-fatal backfill
  }

  // v5 Watchdog telemetry, daily visitor deduplication, security audit events & alert throttle tables
  await safeRun(db, "ALTER TABLE customers ADD COLUMN created_at TEXT NOT NULL DEFAULT ''");
  await safeRun(
    db,
    "UPDATE customers SET created_at = COALESCE(NULLIF(updated_at, ''), datetime('now')) WHERE created_at = ''"
  );
  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS daily_site_metrics (
      date_key TEXT PRIMARY KEY,
      unique_visitors INTEGER NOT NULL DEFAULT 0,
      page_views INTEGER NOT NULL DEFAULT 0,
      load_time_sum_ms INTEGER NOT NULL DEFAULT 0,
      load_time_samples INTEGER NOT NULL DEFAULT 0,
      api_time_sum_ms INTEGER NOT NULL DEFAULT 0,
      api_samples INTEGER NOT NULL DEFAULT 0,
      storefront_api_time_sum_ms INTEGER NOT NULL DEFAULT 0,
      storefront_api_samples INTEGER NOT NULL DEFAULT 0,
      admin_api_time_sum_ms INTEGER NOT NULL DEFAULT 0,
      admin_api_samples INTEGER NOT NULL DEFAULT 0,
      api_max_ms INTEGER NOT NULL DEFAULT 0,
      endpoint_perf_json TEXT NOT NULL DEFAULT '{}',
      server_500_count INTEGER NOT NULL DEFAULT 0,
      rate_limit_blocks INTEGER NOT NULL DEFAULT 0,
      top_items_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(db, 'ALTER TABLE daily_site_metrics ADD COLUMN storefront_api_time_sum_ms INTEGER NOT NULL DEFAULT 0');
  await safeRun(db, 'ALTER TABLE daily_site_metrics ADD COLUMN storefront_api_samples INTEGER NOT NULL DEFAULT 0');
  await safeRun(db, 'ALTER TABLE daily_site_metrics ADD COLUMN admin_api_time_sum_ms INTEGER NOT NULL DEFAULT 0');
  await safeRun(db, 'ALTER TABLE daily_site_metrics ADD COLUMN admin_api_samples INTEGER NOT NULL DEFAULT 0');
  await safeRun(db, 'ALTER TABLE daily_site_metrics ADD COLUMN api_max_ms INTEGER NOT NULL DEFAULT 0');
  await safeRun(db, "ALTER TABLE daily_site_metrics ADD COLUMN endpoint_perf_json TEXT NOT NULL DEFAULT '{}'");
  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS daily_visitor_hashes (
      date_key TEXT NOT NULL,
      visitor_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (date_key, visitor_hash)
    )`
  );
  await safeRun(
    db,
    'CREATE INDEX IF NOT EXISTS idx_daily_visitor_hashes_date ON daily_visitor_hashes(date_key)'
  );
  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS security_audit_events (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      date_key TEXT NOT NULL,
      event_type TEXT NOT NULL,
      username TEXT NOT NULL DEFAULT '',
      ip TEXT NOT NULL DEFAULT '',
      geo TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL DEFAULT ''
    )`
  );
  await safeRun(
    db,
    'CREATE INDEX IF NOT EXISTS idx_security_audit_date_type ON security_audit_events(date_key DESC, event_type, created_at DESC)'
  );
  await safeRun(
    db,
    'CREATE INDEX IF NOT EXISTS idx_security_audit_type_created ON security_audit_events(event_type, created_at DESC)'
  );
  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS watchdog_alert_state (
      alert_type TEXT PRIMARY KEY,
      last_sent_at_ms INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );

  // Schema v7: Order cancellation requests, extended rider profile, customer blocking, featured reviews, site security controls
  await safeRun(db, 'ALTER TABLE orders ADD COLUMN cancel_requested INTEGER NOT NULL DEFAULT 0');
  await safeRun(db, "ALTER TABLE orders ADD COLUMN cancel_reason TEXT NOT NULL DEFAULT ''");
  await safeRun(db, 'ALTER TABLE orders ADD COLUMN cancel_requested_at TEXT');
  await safeRun(db, "ALTER TABLE riders ADD COLUMN cnic TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE riders ADD COLUMN vehicle_type TEXT NOT NULL DEFAULT 'Motorcycle (Bike)'");
  await safeRun(db, "ALTER TABLE riders ADD COLUMN vehicle_plate TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE riders ADD COLUMN zone TEXT NOT NULL DEFAULT 'Arifwala Central'");
  await safeRun(db, "ALTER TABLE riders ADD COLUMN emergency_contact TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE riders ADD COLUMN cnic_photo TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE riders ADD COLUMN license_photo TEXT NOT NULL DEFAULT ''");
  await safeRun(db, 'ALTER TABLE customers ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0');
  await safeRun(db, "ALTER TABLE customers ADD COLUMN blocked_reason TEXT NOT NULL DEFAULT ''");
  await safeRun(db, "ALTER TABLE customers ADD COLUMN zone TEXT NOT NULL DEFAULT 'Arifwala'");
  await safeRun(db, 'ALTER TABLE reviews ADD COLUMN featured INTEGER NOT NULL DEFAULT 0');
  await safeRun(db, "ALTER TABLE business_settings ADD COLUMN backup_last_sent_at TEXT NOT NULL DEFAULT ''");
  await safeRun(db, 'ALTER TABLE business_settings ADD COLUMN turnstile_enabled INTEGER NOT NULL DEFAULT 1');
  await safeRun(db, 'ALTER TABLE business_settings ADD COLUMN rate_limit_enabled INTEGER NOT NULL DEFAULT 1');
  await safeRun(db, 'ALTER TABLE business_settings ADD COLUMN maintenance_mode INTEGER NOT NULL DEFAULT 0');
  await safeRun(
    db,
    "ALTER TABLE business_settings ADD COLUMN maintenance_message TEXT NOT NULL DEFAULT 'Tokra is temporarily paused for maintenance. Please try again shortly.'"
  );
  await safeRun(
    db,
    `ALTER TABLE business_settings ADD COLUMN category_availability_json TEXT NOT NULL DEFAULT '{"vegetables":"available","fruits":"available","meat":"upcoming","dairy_eggs":"upcoming"}'`
  );
  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS scheduled_backup_runs (
      date_key TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'in_progress',
      file_name TEXT NOT NULL DEFAULT '',
      sent_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );

  // 3. Detect legacy NOT NULL colony columns on pre-existing production D1 databases
  let ordersHasLegacyColonyCols = false;
  let customersHasLegacyColonyCol = false;
  try {
    const ordInfo = await db.prepare('PRAGMA table_info(orders)').all<{ name: string }>();
    const ordCols = new Set((ordInfo.results ?? []).map((c) => String(c.name)));
    ordersHasLegacyColonyCols =
      ordCols.has('colony_id') && ordCols.has('colony_slug') && ordCols.has('colony_name');
  } catch {
    ordersHasLegacyColonyCols = false;
  }
  try {
    const custInfo = await db.prepare('PRAGMA table_info(customers)').all<{ name: string }>();
    const custCols = new Set((custInfo.results ?? []).map((c) => String(c.name)));
    customersHasLegacyColonyCol = custCols.has('last_colony_slug');
  } catch {
    customersHasLegacyColonyCol = false;
  }

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY,
      role TEXT NOT NULL,
      user_id TEXT NOT NULL,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      device_label TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(
    db,
    'CREATE INDEX IF NOT EXISTS idx_push_subscriptions_role_user ON push_subscriptions(role, user_id)'
  );

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS rate_limit_counters (
      bucket_key TEXT PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 0,
      reset_at INTEGER NOT NULL,
      locked_until INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await safeRun(
    db,
    'CREATE INDEX IF NOT EXISTS idx_rate_limit_counters_reset ON rate_limit_counters(reset_at, locked_until)'
  );

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS order_idempotency (
      idempotency_key TEXT PRIMARY KEY,
      payload_hash TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'completed')),
      order_id TEXT NOT NULL DEFAULT '',
      response_json TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at INTEGER NOT NULL
    )`
  );
  await safeRun(
    db,
    'CREATE INDEX IF NOT EXISTS idx_order_idempotency_expires ON order_idempotency(expires_at)'
  );

  await safeRun(
    db,
    `CREATE TABLE IF NOT EXISTS schema_meta (
      id TEXT PRIMARY KEY,
      version INTEGER NOT NULL,
      orders_legacy_colony INTEGER NOT NULL DEFAULT 0,
      customers_legacy_colony INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  try {
    await db
      .prepare(
        `INSERT INTO schema_meta (id, version, orders_legacy_colony, customers_legacy_colony, updated_at)
         VALUES ('tokra', ?, ?, ?, datetime('now'))
         ON CONFLICT(id) DO UPDATE SET
           version = excluded.version,
           orders_legacy_colony = excluded.orders_legacy_colony,
           customers_legacy_colony = excluded.customers_legacy_colony,
           updated_at = datetime('now')`
      )
      .bind(CURRENT_SCHEMA_VERSION, ordersHasLegacyColonyCols ? 1 : 0, customersHasLegacyColonyCol ? 1 : 0)
      .run();
  } catch {
    // non-fatal
  }

  const capabilities: SchemaCapabilities = {
    ordersHasLegacyColonyCols,
    customersHasLegacyColonyCol,
  };
  migratedDbs.set(db, capabilities);
  return capabilities;
}

function computeCompactArchiveCashBankTotals(payloadJson: string): { cashIn: number; bankIn: number } {
  let cashIn = 0;
  let bankIn = 0;
  try {
    const parsed = JSON.parse(payloadJson) as CompactArchivedOrder[];
    if (!Array.isArray(parsed)) return { cashIn: 0, bankIn: 0 };
    for (const o of parsed) {
      if (!o || o.st === 'cancelled' || o.st === 'failed' || o.ps !== 'paid') continue;
      const amt = Math.round(Number(o.t || 0));
      if (amt <= 0) continue;
      const isOnline = o.pcm === 'online_bank' || (!o.pcm && o.pm === 'online_on_delivery');
      if (isOnline) bankIn += amt;
      else cashIn += amt;
    }
  } catch {
    return { cashIn: 0, bankIn: 0 };
  }
  return { cashIn, bankIn };
}

function compactOrderForArchive(order: Order): CompactArchivedOrder {
  const out: CompactArchivedOrder = {
    id: order.id,
    n: order.orderNumber,
    cn: order.customerName,
    cp: order.customerPhone,
    h: order.houseNo,
    sl: order.deliverySlot,
    dd: order.deliveryDate || order.dateKey,
    it: order.items,
    sub: order.subtotal,
    df: order.deliveryFee,
    uf: order.urgentFee,
    t: order.total,
    pm: order.paymentMethod,
    ps: order.paymentStatus,
    u: order.isUrgent ? 1 : 0,
    st: order.status,
    dk: order.dateKey,
  };
  if (order.customerId) out.cid = order.customerId;
  if (order.paymentCollectedMethod) out.pcm = order.paymentCollectedMethod;
  if (order.note) out.nt = order.note;
  if (order.riderId) out.rid = order.riderId;
  if (order.riderName) out.rn = order.riderName;
  if (order.createdAt) out.ca = String(order.createdAt);
  return out;
}

function expandArchivedOrder(c: CompactArchivedOrder): Order {
  return {
    id: String(c.id),
    orderNumber: String(c.n),
    customerId: c.cid ? String(c.cid) : undefined,
    customerName: String(c.cn),
    customerPhone: String(c.cp),
    houseNo: String(c.h ?? ''),
    deliverySlot: normalizeDeliverySlot(c.sl, Boolean(c.u)),
    deliveryDate: String(c.dd || c.dk),
    note: String(c.nt ?? ''),
    lat: null,
    lng: null,
    items: Array.isArray(c.it) ? c.it : [],
    subtotal: Number(c.sub ?? 0),
    deliveryFee: Number(c.df ?? 0),
    total: Number(c.t ?? 0),
    paymentMethod: normalizeLegacyPaymentMethod(c.pm),
    paymentCollectedMethod: c.pcm,
    paymentStatus: (c.ps as PaymentStatus) || 'pending',
    transactionId: '',
    senderNumber: '',
    isUrgent: Boolean(c.u),
    urgentFee: Number(c.uf ?? 0),
    status: normalizeLegacyOrderStatus(c.st),
    riderId: String(c.rid ?? ''),
    riderName: String(c.rn ?? ''),
    dateKey: String(c.dk),
    createdAt: c.ca ?? c.dk,
    updatedAt: c.ca ?? c.dk,
  };
}

/**
 * Compresses orders older than 2 days (older than yesterday: date_key < yesterdayDateKey)
 * into `archived_orders` (grouped by date_key) and `archived_customer_orders` (grouped by customer_key + date_key),
 * keeping customer profiles and repeat-order counts intact while keeping active `orders` small.
 */
export async function archiveOldOrders(
  db: D1DatabaseLike,
  referenceDate: Date = new Date()
): Promise<{ archivedOrdersCount: number; archivedDays: number }> {
  await ensureSchemaMigrations(db);
  const cutoffDateKey = getYesterdayDateKey(referenceDate); // Active table holds Today & Yesterday only

  const oldRes = await db
    .prepare(
      `SELECT * FROM orders
       WHERE date_key < ?
         AND status NOT IN ('pending', 'confirmed')
         AND NOT (
           status = 'delivered'
           AND payment_collected_method = 'cash'
           AND COALESCE(rider_id, '') != ''
           AND rider_settled_at IS NULL
         )
       ORDER BY date_key ASC, created_at ASC
       LIMIT 500`
    )
    .bind(cutoffDateKey)
    .all();

  const oldRows = oldRes.results ?? [];
  if (oldRows.length === 0) {
    return { archivedOrdersCount: 0, archivedDays: 0 };
  }

  const oldOrders = oldRows.map(mapOrderRow);
  const byDate = new Map<string, Order[]>();
  const byCustomerDate = new Map<string, { customerKey: string; dateKey: string; orders: Order[] }>();

  for (const order of oldOrders) {
    const dayBucket = byDate.get(order.dateKey) ?? [];
    dayBucket.push(order);
    byDate.set(order.dateKey, dayBucket);

    const customerKey = order.customerId || sanitizePhone(order.customerPhone) || order.customerPhone.replace(/\W/g, '');
    if (customerKey.length >= 7) {
      const groupId = `${customerKey}::${order.dateKey}`;
      const existingGroup = byCustomerDate.get(groupId);
      if (existingGroup) {
        existingGroup.orders.push(order);
      } else {
        byCustomerDate.set(groupId, { customerKey, dateKey: order.dateKey, orders: [order] });
      }
    }
  }

  // Batch fetch existing archived_orders and archived_customer_orders (eliminates N+1 per-customer SELECTs)
  const dateKeys = Array.from(byDate.keys());
  const existingDateMap = new Map<string, string>();
  const refundByDateMap = new Map<string, { cash: number; bank: number }>();
  for (let i = 0; i < dateKeys.length; i += 50) {
    const chunk = dateKeys.slice(i, i + 50);
    const ph = chunk.map(() => '?').join(', ');
    const [archChunkRes, refChunkRes] = await Promise.all([
      db
        .prepare(`SELECT date_key, compressed_payload FROM archived_orders WHERE date_key IN (${ph}) LIMIT 50`)
        .bind(...chunk)
        .all<{ date_key: string; compressed_payload: string }>(),
      db
        .prepare(
          `SELECT date_key,
                  COALESCE(SUM(CASE WHEN refund_mode = 'cash' THEN amount ELSE 0 END), 0) AS rc,
                  COALESCE(SUM(CASE WHEN refund_mode = 'bank' THEN amount ELSE 0 END), 0) AS rb
           FROM refunds
           WHERE date_key IN (${ph})
           GROUP BY date_key
           LIMIT 50`
        )
        .bind(...chunk)
        .all<{ date_key: string; rc: number; rb: number }>(),
    ]);
    for (const r of archChunkRes.results ?? []) {
      existingDateMap.set(String(r.date_key), String(r.compressed_payload ?? ''));
    }
    for (const rr of refChunkRes.results ?? []) {
      refundByDateMap.set(String(rr.date_key), { cash: Number(rr.rc ?? 0), bank: Number(rr.rb ?? 0) });
    }
  }

  const groupIds = Array.from(byCustomerDate.keys());
  const existingCustomerGroupMap = new Map<string, string>();
  for (let i = 0; i < groupIds.length; i += 50) {
    const chunk = groupIds.slice(i, i + 50);
    const ph = chunk.map(() => '?').join(', ');
    const custArchRes = await db
      .prepare(`SELECT id, compressed_payload FROM archived_customer_orders WHERE id IN (${ph})`)
      .bind(...chunk)
      .all<{ id: string; compressed_payload: string }>();
    for (const r of custArchRes.results ?? []) {
      existingCustomerGroupMap.set(String(r.id), String(r.compressed_payload ?? ''));
    }
  }

  const batchStmts: D1PreparedStatementLike[] = [];

  // 1. Merge and upsert into archived_orders by date_key with pre-aggregated cash_in / bank_in / refund rollups
  for (const [dateKey, dayOrders] of byDate.entries()) {
    const existingPayload = existingDateMap.get(dateKey);
    const mergedById = new Map<string, CompactArchivedOrder>();
    if (existingPayload) {
      try {
        const parsed = JSON.parse(existingPayload) as CompactArchivedOrder[];
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item?.id) mergedById.set(item.id, item);
          }
        }
      } catch {
        // Ignore malformed legacy payload
      }
    }
    for (const o of dayOrders) {
      mergedById.set(o.id, compactOrderForArchive(o));
    }

    const compactList = Array.from(mergedById.values());
    const orderCount = compactList.length;
    const totalSales = compactList.reduce(
      (sum, o) => (o.st !== 'cancelled' && o.st !== 'failed' ? sum + Number(o.t || 0) : sum),
      0
    );
    const serialized = JSON.stringify(compactList);
    const { cashIn, bankIn } = computeCompactArchiveCashBankTotals(serialized);
    const refDay = refundByDateMap.get(dateKey) ?? { cash: 0, bank: 0 };

    batchStmts.push(
      db
        .prepare(
          `INSERT INTO archived_orders (
             date_key, compressed_payload, order_count, total_sales,
             cash_in, bank_in, refund_cash, refund_bank, archived_at
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(date_key) DO UPDATE SET
             compressed_payload = excluded.compressed_payload,
             order_count = excluded.order_count,
             total_sales = excluded.total_sales,
             cash_in = excluded.cash_in,
             bank_in = excluded.bank_in,
             refund_cash = excluded.refund_cash,
             refund_bank = excluded.refund_bank,
             archived_at = datetime('now')`
        )
        .bind(dateKey, serialized, orderCount, totalSales, cashIn, bankIn, refDay.cash, refDay.bank)
    );
  }

  // 2. Merge and upsert into archived_customer_orders (customer profiles & repeat counts remain untouched)
  for (const [groupId, group] of byCustomerDate.entries()) {
    const existingPayload = existingCustomerGroupMap.get(groupId);
    const mergedById = new Map<string, CompactArchivedOrder>();
    if (existingPayload) {
      try {
        const parsed = JSON.parse(existingPayload) as CompactArchivedOrder[];
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item?.id) mergedById.set(item.id, item);
          }
        }
      } catch {
        // Ignore malformed payload
      }
    }
    for (const o of group.orders) {
      mergedById.set(o.id, compactOrderForArchive(o));
    }

    const compactList = Array.from(mergedById.values());
    const orderCount = compactList.length;
    const totalSpent = compactList.reduce(
      (sum, o) => (o.st !== 'cancelled' && o.st !== 'failed' ? sum + Number(o.t || 0) : sum),
      0
    );

    batchStmts.push(
      db
        .prepare(
          `INSERT INTO archived_customer_orders (id, customer_key, date_key, compressed_payload, order_count, total_spent, archived_at)
           VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(id) DO UPDATE SET
             compressed_payload = excluded.compressed_payload,
             order_count = excluded.order_count,
             total_spent = excluded.total_spent,
             archived_at = datetime('now')`
        )
        .bind(groupId, group.customerKey, group.dateKey, JSON.stringify(compactList), orderCount, totalSpent)
    );
  }

  // 3. Delete archived order rows from active orders table in chunks
  const idsToDelete = oldOrders.map((o) => o.id);
  for (let i = 0; i < idsToDelete.length; i += 50) {
    const chunk = idsToDelete.slice(i, i + 50);
    const placeholders = chunk.map(() => '?').join(', ');
    batchStmts.push(db.prepare(`DELETE FROM orders WHERE id IN (${placeholders})`).bind(...chunk));
  }

  await db.batch(batchStmts);
  invalidateLiveWalletCache(db);

  return { archivedOrdersCount: oldOrders.length, archivedDays: byDate.size };
}

async function getSavedBackupWebhookUrl(db: D1DatabaseLike): Promise<string> {
  const row = await db
    .prepare('SELECT backup_webhook_url FROM business_settings WHERE id = ? LIMIT 1')
    .bind('business')
    .first<{ backup_webhook_url?: string }>();
  return String(row?.backup_webhook_url ?? '').trim();
}

async function buildFullBackupPayload(
  db: D1DatabaseLike,
  trigger: 'manual' | 'scheduled_daily',
  referenceDate: Date = new Date()
): Promise<{
  app: string;
  trigger: string;
  exportedAt: string;
  exportedAtUtc: string;
  dateKey: string;
  fileName: string;
  summary: Record<string, number>;
  data: Record<string, unknown[]>;
}> {
  const [
    ordersRes,
    archivedRes,
    archivedCustRes,
    productsRes,
    customersRes,
    ridersRes,
    riderSettlementsRes,
    suppliersRes,
    purchasesRes,
    paymentsRes,
    expensesRes,
    creditsRes,
    creditPaymentsRes,
    channelSalesRes,
    cashbookRes,
    capitalTxRes,
    capitalLoansRes,
    capitalRepaymentsRes,
    ownerLoansRes,
    ownerLoanRepaymentsRes,
    partnerLedgerRes,
    staffPartnersRes,
    staffAttendanceRes,
    peshgiRes,
    equityPayoutsRes,
    bankTransfersRes,
    investmentFundRes,
    allahFundRes,
    fridaySettlementsRes,
    refundsRes,
    orderSequencesRes,
    reviewsRes,
    auditLogRes,
    summariesRes,
    settingsRes,
  ] = await Promise.all([
    db.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT 5000').all(),
    db.prepare('SELECT * FROM archived_orders ORDER BY date_key DESC LIMIT 500').all(),
    db.prepare('SELECT * FROM archived_customer_orders ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT id, name_en, name_ur, category, price_per_unit, unit, in_stock, stock_qty, show_on_home, image_version, sort_order, updated_at FROM products ORDER BY sort_order ASC LIMIT 2000').all(),
    db.prepare('SELECT id, name, phone, username, email, last_house_no, last_lat, last_lng, total_orders, total_spent, last_order_at, updated_at FROM customers ORDER BY updated_at DESC LIMIT 5000').all(),
    db.prepare('SELECT id, uid, name, username, email, phone, active, created_at FROM riders ORDER BY created_at DESC LIMIT 500').all(),
    db.prepare('SELECT * FROM rider_cash_settlements ORDER BY created_at DESC LIMIT 2000').all(),
    db.prepare('SELECT * FROM suppliers ORDER BY updated_at DESC LIMIT 2000').all(),
    db.prepare('SELECT id, date_key, vegetable_name, product_id, kg_bought, rate_per_kg, total_amount, supplier_id, supplier_name, amount_paid_now, payment_method, note, created_at FROM purchases ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT id, supplier_id, supplier_name, date_key, amount, payment_method, note, created_at FROM supplier_payments ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT id, date_key, category, amount, payment_method, note, created_at FROM expenses ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT id, customer_name, customer_phone, channel, order_id, amount_due, amount_paid, balance, note, date_key, updated_at FROM customer_credit ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT id, credit_id, customer_key, customer_name, customer_phone, amount, payment_method, date_key, note, created_at FROM customer_credit_payments ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT id, channel, amount, payment_method, date_key, note, created_at FROM channel_sales ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT id, date_key, direction, amount, payment_mode, category, source_type, source_id, party_name, note, created_at FROM cashbook_entries ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT id, person_id, person_name, role, tx_type, amount, payment_method, title, date_key, note, created_at FROM capital_transactions ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT * FROM capital_loans ORDER BY date_key DESC LIMIT 2000').all(),
    db.prepare('SELECT * FROM capital_repayments ORDER BY date_key DESC LIMIT 2000').all(),
    db.prepare('SELECT * FROM owner_loans ORDER BY date_key DESC LIMIT 2000').all(),
    db.prepare('SELECT * FROM owner_loan_repayments ORDER BY date_key DESC LIMIT 2000').all(),
    db.prepare('SELECT * FROM partner_ledger_entries ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT * FROM staff_partners ORDER BY created_at DESC LIMIT 500').all(),
    db.prepare('SELECT * FROM staff_attendance ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT * FROM peshgi_advances ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT * FROM equity_payouts ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT * FROM bank_transfers ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT * FROM investment_fund_entries ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT * FROM allah_fund_entries ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT * FROM friday_settlements ORDER BY period_end DESC LIMIT 500').all(),
    db.prepare('SELECT * FROM refunds ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT * FROM order_sequences LIMIT 200').all(),
    db.prepare('SELECT * FROM reviews ORDER BY created_at DESC LIMIT 5000').all(),
    db.prepare('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 2000').all(),
    db.prepare('SELECT * FROM daily_summary ORDER BY date_key DESC LIMIT 1000').all(),
    db.prepare('SELECT id, business_name_en, business_name_ur, whatsapp_number, facebook_url, tiktok_url, delivery_fee, standard_delivery_fee, free_delivery_above, minimum_order_amount, urgent_delivery_fee, online_payment_enabled, online_payment_mode, online_account_name, online_account_number, online_business_name, online_till_id, updated_at FROM business_settings LIMIT 5').all(),
  ]);

  const data = {
    orders: ordersRes.results ?? [],
    archivedOrders: archivedRes.results ?? [],
    archivedCustomerOrders: archivedCustRes.results ?? [],
    products: productsRes.results ?? [],
    customers: customersRes.results ?? [],
    riders: ridersRes.results ?? [],
    riderCashSettlements: riderSettlementsRes.results ?? [],
    suppliers: suppliersRes.results ?? [],
    purchases: purchasesRes.results ?? [],
    supplierPayments: paymentsRes.results ?? [],
    expenses: expensesRes.results ?? [],
    customerCredit: creditsRes.results ?? [],
    customerCreditPayments: creditPaymentsRes.results ?? [],
    channelSales: channelSalesRes.results ?? [],
    cashbookEntries: cashbookRes.results ?? [],
    capitalTransactions: capitalTxRes.results ?? [],
    capitalLoans: capitalLoansRes.results ?? [],
    capitalRepayments: capitalRepaymentsRes.results ?? [],
    ownerLoans: ownerLoansRes.results ?? [],
    ownerLoanRepayments: ownerLoanRepaymentsRes.results ?? [],
    partnerLedgerEntries: partnerLedgerRes.results ?? [],
    staffPartners: staffPartnersRes.results ?? [],
    staffAttendance: staffAttendanceRes.results ?? [],
    peshgiAdvances: peshgiRes.results ?? [],
    equityPayouts: equityPayoutsRes.results ?? [],
    bankTransfers: bankTransfersRes.results ?? [],
    investmentFundEntries: investmentFundRes.results ?? [],
    allahFundEntries: allahFundRes.results ?? [],
    fridaySettlements: fridaySettlementsRes.results ?? [],
    refunds: refundsRes.results ?? [],
    orderSequences: orderSequencesRes.results ?? [],
    reviews: reviewsRes.results ?? [],
    auditLog: auditLogRes.results ?? [],
    dailySummaries: summariesRes.results ?? [],
    settings: settingsRes.results ?? [],
  };

  const pkt = getPktNowParts(referenceDate);
  const pktExportedAt = `${pkt.dateKey}T${String(pkt.hour).padStart(2, '0')}:${String(pkt.minute).padStart(2, '0')}:${String(pkt.second).padStart(2, '0')}+05:00`;
  const fileName = `Tokra_Backup_${pkt.dateKey}.json`;

  return {
    app: 'Tokra',
    trigger,
    exportedAt: pktExportedAt,
    exportedAtUtc: referenceDate.toISOString(),
    dateKey: pkt.dateKey,
    fileName,
    summary: {
      orders: data.orders.length,
      archivedDays: data.archivedOrders.length,
      products: data.products.length,
      customers: data.customers.length,
      riders: data.riders.length,
      riderCashSettlements: data.riderCashSettlements.length,
      suppliers: data.suppliers.length,
      purchases: data.purchases.length,
      expenses: data.expenses.length,
      customerCredit: data.customerCredit.length,
      cashbookEntries: data.cashbookEntries.length,
      fridaySettlements: data.fridaySettlements.length,
      refunds: data.refunds.length,
    },
    data,
  };
}

async function postBackupToWebhook(
  db: D1DatabaseLike,
  webhookUrl: string,
  trigger: 'manual' | 'scheduled_daily',
  referenceDate: Date = new Date()
): Promise<{ status: number; sentAt: string; dateKey: string; fileName: string; summary: Record<string, number> }> {
  if (!isValidGoogleAppsScriptWebhookUrl(webhookUrl)) {
    throw new RequestValidationError(
      'Webhook URL must be a valid HTTPS Google Apps Script URL (https://script.google.com/...).',
      400
    );
  }

  const payload = await buildFullBackupPayload(db, trigger, referenceDate);
  try {
    let res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'manual',
      signal: getExternalTimeoutSignal(),
    });
    // Google Apps Script web apps return 302 redirecting to script.googleusercontent.com/macros/echo.
    // Validate the redirect target against the strict Apps Script allowlist before following once.
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location') || '';
      const resolvedLocation = location ? new URL(location, webhookUrl).toString() : '';
      if (!resolvedLocation || !isValidGoogleAppsScriptWebhookUrl(resolvedLocation)) {
        throw new RequestValidationError('Backup webhook attempted to redirect to an untrusted host.', 502);
      }
      res = await fetch(resolvedLocation, {
        method: res.status === 307 || res.status === 308 ? 'POST' : 'GET',
        ...(res.status === 307 || res.status === 308
          ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
          : {}),
        redirect: 'error',
        signal: getExternalTimeoutSignal(),
      });
    }
    if (!res.ok) {
      throw new RequestValidationError(`Backup webhook responded with HTTP ${res.status}.`, 502);
    }
    return {
      status: res.status,
      sentAt: payload.exportedAt,
      dateKey: payload.dateKey,
      fileName: payload.fileName,
      summary: payload.summary,
    };
  } catch (err) {
    if (err instanceof RequestValidationError) throw err;
    throw new RequestValidationError('Could not deliver backup to the Google Apps Script URL. Check deployment permissions (Anyone).', 502);
  }
}

export async function runScheduledDailyBackup(
  env: WorkerEnv,
  referenceDate: Date = new Date()
): Promise<{
  ok: boolean;
  skipped: boolean;
  dateKey: string;
  fileName: string;
  reason?: string;
  sentAt?: string;
}> {
  await ensureSchemaMigrations(env.DB);
  const pktDateKey = getPktNowParts(referenceDate).dateKey;
  const fileName = `Tokra_Backup_${pktDateKey}.json`;

  const webhookUrl = await getSavedBackupWebhookUrl(env.DB);
  if (!webhookUrl || !isValidGoogleAppsScriptWebhookUrl(webhookUrl)) {
    return { ok: false, skipped: true, dateKey: pktDateKey, fileName, reason: 'no_webhook_configured' };
  }

  // Strict once-per-PKT-day atomic claim so cron retries or multiple isolates never upload duplicates
  const claimRes = await env.DB.prepare(
    `INSERT INTO scheduled_backup_runs (date_key, status, file_name, sent_at, updated_at)
     VALUES (?, 'in_progress', ?, '', datetime('now'))
     ON CONFLICT(date_key) DO NOTHING`
  )
    .bind(pktDateKey, fileName)
    .run();

  if (Number(claimRes.meta?.changes ?? 0) === 0) {
    return {
      ok: true,
      skipped: true,
      dateKey: pktDateKey,
      fileName,
      reason: 'already_backed_up_today',
    };
  }

  try {
    const result = await postBackupToWebhook(env.DB, webhookUrl, 'scheduled_daily', referenceDate);
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE scheduled_backup_runs
         SET status = 'sent', file_name = ?, sent_at = ?, updated_at = datetime('now')
         WHERE date_key = ?`
      ).bind(result.fileName, result.sentAt, pktDateKey),
      env.DB.prepare(
        "UPDATE business_settings SET backup_last_sent_at = datetime('now') WHERE id = 'business'"
      ),
    ]);
    return {
      ok: true,
      skipped: false,
      dateKey: pktDateKey,
      fileName: result.fileName,
      sentAt: result.sentAt,
    };
  } catch (err) {
    // Release pending claim if webhook failed so a manual or subsequent retry can succeed
    await env.DB.prepare(
      "DELETE FROM scheduled_backup_runs WHERE date_key = ? AND status = 'in_progress'"
    )
      .bind(pktDateKey)
      .run()
      .catch(() => {});
    const reason = err instanceof Error ? err.message : 'Scheduled daily backup failed';
    console.error('Scheduled 11 PM PKT daily backup failed:', err);
    return { ok: false, skipped: false, dateKey: pktDateKey, fileName, reason };
  }
}

async function maybeArchiveOldOrders(db: D1DatabaseLike, force = false): Promise<void> {
  const now = Date.now();
  const lastRun = lastArchiveRunByDb.get(db) ?? 0;
  if (!force && now - lastRun < ARCHIVE_CHECK_INTERVAL_MS) return;
  lastArchiveRunByDb.set(db, now);
  try {
    await archiveOldOrders(db);
  } catch (err) {
    console.error('Background order archival error:', err);
  }
}

export async function runScheduledMaintenance(env: WorkerEnv): Promise<void> {
  await ensureSchemaMigrations(env.DB);
  await maybeArchiveOldOrders(env.DB, true);
  try {
    await env.DB.prepare("DELETE FROM password_resets WHERE expires_at < datetime('now', '-1 day')").run();
  } catch (err) {
    console.error('Scheduled password_resets cleanup error:', err);
  }
  try {
    await env.DB.prepare('DELETE FROM revoked_tokens WHERE expires_at < ?').bind(Date.now()).run();
  } catch (err) {
    console.error('Scheduled revoked_tokens cleanup error:', err);
  }
  try {
    const nowMs = Date.now();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM rate_limit_counters WHERE reset_at < ? AND locked_until < ?').bind(nowMs, nowMs),
      env.DB.prepare('DELETE FROM order_idempotency WHERE expires_at < ?').bind(nowMs),
    ]);
  } catch (err) {
    console.error('Scheduled rate_limit/idempotency cleanup error:', err);
  }
  await pruneWatchdogTables(env.DB);
}

export async function runDailyWatchdogReport(
  env: WorkerEnv,
  trigger: 'scheduled_8pm' | 'manual_test' = 'scheduled_8pm'
): Promise<{ report: WatchdogReportPayload; delivery: WatchdogDispatchStatus }> {
  await ensureSchemaMigrations(env.DB);
  const report = await compileWatchdogReport(env, {
    forceFreshUptime: true,
  });
  const delivery = await dispatchWatchdogReport(env, report, trigger);
  return { report, delivery };
}

const LIVE_WALLET_CACHE_TTL_MS = 15_000;
const liveWalletCacheByDb = new WeakMap<
  D1DatabaseLike,
  { dateKey: string; expiresAt: number; snapshot: LiveWalletSnapshot }
>();

function invalidateLiveWalletCache(db: D1DatabaseLike): void {
  liveWalletCacheByDb.delete(db);
}

function getEdgeCache(): Cache | null {
  try {
    const cfCaches = (globalThis as unknown as { caches?: { default?: Cache } }).caches;
    return cfCaches?.default ?? null;
  } catch {
    return null;
  }
}

function getProductsCacheKey(origin: string): Request {
  return new Request(`${origin}/api/products`, { method: 'GET' });
}

function getSettingsCacheKey(origin: string): Request {
  return new Request(`${origin}/api/settings`, { method: 'GET' });
}

async function invalidateProductsCache(db: D1DatabaseLike, origin: string): Promise<void> {
  productsMemoryCacheByDb.delete(db);
  const edgeCache = getEdgeCache();
  if (edgeCache) {
    try {
      await edgeCache.delete(getProductsCacheKey(origin));
    } catch {
      // Ignore edge cache delete failures
    }
  }
}

async function invalidateSettingsCache(db: D1DatabaseLike, origin: string): Promise<void> {
  settingsMemoryCacheByDb.delete(db);
  const edgeCache = getEdgeCache();
  if (edgeCache) {
    try {
      await edgeCache.delete(getSettingsCacheKey(origin));
    } catch {
      // Ignore edge cache delete failures
    }
  }
}

function matchesIfNoneMatch(headerVal: string | null, currentEtag: string): boolean {
  if (!headerVal) return false;
  if (headerVal.trim() === '*') return true;
  const cleanTarget = currentEtag.replace(/^W\//, '').replace(/^"|"$/g, '');
  return headerVal
    .split(',')
    .map((part) => part.trim().replace(/^W\//, '').replace(/^"|"$/g, ''))
    .includes(cleanTarget);
}

class RequestValidationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'RequestValidationError';
    this.status = status;
  }
}

class SlidingWindowLimiter {
  private readonly store = new Map<string, number[]>();
  private readonly maxKeys: number;
  private readonly windowMs: number;
  private readonly maxHits: number;

  constructor(windowMs: number, maxHits: number, maxKeys = 5000) {
    this.windowMs = windowMs;
    this.maxHits = maxHits;
    this.maxKeys = maxKeys;
  }

  private pruneOldestIfNeeded(now: number): void {
    if (this.store.size < this.maxKeys) return;
    for (const [k, list] of this.store.entries()) {
      const fresh = list.filter((t) => now - t < this.windowMs);
      if (fresh.length === 0) {
        this.store.delete(k);
      } else {
        this.store.set(k, fresh);
      }
      if (this.store.size < this.maxKeys) return;
    }
    const firstKey = this.store.keys().next().value;
    if (firstKey !== undefined) {
      this.store.delete(firstKey);
    }
  }

  allow(key: string): boolean {
    const now = Date.now();
    this.pruneOldestIfNeeded(now);
    const prev = this.store.get(key) ?? [];
    const active = prev.filter((t) => now - t < this.windowMs);
    if (active.length >= this.maxHits) {
      this.store.set(key, active);
      return false;
    }
    active.push(now);
    this.store.set(key, active);
    return true;
  }

  isAllowed(key: string): boolean {
    const now = Date.now();
    const prev = this.store.get(key);
    if (!prev) return true;
    const active = prev.filter((t) => now - t < this.windowMs);
    if (active.length === 0) {
      this.store.delete(key);
      return true;
    }
    this.store.set(key, active);
    return active.length < this.maxHits;
  }

  record(key: string): void {
    const now = Date.now();
    this.pruneOldestIfNeeded(now);
    const prev = this.store.get(key) ?? [];
    const active = prev.filter((t) => now - t < this.windowMs);
    active.push(now);
    this.store.set(key, active);
  }

  reset(key: string): void {
    this.store.delete(key);
  }
}

const orderLookupIpLimiter = new SlidingWindowLimiter(60 * 1000, 45);
const orderTrackIpLimiter = new SlidingWindowLimiter(15 * 60 * 1000, 12);
const reviewSubmitLimiter = new SlidingWindowLimiter(15 * 60 * 1000, 6);
const productsFreshLimiter = new SlidingWindowLimiter(60 * 1000, 6);
const settingsFreshLimiter = new SlidingWindowLimiter(60 * 1000, 6);
const telemetryBeaconIpLimiter = new SlidingWindowLimiter(15 * 60 * 1000, 20);
const watchdogManualSendLimiter = new SlidingWindowLimiter(15 * 60 * 1000, 5);
const orderFingerprintCache = new Map<string, number>();

const RATE_LIMIT_WINDOW_15M_MS = 15 * 60 * 1000;
const ORDER_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const lastRateLimitPurgeByDb = new WeakMap<D1DatabaseLike, number>();
const lastIdempotencyPurgeByDb = new WeakMap<D1DatabaseLike, number>();

async function maybePurgeExpiredRateLimits(db: D1DatabaseLike, nowMs: number): Promise<void> {
  const last = lastRateLimitPurgeByDb.get(db) ?? 0;
  if (nowMs - last < 5 * 60 * 1000) return;
  lastRateLimitPurgeByDb.set(db, nowMs);
  try {
    await db
      .prepare('DELETE FROM rate_limit_counters WHERE reset_at < ? AND locked_until < ?')
      .bind(nowMs, nowMs)
      .run();
  } catch {
    // Non-fatal lazy purge
  }
}

async function maybePurgeExpiredIdempotency(db: D1DatabaseLike, nowMs: number): Promise<void> {
  const last = lastIdempotencyPurgeByDb.get(db) ?? 0;
  if (nowMs - last < 5 * 60 * 1000) return;
  lastIdempotencyPurgeByDb.set(db, nowMs);
  try {
    await db.prepare('DELETE FROM order_idempotency WHERE expires_at < ?').bind(nowMs).run();
  } catch {
    // Non-fatal lazy purge
  }
}

async function d1RateLimitAllow(
  db: D1DatabaseLike,
  bucketKey: string,
  windowMs: number,
  maxHits: number
): Promise<boolean> {
  const nowMs = Date.now();
  const nextResetAt = nowMs + windowMs;
  await maybePurgeExpiredRateLimits(db, nowMs);
  const row = await db
    .prepare(
      `INSERT INTO rate_limit_counters (bucket_key, count, reset_at, locked_until, updated_at)
       VALUES (?, 1, ?, 0, datetime('now'))
       ON CONFLICT(bucket_key) DO UPDATE SET
         count = CASE
           WHEN rate_limit_counters.locked_until > ? THEN rate_limit_counters.count + 1
           WHEN rate_limit_counters.reset_at <= ? THEN 1
           ELSE rate_limit_counters.count + 1
         END,
         reset_at = CASE
           WHEN rate_limit_counters.locked_until > ? THEN rate_limit_counters.reset_at
           WHEN rate_limit_counters.reset_at <= ? THEN ?
           ELSE rate_limit_counters.reset_at
         END,
         locked_until = CASE
           WHEN rate_limit_counters.locked_until > ? THEN rate_limit_counters.locked_until
           WHEN rate_limit_counters.reset_at <= ? THEN 0
           WHEN rate_limit_counters.count + 1 > ? THEN rate_limit_counters.reset_at
           ELSE rate_limit_counters.locked_until
         END,
         updated_at = datetime('now')
       RETURNING count, reset_at, locked_until`
    )
    .bind(
      bucketKey,
      nextResetAt,
      nowMs,
      nowMs,
      nowMs,
      nowMs,
      nextResetAt,
      nowMs,
      nowMs,
      maxHits
    )
    .first<{ count?: number; reset_at?: number; locked_until?: number }>();

  const lockedUntil = Number(row?.locked_until ?? 0);
  const count = Number(row?.count ?? 1);
  if (lockedUntil > nowMs) return false;
  return count <= maxHits;
}

async function d1RateLimitIsAllowed(
  db: D1DatabaseLike,
  bucketKey: string,
  maxHits: number
): Promise<boolean> {
  const nowMs = Date.now();
  const row = await db
    .prepare('SELECT count, reset_at, locked_until FROM rate_limit_counters WHERE bucket_key = ? LIMIT 1')
    .bind(bucketKey)
    .first<{ count?: number; reset_at?: number; locked_until?: number }>();
  if (!row) return true;
  if (Number(row.locked_until ?? 0) > nowMs) return false;
  if (Number(row.reset_at ?? 0) <= nowMs) return true;
  return Number(row.count ?? 0) < maxHits;
}

async function d1RateLimitRecord(
  db: D1DatabaseLike,
  bucketKey: string,
  windowMs: number,
  maxHits: number
): Promise<{ count: number; locked: boolean }> {
  const nowMs = Date.now();
  const nextResetAt = nowMs + windowMs;
  await maybePurgeExpiredRateLimits(db, nowMs);
  const row = await db
    .prepare(
      `INSERT INTO rate_limit_counters (bucket_key, count, reset_at, locked_until, updated_at)
       VALUES (?, 1, ?, CASE WHEN 1 >= ? THEN ? ELSE 0 END, datetime('now'))
       ON CONFLICT(bucket_key) DO UPDATE SET
         count = CASE
           WHEN rate_limit_counters.reset_at <= ? AND rate_limit_counters.locked_until <= ? THEN 1
           ELSE rate_limit_counters.count + 1
         END,
         reset_at = CASE
           WHEN rate_limit_counters.reset_at <= ? AND rate_limit_counters.locked_until <= ? THEN ?
           ELSE rate_limit_counters.reset_at
         END,
         locked_until = CASE
           WHEN rate_limit_counters.reset_at <= ? AND rate_limit_counters.locked_until <= ?
             THEN CASE WHEN 1 >= ? THEN ? ELSE 0 END
           WHEN rate_limit_counters.count + 1 >= ?
             THEN MAX(rate_limit_counters.locked_until, rate_limit_counters.reset_at)
           ELSE rate_limit_counters.locked_until
         END,
         updated_at = datetime('now')
       RETURNING count, locked_until`
    )
    .bind(
      bucketKey,
      nextResetAt,
      maxHits,
      nextResetAt,
      nowMs,
      nowMs,
      nowMs,
      nowMs,
      nextResetAt,
      nowMs,
      nowMs,
      maxHits,
      nextResetAt,
      maxHits
    )
    .first<{ count?: number; locked_until?: number }>();
  const count = Number(row?.count ?? 1);
  const locked = Number(row?.locked_until ?? 0) > nowMs || count >= maxHits;
  return { count, locked };
}

async function d1RateLimitReset(db: D1DatabaseLike, bucketKey: string): Promise<void> {
  try {
    await db.prepare('DELETE FROM rate_limit_counters WHERE bucket_key = ?').bind(bucketKey).run();
  } catch {
    // Non-fatal reset
  }
}

export function getPktNowParts(referenceDate: Date = new Date()): {
  year: string;
  month: string;
  day: string;
  monthKey: string;
  mmdd: string;
  dateKey: string;
  hour: number;
  minute: number;
  second: number;
} {
  const pkt = new Date(referenceDate.getTime() + 5 * 60 * 60 * 1000);
  const year = String(pkt.getUTCFullYear());
  const month = String(pkt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(pkt.getUTCDate()).padStart(2, '0');
  return {
    year,
    month,
    day,
    monthKey: `${year}-${month}`,
    mmdd: `${month}${day}`,
    dateKey: `${year}-${month}-${day}`,
    hour: pkt.getUTCHours(),
    minute: pkt.getUTCMinutes(),
    second: pkt.getUTCSeconds(),
  };
}

export async function allocateMonthlyOrderNumber(
  db: D1DatabaseLike,
  referenceDate: Date = new Date()
): Promise<string> {
  const pkt = getPktNowParts(referenceDate);
  const row = await db
    .prepare(
      `INSERT INTO order_sequences (month_key, last_seq)
       VALUES (?, 1)
       ON CONFLICT(month_key) DO UPDATE SET last_seq = last_seq + 1
       RETURNING last_seq`
    )
    .bind(pkt.monthKey)
    .first<{ last_seq: number }>();
  const seq = Math.max(1, Number(row?.last_seq ?? 1));
  return `TK-${pkt.mmdd}-${String(seq).padStart(4, '0')}`;
}

function mapPublicReviewRow(row: Record<string, unknown>): CustomerReview {
  return {
    id: String(row.id ?? ''),
    customerName: String(row.customer_name ?? 'Tokra Customer'),
    rating: Math.max(1, Math.min(5, Math.round(Number(row.rating ?? 5)))),
    comment: String(row.comment ?? ''),
    featured: Boolean(row.featured),
    adminReply: String(row.admin_reply ?? ''),
    repliedAt: String(row.replied_at ?? ''),
    createdAt: String(row.created_at ?? ''),
    verifiedBuyer: true,
  };
}

function mapAdminReviewRow(row: Record<string, unknown>): AdminReview {
  return {
    ...mapPublicReviewRow(row),
    customerId: String(row.customer_id ?? ''),
    orderId: String(row.order_id ?? ''),
    phone: String(row.phone ?? ''),
  };
}

function checkDuplicateOrderFingerprint(fingerprint: string): boolean {
  const now = Date.now();
  const cooldownMs = 60_000;
  if (orderFingerprintCache.size > 2000) {
    for (const [k, ts] of orderFingerprintCache.entries()) {
      if (now - ts >= cooldownMs) orderFingerprintCache.delete(k);
    }
  }
  const prevTs = orderFingerprintCache.get(fingerprint);
  if (prevTs !== undefined && now - prevTs < cooldownMs) {
    return false;
  }
  orderFingerprintCache.set(fingerprint, now);
  return true;
}

function parseBoundedInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  const floored = Math.floor(n);
  return Math.min(max, Math.max(min, floored));
}

function isValidDateKey(dateKey: string): boolean {
  if (!DATE_KEY_REGEX.test(dateKey)) return false;
  const parsed = Date.parse(`${dateKey}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return false;
  return new Date(parsed).toISOString().slice(0, 10) === dateKey;
}

function isReasonableOrderDateKey(dateKey: string): boolean {
  if (!isValidDateKey(dateKey)) return false;
  const submittedMs = Date.parse(`${dateKey}T12:00:00Z`);
  const nowMs = Date.now();
  return Math.abs(submittedMs - nowMs) <= 36 * 60 * 60 * 1000;
}

function isReasonableDeliveryDateKey(dateKey: string): boolean {
  if (!isValidDateKey(dateKey)) return false;
  const submittedMs = Date.parse(`${dateKey}T12:00:00Z`);
  const nowMs = Date.now();
  const minMs = nowMs - 36 * 60 * 60 * 1000;
  const maxMs = nowMs + 14 * 24 * 60 * 60 * 1000;
  return submittedMs >= minMs && submittedMs <= maxMs;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function getSigningSecret(request: Request, env: WorkerEnv): Promise<string> {
  const configured = env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;

  // Never derive session signing keys from password hashes or weak defaults in production
  if (isProductionRuntime(request, env)) {
    throw new RequestValidationError(
      'Server security configuration incomplete: SESSION_SECRET must be configured.',
      503
    );
  }

  if (!ephemeralSecretHex) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    ephemeralSecretHex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return ephemeralSecretHex;
}

const SECURITY_RESPONSE_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

const SESSION_COOKIE_NAME = 'tokra_session';

function parseCookieValue(request: Request, cookieName: string): string | null {
  const raw = request.headers.get('Cookie');
  if (!raw) return null;
  const parts = raw.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name === cookieName) {
      const val = part.slice(eqIdx + 1).trim();
      if (!val) return null;
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return null;
}

function isLocalPlainHttpRequest(request: Request): boolean {
  try {
    const reqUrl = new URL(request.url);
    const forwardedProto = (request.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
    const effectiveProto = forwardedProto ? `${forwardedProto}:` : reqUrl.protocol.toLowerCase();
    if (effectiveProto === 'https:') return false;
    const host = reqUrl.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
}

function buildSessionCookieHeader(token: string, ttlMs: number, request: Request): string {
  const maxAge = Math.max(60, Math.floor(ttlMs / 1000));
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAge}`,
  ];
  if (!isLocalPlainHttpRequest(request)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function buildClearSessionCookieHeader(request: Request): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (!isLocalPlainHttpRequest(request)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function withSessionCookie(response: Response, token: string, ttlMs: number, request: Request): Response {
  const headers = new Headers(response.headers);
  headers.append('Set-Cookie', buildSessionCookieHeader(token, ttlMs, request));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function withClearedSessionCookie(response: Response, request: Request): Response {
  const headers = new Headers(response.headers);
  headers.append('Set-Cookie', buildClearSessionCookieHeader(request));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function getExpectedRequestOrigin(request: Request): string {
  const reqUrl = new URL(request.url);
  const forwardedProto = (request.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  const forwardedHost = (request.headers.get('x-forwarded-host') || '').split(',')[0].trim();
  const proto = forwardedProto === 'https' || forwardedProto === 'http' ? `${forwardedProto}:` : reqUrl.protocol;
  const host = forwardedHost || request.headers.get('host')?.trim() || reqUrl.host;
  try {
    return new URL(`${proto}//${host}`).origin.toLowerCase();
  } catch {
    return reqUrl.origin.toLowerCase();
  }
}

function extractAuthToken(request: Request): { token: string; source: 'cookie' | 'bearer' } | null {
  const cookieToken = parseCookieValue(request, SESSION_COOKIE_NAME);
  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' };
  }
  const authHeader = request.headers.get('Authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    if (bearerToken) {
      return { token: bearerToken, source: 'bearer' };
    }
  }
  return null;
}

function checkCookieCsrfOrigin(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method !== 'POST' && method !== 'PUT' && method !== 'PATCH' && method !== 'DELETE') {
    return true;
  }
  // Enforce CSRF origin checks whenever cookie authentication is present (and not pure Bearer header)
  const hasSessionCookie = Boolean(parseCookieValue(request, SESSION_COOKIE_NAME));
  const hasBearer = (request.headers.get('Authorization') || '').startsWith('Bearer ');
  if (!hasSessionCookie || hasBearer) {
    return true;
  }

  const expectedOrigin = getExpectedRequestOrigin(request);
  const originHeader = request.headers.get('Origin');
  if (originHeader !== null) {
    const trimmed = originHeader.trim();
    if (!trimmed || trimmed.toLowerCase() === 'null') return false;
    try {
      return new URL(trimmed).origin.toLowerCase() === expectedOrigin;
    } catch {
      return false;
    }
  }

  // Fallback to Referer ONLY when Origin header is absent
  const refererHeader = request.headers.get('Referer');
  if (!refererHeader) return false;
  try {
    return new URL(refererHeader.trim()).origin.toLowerCase() === expectedOrigin;
  } catch {
    return false;
  }
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_RESPONSE_HEADERS,
    },
  });
}

function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ error: message }, status);
}

function unauthorizedResponse(message = 'Unauthorized'): Response {
  return new Response(JSON.stringify({ error: message }), {
    status: 401,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'WWW-Authenticate': 'Bearer realm="Tokra API"',
      ...SECURITY_RESPONSE_HEADERS,
    },
  });
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function timingSafeCompareStrings(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  return constantTimeEqualBytes(new Uint8Array(hashA), new Uint8Array(hashB));
}

async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return `pbkdf2_sha256$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(derived))}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'pbkdf2_sha256') return false;
  const salt = hexToBytes(parts[1]);
  const expected = hexToBytes(parts[2]);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return constantTimeEqualBytes(new Uint8Array(derived), expected);
}

const RECOVERY_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function normalizeRecoveryCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

async function generateAdminRecoveryCodes(): Promise<{
  plaintextCodes: string[];
  hashedEntries: HashedRecoveryCode[];
}> {
  const plaintextCodes: string[] = [];
  const hashedEntries: HashedRecoveryCode[] = [];

  for (let i = 0; i < 8; i++) {
    const rand = new Uint8Array(8);
    crypto.getRandomValues(rand);
    let chunk1 = '';
    let chunk2 = '';
    for (let j = 0; j < 4; j++) {
      chunk1 += RECOVERY_CODE_ALPHABET[rand[j] % RECOVERY_CODE_ALPHABET.length];
      chunk2 += RECOVERY_CODE_ALPHABET[rand[j + 4] % RECOVERY_CODE_ALPHABET.length];
    }
    const code = `TK-${chunk1}-${chunk2}`;
    const saltBytes = new Uint8Array(12);
    crypto.getRandomValues(saltBytes);
    const salt = bytesToHex(saltBytes);
    const hash = await sha256Hex(`${salt}::${normalizeRecoveryCode(code)}`);
    plaintextCodes.push(code);
    hashedEntries.push({ salt, hash, used: false });
  }

  return { plaintextCodes, hashedEntries };
}

function parseHashedRecoveryCodes(rawJson: unknown): HashedRecoveryCode[] {
  if (typeof rawJson !== 'string' || !rawJson.trim()) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is HashedRecoveryCode =>
        Boolean(item) &&
        typeof item.salt === 'string' &&
        typeof item.hash === 'string' &&
        typeof item.used === 'boolean'
    );
  } catch {
    return [];
  }
}

async function persistAdminRecoveryCodes(
  db: D1DatabaseLike,
  hashedEntries: HashedRecoveryCode[]
): Promise<void> {
  const serialized = JSON.stringify(hashedEntries);
  await db
    .prepare("UPDATE admin_credentials SET recovery_codes_json = ?, updated_at = datetime('now') WHERE id = 'primary'")
    .bind(serialized)
    .run();
  // Mirror hashed codes in D1 business_settings as required
  await db
    .prepare(
      `INSERT INTO business_settings (id, admin_recovery_codes_json, updated_at)
       VALUES ('business', ?, datetime('now'))
       ON CONFLICT(id) DO UPDATE SET
         admin_recovery_codes_json = excluded.admin_recovery_codes_json,
         updated_at = datetime('now')`
    )
    .bind(serialized)
    .run();
}

async function loadAdminRecoveryCodes(db: D1DatabaseLike): Promise<HashedRecoveryCode[]> {
  const [adminRow, settingsRow] = await Promise.all([
    db
      .prepare("SELECT recovery_codes_json FROM admin_credentials WHERE id = 'primary' LIMIT 1")
      .first<{ recovery_codes_json?: string }>(),
    db
      .prepare("SELECT admin_recovery_codes_json FROM business_settings WHERE id = 'business' LIMIT 1")
      .first<{ admin_recovery_codes_json?: string }>(),
  ]);
  const fromAdmin = parseHashedRecoveryCodes(adminRow?.recovery_codes_json);
  if (fromAdmin.length > 0) return fromAdmin;
  return parseHashedRecoveryCodes(settingsRow?.admin_recovery_codes_json);
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function signAuthToken(payload: AuthTokenPayload, secret: string): Promise<string> {
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
  const payloadB64 = toBase64Url(payloadBytes);
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  return `${payloadB64}.${toBase64Url(new Uint8Array(sig))}`;
}

async function verifyAuthToken(token: string, secret: string): Promise<AuthTokenPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;
  try {
    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(sigB64);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes as BufferSource,
      new TextEncoder().encode(payloadB64)
    );
    if (!valid) return null;
    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64))) as AuthTokenPayload;
    if (!decoded || typeof decoded.exp !== 'number' || decoded.exp < Date.now()) {
      return null;
    }
    if (decoded.role !== 'admin' && decoded.role !== 'rider' && decoded.role !== 'customer') return null;
    const uname = normalizeUsername(decoded.username || decoded.email);
    if (!uname) return null;
    return {
      ...decoded,
      username: uname,
      email: decoded.email || uname,
    };
  } catch {
    return null;
  }
}

async function authenticateRequest(request: Request, env: WorkerEnv): Promise<AuthTokenPayload | null> {
  const extracted = extractAuthToken(request);
  if (!extracted) return null;
  const token = extracted.token;
  const secret = await getSigningSecret(request, env);
  const payload = await verifyAuthToken(token, secret);
  if (!payload) return null;

  await ensureSchemaMigrations(env.DB);

  if (await isAuthTokenRevoked(env.DB, token)) {
    return null;
  }

  const tokenVersion = typeof payload.tv === 'number' && Number.isFinite(payload.tv) ? payload.tv : 1;

  if (payload.role === 'admin') {
    if (payload.uid !== 'admin') return null;
    const adminRow = await env.DB.prepare(
      "SELECT token_version FROM admin_credentials WHERE id = 'primary' LIMIT 1"
    ).first<{ token_version?: number }>();
    if (adminRow && Number(adminRow.token_version ?? 1) !== tokenVersion) {
      return null;
    }
  }
  if (payload.role === 'rider') {
    const rider = await env.DB.prepare('SELECT uid, active, token_version FROM riders WHERE uid = ?')
      .bind(payload.uid)
      .first<{ uid: string; active: number; token_version?: number }>();
    if (!rider || !rider.active) return null;
    if (Number(rider.token_version ?? 1) !== tokenVersion) return null;
  }
  if (payload.role === 'customer') {
    const customer = await env.DB.prepare(
      "SELECT id, token_version FROM customers WHERE id = ? AND password_hash != '' LIMIT 1"
    )
      .bind(payload.uid)
      .first<{ id: string; token_version?: number }>();
    if (!customer) return null;
    if (Number(customer.token_version ?? 1) !== tokenVersion) return null;
  }
  return payload;
}

async function isUsernameTakenAnywhere(
  env: WorkerEnv,
  usernameClean: string,
  exclude?: { role: 'admin' } | { role: 'rider'; uid: string } | { role: 'customer'; id: string }
): Promise<boolean> {
  await ensureSchemaMigrations(env.DB);

  // Always reserve default admin username 'admintokra' for admin only
  if (exclude?.role !== 'admin' && usernameClean === 'admintokra') {
    return true;
  }

  if (exclude?.role !== 'admin') {
    const adminRow = await env.DB.prepare(
      "SELECT username, email FROM admin_credentials WHERE id = 'primary' LIMIT 1"
    ).first<{ username: string; email: string }>();
    if (adminRow) {
      const adminUname = normalizeUsername(adminRow.username || adminRow.email);
      if (adminUname && adminUname === usernameClean) return true;
    }
    if (getEnvAdminUsername(env) === usernameClean) {
      return true;
    }
  }

  const riderMatch =
    exclude?.role === 'rider'
      ? await env.DB.prepare('SELECT uid FROM riders WHERE username = ? AND uid != ? LIMIT 1')
          .bind(usernameClean, exclude.uid)
          .first()
      : await env.DB.prepare('SELECT uid FROM riders WHERE username = ? LIMIT 1')
          .bind(usernameClean)
          .first();
  if (riderMatch) return true;

  const customerMatch =
    exclude?.role === 'customer'
      ? await env.DB.prepare(
          "SELECT id FROM customers WHERE username = ? AND username != '' AND id != ? LIMIT 1"
        )
          .bind(usernameClean, exclude.id)
          .first()
      : await env.DB.prepare(
          "SELECT id FROM customers WHERE username = ? AND username != '' LIMIT 1"
        )
          .bind(usernameClean)
          .first();
  if (customerMatch) return true;

  return false;
}

async function readJsonBody<T = Record<string, unknown>>(
  request: Request,
  maxBytes = PUBLIC_JSON_MAX_BYTES
): Promise<T | null> {
  const contentLen = request.headers.get('content-length');
  if (contentLen) {
    const parsedLen = Number(contentLen);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      throw new RequestValidationError('Request payload is too large.', 413);
    }
  }
  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return null;
  }
  if (!rawText) return null;
  if (new TextEncoder().encode(rawText).byteLength > maxBytes) {
    throw new RequestValidationError('Request payload is too large.', 413);
  }
  try {
    const body = JSON.parse(rawText);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    return body as T;
  } catch {
    return null;
  }
}

function mapProductRow(row: Record<string, unknown>): Product {
  const stockRaw = row.stock_qty;
  const stockQty =
    stockRaw === null || stockRaw === undefined || stockRaw === ''
      ? null
      : Number.isFinite(Number(stockRaw))
      ? Number(stockRaw)
      : null;
  return {
    id: String(row.id),
    nameEn: String(row.name_en),
    nameUr: String(row.name_ur),
    category: String(row.category) as ProductCategory,
    pricePerUnit: Number(row.price_per_unit),
    unit: normalizeProductUnit(row.unit),
    inStock: Boolean(row.in_stock),
    stockQty,
    showOnHome: row.show_on_home == null ? true : Boolean(row.show_on_home),
    imageUrl: String(row.image_url ?? ''),
    sortOrder: Number(row.sort_order ?? 10),
    updatedAt: row.updated_at,
  };
}

interface PurchaseCostCacheEntry {
  byPid: Map<string, number>;
  byName: Map<string, number>;
  loadedAtMs: number;
}

const PURCHASE_COST_CACHE_TTL_MS = 5 * 60 * 1000;
const latestPurchaseCostCacheByDb = new WeakMap<D1DatabaseLike, PurchaseCostCacheEntry>();

function invalidateLatestPurchaseCostCache(db: D1DatabaseLike): void {
  latestPurchaseCostCacheByDb.delete(db);
}

async function getLatestPurchaseCostMaps(
  db: D1DatabaseLike
): Promise<{ byPid: Map<string, number>; byName: Map<string, number> }> {
  const existing = latestPurchaseCostCacheByDb.get(db);
  const nowMs = Date.now();
  if (existing && nowMs - existing.loadedAtMs < PURCHASE_COST_CACHE_TTL_MS) {
    return { byPid: existing.byPid, byName: existing.byName };
  }
  const byPid = new Map<string, number>();
  const byName = new Map<string, number>();
  try {
    const purCostRes = await db
      .prepare(
        `SELECT product_id, vegetable_name, rate_per_kg, kg_bought, total_amount
         FROM purchases
         ORDER BY date_key DESC, created_at DESC
         LIMIT 200`
      )
      .all<{
        product_id?: string;
        vegetable_name?: string;
        rate_per_kg?: number;
        kg_bought?: number;
        total_amount?: number;
      }>();
    for (const pr of purCostRes.results ?? []) {
      const kg = Number(pr.kg_bought ?? 0);
      const rate =
        Number(pr.rate_per_kg ?? 0) > 0
          ? Number(pr.rate_per_kg)
          : kg > 0 && Number(pr.total_amount ?? 0) > 0
          ? Math.round(Number(pr.total_amount) / kg)
          : 0;
      if (rate <= 0) continue;
      const pidKey = String(pr.product_id ?? '').trim();
      const nameKey = String(pr.vegetable_name ?? '').trim().toLowerCase();
      if (pidKey && !byPid.has(pidKey)) byPid.set(pidKey, rate);
      if (nameKey && !byName.has(nameKey)) byName.set(nameKey, rate);
    }
    latestPurchaseCostCacheByDb.set(db, { byPid, byName, loadedAtMs: nowMs });
  } catch {
    // non-fatal if purchases table has no matching rates
  }
  return { byPid, byName };
}

function canViewFullOrderAddress(
  viewer: { uid: string; role: string } | null,
  order: { customerId?: string; riderId?: string }
): boolean {
  if (!viewer) return false;
  if (viewer.role === 'admin') return true;
  if (viewer.role === 'rider' && Boolean(order.riderId) && order.riderId === viewer.uid) return true;
  if (viewer.role === 'customer' && Boolean(order.customerId) && order.customerId === viewer.uid) return true;
  return false;
}

function maskPhoneForPublic(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (s.length <= 4) return '••••';
  return `${s.slice(0, 4)}••••${s.slice(-3)}`;
}

function mapPublicOrderRow(row: Record<string, unknown>): Order {
  const mapped = mapOrderRow(row);
  return {
    ...mapped,
    customerPhone: maskPhoneForPublic(mapped.customerPhone),
    lat: null,
    lng: null,
    transactionId: '',
    senderNumber: '',
    riderId: '',
    riderName: '',
  };
}

function mapPublicOrderObject(mapped: Order): Order {
  return {
    ...mapped,
    customerPhone: maskPhoneForPublic(mapped.customerPhone),
    lat: null,
    lng: null,
    transactionId: '',
    senderNumber: '',
    riderId: '',
    riderName: '',
  };
}

function mapOrderRow(row: Record<string, unknown>): Order {
  let items: OrderItem[] = [];
  try {
    items = JSON.parse(String(row.items_json ?? '[]')) as OrderItem[];
  } catch {
    items = [];
  }
  const isUrgent = Boolean(row.is_urgent) || String(row.delivery_slot ?? '') === 'urgent';
  const dateKey = String(row.date_key);
  const rawDeliveryDate = String(row.delivery_date ?? '').trim();

  return {
    id: String(row.id),
    orderNumber: String(row.order_number),
    customerId: row.customer_id ? String(row.customer_id) : undefined,
    customerName: String(row.customer_name),
    customerPhone: String(row.customer_phone),
    houseNo: String(row.house_no),
    deliverySlot: normalizeDeliverySlot(row.delivery_slot, isUrgent),
    deliveryDate: rawDeliveryDate || dateKey,
    note: String(row.note ?? ''),
    lat: row.lat == null ? null : Number(row.lat),
    lng: row.lng == null ? null : Number(row.lng),
    items,
    subtotal: Number(row.subtotal),
    deliveryFee: Number(row.delivery_fee),
    total: Number(row.total),
    paymentMethod: normalizeLegacyPaymentMethod(row.payment_method),
    paymentStatus: (String(row.payment_status ?? 'pending') as PaymentStatus) || 'pending',
    paymentCollectedMethod: normalizePaymentCollectedMethod(row.payment_collected_method),
    paymentCollectedNote: String(row.payment_collected_note ?? ''),
    transactionId: String(row.transaction_id ?? ''),
    senderNumber: String(row.sender_number ?? ''),
    isUrgent,
    urgentFee: Number(row.urgent_fee ?? 0),
    status: normalizeLegacyOrderStatus(row.status),
    failedReason: String(row.failed_reason ?? ''),
    cancelRequested: Boolean(row.cancel_requested),
    cancelReason: String(row.cancel_reason ?? ''),
    cancelRequestedAt: row.cancel_requested_at ? String(row.cancel_requested_at) : null,
    riderSettledAt: row.rider_settled_at ? String(row.rider_settled_at) : null,
    riderId: String(row.rider_id ?? ''),
    riderName: String(row.rider_name ?? ''),
    dateKey,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRiderRow(row: Record<string, unknown>): Rider {
  const uname = String(row.username ?? '').trim() || String(row.email ?? '').trim();
  return {
    id: String(row.id),
    uid: String(row.uid),
    name: String(row.name),
    username: uname,
    email: String(row.email ?? uname),
    phone: String(row.phone ?? ''),
    cnic: String(row.cnic ?? ''),
    vehicleType: String(row.vehicle_type ?? 'Motorcycle (Bike)'),
    vehiclePlate: String(row.vehicle_plate ?? ''),
    zone: String(row.zone ?? 'Arifwala Central'),
    emergencyContact: String(row.emergency_contact ?? ''),
    cnicPhoto: String(row.cnic_photo ?? ''),
    licensePhoto: String(row.license_photo ?? ''),
    active: Boolean(row.active),
    createdAt: row.created_at,
  };
}

function mapCustomerRow(row: Record<string, unknown>): Customer {
  return {
    id: String(row.id),
    name: String(row.name),
    phone: String(row.phone),
    username: row.username ? String(row.username) : undefined,
    email: row.email ? String(row.email) : undefined,
    blocked: Boolean(row.blocked),
    blockedReason: String(row.blocked_reason ?? ''),
    zone: String(row.zone ?? 'Arifwala'),
    lastHouseNo: String(row.last_house_no ?? ''),
    lastLat: row.last_lat == null ? null : Number(row.last_lat),
    lastLng: row.last_lng == null ? null : Number(row.last_lng),
    totalOrders: Number(row.total_orders ?? 0),
    totalSpent: Number(row.total_spent ?? 0),
    lastOrderAt: row.last_order_at ? String(row.last_order_at) : row.updated_at,
    updatedAt: row.updated_at,
  };
}

function mapSupplierRow(row: Record<string, unknown>): Supplier {
  return {
    id: String(row.id),
    name: String(row.name),
    phone: String(row.phone ?? ''),
    mandiLocation: String(row.mandi_location ?? 'Sabzi Mandi'),
    totalBought: Number(row.total_bought ?? 0),
    totalPaid: Number(row.total_paid ?? 0),
    balance: Number(row.balance ?? 0),
    updatedAt: row.updated_at,
  };
}

function mapPurchaseRow(row: Record<string, unknown>): Purchase {
  return {
    id: String(row.id),
    dateKey: String(row.date_key),
    vegetableName: String(row.vegetable_name),
    productId: String(row.product_id ?? ''),
    kgBought: Number(row.kg_bought),
    ratePerKg: Number(row.rate_per_kg),
    totalAmount: Number(row.total_amount),
    supplierId: String(row.supplier_id),
    supplierName: String(row.supplier_name),
    amountPaidNow: Number(row.amount_paid_now ?? 0),
    paymentMethod: normalizePaymentChannel(row.payment_method),
    receiptImage: String(row.receipt_image ?? ''),
    note: String(row.note ?? ''),
    createdAt: row.created_at,
  };
}

function mapSupplierPaymentRow(row: Record<string, unknown>): SupplierPayment {
  return {
    id: String(row.id),
    supplierId: String(row.supplier_id),
    supplierName: String(row.supplier_name),
    dateKey: String(row.date_key),
    amount: Number(row.amount),
    paymentMethod: normalizePaymentChannel(row.payment_method),
    receiptImage: String(row.receipt_image ?? ''),
    note: String(row.note ?? ''),
    createdAt: row.created_at,
  };
}

function mapExpenseRow(row: Record<string, unknown>): Expense {
  return {
    id: String(row.id),
    dateKey: String(row.date_key),
    category: String(row.category) as ExpenseCategory,
    amount: Number(row.amount),
    paymentMethod: normalizePaymentChannel(row.payment_method),
    note: String(row.note ?? ''),
    receiptImage: String(row.receipt_image ?? ''),
    createdAt: row.created_at,
  };
}

function mapCreditRow(row: Record<string, unknown>): CustomerCredit {
  const rawChannel = String(row.channel ?? '').trim();
  const orderId = String(row.order_id ?? '').trim();
  const channel: UdhaarChannel = VALID_UDHAAR_CHANNELS.has(rawChannel as UdhaarChannel)
    ? (rawChannel as UdhaarChannel)
    : orderId
    ? 'online'
    : 'offline_dukaan';
  return {
    id: String(row.id),
    customerName: String(row.customer_name),
    customerPhone: String(row.customer_phone),
    channel,
    orderId,
    amountDue: Number(row.amount_due ?? 0),
    amountPaid: Number(row.amount_paid ?? 0),
    balance: Number(row.balance ?? 0),
    receiptImage: String(row.receipt_image ?? ''),
    note: String(row.note ?? ''),
    dateKey: String(row.date_key),
    updatedAt: row.updated_at,
  };
}

function mapChannelSaleRow(row: Record<string, unknown>): ChannelSale {
  const rawChannel = String(row.channel ?? 'offline_dukaan');
  const channel: SalesChannel = rawChannel === 'mandi_phadi' ? 'mandi_phadi' : 'offline_dukaan';
  return {
    id: String(row.id),
    channel,
    amount: Number(row.amount ?? 0),
    paymentMethod: normalizePaymentChannel(row.payment_method),
    receiptImage: String(row.receipt_image ?? ''),
    dateKey: String(row.date_key),
    note: String(row.note ?? ''),
    createdAt: row.created_at,
  };
}

function mapCustomerCreditPaymentRow(row: Record<string, unknown>): CustomerCreditPayment {
  return {
    id: String(row.id),
    creditId: String(row.credit_id ?? ''),
    customerKey: String(row.customer_key ?? ''),
    customerName: String(row.customer_name ?? ''),
    customerPhone: String(row.customer_phone ?? ''),
    amount: Number(row.amount ?? 0),
    paymentMethod: normalizePaymentChannel(row.payment_method),
    receiptImage: String(row.receipt_image ?? ''),
    dateKey: String(row.date_key ?? ''),
    note: String(row.note ?? ''),
    createdAt: row.created_at,
  };
}

function mapCapitalLoanRow(row: Record<string, unknown>): CapitalLoan {
  const rawType = String(row.entry_type ?? 'own_capital');
  const entryType: CapitalEntryType = rawType === 'borrowed_loan' ? 'borrowed_loan' : 'own_capital';
  const amount = Number(row.amount ?? 0);
  const repaidAmount = Number(row.repaid_amount ?? 0);
  return {
    id: String(row.id),
    personName: String(row.person_name ?? ''),
    phone: String(row.phone ?? ''),
    entryType,
    amount,
    repaidAmount,
    remainingBalance: Math.max(0, Math.round(amount - repaidAmount)),
    dateKey: String(row.date_key ?? ''),
    note: String(row.note ?? ''),
    createdAt: row.created_at,
  };
}

function mapCapitalRepaymentRow(row: Record<string, unknown>): CapitalRepayment {
  const rawSource = String(row.funding_source ?? 'galla');
  const fundingSource: QarzFundingSource = VALID_QARZ_FUNDING_SOURCES.has(rawSource as QarzFundingSource)
    ? (rawSource as QarzFundingSource)
    : 'galla';
  return {
    id: String(row.id),
    capitalId: String(row.capital_id ?? ''),
    personName: String(row.person_name ?? ''),
    amount: Number(row.amount ?? 0),
    fundingSource,
    dateKey: String(row.date_key ?? ''),
    note: String(row.note ?? ''),
    createdAt: row.created_at,
  };
}

function mapStaffPartnerRow(row: Record<string, unknown>): StaffPartner {
  const rawRole = String(row.role ?? 'staff');
  const role: TeamRole = VALID_TEAM_ROLES.has(rawRole as TeamRole) ? (rawRole as TeamRole) : 'staff';
  const rawPay = String(row.pay_type ?? 'fixed_salary');
  const payType: TeamPayType = VALID_TEAM_PAY_TYPES.has(rawPay as TeamPayType)
    ? (rawPay as TeamPayType)
    : 'fixed_salary';
  const rawCycle = String(row.pay_cycle ?? 'monthly');
  const payCycle: StaffPayCycle = VALID_STAFF_PAY_CYCLES.has(rawCycle as StaffPayCycle)
    ? (rawCycle as StaffPayCycle)
    : 'monthly';
  const rawStatus = String(row.status ?? 'active');
  const status: PartnerStatus = rawStatus === 'inactive' ? 'inactive' : 'active';
  const rawSlot = String(row.partner_slot ?? '');
  const partnerSlot: PartnerSlot = VALID_PARTNER_SLOTS.has(rawSlot as PartnerSlot)
    ? (rawSlot as PartnerSlot)
    : '';
  return {
    id: String(row.id),
    personName: String(row.person_name ?? ''),
    role,
    payType,
    payCycle,
    status,
    partnerSlot,
    sharePercentOrSalary: Number(row.share_percent_or_salary ?? 0),
    phone: String(row.phone ?? ''),
    createdAt: row.created_at,
  };
}

function mapEquityPayoutRow(row: Record<string, unknown>): EquityPayout {
  const rawRole = String(row.role ?? 'owner');
  const role: TeamRole = VALID_TEAM_ROLES.has(rawRole as TeamRole) ? (rawRole as TeamRole) : 'owner';
  const rawType = String(row.payout_type ?? 'owner_drawing');
  const payoutType: EquityPayoutType = VALID_EQUITY_PAYOUT_TYPES.has(rawType as EquityPayoutType)
    ? (rawType as EquityPayoutType)
    : 'owner_drawing';
  return {
    id: String(row.id),
    personId: String(row.person_id ?? ''),
    personName: String(row.person_name ?? ''),
    role,
    payoutType,
    amount: Number(row.amount ?? 0),
    paymentMethod: normalizePaymentChannel(row.payment_method),
    dateKey: String(row.date_key ?? ''),
    note: String(row.note ?? ''),
    createdAt: row.created_at,
  };
}

function mapCashbookEntryRow(row: Record<string, unknown>): CashbookEntry {
  return {
    id: String(row.id),
    refId: String(row.ref_id ?? ''),
    dateKey: String(row.date_key ?? ''),
    direction: String(row.direction) === 'in' ? 'in' : 'out',
    amount: Number(row.amount ?? 0),
    paymentMode: normalizePaymentChannel(row.payment_mode),
    category: String(row.category ?? 'other'),
    sourceType: String(row.source_type ?? 'manual'),
    sourceId: String(row.source_id ?? ''),
    partyName: String(row.party_name ?? ''),
    note: String(row.note ?? ''),
    receiptImage: String(row.receipt_image ?? ''),
    createdAt: String(row.created_at ?? ''),
  };
}

function mapCapitalTransactionRow(row: Record<string, unknown>): CapitalTransaction {
  const rawType = String(row.tx_type ?? 'in');
  const txType: CapitalTxType =
    rawType === 'reinvest' || rawType === 'out' || rawType === 'purchase' ? rawType : 'in';
  const rawRole = String(row.role ?? 'owner');
  const role: TeamRole = rawRole === 'partner' ? 'partner' : 'owner';
  return {
    id: String(row.id),
    personId: String(row.person_id ?? ''),
    personName: String(row.person_name ?? 'Owner'),
    role,
    txType,
    amount: Math.max(0, Math.round(Number(row.amount ?? 0))),
    paymentMethod: normalizePaymentChannel(row.payment_method),
    title: String(row.title ?? ''),
    receiptImageUrl: String(row.receipt_image_url ?? ''),
    dateKey: String(row.date_key ?? ''),
    note: String(row.note ?? ''),
    createdAt: String(row.created_at ?? ''),
  };
}

function mapPartnerLedgerRow(row: Record<string, unknown>): PartnerLedgerEntry {
  const rawType = String(row.entry_type ?? 'withdrawal');
  const entryType: PartnerLedgerEntryType =
    rawType === 'profit_share' ||
    rawType === 'withdrawal' ||
    rawType === 'reinvest' ||
    rawType === 'qarz_deduction' ||
    rawType === 'payout'
      ? rawType
      : 'withdrawal';
  const rawRole = String(row.role ?? 'partner');
  const role: TeamRole = rawRole === 'owner' ? 'owner' : 'partner';
  return {
    id: String(row.id),
    personId: String(row.person_id ?? ''),
    personName: String(row.person_name ?? ''),
    role,
    entryType,
    amount: Math.max(0, Math.round(Number(row.amount ?? 0))),
    paymentMethod: normalizePaymentChannel(row.payment_method),
    settlementId: String(row.settlement_id ?? ''),
    dateKey: String(row.date_key ?? ''),
    note: String(row.note ?? ''),
    createdAt: String(row.created_at ?? ''),
  };
}

function mapOwnerLoanRow(row: Record<string, unknown>): OwnerLoan {
  const totalAmount = Math.max(0, Math.round(Number(row.total_amount ?? 0)));
  const repaidAmount = Math.max(0, Math.round(Number(row.repaid_amount ?? 0)));
  const rawMode = String(row.deposit_mode ?? 'cash');
  const depositMode: OwnerLoanDepositMode =
    rawMode === 'bank' || rawMode === 'personal' ? rawMode : 'cash';
  return {
    id: String(row.id),
    lenderName: String(row.lender_name ?? ''),
    phone: String(row.phone ?? ''),
    totalAmount,
    repaidAmount,
    remainingBalance: Math.max(0, totalAmount - repaidAmount),
    depositMode,
    dateKey: String(row.date_key ?? ''),
    note: String(row.note ?? ''),
    createdAt: String(row.created_at ?? ''),
  };
}

function mapOwnerLoanRepaymentRow(row: Record<string, unknown>): OwnerLoanRepayment {
  const rawSrc = String(row.source ?? 'profit_share');
  const source: OwnerLoanRepaymentSource =
    rawSrc === 'cash' || rawSrc === 'bank' ? rawSrc : 'profit_share';
  return {
    id: String(row.id),
    loanId: String(row.loan_id ?? ''),
    lenderName: String(row.lender_name ?? ''),
    amount: Math.max(0, Math.round(Number(row.amount ?? 0))),
    source,
    settlementId: String(row.settlement_id ?? ''),
    dateKey: String(row.date_key ?? ''),
    note: String(row.note ?? ''),
    createdAt: String(row.created_at ?? ''),
  };
}

function mapStaffAttendanceRow(row: Record<string, unknown>): StaffAttendance {
  const st = String(row.status ?? 'present');
  const status: AttendanceStatus =
    st === 'half_day' || st === 'absent' ? st : 'present';
  return {
    id: String(row.id),
    personId: String(row.person_id ?? ''),
    dateKey: String(row.date_key ?? ''),
    status,
    note: String(row.note ?? ''),
    createdAt: String(row.created_at ?? ''),
  };
}

function mapBankTransferRow(row: Record<string, unknown>): BankTransfer {
  return {
    id: String(row.id),
    amount: Number(row.amount ?? 0),
    dateKey: String(row.date_key ?? ''),
    note: String(row.note ?? ''),
    createdAt: row.created_at,
  };
}

function mapInvestmentFundRow(row: Record<string, unknown>): InvestmentFundEntry {
  const rawType = String(row.entry_type ?? 'own_investment');
  const entryType: InvestmentFundEntryType = VALID_INVESTMENT_ENTRY_TYPES.has(rawType as InvestmentFundEntryType)
    ? (rawType as InvestmentFundEntryType)
    : 'own_investment';
  return {
    id: String(row.id),
    entryType,
    amount: Number(row.amount ?? 0),
    purpose: String(row.purpose ?? ''),
    settlementId: String(row.settlement_id ?? ''),
    dateKey: String(row.date_key ?? ''),
    createdAt: row.created_at,
  };
}

function mapAllahFundRow(row: Record<string, unknown>): AllahFundEntry {
  const rawType = String(row.entry_type ?? 'friday_allocation');
  const entryType: AllahFundEntryType = rawType === 'sadqah_given' ? 'sadqah_given' : 'friday_allocation';
  return {
    id: String(row.id),
    entryType,
    amount: Number(row.amount ?? 0),
    paymentMethod: normalizePaymentChannel(row.payment_method),
    note: String(row.note ?? ''),
    settlementId: String(row.settlement_id ?? ''),
    dateKey: String(row.date_key ?? ''),
    createdAt: row.created_at,
  };
}

function mapPeshgiRow(row: Record<string, unknown>): PeshgiAdvance {
  const rawRole = String(row.role ?? 'staff');
  const role: TeamRole = VALID_TEAM_ROLES.has(rawRole as TeamRole) ? (rawRole as TeamRole) : 'staff';
  return {
    id: String(row.id),
    personId: String(row.person_id ?? ''),
    personName: String(row.person_name ?? ''),
    role,
    amount: Number(row.amount ?? 0),
    paymentMethod: normalizePaymentChannel(row.payment_method),
    isCarryForward: Boolean(row.is_carry_forward),
    dateKey: String(row.date_key ?? ''),
    note: String(row.note ?? ''),
    settledId: String(row.settled_id ?? ''),
    createdAt: row.created_at,
  };
}

function mapFridaySettlementRow(row: Record<string, unknown>): FridaySettlement {
  const rawDisp = String(row.owner_disposition ?? 'personal');
  const ownerDisposition: OwnerSettlementDisposition =
    rawDisp === 'investment_fund' ? 'investment_fund' : 'personal';
  const ownerNetAvailable = Number(row.owner_net_available ?? 0);
  const ownerDepositedToFund = Number(row.owner_deposited_to_fund ?? 0);
  const rawTakeHome = row.owner_take_home;
  const ownerTakeHome =
    rawTakeHome != null && Number.isFinite(Number(rawTakeHome)) && (Number(rawTakeHome) > 0 || ownerDepositedToFund > 0)
      ? Number(rawTakeHome)
      : Math.max(0, ownerNetAvailable - ownerDepositedToFund);
  return {
    id: String(row.id),
    periodStart: String(row.period_start ?? ''),
    periodEnd: String(row.period_end ?? ''),
    combinedSales: Number(row.combined_sales ?? 0),
    mandiPurchases: Number(row.mandi_purchases ?? 0),
    dailyExpenses: Number(row.daily_expenses ?? 0),
    staffSalaries: Number(row.staff_salaries ?? 0),
    netProfit: Number(row.net_profit ?? 0),
    partner1Name: String(row.partner1_name ?? 'Salman'),
    partner1Percent: Number(row.partner1_percent ?? 20),
    partner1Gross: Number(row.partner1_gross ?? 0),
    partner1Peshgi: Number(row.partner1_peshgi ?? 0),
    partner1NetPayable: Number(row.partner1_net_payable ?? 0),
    partner1CarryForward: Number(row.partner1_carry_forward ?? 0),
    partner2Name: String(row.partner2_name ?? 'Hafiz Akraam'),
    partner2Percent: Number(row.partner2_percent ?? 20),
    partner2Gross: Number(row.partner2_gross ?? 0),
    partner2Peshgi: Number(row.partner2_peshgi ?? 0),
    partner2NetPayable: Number(row.partner2_net_payable ?? 0),
    partner2CarryForward: Number(row.partner2_carry_forward ?? 0),
    investmentFundShare: Number(row.investment_fund_share ?? 0),
    allahFundShare: Number(row.allah_fund_share ?? 0),
    ownerPercent: Number(row.owner_percent ?? 40),
    ownerGross: Number(row.owner_gross ?? 0),
    ownerPeshgi: Number(row.owner_peshgi ?? 0),
    ownerQarzRepayment: Number(row.owner_qarz_repayment ?? 0),
    ownerNetAvailable,
    ownerTakeHome,
    ownerDisposition,
    ownerDepositedToFund,
    transferredFromBank: Number(row.transferred_from_bank ?? 0),
    transferredFromGalla: Number(row.transferred_from_galla ?? 0),
    note: String(row.note ?? ''),
    settledAt: row.settled_at ? String(row.settled_at) : undefined,
  };
}

function resolvePartnerSlotConfigs(members: ReadonlyArray<StaffPartner>) {
  const explicit1 = members.find((m) => m.partnerSlot === 'partner_1' || m.id === 'partner_1');
  const explicit2 = members.find((m) => m.partnerSlot === 'partner_2' || m.id === 'partner_2');
  const fallbackPartners = members.filter(
    (m) => m.role === 'partner' && m.id !== explicit1?.id && m.id !== explicit2?.id
  );
  const p1 = explicit1 ?? fallbackPartners[0];
  const p2 = explicit2 ?? fallbackPartners[1];

  return {
    partner1: {
      id: p1?.id || 'partner_1',
      name: p1?.personName || 'Salman',
      active: p1 ? p1.status !== 'inactive' : true,
      sharePercent: p1 ? p1.sharePercentOrSalary : 20,
    },
    partner2: {
      id: p2?.id || 'partner_2',
      name: p2?.personName || 'Hafiz Akraam',
      active: p2 ? p2.status !== 'inactive' : true,
      sharePercent: p2 ? p2.sharePercentOrSalary : 20,
    },
  };
}

async function computeTijoriSnapshot(db: D1DatabaseLike) {
  const [
    invRes,
    allahRes,
    loansRes,
    repRes,
    settRes,
    invAgg,
    allahAgg,
    loansAgg,
    repAgg,
    settAgg,
  ] = await Promise.all([
    db.prepare('SELECT * FROM investment_fund_entries ORDER BY date_key DESC, created_at DESC LIMIT 400').all(),
    db.prepare('SELECT * FROM allah_fund_entries ORDER BY date_key DESC, created_at DESC LIMIT 400').all(),
    db.prepare('SELECT * FROM capital_loans ORDER BY date_key DESC, created_at DESC LIMIT 300').all(),
    db.prepare('SELECT * FROM capital_repayments ORDER BY date_key DESC, created_at DESC LIMIT 400').all(),
    db.prepare('SELECT * FROM friday_settlements ORDER BY period_end DESC, settled_at DESC LIMIT 120').all(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN entry_type = 'friday_allocation' THEN amount ELSE 0 END), 0) AS friday_alloc,
           COALESCE(SUM(CASE WHEN entry_type = 'own_investment' THEN amount ELSE 0 END), 0) AS own_inv,
           COALESCE(SUM(CASE WHEN entry_type = 'profit_deposit' THEN amount ELSE 0 END), 0) AS profit_dep,
           COALESCE(SUM(CASE WHEN entry_type = 'profit_deposit' AND COALESCE(settlement_id, '') = '' THEN amount ELSE 0 END), 0) AS manual_profit_dep,
           COALESCE(SUM(CASE WHEN entry_type IN ('investment_purchase', 'withdrawal') THEN amount ELSE 0 END), 0) AS inv_out
         FROM investment_fund_entries`
      )
      .first<{
        friday_alloc: number;
        own_inv: number;
        profit_dep: number;
        manual_profit_dep: number;
        inv_out: number;
      }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN entry_type = 'friday_allocation' THEN amount ELSE 0 END), 0) AS allah_in,
           COALESCE(SUM(CASE WHEN entry_type = 'sadqah_given' THEN amount ELSE 0 END), 0) AS allah_out
         FROM allah_fund_entries`
      )
      .first<{ allah_in: number; allah_out: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN entry_type != 'borrowed_loan' THEN MAX(0, amount - repaid_amount) ELSE 0 END), 0) AS own_cap,
           COALESCE(SUM(CASE WHEN entry_type = 'borrowed_loan' THEN amount ELSE 0 END), 0) AS borrowed,
           COALESCE(SUM(CASE WHEN entry_type = 'borrowed_loan' THEN repaid_amount ELSE 0 END), 0) AS repaid,
           COALESCE(SUM(CASE WHEN entry_type = 'borrowed_loan' THEN MAX(0, amount - repaid_amount) ELSE 0 END), 0) AS remaining
         FROM capital_loans`
      )
      .first<{ own_cap: number; borrowed: number; repaid: number; remaining: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN funding_source = 'investment_fund' THEN amount ELSE 0 END), 0) AS rep_inv,
           COALESCE(SUM(CASE WHEN funding_source = 'owner_profit' THEN amount ELSE 0 END), 0) AS rep_owner,
           COALESCE(SUM(CASE WHEN COALESCE(funding_source, 'galla') = 'galla' THEN amount ELSE 0 END), 0) AS rep_galla
         FROM capital_repayments`
      )
      .first<{ rep_inv: number; rep_owner: number; rep_galla: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(owner_net_available), 0) AS owner_net,
           COALESCE(SUM(owner_deposited_to_fund), 0) AS owner_dep
         FROM friday_settlements`
      )
      .first<{ owner_net: number; owner_dep: number }>(),
  ]);
  const investmentEntries = (invRes.results ?? []).map(mapInvestmentFundRow);
  const allahEntries = (allahRes.results ?? []).map(mapAllahFundRow);
  const loans = (loansRes.results ?? []).map(mapCapitalLoanRow);
  const repayments = (repRes.results ?? []).map(mapCapitalRepaymentRow);
  const settlements = (settRes.results ?? []).map(mapFridaySettlementRow);

  const totalFridayInvestmentAllocations = Math.round(Number(invAgg?.friday_alloc ?? 0));
  const totalOwnInvestment =
    Math.round(Number(invAgg?.own_inv ?? 0)) + Math.round(Number(loansAgg?.own_cap ?? 0));
  const totalProfitDeposits = Math.round(Number(invAgg?.profit_dep ?? 0));
  const manualProfitDeposits = Math.round(Number(invAgg?.manual_profit_dep ?? 0));
  const totalCapitalPurchases = Math.round(Number(invAgg?.inv_out ?? 0));
  const totalInvestmentWithdrawals = totalCapitalPurchases;
  const totalLoansRepaidFromInvestmentFund = Math.round(Number(repAgg?.rep_inv ?? 0));
  const totalLoansRepaidFromOwnerProfit = Math.round(Number(repAgg?.rep_owner ?? 0));
  const investmentFundBalance =
    totalFridayInvestmentAllocations +
    totalOwnInvestment +
    totalProfitDeposits -
    totalInvestmentWithdrawals -
    totalLoansRepaidFromInvestmentFund;

  const totalAllahAllocated = Math.round(Number(allahAgg?.allah_in ?? 0));
  const totalSadqahGiven = Math.round(Number(allahAgg?.allah_out ?? 0));
  const allahFundBalance = totalAllahAllocated - totalSadqahGiven;

  const ownerNetFromSettlements = Math.round(Number(settAgg?.owner_net ?? 0));
  const ownerDepositedFromSettlements = Math.round(Number(settAgg?.owner_dep ?? 0));
  const ownerPersonalProfitBalance = Math.max(
    0,
    ownerNetFromSettlements -
      ownerDepositedFromSettlements -
      manualProfitDeposits -
      totalLoansRepaidFromOwnerProfit
  );

  const summary: TijoriSummary = {
    investmentFundBalance,
    totalOwnInvestment,
    totalProfitDeposits,
    totalFridayInvestmentAllocations,
    totalInvestmentWithdrawals,
    totalCapitalPurchases,
    ownerPersonalProfitBalance,
    allahFundBalance,
    totalAllahAllocated,
    totalSadqahGiven,
    totalLoansBorrowed: Math.round(Number(loansAgg?.borrowed ?? 0)),
    totalLoansRepaid: Math.round(Number(loansAgg?.repaid ?? 0)),
    remainingLoansPayable: Math.round(Number(loansAgg?.remaining ?? 0)),
  };
  return { summary, investmentEntries, allahEntries, loans, repayments, settlements };
}

async function computeLiveWalletSnapshot(
  db: D1DatabaseLike,
  existingTijori?: Awaited<ReturnType<typeof computeTijoriSnapshot>>
): Promise<LiveWalletSnapshot> {
  const today = getTodayDateKey();
  const now = Date.now();
  const cached = liveWalletCacheByDb.get(db);
  if (cached && cached.dateKey === today && cached.expiresAt > now) {
    return cached.snapshot;
  }

  const tijori = existingTijori ?? (await computeTijoriSnapshot(db));

  const [
    ordersAllRow,
    archivedOrdersAggRow,
    ordersTodayRow,
    channelAllRow,
    channelTodayRow,
    vasooliAllRow,
    vasooliTodayRow,
    purchasesAllRow,
    purchasesTodayRow,
    suppPayAllRow,
    suppPayTodayRow,
    expAllRow,
    expTodayRow,
    payoutsAllRow,
    payoutsTodayRow,
    peshgiAllRow,
    peshgiTodayRow,
    bankTransferAllRow,
    bankTransferTodayRow,
    fridayTransferAllRow,
    fridayTransferTodayRow,
    custUdhaarRow,
    suppUdhaarRow,
    invTodayRow,
    sadqahAllRow,
    sadqahTodayRow,
    manualCbAllRow,
    manualCbTodayRow,
    capitalTxAllRow,
    capitalTxTodayRow,
    partnerWdAllRow,
    partnerWdTodayRow,
    ownerLoansAllRow,
    ownerLoansTodayRow,
    ownerLoanRepAllRow,
    ownerLoanRepTodayRow,
    legacyCapLoansAllRow,
    legacyCapLoansTodayRow,
    legacyCapRepAllRow,
    legacyCapRepTodayRow,
    riderSettledTodayRow,
  ] = await Promise.all([
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN payment_status = 'paid' AND (payment_collected_method IN ('online_bank', 'jazzcash', 'easypaisa') OR (COALESCE(payment_collected_method, '') = '' AND payment_method = 'online_on_delivery')) THEN total ELSE 0 END), 0) AS bank_paid,
           COALESCE(SUM(CASE WHEN payment_status = 'paid' AND COALESCE(payment_collected_method, '') NOT IN ('online_bank', 'jazzcash', 'easypaisa', 'udhaar') AND NOT (COALESCE(payment_collected_method, '') = '' AND payment_method = 'online_on_delivery') AND NOT (COALESCE(rider_id, '') != '' AND payment_collected_method = 'cash' AND rider_settled_at IS NULL) THEN total ELSE 0 END), 0) AS cash_paid
         FROM orders
         WHERE status NOT IN ('cancelled', 'failed')`
      )
      .first<{ bank_paid: number; cash_paid: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(cash_in), 0) AS cash_in,
           COALESCE(SUM(bank_in), 0) AS bank_in
         FROM archived_orders`
      )
      .first<{ cash_in: number; bank_in: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN payment_status = 'paid' AND (payment_collected_method IN ('online_bank', 'jazzcash', 'easypaisa') OR (COALESCE(payment_collected_method, '') = '' AND payment_method = 'online_on_delivery')) THEN total ELSE 0 END), 0) AS bank_paid,
           COALESCE(SUM(CASE WHEN payment_status = 'paid' AND COALESCE(payment_collected_method, '') NOT IN ('online_bank', 'jazzcash', 'easypaisa', 'udhaar') AND NOT (COALESCE(payment_collected_method, '') = '' AND payment_method = 'online_on_delivery') AND NOT (COALESCE(rider_id, '') != '' AND payment_collected_method = 'cash') THEN total ELSE 0 END), 0) AS cash_paid
         FROM orders
         WHERE status NOT IN ('cancelled', 'failed') AND date_key = ?`
      )
      .bind(today)
      .first<{ bank_paid: number; cash_paid: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS bank_amt,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS cash_amt
         FROM channel_sales`
      )
      .first<{ bank_amt: number; cash_amt: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS bank_amt,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS cash_amt
         FROM channel_sales WHERE date_key = ?`
      )
      .bind(today)
      .first<{ bank_amt: number; cash_amt: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS bank_amt,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa', 'refund_credit', 'credit_adjustment') THEN amount ELSE 0 END), 0) AS cash_amt
         FROM customer_credit_payments
         WHERE COALESCE(sync_wallet, 1) != 0`
      )
      .first<{ bank_amt: number; cash_amt: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS bank_amt,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa', 'refund_credit', 'credit_adjustment') THEN amount ELSE 0 END), 0) AS cash_amt
         FROM customer_credit_payments
         WHERE date_key = ? AND COALESCE(sync_wallet, 1) != 0`
      )
      .bind(today)
      .first<{ bank_amt: number; cash_amt: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN amount_paid_now ELSE 0 END), 0) AS bank_amt,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa') THEN amount_paid_now ELSE 0 END), 0) AS cash_amt
         FROM purchases`
      )
      .first<{ bank_amt: number; cash_amt: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN amount_paid_now ELSE 0 END), 0) AS bank_amt,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa') THEN amount_paid_now ELSE 0 END), 0) AS cash_amt
         FROM purchases WHERE date_key = ?`
      )
      .bind(today)
      .first<{ bank_amt: number; cash_amt: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS bank_amt,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS cash_amt
         FROM supplier_payments
         WHERE COALESCE(sync_wallet, 1) != 0`
      )
      .first<{ bank_amt: number; cash_amt: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS bank_amt,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS cash_amt
         FROM supplier_payments
         WHERE date_key = ? AND COALESCE(sync_wallet, 1) != 0`
      )
      .bind(today)
      .first<{ bank_amt: number; cash_amt: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS bank_amt,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS cash_amt
         FROM expenses`
      )
      .first<{ bank_amt: number; cash_amt: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS bank_amt,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS cash_amt
         FROM expenses WHERE date_key = ?`
      )
      .bind(today)
      .first<{ bank_amt: number; cash_amt: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN ep.payout_type = 'salary' AND COALESCE(ep.payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa') THEN MAX(0, ep.amount - COALESCE(pa.peshgi_sum, 0)) ELSE 0 END), 0) AS salary_cash_amt,
           COALESCE(SUM(CASE WHEN ep.payout_type = 'salary' AND COALESCE(ep.payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN MAX(0, ep.amount - COALESCE(pa.peshgi_sum, 0)) ELSE 0 END), 0) AS salary_bank_amt,
           COALESCE(SUM(CASE WHEN ep.payout_type IN ('profit_share', 'owner_drawing') AND COALESCE(ep.payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa') THEN ep.amount ELSE 0 END), 0) AS dist_cash_amt,
           COALESCE(SUM(CASE WHEN ep.payout_type IN ('profit_share', 'owner_drawing') AND COALESCE(ep.payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN ep.amount ELSE 0 END), 0) AS dist_bank_amt
         FROM equity_payouts ep
         LEFT JOIN (
           SELECT settled_id, SUM(amount) AS peshgi_sum
           FROM peshgi_advances
           WHERE settled_id != '' AND COALESCE(is_carry_forward, 0) = 0
           GROUP BY settled_id
         ) pa ON pa.settled_id = ep.id`
      )
      .first<{
        salary_cash_amt: number;
        salary_bank_amt: number;
        dist_cash_amt: number;
        dist_bank_amt: number;
      }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN ep.payout_type = 'salary' AND COALESCE(ep.payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa') THEN MAX(0, ep.amount - COALESCE(pa.peshgi_sum, 0)) ELSE 0 END), 0) AS salary_cash_amt,
           COALESCE(SUM(CASE WHEN ep.payout_type = 'salary' AND COALESCE(ep.payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN MAX(0, ep.amount - COALESCE(pa.peshgi_sum, 0)) ELSE 0 END), 0) AS salary_bank_amt,
           COALESCE(SUM(CASE WHEN ep.payout_type IN ('profit_share', 'owner_drawing') AND COALESCE(ep.payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa') THEN ep.amount ELSE 0 END), 0) AS dist_cash_amt,
           COALESCE(SUM(CASE WHEN ep.payout_type IN ('profit_share', 'owner_drawing') AND COALESCE(ep.payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN ep.amount ELSE 0 END), 0) AS dist_bank_amt
         FROM equity_payouts ep
         LEFT JOIN (
           SELECT settled_id, SUM(amount) AS peshgi_sum
           FROM peshgi_advances
           WHERE settled_id != '' AND COALESCE(is_carry_forward, 0) = 0
           GROUP BY settled_id
         ) pa ON pa.settled_id = ep.id
         WHERE ep.date_key = ?`
      )
      .bind(today)
      .first<{
        salary_cash_amt: number;
        salary_bank_amt: number;
        dist_cash_amt: number;
        dist_bank_amt: number;
      }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS bank_amt,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS cash_amt
         FROM peshgi_advances
         WHERE COALESCE(is_carry_forward, 0) = 0`
      )
      .first<{ bank_amt: number; cash_amt: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS bank_amt,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') NOT IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS cash_amt
         FROM peshgi_advances
         WHERE date_key = ? AND COALESCE(is_carry_forward, 0) = 0`
      )
      .bind(today)
      .first<{ bank_amt: number; cash_amt: number }>(),
    db.prepare('SELECT COALESCE(SUM(amount), 0) AS total_amt FROM bank_transfers').first<{ total_amt: number }>(),
    db
      .prepare('SELECT COALESCE(SUM(amount), 0) AS total_amt FROM bank_transfers WHERE date_key = ?')
      .bind(today)
      .first<{ total_amt: number }>(),
    db
      .prepare(
        'SELECT COALESCE(SUM(transferred_from_bank), 0) AS from_bank, COALESCE(SUM(transferred_from_galla), 0) AS from_galla FROM friday_settlements'
      )
      .first<{ from_bank: number; from_galla: number }>(),
    db
      .prepare(
        'SELECT COALESCE(SUM(transferred_from_bank), 0) AS from_bank, COALESCE(SUM(transferred_from_galla), 0) AS from_galla FROM friday_settlements WHERE period_end = ?'
      )
      .bind(today)
      .first<{ from_bank: number; from_galla: number }>(),
    db
      .prepare('SELECT COALESCE(SUM(CASE WHEN balance > 0 THEN balance ELSE 0 END), 0) AS total_bal FROM customer_credit')
      .first<{ total_bal: number }>(),
    db
      .prepare('SELECT COALESCE(SUM(CASE WHEN balance > 0 THEN balance ELSE 0 END), 0) AS total_bal FROM suppliers')
      .first<{ total_bal: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN entry_type = 'own_investment' THEN amount ELSE 0 END), 0) AS inv_in,
           COALESCE(SUM(CASE WHEN entry_type IN ('investment_purchase', 'withdrawal') THEN amount ELSE 0 END), 0) AS inv_out
         FROM investment_fund_entries WHERE date_key = ?`
      )
      .bind(today)
      .first<{ inv_in: number; inv_out: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') != 'bank' THEN amount ELSE 0 END), 0) AS cash_amt,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') = 'bank' THEN amount ELSE 0 END), 0) AS bank_amt
         FROM allah_fund_entries WHERE entry_type = 'sadqah_given'`
      )
      .first<{ cash_amt: number; bank_amt: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') != 'bank' THEN amount ELSE 0 END), 0) AS cash_amt,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, 'cash') = 'bank' THEN amount ELSE 0 END), 0) AS bank_amt
         FROM allah_fund_entries WHERE entry_type = 'sadqah_given' AND date_key = ?`
      )
      .bind(today)
      .first<{ cash_amt: number; bank_amt: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN direction = 'in' AND payment_mode NOT IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS in_cash,
           COALESCE(SUM(CASE WHEN direction = 'out' AND payment_mode NOT IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS out_cash,
           COALESCE(SUM(CASE WHEN direction = 'in' AND payment_mode IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS in_bank,
           COALESCE(SUM(CASE WHEN direction = 'out' AND payment_mode IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS out_bank
         FROM cashbook_entries
         WHERE source_type IN ('manual', 'refund')`
      )
      .first<{ in_cash: number; out_cash: number; in_bank: number; out_bank: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN direction = 'in' AND payment_mode NOT IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS in_cash,
           COALESCE(SUM(CASE WHEN direction = 'out' AND payment_mode NOT IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS out_cash,
           COALESCE(SUM(CASE WHEN direction = 'in' AND payment_mode IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS in_bank,
           COALESCE(SUM(CASE WHEN direction = 'out' AND payment_mode IN ('bank', 'jazzcash', 'easypaisa') THEN amount ELSE 0 END), 0) AS out_bank
         FROM cashbook_entries
         WHERE source_type IN ('manual', 'refund') AND date_key = ?`
      )
      .bind(today)
      .first<{ in_cash: number; out_cash: number; in_bank: number; out_bank: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN tx_type = 'in' AND payment_method != 'bank' THEN amount ELSE 0 END), 0) AS in_cash,
           COALESCE(SUM(CASE WHEN tx_type IN ('out', 'purchase') AND payment_method != 'bank' THEN amount ELSE 0 END), 0) AS out_cash,
           COALESCE(SUM(CASE WHEN tx_type = 'in' AND payment_method = 'bank' THEN amount ELSE 0 END), 0) AS in_bank,
           COALESCE(SUM(CASE WHEN tx_type IN ('out', 'purchase') AND payment_method = 'bank' THEN amount ELSE 0 END), 0) AS out_bank
         FROM capital_transactions`
      )
      .first<{ in_cash: number; out_cash: number; in_bank: number; out_bank: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN tx_type = 'in' AND payment_method != 'bank' THEN amount ELSE 0 END), 0) AS in_cash,
           COALESCE(SUM(CASE WHEN tx_type IN ('out', 'purchase') AND payment_method != 'bank' THEN amount ELSE 0 END), 0) AS out_cash,
           COALESCE(SUM(CASE WHEN tx_type = 'in' AND payment_method = 'bank' THEN amount ELSE 0 END), 0) AS in_bank,
           COALESCE(SUM(CASE WHEN tx_type IN ('out', 'purchase') AND payment_method = 'bank' THEN amount ELSE 0 END), 0) AS out_bank
         FROM capital_transactions WHERE date_key = ?`
      )
      .bind(today)
      .first<{ in_cash: number; out_cash: number; in_bank: number; out_bank: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN entry_type = 'withdrawal' AND payment_method != 'bank' THEN amount ELSE 0 END), 0) AS wd_cash,
           COALESCE(SUM(CASE WHEN entry_type = 'withdrawal' AND payment_method = 'bank' THEN amount ELSE 0 END), 0) AS wd_bank
         FROM partner_ledger_entries`
      )
      .first<{ wd_cash: number; wd_bank: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN entry_type = 'withdrawal' AND payment_method != 'bank' THEN amount ELSE 0 END), 0) AS wd_cash,
           COALESCE(SUM(CASE WHEN entry_type = 'withdrawal' AND payment_method = 'bank' THEN amount ELSE 0 END), 0) AS wd_bank
         FROM partner_ledger_entries WHERE date_key = ?`
      )
      .bind(today)
      .first<{ wd_cash: number; wd_bank: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN deposit_mode = 'cash' THEN total_amount ELSE 0 END), 0) AS in_cash,
           COALESCE(SUM(CASE WHEN deposit_mode = 'bank' THEN total_amount ELSE 0 END), 0) AS in_bank,
           COALESCE(SUM(MAX(0, total_amount - repaid_amount)), 0) AS remaining_bal
         FROM owner_loans`
      )
      .first<{ in_cash: number; in_bank: number; remaining_bal: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN deposit_mode = 'cash' THEN total_amount ELSE 0 END), 0) AS in_cash,
           COALESCE(SUM(CASE WHEN deposit_mode = 'bank' THEN total_amount ELSE 0 END), 0) AS in_bank
         FROM owner_loans WHERE date_key = ?`
      )
      .bind(today)
      .first<{ in_cash: number; in_bank: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, CASE WHEN source = 'bank' THEN 'bank' ELSE 'cash' END) != 'bank' THEN amount ELSE 0 END), 0) AS out_cash,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, CASE WHEN source = 'bank' THEN 'bank' ELSE 'cash' END) = 'bank' THEN amount ELSE 0 END), 0) AS out_bank
         FROM owner_loan_repayments`
      )
      .first<{ out_cash: number; out_bank: number }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, CASE WHEN source = 'bank' THEN 'bank' ELSE 'cash' END) != 'bank' THEN amount ELSE 0 END), 0) AS out_cash,
           COALESCE(SUM(CASE WHEN COALESCE(payment_method, CASE WHEN source = 'bank' THEN 'bank' ELSE 'cash' END) = 'bank' THEN amount ELSE 0 END), 0) AS out_bank
         FROM owner_loan_repayments WHERE date_key = ?`
      )
      .bind(today)
      .first<{ out_cash: number; out_bank: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS in_cash
         FROM capital_loans
         WHERE entry_type = 'borrowed_loan'`
      )
      .first<{ in_cash: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS in_cash
         FROM capital_loans
         WHERE entry_type = 'borrowed_loan' AND date_key = ?`
      )
      .bind(today)
      .first<{ in_cash: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS out_cash
         FROM capital_repayments
         WHERE COALESCE(funding_source, 'galla') = 'galla'`
      )
      .first<{ out_cash: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS out_cash
         FROM capital_repayments
         WHERE COALESCE(funding_source, 'galla') = 'galla' AND date_key = ?`
      )
      .bind(today)
      .first<{ out_cash: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS total_amt
         FROM rider_cash_settlements
         WHERE date_key = ?`
      )
      .bind(today)
      .first<{ total_amt: number }>(),
  ]);

  const todayBankIn =
    Number(bankTransferTodayRow?.total_amt ?? 0) +
    Number(ordersTodayRow?.bank_paid ?? 0) +
    Number(channelTodayRow?.bank_amt ?? 0) +
    Number(vasooliTodayRow?.bank_amt ?? 0) +
    Number(invTodayRow?.inv_in ?? 0) +
    Number(fridayTransferTodayRow?.from_galla ?? 0) +
    Number(manualCbTodayRow?.in_bank ?? 0) +
    Number(capitalTxTodayRow?.in_bank ?? 0) +
    Number(ownerLoansTodayRow?.in_bank ?? 0);

  const todayBankOut =
    Number(purchasesTodayRow?.bank_amt ?? 0) +
    Number(suppPayTodayRow?.bank_amt ?? 0) +
    Number(expTodayRow?.bank_amt ?? 0) +
    Number(payoutsTodayRow?.salary_bank_amt ?? 0) +
    Number(payoutsTodayRow?.dist_bank_amt ?? 0) +
    Number(peshgiTodayRow?.bank_amt ?? 0) +
    Number(invTodayRow?.inv_out ?? 0) +
    Number(manualCbTodayRow?.out_bank ?? 0) +
    Number(capitalTxTodayRow?.out_bank ?? 0) +
    Number(partnerWdTodayRow?.wd_bank ?? 0) +
    Number(ownerLoanRepTodayRow?.out_bank ?? 0) +
    Number(sadqahTodayRow?.bank_amt ?? 0);

  const todayGallaIn =
    Number(ordersTodayRow?.cash_paid ?? 0) +
    Number(riderSettledTodayRow?.total_amt ?? 0) +
    Number(channelTodayRow?.cash_amt ?? 0) +
    Number(vasooliTodayRow?.cash_amt ?? 0) +
    Number(manualCbTodayRow?.in_cash ?? 0) +
    Number(capitalTxTodayRow?.in_cash ?? 0) +
    Number(ownerLoansTodayRow?.in_cash ?? 0) +
    Number(legacyCapLoansTodayRow?.in_cash ?? 0);

  const todayGallaOut =
    Number(purchasesTodayRow?.cash_amt ?? 0) +
    Number(suppPayTodayRow?.cash_amt ?? 0) +
    Number(expTodayRow?.cash_amt ?? 0) +
    Number(payoutsTodayRow?.salary_cash_amt ?? 0) +
    Number(payoutsTodayRow?.dist_cash_amt ?? 0) +
    Number(peshgiTodayRow?.cash_amt ?? 0) +
    Number(bankTransferTodayRow?.total_amt ?? 0) +
    Number(fridayTransferTodayRow?.from_galla ?? 0) +
    Number(sadqahTodayRow?.cash_amt ?? 0) +
    Number(manualCbTodayRow?.out_cash ?? 0) +
    Number(capitalTxTodayRow?.out_cash ?? 0) +
    Number(partnerWdTodayRow?.wd_cash ?? 0) +
    Number(ownerLoanRepTodayRow?.out_cash ?? 0) +
    Number(legacyCapRepTodayRow?.out_cash ?? 0);

  const businessReserveFundBalance = tijori.summary.totalFridayInvestmentAllocations;
  const totalOwnerQarzRemaining =
    tijori.summary.remainingLoansPayable + Number(ownerLoansAllRow?.remaining_bal ?? 0);

  const archivedCashPaid = Number(archivedOrdersAggRow?.cash_in ?? 0);
  const archivedBankPaid = Number(archivedOrdersAggRow?.bank_in ?? 0);

  const snapshot = calculateLiveWalletSnapshot({
    todayDateKey: today,
    investmentBucketBalance: tijori.summary.investmentFundBalance,
    businessReserveFundBalance,
    allahFundBalance: tijori.summary.allahFundBalance,
    lenaHaiCustomerUdhaar: Number(custUdhaarRow?.total_bal ?? 0),
    denaHaiSupplierUdhaar: Number(suppUdhaarRow?.total_bal ?? 0),
    denaHaiOwnerQarz: totalOwnerQarzRemaining,
    cashOrdersCollected: Number(ordersAllRow?.cash_paid ?? 0) + archivedCashPaid,
    cashChannelSales: Number(channelAllRow?.cash_amt ?? 0) + Number(manualCbAllRow?.in_cash ?? 0),
    cashVasooli: Number(vasooliAllRow?.cash_amt ?? 0),
    cashCapitalIn: Number(capitalTxAllRow?.in_cash ?? 0),
    cashOwnerLoansIn: Number(ownerLoansAllRow?.in_cash ?? 0) + Number(legacyCapLoansAllRow?.in_cash ?? 0),
    cashMandiPaid: Number(purchasesAllRow?.cash_amt ?? 0),
    cashSupplierPayments: Number(suppPayAllRow?.cash_amt ?? 0),
    cashExpenses: Number(expAllRow?.cash_amt ?? 0) + Number(manualCbAllRow?.out_cash ?? 0),
    cashStaffSalaries: Number(payoutsAllRow?.salary_cash_amt ?? 0),
    cashPeshgi: Number(peshgiAllRow?.cash_amt ?? 0),
    cashPartnerAndOwnerPayouts: Number(payoutsAllRow?.dist_cash_amt ?? 0),
    cashCapitalOut: Number(capitalTxAllRow?.out_cash ?? 0),
    cashPartnerWithdrawals: Number(partnerWdAllRow?.wd_cash ?? 0),
    cashOwnerLoanRepayments: Number(ownerLoanRepAllRow?.out_cash ?? 0) + Number(legacyCapRepAllRow?.out_cash ?? 0),
    bankTransfersFromGalla: Number(bankTransferAllRow?.total_amt ?? 0),
    fridayTransferredFromGalla: Number(fridayTransferAllRow?.from_galla ?? 0),
    sadqahGivenCash: Number(sadqahAllRow?.cash_amt ?? 0),
    onlineBankOrdersCollected: Number(ordersAllRow?.bank_paid ?? 0) + archivedBankPaid,
    bankChannelSales: Number(channelAllRow?.bank_amt ?? 0) + Number(manualCbAllRow?.in_bank ?? 0),
    bankVasooli: Number(vasooliAllRow?.bank_amt ?? 0),
    bankCapitalIn: Number(capitalTxAllRow?.in_bank ?? 0),
    bankOwnerLoansIn: Number(ownerLoansAllRow?.in_bank ?? 0),
    bankMandiPaid: Number(purchasesAllRow?.bank_amt ?? 0),
    bankSupplierPayments: Number(suppPayAllRow?.bank_amt ?? 0),
    bankExpenses: Number(expAllRow?.bank_amt ?? 0) + Number(manualCbAllRow?.out_bank ?? 0),
    bankStaffSalaries: Number(payoutsAllRow?.salary_bank_amt ?? 0),
    bankPeshgi: Number(peshgiAllRow?.bank_amt ?? 0),
    bankPartnerAndOwnerPayouts: Number(payoutsAllRow?.dist_bank_amt ?? 0),
    bankCapitalOut: Number(capitalTxAllRow?.out_bank ?? 0),
    bankPartnerWithdrawals: Number(partnerWdAllRow?.wd_bank ?? 0),
    bankOwnerLoanRepayments: Number(ownerLoanRepAllRow?.out_bank ?? 0),
    fridayTransferredFromBank: Number(fridayTransferAllRow?.from_bank ?? 0),
    sadqahGivenBank: Number(sadqahAllRow?.bank_amt ?? 0),
    todayBankIn,
    todayBankOut,
    todayGallaIn,
    todayGallaOut,
  });

  liveWalletCacheByDb.set(db, {
    snapshot,
    dateKey: today,
    expiresAt: now + LIVE_WALLET_CACHE_TTL_MS,
  });
  return snapshot;
}

async function computeFridayHisabSnapshot(
  db: D1DatabaseLike,
  requestedEnd?: string
): Promise<FridayHisabSummary> {
  const today = getTodayDateKey();
  const periodEnd = requestedEnd && isValidDateKey(requestedEnd) ? requestedEnd : today;

  const [settRes, membersRes, openPeshgiRes] = await Promise.all([
    db.prepare('SELECT * FROM friday_settlements ORDER BY period_end DESC, settled_at DESC LIMIT 100').all(),
    db.prepare('SELECT * FROM staff_partners ORDER BY created_at ASC LIMIT 200').all(),
    db.prepare("SELECT * FROM peshgi_advances WHERE COALESCE(settled_id, '') = '' ORDER BY date_key DESC, created_at DESC LIMIT 300").all(),
  ]);

  const settlements = (settRes.results ?? []).map(mapFridaySettlementRow);
  const latestSettlement = settlements[0] ?? null;
  const alreadySettledUpTo = latestSettlement ? latestSettlement.periodEnd : null;

  let periodStart: string;
  if (alreadySettledUpTo) {
    periodStart = getNextDateKey(alreadySettledUpTo);
  } else {
    const earliestDatesRes = await Promise.all([
      db.prepare("SELECT MIN(date_key) AS min_d FROM orders WHERE status = 'delivered'").first<{ min_d: string | null }>(),
      db.prepare('SELECT MIN(date_key) AS min_d FROM channel_sales').first<{ min_d: string | null }>(),
      db.prepare('SELECT MIN(date_key) AS min_d FROM purchases').first<{ min_d: string | null }>(),
      db.prepare('SELECT MIN(date_key) AS min_d FROM expenses').first<{ min_d: string | null }>(),
      db.prepare('SELECT MIN(date_key) AS min_d FROM refunds').first<{ min_d: string | null }>(),
      db.prepare("SELECT MIN(date_key) AS min_d FROM customer_credit WHERE COALESCE(order_id, '') = ''").first<{ min_d: string | null }>(),
      db.prepare("SELECT MIN(date_key) AS min_d FROM equity_payouts WHERE payout_type = 'salary'").first<{ min_d: string | null }>(),
    ]);
    const candidates = earliestDatesRes
      .map((r) => r?.min_d)
      .filter((d): d is string => typeof d === 'string' && isValidDateKey(d));
    if (candidates.length > 0) {
      candidates.sort();
      periodStart = candidates[0];
    } else {
      const startObj = new Date();
      startObj.setDate(startObj.getDate() - 6);
      periodStart = getTodayDateKey(startObj);
    }
  }

  const hasUnsettledPeriod = periodStart <= periodEnd;
  const members = (membersRes.results ?? []).map(mapStaffPartnerRow);
  const { partner1, partner2 } = resolvePartnerSlotConfigs(members);
  const unsettledPeshgi = (openPeshgiRes.results ?? []).map(mapPeshgiRow);

  let partner1Peshgi = 0;
  let partner2Peshgi = 0;
  let ownerPeshgi = 0;
  for (const p of unsettledPeshgi) {
    if (p.dateKey > periodEnd) continue;
    const pNameLower = p.personName.trim().toLowerCase();
    if (p.role === 'owner' || p.personId === 'owner') {
      ownerPeshgi += p.amount;
    } else if (
      p.personId === partner1.id ||
      p.personId === 'partner_1' ||
      pNameLower === partner1.name.trim().toLowerCase()
    ) {
      partner1Peshgi += p.amount;
    } else if (
      p.personId === partner2.id ||
      p.personId === 'partner_2' ||
      pNameLower === partner2.name.trim().toLowerCase()
    ) {
      partner2Peshgi += p.amount;
    }
  }

  let onlineOrdersTotal = 0;
  let dukaanNaqad = 0;
  let phadiNaqad = 0;
  let manualUdhaarSales = 0;
  let mandiPurchases = 0;
  let dailyExpenses = 0;
  let staffSalaries = 0;
  let totalRefunds = 0;

  if (hasUnsettledPeriod) {
    const [ordRow, archRows, chRows, manualCreditRow, purRow, expRow, salRow, refRow] = await Promise.all([
      db
        .prepare(
          `SELECT COALESCE(SUM(total), 0) AS total_sales
           FROM orders
           WHERE date_key >= ? AND date_key <= ? AND status = 'delivered'`
        )
        .bind(periodStart, periodEnd)
        .first<{ total_sales: number }>(),
      db
        .prepare(
          `SELECT compressed_payload, total_sales
           FROM archived_orders
           WHERE date_key >= ? AND date_key <= ?
           ORDER BY date_key ASC
           LIMIT 3660`
        )
        .bind(periodStart, periodEnd)
        .all<{ compressed_payload: string; total_sales: number }>(),
      db
        .prepare(
          `SELECT channel, COALESCE(SUM(amount), 0) AS total_amount
           FROM channel_sales
           WHERE date_key >= ? AND date_key <= ?
           GROUP BY channel
           LIMIT 50`
        )
        .bind(periodStart, periodEnd)
        .all<{ channel: string; total_amount: number }>(),
      db
        .prepare(
          `SELECT COALESCE(SUM(amount_due), 0) AS total_manual
           FROM customer_credit
           WHERE date_key >= ? AND date_key <= ? AND COALESCE(order_id, '') = ''`
        )
        .bind(periodStart, periodEnd)
        .first<{ total_manual: number }>(),
      db
        .prepare(
          `SELECT COALESCE(SUM(total_amount), 0) AS total_pur
           FROM purchases
           WHERE date_key >= ? AND date_key <= ?`
        )
        .bind(periodStart, periodEnd)
        .first<{ total_pur: number }>(),
      db
        .prepare(
          `SELECT COALESCE(SUM(amount), 0) AS total_exp
           FROM expenses
           WHERE date_key >= ? AND date_key <= ?`
        )
        .bind(periodStart, periodEnd)
        .first<{ total_exp: number }>(),
      db
        .prepare(
          `SELECT COALESCE(SUM(amount), 0) AS total_sal
           FROM equity_payouts
           WHERE date_key >= ? AND date_key <= ? AND payout_type = 'salary'`
        )
        .bind(periodStart, periodEnd)
        .first<{ total_sal: number }>(),
      db
        .prepare(
          `SELECT COALESCE(SUM(amount), 0) AS total_ref
           FROM refunds
           WHERE date_key >= ? AND date_key <= ?`
        )
        .bind(periodStart, periodEnd)
        .first<{ total_ref: number }>(),
    ]);

    onlineOrdersTotal = Math.round(Number(ordRow?.total_sales ?? 0));
    for (const r of archRows.results ?? []) {
      if (r.compressed_payload) {
        try {
          const parsed = JSON.parse(r.compressed_payload) as CompactArchivedOrder[];
          if (Array.isArray(parsed)) {
            for (const item of parsed) {
              if (item.st === 'delivered') {
                onlineOrdersTotal += Math.round(Number(item.t || 0));
              }
            }
            continue;
          }
        } catch {
          // fallback below
        }
      }
      onlineOrdersTotal += Math.round(Number(r.total_sales || 0));
    }

    for (const r of chRows.results ?? []) {
      const amt = Math.round(Number(r.total_amount || 0));
      if (String(r.channel) === 'mandi_phadi') phadiNaqad += amt;
      else dukaanNaqad += amt;
    }

    manualUdhaarSales = Math.round(Number(manualCreditRow?.total_manual ?? 0));
    mandiPurchases = Math.round(Number(purRow?.total_pur ?? 0));
    dailyExpenses = Math.round(Number(expRow?.total_exp ?? 0));
    staffSalaries = Math.round(Number(salRow?.total_sal ?? 0));
    totalRefunds = Math.round(Number(refRow?.total_ref ?? 0));
  }

  // Exact Zero-Inventory Mandi Model:
  // Total Weekly Sales = Online Delivered Orders + Offline Shop Counter Sales (+ Mandi Stall / Manual Udhaar)
  // Total Weekly Costs = Total Mandi Purchases (Cash + Udhaar) + Operating Expenses (incl. Staff Salaries) + Customer Refunds/Returns
  const combinedSales = onlineOrdersTotal + dukaanNaqad + phadiNaqad + manualUdhaarSales;
  const totalCosts = mandiPurchases + dailyExpenses + staffSalaries + totalRefunds;
  const netProfit = combinedSales - totalCosts;

  const split = calculateFridaySplit({
    netProfit,
    partner1: {
      name: partner1.name,
      active: partner1.active,
      sharePercent: partner1.sharePercent,
      peshgi: partner1Peshgi,
    },
    partner2: {
      name: partner2.name,
      active: partner2.active,
      sharePercent: partner2.sharePercent,
      peshgi: partner2Peshgi,
    },
    ownerPeshgi,
  });

  const liveWallet = await computeLiveWalletSnapshot(db);

  return {
    periodStart,
    periodEnd,
    alreadySettledUpTo,
    hasUnsettledPeriod,
    combinedSales,
    onlineOrdersTotal,
    dukaanNaqad,
    phadiNaqad,
    manualUdhaarSales,
    mandiPurchases,
    dailyExpenses,
    staffSalaries,
    refundsTotal: totalRefunds,
    totalCosts,
    split,
    unsettledPeshgi,
    settlements,
    liveWallet,
  };
}

async function computeTijoriWorkspace(
  db: D1DatabaseLike,
  requestedEnd?: string
): Promise<TijoriWorkspaceSnapshot> {
  const [
    fridayHisab,
    membersRes,
    capTxRes,
    capTxAggRes,
    partnerLedgerRes,
    partnerLedgerAggRes,
    ownerLoansRes,
    ownerLoansAggRow,
    ownerLoanRepRes,
    allahEntriesRes,
    unsettledCodRes,
  ] = await Promise.all([
    computeFridayHisabSnapshot(db, requestedEnd),
    db.prepare('SELECT * FROM staff_partners ORDER BY created_at ASC LIMIT 200').all(),
    db.prepare('SELECT * FROM capital_transactions ORDER BY date_key DESC, created_at DESC LIMIT 300').all(),
    db
      .prepare(
        `SELECT person_id, person_name, role, tx_type, COALESCE(SUM(amount), 0) AS total_amt
         FROM capital_transactions
         GROUP BY person_id, person_name, role, tx_type
         LIMIT 500`
      )
      .all<{ person_id: string; person_name: string; role: string; tx_type: string; total_amt: number }>(),
    db.prepare('SELECT * FROM partner_ledger_entries ORDER BY date_key DESC, created_at DESC LIMIT 500').all(),
    db
      .prepare(
        `SELECT
           CASE WHEN COALESCE(person_id, '') != '' THEN person_id WHEN role = 'owner' THEN 'owner' ELSE '' END AS pid,
           entry_type,
           CASE WHEN COALESCE(settlement_id, '') = '' THEN 0 ELSE 1 END AS is_settled,
           COALESCE(SUM(amount), 0) AS total_amt,
           COALESCE(SUM(CASE WHEN date_key <= ? THEN amount ELSE 0 END), 0) AS up_to_end_amt
         FROM partner_ledger_entries
         GROUP BY pid, entry_type, is_settled
         LIMIT 500`
      )
      .bind(requestedEnd && isValidDateKey(requestedEnd) ? requestedEnd : getTodayDateKey())
      .all<{
        pid: string;
        entry_type: string;
        is_settled: number;
        total_amt: number;
        up_to_end_amt: number;
      }>(),
    db.prepare('SELECT * FROM owner_loans ORDER BY date_key DESC, created_at DESC LIMIT 300').all(),
    db
      .prepare('SELECT COALESCE(SUM(MAX(0, total_amount - repaid_amount)), 0) AS remaining_bal FROM owner_loans')
      .first<{ remaining_bal: number }>(),
    db.prepare('SELECT * FROM owner_loan_repayments ORDER BY date_key DESC, created_at DESC LIMIT 500').all(),
    db.prepare('SELECT * FROM allah_fund_entries ORDER BY date_key DESC, created_at DESC LIMIT 300').all(),
    db
      .prepare(
        `SELECT
           rider_id,
           rider_name,
           COUNT(*) AS order_count,
           COALESCE(SUM(total), 0) AS total_cod
         FROM orders
         WHERE status = 'delivered'
           AND payment_collected_method = 'cash'
           AND rider_settled_at IS NULL
           AND COALESCE(rider_id, '') != ''
         GROUP BY rider_id, rider_name
         LIMIT 200`
      )
      .all<{ rider_id: string; rider_name: string; order_count: number; total_cod: number }>(),
  ]);

  const liveWallet = fridayHisab.liveWallet ?? (await computeLiveWalletSnapshot(db));
  const members = (membersRes.results ?? []).map(mapStaffPartnerRow);
  const { partner1, partner2 } = resolvePartnerSlotConfigs(members);

  const capitalTransactions = (capTxRes.results ?? []).map(mapCapitalTransactionRow);
  // Compute exact all-time capital totals from SQL GROUP BY (never truncated by LIMIT 300 display list)
  const capPersonMap = new Map<string, PersonCapitalSummary>();
  let totalCapitalPurchases = 0;
  for (const r of capTxAggRes.results ?? []) {
    const amt = Math.max(0, Math.round(Number(r.total_amt ?? 0)));
    if (amt <= 0) continue;
    const txType = String(r.tx_type ?? '');
    if (txType === 'purchase') {
      totalCapitalPurchases += amt;
      continue;
    }
    const role: TeamRole = r.role === 'partner' ? 'partner' : 'owner';
    const pname = String(r.person_name || 'Owner').trim() || 'Owner';
    const pid = String(r.person_id || '').trim() || `name:${pname.toLowerCase()}`;
    const prev: PersonCapitalSummary = capPersonMap.get(pid) ?? {
      personId: pid,
      personName: pname,
      role,
      totalAdded: 0,
      totalReinvested: 0,
      totalWithdrawn: 0,
      netInvestedCapital: 0,
    };
    if (txType === 'in') {
      prev.totalAdded += amt;
      prev.netInvestedCapital += amt;
    } else if (txType === 'reinvest') {
      prev.totalReinvested += amt;
      prev.netInvestedCapital += amt;
    } else if (txType === 'out') {
      prev.totalWithdrawn += amt;
      prev.netInvestedCapital -= amt;
    }
    capPersonMap.set(pid, prev);
  }
  const capitalByPerson = Array.from(capPersonMap.values()).sort((a, b) => {
    if (a.role === 'owner' && b.role !== 'owner') return -1;
    if (b.role === 'owner' && a.role !== 'owner') return 1;
    return b.netInvestedCapital - a.netInvestedCapital;
  });
  const contributedCapital = capitalByPerson.reduce((sum, p) => sum + p.netInvestedCapital, 0);
  const totalInvestedCapital = contributedCapital - totalCapitalPurchases;

  const allahEntries = (allahEntriesRes.results ?? []).map(mapAllahFundRow);
  const recentLedgerEntries = (partnerLedgerRes.results ?? []).map(mapPartnerLedgerRow).reverse();
  const ownerLoans = (ownerLoansRes.results ?? []).map(mapOwnerLoanRow);
  const ownerLoanRepayments = (ownerLoanRepRes.results ?? []).map(mapOwnerLoanRepaymentRow);
  const totalOwnerLoansRemaining = Math.round(Number(ownerLoansAggRow?.remaining_bal ?? 0));

  // Build participant list: Owner ("Me") + Partner 1 + Partner 2 + any extra configured partners
  const extraPartners = members.filter(
    (m) => m.role === 'partner' && m.id !== partner1.id && m.id !== partner2.id
  );
  const roster: Array<{
    personId: string;
    personName: string;
    role: 'owner' | 'partner';
    partnerSlot?: PartnerSlot;
    sharePercent: number;
    active: boolean;
  }> = [
    {
      personId: 'owner',
      personName: 'Me (Owner)',
      role: 'owner',
      sharePercent: fridayHisab.split.ownerPercent,
      active: true,
    },
    {
      personId: partner1.id,
      personName: partner1.name,
      role: 'partner',
      partnerSlot: 'partner_1',
      sharePercent: partner1.sharePercent,
      active: partner1.active,
    },
    {
      personId: partner2.id,
      personName: partner2.name,
      role: 'partner',
      partnerSlot: 'partner_2',
      sharePercent: partner2.sharePercent,
      active: partner2.active,
    },
    ...extraPartners.map((ep) => ({
      personId: ep.id,
      personName: ep.personName,
      role: 'partner' as const,
      partnerSlot: ep.partnerSlot,
      sharePercent: ep.sharePercentOrSalary,
      active: ep.status !== 'inactive',
    })),
  ];

  const entriesByPerson = new Map<string, PartnerLedgerEntry[]>();
  for (const e of recentLedgerEntries) {
    const pid = e.personId || (e.role === 'owner' ? 'owner' : '');
    if (!pid) continue;
    const arr = entriesByPerson.get(pid) ?? [];
    arr.push(e);
    entriesByPerson.set(pid, arr);
  }

  // Exact all-time partner ledger sums from SQL GROUP BY (never truncated by LIMIT 500 display rows)
  const aggByPerson = new Map<
    string,
    {
      settledBalance: number;
      fullBalance: number;
      openWithdrawalsUpToEnd: number;
      totalProfitEarned: number;
      totalWithdrawn: number;
      totalReinvested: number;
      totalQarzDeducted: number;
      totalPaidOut: number;
    }
  >();
  for (const row of partnerLedgerAggRes.results ?? []) {
    const pid = String(row.pid || '');
    if (!pid) continue;
    const st = aggByPerson.get(pid) ?? {
      settledBalance: 0,
      fullBalance: 0,
      openWithdrawalsUpToEnd: 0,
      totalProfitEarned: 0,
      totalWithdrawn: 0,
      totalReinvested: 0,
      totalQarzDeducted: 0,
      totalPaidOut: 0,
    };
    const amt = Math.round(Number(row.total_amt ?? 0));
    const upToEndAmt = Math.round(Number(row.up_to_end_amt ?? 0));
    const et = String(row.entry_type ?? '');
    const isSettled = Number(row.is_settled ?? 0) === 1;
    let delta = 0;
    if (et === 'profit_share') {
      delta = amt;
      st.totalProfitEarned += amt;
    } else if (et === 'withdrawal') {
      delta = -amt;
      st.totalWithdrawn += amt;
      if (!isSettled) {
        st.openWithdrawalsUpToEnd += upToEndAmt;
      }
    } else if (et === 'reinvest' || et === 'reinvest_to_capital') {
      delta = -amt;
      st.totalReinvested += amt;
    } else if (et === 'qarz_deduction') {
      delta = -amt;
      st.totalQarzDeducted += amt;
    } else if (et === 'payout' || et === 'settlement_payout') {
      delta = -amt;
      st.totalPaidOut += amt;
    }
    st.fullBalance += delta;
    if (!(et === 'withdrawal' && !isSettled)) {
      st.settledBalance += delta;
    }
    aggByPerson.set(pid, st);
  }

  // Compute carry-forward & open-week withdrawals for each participant
  const calcInputs = roster.map((r) => {
    const agg = aggByPerson.get(r.personId);
    const openLedgerWithdrawals = agg?.openWithdrawalsUpToEnd ?? 0;

    // Also include legacy unsettled peshgi advances if any exist for this person
    const legacyPeshgi =
      r.role === 'owner'
        ? fridayHisab.split.ownerPeshgi
        : r.partnerSlot === 'partner_1'
        ? fridayHisab.split.partner1Peshgi
        : r.partnerSlot === 'partner_2'
        ? fridayHisab.split.partner2Peshgi
        : 0;

    return {
      personId: r.personId,
      personName: r.personName,
      role: r.role,
      sharePercent: r.sharePercent,
      active: r.active,
      previousCarryForward: agg?.settledBalance ?? 0,
      withdrawalsThisWeek: openLedgerWithdrawals + legacyPeshgi,
    };
  });

  const settlementPreview = calculatePartnerCarryForwardSettlement({
    weeklyNetProfit: fridayHisab.hasUnsettledPeriod ? fridayHisab.split.netProfit : 0,
    participants: calcInputs,
    reserveFundPercent: 10,
    allahFundPercent: 10,
  });

  const previewById = new Map(settlementPreview.participants.map((p) => [p.personId, p]));

  const partnerAccounts: PartnerAccountSummary[] = roster.map((r) => {
    const personEntries = entriesByPerson.get(r.personId) ?? [];
    const recentLedger = buildPartnerRunningLedger(personEntries);
    const agg = aggByPerson.get(r.personId);
    const fullBalance = agg?.fullBalance ?? recentLedger.balance;
    const prev = previewById.get(r.personId);
    const netPayableThisWeek = prev ? prev.payableThisWeek : Math.max(0, fullBalance);
    const nextCarryForwardIfUnpaid = prev
      ? prev.negativeCarryForward
      : Math.min(0, fullBalance);
    return {
      personId: r.personId,
      personName: r.personName,
      role: r.role,
      partnerSlot: r.partnerSlot,
      sharePercent: prev?.sharePercent ?? r.sharePercent,
      active: r.active,
      previousCarryForward: prev?.previousCarryForward ?? 0,
      weeklyProfitShare: prev?.weeklyProfitShare ?? 0,
      withdrawalsThisWeek: prev?.withdrawalsThisWeek ?? 0,
      netPayableThisWeek,
      nextCarryForwardIfUnpaid,
      currentRunningBalance: fullBalance,
      totalProfitEarned: agg?.totalProfitEarned ?? recentLedger.totalProfitEarned,
      totalWithdrawn: agg?.totalWithdrawn ?? recentLedger.totalWithdrawn,
      totalReinvested: agg?.totalReinvested ?? recentLedger.totalReinvested,
      totalQarzDeducted: agg?.totalQarzDeducted ?? recentLedger.totalQarzDeducted,
      totalPaidOut: agg?.totalPaidOut ?? recentLedger.totalPaidOut,
      ledger: recentLedger.rows,
    };
  });

  const unsettledRiders = (unsettledCodRes.results ?? [])
    .map((r) => ({
      riderId: String(r.rider_id || ''),
      riderName: String(r.rider_name || 'Rider'),
      unsettledCashTotal: Math.max(0, Math.round(Number(r.total_cod ?? 0))),
      orderCount: Math.max(0, Math.round(Number(r.order_count ?? 0))),
    }))
    .filter((r) => r.unsettledCashTotal > 0);
  const unsettledRiderCodTotal = unsettledRiders.reduce((s, r) => s + r.unsettledCashTotal, 0);
  const unsettledRidersCount = unsettledRiders.length;

  return {
    cashInHand: liveWallet.gallaCashInHand,
    bankBalance: liveWallet.totalBankBalance,
    businessReserveFund: liveWallet.businessReserveFundBalance ?? 0,
    allahFundBalance: liveWallet.allahFundBalance ?? 0,
    allahEntries,
    totalInvestedCapital,
    totalCapitalPurchases,
    capitalByPerson,
    capitalTransactions,
    partnerAccounts,
    ownerLoans,
    ownerLoanRepayments,
    totalOwnerLoansRemaining,
    fridayHisab,
    liveWallet,
    unsettledRiderCodTotal,
    unsettledRidersCount,
    unsettledRiders,
  };
}

function mapSummaryRow(row: Record<string, unknown>): DailySummary {
  return {
    id: String(row.id),
    dateKey: String(row.date_key),
    ordersCount: Number(row.orders_count ?? 0),
    totalSales: Number(row.total_sales ?? 0),
    totalMandiPurchases: Number(row.total_mandi_purchases ?? 0),
    totalMandiPaid: Number(row.total_mandi_paid ?? 0),
    totalOtherExpenses: Number(row.total_other_expenses ?? 0),
    grossProfit: Number(row.gross_profit ?? 0),
    netProfit: Number(row.net_profit ?? 0),
    updatedAt: row.updated_at,
  };
}

function mapSettingsRow(row: Record<string, unknown> | null): BusinessSettings {
  if (!row) return { ...DEFAULT_SETTINGS };

  const onlinePaymentEnabled = Boolean(row.online_payment_enabled);
  const rawMode = String(row.online_payment_mode ?? '');
  const onlinePaymentMode: OnlinePaymentMode = rawMode === 'business' ? 'business' : 'personal';

  const standardFeeRaw =
    row.standard_delivery_fee != null
      ? Number(row.standard_delivery_fee)
      : row.delivery_fee != null
      ? Number(row.delivery_fee)
      : DEFAULT_SETTINGS.standardDeliveryFee;

  const standardDeliveryFee = Number.isFinite(standardFeeRaw)
    ? Math.max(0, standardFeeRaw)
    : DEFAULT_SETTINGS.standardDeliveryFee;

  return {
    businessNameEn: String(row.business_name_en ?? DEFAULT_SETTINGS.businessNameEn),
    businessNameUr: String(row.business_name_ur ?? DEFAULT_SETTINGS.businessNameUr),
    whatsappNumber: String(row.whatsapp_number ?? ''),
    facebookUrl: String(row.facebook_url ?? ''),
    tiktokUrl: String(row.tiktok_url ?? ''),
    deliveryFee: standardDeliveryFee,
    standardDeliveryFee,
    freeDeliveryAbove: Number(row.free_delivery_above ?? DEFAULT_SETTINGS.freeDeliveryAbove),
    minimumOrderAmount: Math.max(0, Number(row.minimum_order_amount ?? DEFAULT_SETTINGS.minimumOrderAmount ?? 0)),
    urgentDeliveryFee:
      row.urgent_delivery_fee == null
        ? DEFAULT_SETTINGS.urgentDeliveryFee
        : Number(row.urgent_delivery_fee),
    onlinePaymentEnabled,
    onlinePaymentMode,
    onlineAccountName: String(row.online_account_name ?? ''),
    onlineAccountNumber: String(row.online_account_number ?? ''),
    onlineBusinessName: String(row.online_business_name ?? ''),
    onlineQrCode: String(row.online_qr_code ?? ''),
    onlineTillId: String(row.online_till_id ?? ''),
    turnstileEnabled: row.turnstile_enabled == null ? true : Boolean(row.turnstile_enabled),
    maintenanceMode: Boolean(row.maintenance_mode),
    maintenanceMessage:
      String(row.maintenance_message ?? '').trim() ||
      'Tokra is temporarily paused for maintenance. Please try again shortly.',
    categoryAvailability: normalizeCategoryAvailability(row.category_availability_json),
    updatedAt: row.updated_at,
  };
}

export async function handleApiRequest(
  request: Request,
  env: WorkerEnv,
  ctx?: { waitUntil(promise: Promise<unknown>): void },
  options?: { now?: Date }
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();
  const reqStartMs = Date.now();

  const response = await (async (): Promise<Response> => {
  try {
    // ---------- PUBLIC HEALTH CHECK ENDPOINT (UptimeRobot / Cloudflare Stack Liveness) ----------
    if (path === '/api/health' && (method === 'GET' || method === 'HEAD')) {
      const pingStart = Date.now();
      let dbOk = false;
      try {
        const res = await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
        dbOk = Number(res?.ok ?? 0) === 1;
      } catch {
        dbOk = false;
      }
      const latencyMs = Math.max(0, Date.now() - pingStart);
      const status = dbOk ? 'ok' : 'degraded';
      const healthRes = jsonResponse(
        {
          status,
          db_ok: dbOk,
          latency_ms: latencyMs,
          timestamp: new Date().toISOString(),
        },
        dbOk ? 200 : 503
      );
      healthRes.headers.set('Cache-Control', 'no-store');
      return healthRes;
    }

    // Run safe idempotent migrations once per D1 instance
    const schemaCaps = await ensureSchemaMigrations(env.DB);

    // Enforce strict Origin/Referer CSRF verification on state-changing cookie-authenticated requests
    if (!checkCookieCsrfOrigin(request)) {
      return errorResponse('Cross-origin request rejected.', 403);
    }

    // ---------- LIGHTWEIGHT TELEMETRY BEACON (ONCE PER BROWSER SESSION) ----------
    if (path === '/api/telemetry/beacon' && method === 'POST') {
      const clientIp = resolveClientIp(request, env);
      if (!telemetryBeaconIpLimiter.allow(`beacon:${clientIp}`)) {
        return errorResponse('Too many telemetry beacons.', 429);
      }
      const body = await readJsonBody<{
        loadTimeMs?: unknown;
        viewedProductIds?: unknown;
      }>(request, 4 * 1024);
      await recordTelemetryBeacon(env, request, clientIp, body ?? {});
      return jsonResponse({ ok: true });
    }

    // ---------- STAFF WEB PUSH NOTIFICATIONS (ADMIN & RIDER ONLY) ----------
    if (path.startsWith('/api/push/')) {
      const pushUser = await authenticateRequest(request, env);
      if (!pushUser || (pushUser.role !== 'admin' && pushUser.role !== 'rider')) {
        return errorResponse('Staff authentication required for push alerts.', 403);
      }

      if (path === '/api/push/vapid-public-key' && method === 'GET') {
        const configured = hasVapidConfig(env);
        return jsonResponse({
          configured,
          publicKey: configured ? String(env.VAPID_PUBLIC_KEY ?? '').trim() : '',
        });
      }

      if (path === '/api/push/subscribe' && method === 'POST') {
        const body = await readJsonBody<{
          endpoint?: string;
          p256dh?: string;
          auth?: string;
          deviceLabel?: string;
        }>(request, AUTH_JSON_MAX_BYTES);
        const endpoint = String(body?.endpoint ?? '').trim();
        const p256dh = String(body?.p256dh ?? '').trim();
        const auth = String(body?.auth ?? '').trim();
        const deviceLabel = sanitizePlainText(body?.deviceLabel ?? '', 100);

        if (!isSafePushEndpoint(endpoint)) {
          return errorResponse('Invalid or unsafe push subscription endpoint.', 400);
        }
        if (p256dh.length < 40 || p256dh.length > 200 || auth.length < 16 || auth.length > 100) {
          return errorResponse('Invalid push encryption keys (p256dh/auth).', 400);
        }

        const subId = `psub_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
        await env.DB.prepare(
          `INSERT INTO push_subscriptions (
            id, role, user_id, endpoint, p256dh, auth, device_label, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
          ON CONFLICT(endpoint) DO UPDATE SET
            role = excluded.role,
            user_id = excluded.user_id,
            p256dh = excluded.p256dh,
            auth = excluded.auth,
            device_label = excluded.device_label,
            updated_at = datetime('now')`
        )
          .bind(subId, pushUser.role, pushUser.uid, endpoint, p256dh, auth, deviceLabel)
          .run();

        return jsonResponse({ ok: true });
      }

      if (path === '/api/push/unsubscribe' && method === 'POST') {
        const body = await readJsonBody<{ endpoint?: string }>(request, AUTH_JSON_MAX_BYTES);
        const endpoint = String(body?.endpoint ?? '').trim();
        if (!endpoint || endpoint.length > 2048) {
          return errorResponse('Push endpoint is required.', 400);
        }
        await env.DB.prepare(
          'DELETE FROM push_subscriptions WHERE endpoint = ? AND role = ? AND user_id = ?'
        )
          .bind(endpoint, pushUser.role, pushUser.uid)
          .run();
        return jsonResponse({ ok: true });
      }

      if (path === '/api/push/test' && method === 'POST') {
        const target =
          pushUser.role === 'rider'
            ? { role: 'rider' as const, userId: pushUser.uid }
            : { role: 'admin' as const };
        const result = await dispatchPushToTargets(env.DB, env, target, {
          title: 'Tokra Test Alert',
          body:
            pushUser.role === 'rider'
              ? 'Rider delivery alerts are active on this device.'
              : 'Admin order alerts are active on this device.',
          url: pushUser.role === 'rider' ? '/rider' : '/admin',
          tag: `tokra-test-${Date.now()}`,
        });
        return jsonResponse({ ok: true, ...result });
      }
    }

    // ---------- AUTHENTICATION ----------

    if (path === '/api/auth/status' && method === 'GET') {
      const row = await env.DB.prepare('SELECT 1 AS ok FROM admin_credentials WHERE id = ? LIMIT 1')
        .bind('primary')
        .first<{ ok?: number }>();
      if (row) {
        return jsonResponse({
          adminConfigured: true,
          mode: 'claimed',
        });
      }
      if (env.ADMIN_PASSWORD) {
        return jsonResponse({
          adminConfigured: true,
          mode: 'env',
        });
      }
      return jsonResponse({ adminConfigured: false, mode: 'unclaimed' });
    }

    if (path === '/api/auth/setup-admin' && method === 'POST') {
      const clientIp = resolveClientIp(request, env);
      const reqGeo = extractRequestGeo(request);
      if (!(await d1RateLimitAllow(env.DB, `setup_ip:${clientIp}`, RATE_LIMIT_WINDOW_15M_MS, 15))) {
        return errorResponse('Too many attempts. Please wait 15 minutes and try again.', 429);
      }
      if (env.ADMIN_PASSWORD) {
        return errorResponse('Admin credentials are already configured via environment variables.', 409);
      }
      const existingCheck = await env.DB.prepare('SELECT 1 AS ok FROM admin_credentials LIMIT 1').first<{ ok: number }>();
      if (existingCheck) {
        return errorResponse('Admin account is already claimed.', 409);
      }

      const body = await readJsonBody<{
        username?: string;
        email?: string;
        password?: string;
        setupSecret?: string;
      }>(request, AUTH_JSON_MAX_BYTES);

      // Lock down first-run admin setup in production unless SETUP_SECRET is configured and verified
      const configuredSetupSecret = env.SETUP_SECRET?.trim() || '';
      if (isProductionRuntime(request, env)) {
        if (!configuredSetupSecret) {
          return errorResponse(
            'Admin setup is locked in production. Configure ADMIN_PASSWORD or SETUP_SECRET in Cloudflare Secrets.',
            403
          );
        }
        const providedSetupSecret =
          (typeof body?.setupSecret === 'string' && body.setupSecret.trim()) ||
          request.headers.get('x-setup-secret')?.trim() ||
          '';
        if (!providedSetupSecret || !(await timingSafeCompareStrings(providedSetupSecret, configuredSetupSecret))) {
          return errorResponse('Invalid or missing setup secret.', 403);
        }
      } else if (configuredSetupSecret) {
        const providedSetupSecret =
          (typeof body?.setupSecret === 'string' && body.setupSecret.trim()) ||
          request.headers.get('x-setup-secret')?.trim() ||
          '';
        if (!providedSetupSecret || !(await timingSafeCompareStrings(providedSetupSecret, configuredSetupSecret))) {
          return errorResponse('Invalid or missing setup secret.', 403);
        }
      }

      const username = normalizeUsername(body?.username ?? body?.email ?? 'admintokra');
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!username || !USERNAME_REGEX.test(username)) {
        return errorResponse('Valid username (3-50 letters, numbers, or _ . -) is required.');
      }
      const adminPwErr = validateAdminPassword(password, username);
      if (adminPwErr) {
        return errorResponse(adminPwErr, 400);
      }
      if (await isUsernameTakenAnywhere(env, username, { role: 'admin' })) {
        return errorResponse('This username is already used by another account.', 409);
      }

      const passwordHash = await hashPassword(password);
      const { plaintextCodes, hashedEntries } = await generateAdminRecoveryCodes();
      const serializedCodes = JSON.stringify(hashedEntries);

      const res = await env.DB.prepare(
        "INSERT INTO admin_credentials (id, username, email, password_hash, recovery_codes_json, token_version, updated_at, created_at) SELECT 'primary', ?, ?, ?, ?, 1, datetime('now'), datetime('now') WHERE NOT EXISTS (SELECT 1 FROM admin_credentials)"
      )
        .bind(username, username, passwordHash, serializedCodes)
        .run();

      if ((res.meta?.changes ?? 0) === 0) {
        return errorResponse('Admin account is already claimed.', 409);
      }

      await persistAdminRecoveryCodes(env.DB, hashedEntries);
      await recordAuditLog(env.DB, {
        actorId: username,
        actorRole: 'admin',
        action: 'admin_setup',
        entityType: 'admin_account',
        entityId: 'primary',
        details: { username },
      });
      await recordSecurityAuditEvent(
        env,
        {
          eventType: 'admin_login_success',
          username,
          ip: clientIp,
          geo: reqGeo,
          details: 'Initial admin account claimed and signed in',
        },
        ctx
      );

      const token = await signAuthToken(
        {
          uid: 'admin',
          username,
          email: username,
          role: 'admin',
          exp: Date.now() + SESSION_TOKEN_TTL_MS,
          tv: 1,
          jti: crypto.randomUUID(),
        },
        await getSigningSecret(request, env)
      );
      return withSessionCookie(
        jsonResponse({
          token,
          user: { uid: 'admin', username, email: username, role: 'admin' },
          recoveryCodes: plaintextCodes,
        }),
        token,
        SESSION_TOKEN_TTL_MS,
        request
      );
    }

    // Unified Auto-Role Login (/api/login and /api/auth/login alias)
    if ((path === '/api/login' || path === '/api/auth/login') && method === 'POST') {
      const clientIp = resolveClientIp(request, env);
      const reqGeo = extractRequestGeo(request);
      const body = await readJsonBody<{
        username?: string;
        email?: string;
        password?: string;
        turnstileToken?: unknown;
      }>(request, AUTH_JSON_MAX_BYTES);
      const loginSecCtrl = await env.DB.prepare(
        'SELECT turnstile_enabled, rate_limit_enabled FROM business_settings WHERE id = ? LIMIT 1'
      )
        .bind('business')
        .first<{ turnstile_enabled?: number; rate_limit_enabled?: number }>()
        .catch(() => null);
      const prodRuntimeLogin = isProductionRuntime(request, env);
      const loginTurnstileEnabled = prodRuntimeLogin
        ? true
        : loginSecCtrl?.turnstile_enabled == null
        ? true
        : Boolean(loginSecCtrl.turnstile_enabled);
      const loginRateLimitEnabled = loginSecCtrl?.rate_limit_enabled == null ? true : Boolean(loginSecCtrl.rate_limit_enabled);

      if (loginTurnstileEnabled) {
        const turnstileCheck = await verifyTurnstileIfConfigured(request, body?.turnstileToken, clientIp, env);
        if (!turnstileCheck.ok) {
          return turnstileErrorResponse(turnstileCheck);
        }
      }
      const username = normalizeUsername(body?.username ?? body?.email);
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!username || !password || username.length > 100 || password.length > 128) {
        return errorResponse('Username and password are required.', 400);
      }

      // Look up primary admin row once so we can accurately distinguish admin vs customer lockouts
      const adminRow = await env.DB.prepare(
        "SELECT username, email, password_hash, token_version FROM admin_credentials WHERE id = 'primary' LIMIT 1"
      ).first<{ username: string; email: string; password_hash: string; token_version?: number }>();
      const resolvedAdminUsername = adminRow
        ? normalizeUsername(adminRow.username || adminRow.email)
        : env.ADMIN_PASSWORD
        ? getEnvAdminUsername(env)
        : '';
      const isTargetingAdmin = Boolean(resolvedAdminUsername && username === resolvedAdminUsername);

      const ipFailKey = `login_ip:${clientIp}`;
      const accountKey = `login_acct:${username}`;
      if (
        loginRateLimitEnabled &&
        (!(await d1RateLimitIsAllowed(env.DB, ipFailKey, 30)) ||
          !(await d1RateLimitIsAllowed(env.DB, accountKey, 5)))
      ) {
        await recordSecurityAuditEvent(
          env,
          {
            eventType: isTargetingAdmin ? 'admin_lockout' : 'customer_lockout',
            username,
            ip: clientIp,
            geo: reqGeo,
            details: isTargetingAdmin
              ? 'Admin login blocked by brute-force rate limiter'
              : 'Login blocked by brute-force rate limiter',
          },
          ctx
        );
        return errorResponse('Too many failed login attempts for this account. Please wait 15 minutes.', 429);
      }

      // 1. Check Main Admin (D1 admin_credentials takes precedence once claimed/updated; otherwise env bootstrap)
      if (adminRow) {
        const adminUsername = normalizeUsername(adminRow.username || adminRow.email);
        if (adminUsername && username === adminUsername) {
          const valid = await verifyPassword(password, adminRow.password_hash);
          if (!valid) {
            let acctLocked = false;
            let ipLocked = false;
            if (loginRateLimitEnabled) {
              const [acctRes, ipRes] = await Promise.all([
                d1RateLimitRecord(env.DB, accountKey, RATE_LIMIT_WINDOW_15M_MS, 5),
                d1RateLimitRecord(env.DB, ipFailKey, RATE_LIMIT_WINDOW_15M_MS, 30),
              ]);
              acctLocked = acctRes.locked;
              ipLocked = ipRes.locked;
            }
            await recordSecurityAuditEvent(
              env,
              {
                eventType: 'admin_login_failed',
                username: adminUsername,
                ip: clientIp,
                geo: reqGeo,
                details: 'Invalid admin password',
              },
              ctx
            );
            if (loginRateLimitEnabled && (acctLocked || ipLocked)) {
              await recordSecurityAuditEvent(
                env,
                {
                  eventType: 'admin_lockout',
                  username: adminUsername,
                  ip: clientIp,
                  geo: reqGeo,
                  details: 'Admin account locked after repeated failed login attempts',
                },
                ctx
              );
            }
            return errorResponse('Invalid username or password.', 401);
          }
          await d1RateLimitReset(env.DB, accountKey);
          await recordSecurityAuditEvent(
            env,
            {
              eventType: 'admin_login_success',
              username: adminUsername,
              ip: clientIp,
              geo: reqGeo,
              details: 'Admin signed in',
            },
            ctx
          );
          const token = await signAuthToken(
            {
              uid: 'admin',
              username: adminUsername,
              email: adminUsername,
              role: 'admin',
              exp: Date.now() + SESSION_TOKEN_TTL_MS,
              tv: Number(adminRow.token_version ?? 1),
              jti: crypto.randomUUID(),
            },
            await getSigningSecret(request, env)
          );
          return withSessionCookie(
            jsonResponse({
              token,
              user: { uid: 'admin', username: adminUsername, email: adminUsername, role: 'admin' },
            }),
            token,
            SESSION_TOKEN_TTL_MS,
            request
          );
        }
      } else if (env.ADMIN_PASSWORD) {
        const envAdminUsername = getEnvAdminUsername(env);
        if (username === envAdminUsername) {
          const valid = await timingSafeCompareStrings(password, env.ADMIN_PASSWORD);
          if (!valid) {
            let acctLocked = false;
            let ipLocked = false;
            if (loginRateLimitEnabled) {
              const [acctRes, ipRes] = await Promise.all([
                d1RateLimitRecord(env.DB, accountKey, RATE_LIMIT_WINDOW_15M_MS, 5),
                d1RateLimitRecord(env.DB, ipFailKey, RATE_LIMIT_WINDOW_15M_MS, 30),
              ]);
              acctLocked = acctRes.locked;
              ipLocked = ipRes.locked;
            }
            await recordSecurityAuditEvent(
              env,
              {
                eventType: 'admin_login_failed',
                username: envAdminUsername,
                ip: clientIp,
                geo: reqGeo,
                details: 'Invalid admin password',
              },
              ctx
            );
            if (loginRateLimitEnabled && (acctLocked || ipLocked)) {
              await recordSecurityAuditEvent(
                env,
                {
                  eventType: 'admin_lockout',
                  username: envAdminUsername,
                  ip: clientIp,
                  geo: reqGeo,
                  details: 'Admin account locked after repeated failed login attempts',
                },
                ctx
              );
            }
            return errorResponse('Invalid username or password.', 401);
          }
          await d1RateLimitReset(env.DB, accountKey);
          await recordSecurityAuditEvent(
            env,
            {
              eventType: 'admin_login_success',
              username: envAdminUsername,
              ip: clientIp,
              geo: reqGeo,
              details: 'Admin signed in',
            },
            ctx
          );
          const token = await signAuthToken(
            {
              uid: 'admin',
              username: envAdminUsername,
              email: envAdminUsername,
              role: 'admin',
              exp: Date.now() + SESSION_TOKEN_TTL_MS,
              tv: 1,
              jti: crypto.randomUUID(),
            },
            await getSigningSecret(request, env)
          );
          return withSessionCookie(
            jsonResponse({
              token,
              user: { uid: 'admin', username: envAdminUsername, email: envAdminUsername, role: 'admin' },
            }),
            token,
            SESSION_TOKEN_TTL_MS,
            request
          );
        }
      }

      // 2. Check Riders table (uses idx_riders_username since usernames are stored lowercase)
      const riderRow = await env.DB.prepare(
        'SELECT id, uid, name, username, email, phone, cnic, vehicle_type, vehicle_plate, zone, emergency_contact, cnic_photo, license_photo, password_hash, active, token_version, created_at FROM riders WHERE username = ? LIMIT 1'
      )
        .bind(username)
        .first<{
          id: string;
          uid: string;
          name: string;
          username: string;
          email: string;
          phone: string;
          cnic?: string;
          vehicle_type?: string;
          vehicle_plate?: string;
          zone?: string;
          emergency_contact?: string;
          cnic_photo?: string;
          license_photo?: string;
          password_hash: string;
          active: number;
          token_version?: number;
          created_at: string;
        }>();

      if (riderRow) {
        const valid = await verifyPassword(password, riderRow.password_hash);
        if (!valid) {
          let acctLocked = false;
          if (loginRateLimitEnabled) {
            const [acctRes] = await Promise.all([
              d1RateLimitRecord(env.DB, accountKey, RATE_LIMIT_WINDOW_15M_MS, 5),
              d1RateLimitRecord(env.DB, ipFailKey, RATE_LIMIT_WINDOW_15M_MS, 30),
            ]);
            acctLocked = acctRes.locked;
          }
          if (loginRateLimitEnabled && acctLocked) {
            await recordSecurityAuditEvent(
              env,
              {
                eventType: 'customer_lockout',
                username,
                ip: clientIp,
                geo: reqGeo,
                details: 'Rider account locked after repeated failed login attempts',
              },
              ctx
            );
          }
          return errorResponse('Invalid username or password.', 401);
        }
        if (!riderRow.active) {
          return errorResponse('Your rider account has been disabled by admin.', 403);
        }
        await d1RateLimitReset(env.DB, accountKey);
        const riderUsername = normalizeUsername(riderRow.username || riderRow.email);
        const token = await signAuthToken(
          {
            uid: riderRow.uid,
            username: riderUsername,
            email: riderUsername,
            role: 'rider',
            exp: Date.now() + RIDER_SESSION_TOKEN_TTL_MS,
            tv: Number(riderRow.token_version ?? 1),
            jti: crypto.randomUUID(),
          },
          await getSigningSecret(request, env)
        );
        return withSessionCookie(
          jsonResponse({
            token,
            user: { uid: riderRow.uid, username: riderUsername, email: riderUsername, role: 'rider' },
            riderProfile: mapRiderRow(riderRow as unknown as Record<string, unknown>),
          }),
          token,
          RIDER_SESSION_TOKEN_TTL_MS,
          request
        );
      }

      // 3. Check Customers table (uses idx_customers_username since usernames are stored lowercase)
      const customerRow = await env.DB.prepare(
        "SELECT * FROM customers WHERE username = ? AND password_hash != '' LIMIT 1"
      )
        .bind(username)
        .first<Record<string, unknown>>();

      if (customerRow) {
        const valid = await verifyPassword(password, String(customerRow.password_hash ?? ''));
        if (!valid) {
          let acctLocked = false;
          if (loginRateLimitEnabled) {
            const [acctRes] = await Promise.all([
              d1RateLimitRecord(env.DB, accountKey, RATE_LIMIT_WINDOW_15M_MS, 5),
              d1RateLimitRecord(env.DB, ipFailKey, RATE_LIMIT_WINDOW_15M_MS, 30),
            ]);
            acctLocked = acctRes.locked;
          }
          if (loginRateLimitEnabled && acctLocked) {
            await recordSecurityAuditEvent(
              env,
              {
                eventType: 'customer_lockout',
                username,
                ip: clientIp,
                geo: reqGeo,
                details: 'Customer account locked after repeated failed login attempts',
              },
              ctx
            );
          }
          return errorResponse('Invalid username or password.', 401);
        }
        if (Number(customerRow.blocked ?? 0) === 1) {
          return errorResponse('Your account has been restricted by store admin. Please contact Tokra support.', 403);
        }
        await d1RateLimitReset(env.DB, accountKey);
        const custUsername = normalizeUsername(customerRow.username);
        const custEmail = String(customerRow.email ?? custUsername);
        const custId = String(customerRow.id);
        const token = await signAuthToken(
          {
            uid: custId,
            username: custUsername,
            email: custEmail,
            role: 'customer',
            exp: Date.now() + CUSTOMER_SESSION_TOKEN_TTL_MS,
            tv: Number(customerRow.token_version ?? 1),
            jti: crypto.randomUUID(),
          },
          await getSigningSecret(request, env)
        );
        return withSessionCookie(
          jsonResponse({
            token,
            user: { uid: custId, username: custUsername, email: custEmail, role: 'customer' },
            customerProfile: mapCustomerRow(customerRow),
          }),
          token,
          CUSTOMER_SESSION_TOKEN_TTL_MS,
          request
        );
      }

      let unknownLocked = false;
      if (loginRateLimitEnabled) {
        const [acctRes] = await Promise.all([
          d1RateLimitRecord(env.DB, accountKey, RATE_LIMIT_WINDOW_15M_MS, 5),
          d1RateLimitRecord(env.DB, ipFailKey, RATE_LIMIT_WINDOW_15M_MS, 30),
        ]);
        unknownLocked = acctRes.locked;
      }
      if (loginRateLimitEnabled && unknownLocked) {
        await recordSecurityAuditEvent(
          env,
          {
            eventType: 'customer_lockout',
            username,
            ip: clientIp,
            geo: reqGeo,
            details: 'Unknown username locked after repeated failed login attempts',
          },
          ctx
        );
      }
      return errorResponse('Invalid username or password.', 401);
    }

    // Customer Registration (prevents admintokra or any rider username)
    if ((path === '/api/auth/register' || path === '/api/register') && method === 'POST') {
      const clientIp = resolveClientIp(request, env);
      if (!(await d1RateLimitAllow(env.DB, `register_ip:${clientIp}`, RATE_LIMIT_WINDOW_15M_MS, 15))) {
        return errorResponse('Too many registration attempts. Please wait 15 minutes.', 429);
      }

      const body = await readJsonBody<{
        name?: string;
        username?: string;
        email?: string;
        phone?: string;
        password?: string;
        houseNo?: string;
        lat?: number | null;
        lng?: number | null;
        turnstileToken?: unknown;
      }>(request, AUTH_JSON_MAX_BYTES);

      const turnstileCheck = await verifyTurnstileIfConfigured(request, body?.turnstileToken, clientIp, env);
      if (!turnstileCheck.ok) {
        return turnstileErrorResponse(turnstileCheck);
      }

      const name = sanitizePlainText(body?.name, 100);
      const username = normalizeUsername(body?.username);
      const email = normalizeEmail(body?.email);
      const phoneRaw = typeof body?.phone === 'string' ? body.phone.trim() : '';
      const phoneClean = normalizePakistaniPhone(phoneRaw);
      const password = typeof body?.password === 'string' ? body.password : '';
      const houseNo = sanitizePlainText(body?.houseNo, 200);
      const latVal =
        typeof body?.lat === 'number' && Number.isFinite(body.lat) && body.lat >= -90 && body.lat <= 90
          ? Number(body.lat.toFixed(6))
          : null;
      const lngVal =
        typeof body?.lng === 'number' && Number.isFinite(body.lng) && body.lng >= -180 && body.lng <= 180
          ? Number(body.lng.toFixed(6))
          : null;

      if (!name || name.length < 2 || name.length > 100) {
        return errorResponse('First name (2-100 characters) is required.', 400);
      }
      if (!username || !USERNAME_REGEX.test(username)) {
        return errorResponse('Valid username (3-50 lowercase letters, numbers, or _ . -) is required.', 400);
      }
      if (!email || email.length > 120 || !EMAIL_REGEX.test(email)) {
        return errorResponse('A valid email address is required.', 400);
      }
      if (!PHONE_REGEX.test(phoneClean)) {
        return errorResponse('Valid 11-digit Pakistani mobile number starting with 03 is required.', 400);
      }
      const pwErr = validateUserPassword(password, username);
      if (pwErr) {
        return errorResponse(pwErr, 400);
      }

      if (await isUsernameTakenAnywhere(env, username)) {
        return errorResponse('This username is reserved or already taken.', 409);
      }

      const existingEmail = await env.DB.prepare(
        "SELECT id FROM customers WHERE email = ? AND COALESCE(password_hash, '') != '' LIMIT 1"
      )
        .bind(email)
        .first<{ id: string }>();
      if (existingEmail) {
        return errorResponse('An account with this email already exists. Please sign in or reset your password.', 409);
      }

      const sanitizedPhoneId = sanitizePhone(phoneClean) || phoneClean;
      const existingRegistered = await env.DB.prepare(
        "SELECT id FROM customers WHERE (id = ? OR phone = ?) AND COALESCE(password_hash, '') != '' LIMIT 1"
      )
        .bind(sanitizedPhoneId, phoneClean)
        .first<{ id: string }>();

      if (existingRegistered) {
        return errorResponse('An account with this phone number already exists. Please sign in or reset your password.', 409);
      }

      const customerId = `cust_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const passwordHash = await hashPassword(password);

      if (schemaCaps.customersHasLegacyColonyCol) {
        await env.DB.prepare(
          `INSERT INTO customers (
            id, name, phone, username, email, password_hash, last_house_no, last_colony_slug,
            last_lat, last_lng, total_orders, total_spent, last_order_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, 0, 0, '', datetime('now'), datetime('now'))`
        )
          .bind(customerId, name, phoneClean, username, email, passwordHash, houseNo, latVal, lngVal)
          .run();
      } else {
        await env.DB.prepare(
          `INSERT INTO customers (
            id, name, phone, username, email, password_hash, last_house_no,
            last_lat, last_lng, total_orders, total_spent, last_order_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, '', datetime('now'), datetime('now'))`
        )
          .bind(customerId, name, phoneClean, username, email, passwordHash, houseNo, latVal, lngVal)
          .run();
      }

      const createdRow = await env.DB.prepare('SELECT * FROM customers WHERE id = ? LIMIT 1')
        .bind(customerId)
        .first<Record<string, unknown>>();

      const token = await signAuthToken(
        {
          uid: customerId,
          username,
          email: email || username,
          role: 'customer',
          exp: Date.now() + CUSTOMER_SESSION_TOKEN_TTL_MS,
          tv: Number(createdRow?.token_version ?? 1),
          jti: crypto.randomUUID(),
        },
        await getSigningSecret(request, env)
      );

      return withSessionCookie(
        jsonResponse(
          {
            token,
            user: { uid: customerId, username, email, role: 'customer' },
            customerProfile: createdRow ? mapCustomerRow(createdRow) : null,
          },
          201
        ),
        token,
        CUSTOMER_SESSION_TOKEN_TTL_MS,
        request
      );
    }

    // Legacy unverified Customer Forgot Password disabled for security
    if (path === '/api/auth/customer-reset-password' && method === 'POST') {
      return errorResponse(
        'This password reset method has been disabled. Please use the Forgot Password flow.',
        410
      );
    }

    // Forgot Option 1: Customer Change Password with Old Password (strictly customer-only; zero Admin lookup/enumeration)
    if (path === '/api/auth/forgot-change-password' && method === 'POST') {
      const clientIp = resolveClientIp(request, env);
      const reqGeo = extractRequestGeo(request);
      if (!(await d1RateLimitAllow(env.DB, `forgotchange_ip:${clientIp}`, RATE_LIMIT_WINDOW_15M_MS, 15))) {
        return errorResponse('Too many attempts. Please wait 15 minutes.', 429);
      }

      const body = await readJsonBody<{
        username?: string;
        oldPassword?: string;
        newPassword?: string;
        turnstileToken?: unknown;
      }>(request, AUTH_JSON_MAX_BYTES);

      const turnstileCheck = await verifyTurnstileIfConfigured(request, body?.turnstileToken, clientIp, env);
      if (!turnstileCheck.ok) {
        return errorResponse(turnstileCheck.error || 'Security verification failed.', 400);
      }

      const username = normalizeUsername(body?.username);
      if (!username || username.length > 100) {
        return errorResponse('Please enter your username.', 400);
      }

      const oldPassword = typeof body?.oldPassword === 'string' ? body.oldPassword : '';
      const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
      if (!oldPassword || !newPassword) {
        return errorResponse('Old password and new password are required.', 400);
      }
      const pwErr = validateUserPassword(newPassword, username);
      if (pwErr) {
        return errorResponse(pwErr, 400);
      }
      if (oldPassword === newPassword) {
        return errorResponse('New password must be different from your old password.', 400);
      }

      const accountKey = `forgotchange_acct:${username}`;
      if (!(await d1RateLimitIsAllowed(env.DB, accountKey, 5))) {
        await recordSecurityAuditEvent(
          env,
          {
            eventType: 'customer_lockout',
            username,
            ip: clientIp,
            geo: reqGeo,
            details: 'Password change blocked by account lockout',
          },
          ctx
        );
        return errorResponse('Too many failed attempts for this account. Please wait 15 minutes.', 429);
      }

      const custRow = await env.DB.prepare(
        "SELECT id, username, password_hash FROM customers WHERE username = ? AND COALESCE(password_hash, '') != '' LIMIT 1"
      )
        .bind(username)
        .first<{ id: string; username: string; password_hash: string }>();

      if (!custRow || !(await verifyPassword(oldPassword, custRow.password_hash))) {
        const failRes = await d1RateLimitRecord(env.DB, accountKey, RATE_LIMIT_WINDOW_15M_MS, 5);
        if (failRes.locked) {
          await recordSecurityAuditEvent(
            env,
            {
              eventType: 'customer_lockout',
              username,
              ip: clientIp,
              geo: reqGeo,
              details: 'Customer password change locked after repeated failures',
            },
            ctx
          );
        }
        return errorResponse('Invalid username or old password.', 401);
      }

      await d1RateLimitReset(env.DB, accountKey);
      const nextHash = await hashPassword(newPassword);
      await env.DB.prepare(
        "UPDATE customers SET password_hash = ?, token_version = COALESCE(token_version, 1) + 1, updated_at = datetime('now') WHERE id = ?"
      )
        .bind(nextHash, custRow.id)
        .run();

      const activeAuth = extractAuthToken(request);
      if (activeAuth?.token) {
        await revokeAuthToken(env.DB, activeAuth.token, Date.now() + CUSTOMER_SESSION_TOKEN_TTL_MS);
      }

      return withClearedSessionCookie(
        jsonResponse({ ok: true, updated: true, username: custRow.username }),
        request
      );
    }

    // Forgot Options 2 & 3: Strict 2-factor username+phone OR email+phone lookup -> send 6-digit Brevo OTP
    if (path === '/api/auth/forgot-password' && method === 'POST') {
      const clientIp = resolveClientIp(request, env);
      const reqGeo = extractRequestGeo(request);
      const body = await readJsonBody<{
        mode?: 'username_phone' | 'email_phone' | string;
        username?: string;
        phone?: string;
        email?: string;
        turnstileToken?: unknown;
      }>(request, AUTH_JSON_MAX_BYTES);

      const turnstileCheck = await verifyTurnstileIfConfigured(request, body?.turnstileToken, clientIp, env);
      if (!turnstileCheck.ok) {
        return errorResponse(turnstileCheck.error || 'Security verification failed.', 400);
      }

      const modeRaw = typeof body?.mode === 'string' ? body.mode.trim().toLowerCase() : '';
      const usernameInput = normalizeUsername(body?.username);
      const phoneClean = typeof body?.phone === 'string' ? normalizePakistaniPhone(body.phone) : '';
      const emailInput = normalizeEmail(body?.email);

      const mode: 'username_phone' | 'email_phone' | null =
        modeRaw === 'username_phone' || (!modeRaw && Boolean(usernameInput) && Boolean(phoneClean))
          ? 'username_phone'
          : modeRaw === 'email_phone' || (!modeRaw && Boolean(emailInput) && Boolean(phoneClean))
          ? 'email_phone'
          : null;

      if (!mode) {
        return errorResponse(
          'Please provide either your username + phone number, or your registered email + phone number.',
          400
        );
      }

      if (mode === 'username_phone') {
        if (!usernameInput || usernameInput.length > 100) {
          return errorResponse('Please enter your username.', 400);
        }
        if (!PHONE_REGEX.test(phoneClean)) {
          return errorResponse('Please enter a valid 11-digit Pakistani mobile number starting with 03.', 400);
        }
      } else {
        if (!emailInput || emailInput.length > 120 || !EMAIL_REGEX.test(emailInput)) {
          return errorResponse('Please enter a valid registered email address.', 400);
        }
        if (!PHONE_REGEX.test(phoneClean)) {
          return errorResponse('Please enter a valid 11-digit Pakistani mobile number starting with 03.', 400);
        }
      }

      const rateSubject =
        mode === 'username_phone'
          ? `u:${usernameInput}:${phoneClean}`
          : `e:${emailInput}:${phoneClean}`;
      const [forgotIpOk, forgotSubjOk] = await Promise.all([
        d1RateLimitAllow(env.DB, `forgot_ip:${clientIp}`, RATE_LIMIT_WINDOW_15M_MS, 3),
        d1RateLimitAllow(env.DB, `forgot_subj:${rateSubject}`, RATE_LIMIT_WINDOW_15M_MS, 3),
      ]);
      if (!forgotIpOk || !forgotSubjOk) {
        return errorResponse('Too many reset requests. Please wait 15 minutes before trying again.', 429);
      }

      await recordSecurityAuditEvent(
        env,
        {
          eventType: 'password_reset_requested',
          username: mode === 'username_phone' ? usernameInput : maskEmailForDisplay(emailInput),
          ip: clientIp,
          geo: reqGeo,
          details: `OTP recovery requested (mode=${mode})`,
        },
        ctx
      );

      const sanitizedPhone92 = phoneClean ? sanitizePhone(phoneClean) || phoneClean : '';
      const phoneNoLeadingZero = phoneClean.startsWith('0') ? phoneClean.slice(1) : phoneClean;
      let customerRow: { id: string; name?: string; username?: string; email: string } | null = null;

      if (mode === 'username_phone') {
        customerRow = await env.DB.prepare(
          `SELECT id, name, username, email
           FROM customers
           WHERE username = ?
             AND (
               phone IN (?, ?, ?)
               OR id = ?
             )
             AND COALESCE(password_hash, '') != ''
             AND COALESCE(email, '') != ''
           LIMIT 1`
        )
          .bind(usernameInput, phoneClean, sanitizedPhone92, phoneNoLeadingZero, sanitizedPhone92)
          .first<{ id: string; name?: string; username?: string; email: string }>();
      } else {
        customerRow = await env.DB.prepare(
          `SELECT id, name, username, email
           FROM customers
           WHERE email = ?
             AND (
               phone IN (?, ?, ?)
               OR id = ?
             )
             AND COALESCE(password_hash, '') != ''
           LIMIT 1`
        )
          .bind(emailInput, phoneClean, sanitizedPhone92, phoneNoLeadingZero, sanitizedPhone92)
          .first<{ id: string; name?: string; username?: string; email: string }>();
      }

      if (!customerRow || !customerRow.email || !EMAIL_REGEX.test(normalizeEmail(customerRow.email))) {
        console.error(
          `[Brevo OTP] Recovery lookup found no matching customer with valid email (mode=${mode}).`
        );
      } else {
        const targetEmail = normalizeEmail(customerRow.email);
        const randBuf = new Uint32Array(1);
        crypto.getRandomValues(randBuf);
        const otp = String(100000 + (randBuf[0] % 900000));
        const otpHash = await sha256Hex(otp);
        const resetId = `pr_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

        await env.DB.prepare(
          `INSERT INTO password_resets (id, user_id, email, otp_hash, expires_at, used_at, attempts, created_at)
           VALUES (?, ?, ?, ?, ?, NULL, 0, datetime('now'))`
        )
          .bind(resetId, customerRow.id, targetEmail, otpHash, expiresAt)
          .run();

        // Await Brevo delivery inside the request lifecycle so Cloudflare Workers never drops it
        await sendBrevoOtpEmail(env, targetEmail, otp);
      }

      // Always return a generic response so we never leak whether username/email/phone exists
      return jsonResponse({
        ok: true,
        message: 'If an account with those details exists, a 6-digit verification code has been sent to its registered email.',
      });
    }

    // Verify 6-digit OTP & reset password (Option 2) or BOTH username + password (Option 3)
    if (path === '/api/auth/reset-password' && method === 'POST') {
      const clientIp = resolveClientIp(request, env);
      if (!(await d1RateLimitAllow(env.DB, `resetotp_ip:${clientIp}`, RATE_LIMIT_WINDOW_15M_MS, 15))) {
        return errorResponse('Too many password reset attempts. Please wait 15 minutes.', 429);
      }

      const body = await readJsonBody<{
        mode?: 'username_phone' | 'email_phone' | string;
        username?: string;
        phone?: string;
        email?: string;
        otp?: string;
        newUsername?: string;
        newPassword?: string;
      }>(request, AUTH_JSON_MAX_BYTES);

      const modeRaw = typeof body?.mode === 'string' ? body.mode.trim().toLowerCase() : '';
      const usernameInput = normalizeUsername(body?.username);
      const phoneClean = typeof body?.phone === 'string' ? normalizePakistaniPhone(body.phone) : '';
      const email = normalizeEmail(body?.email);
      const otp = typeof body?.otp === 'string' ? body.otp.replace(/\D/g, '').trim() : '';
      const newUsernameRaw = typeof body?.newUsername === 'string' ? body.newUsername.trim() : '';
      const newUsername = newUsernameRaw ? normalizeUsername(newUsernameRaw) : '';
      const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

      const mode: 'username_phone' | 'email_phone' | null =
        modeRaw === 'username_phone' || (!modeRaw && Boolean(usernameInput) && Boolean(phoneClean))
          ? 'username_phone'
          : modeRaw === 'email_phone' || (!modeRaw && Boolean(email) && Boolean(phoneClean))
          ? 'email_phone'
          : null;

      if (!mode) {
        return errorResponse(
          'Please provide either your username + phone number, or your registered email + phone number.',
          400
        );
      }

      if (mode === 'username_phone') {
        if (!usernameInput || !PHONE_REGEX.test(phoneClean)) {
          return errorResponse('Username and valid registered 11-digit phone number are required.', 400);
        }
      } else {
        if (!email || !EMAIL_REGEX.test(email) || !PHONE_REGEX.test(phoneClean)) {
          return errorResponse('Registered email and valid 11-digit phone number are required.', 400);
        }
        if (!newUsername || !USERNAME_REGEX.test(newUsername)) {
          return errorResponse('Valid new username (3-50 lowercase letters, numbers, or _ . -) is required.', 400);
        }
      }

      if (!/^\d{6}$/.test(otp)) {
        return errorResponse('Please enter the 6-digit verification code.', 400);
      }
      if (newUsernameRaw && !USERNAME_REGEX.test(newUsername)) {
        return errorResponse('Valid username (3-50 lowercase letters, numbers, or _ . -) is required.', 400);
      }
      const pwErr = validateUserPassword(newPassword, newUsername || usernameInput);
      if (pwErr) {
        return errorResponse(pwErr, 400);
      }

      const sanitizedPhone92 = phoneClean ? sanitizePhone(phoneClean) || phoneClean : '';
      const phoneNoLeadingZero = phoneClean.startsWith('0') ? phoneClean.slice(1) : phoneClean;
      let resetRow: { id: string; user_id: string; otp_hash: string; expires_at: string; attempts: number } | null =
        null;

      if (mode === 'username_phone') {
        const custRow = await env.DB.prepare(
          `SELECT id FROM customers
           WHERE username = ?
             AND (
               phone IN (?, ?, ?)
               OR id = ?
             )
             AND COALESCE(password_hash, '') != ''
           LIMIT 1`
        )
          .bind(usernameInput, phoneClean, sanitizedPhone92, phoneNoLeadingZero, sanitizedPhone92)
          .first<{ id: string }>();
        if (custRow) {
          resetRow = await env.DB.prepare(
            `SELECT id, user_id, otp_hash, expires_at, attempts
             FROM password_resets
             WHERE user_id = ? AND used_at IS NULL
             ORDER BY created_at DESC, rowid DESC
             LIMIT 1`
          )
            .bind(custRow.id)
            .first<{ id: string; user_id: string; otp_hash: string; expires_at: string; attempts: number }>();
        }
      } else {
        const custRow = await env.DB.prepare(
          `SELECT id FROM customers
           WHERE email = ?
             AND (
               phone IN (?, ?, ?)
               OR id = ?
             )
             AND COALESCE(password_hash, '') != ''
           LIMIT 1`
        )
          .bind(email, phoneClean, sanitizedPhone92, phoneNoLeadingZero, sanitizedPhone92)
          .first<{ id: string }>();
        if (custRow) {
          resetRow = await env.DB.prepare(
            `SELECT id, user_id, otp_hash, expires_at, attempts
             FROM password_resets
             WHERE user_id = ? AND used_at IS NULL
             ORDER BY created_at DESC, rowid DESC
             LIMIT 1`
          )
            .bind(custRow.id)
            .first<{ id: string; user_id: string; otp_hash: string; expires_at: string; attempts: number }>();
        }
      }

      if (!resetRow) {
        return errorResponse('Invalid or expired verification code.', 400);
      }
      if (Number(resetRow.attempts ?? 0) >= 5) {
        return errorResponse('Too many incorrect attempts. Please request a new verification code.', 429);
      }

      const expiresMs = Date.parse(String(resetRow.expires_at ?? ''));
      if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
        return errorResponse('Verification code has expired. Please request a new one.', 400);
      }

      const providedHash = await sha256Hex(otp);
      const matches = await timingSafeCompareStrings(providedHash, String(resetRow.otp_hash ?? ''));
      if (!matches) {
        await env.DB.prepare(
          'UPDATE password_resets SET attempts = attempts + 1 WHERE id = ? AND used_at IS NULL AND attempts < 5'
        )
          .bind(resetRow.id)
          .run();
        return errorResponse('Invalid or expired verification code.', 400);
      }

      const shouldUpdateUsername = mode === 'email_phone' && Boolean(newUsername);
      let resolvedUsername = usernameInput;

      if (shouldUpdateUsername) {
        const currentCust = await env.DB.prepare('SELECT username FROM customers WHERE id = ? LIMIT 1')
          .bind(resetRow.user_id)
          .first<{ username?: string }>();
        const currentUname = normalizeUsername(currentCust?.username);
        if (newUsername !== currentUname && (await isUsernameTakenAnywhere(env, newUsername))) {
          return errorResponse('This username is reserved or already taken. Please choose another.', 409);
        }
        resolvedUsername = newUsername;
      }

      // Atomically consume the OTP first so concurrent requests cannot reuse the same code
      const consumeRes = await env.DB.prepare(
        "UPDATE password_resets SET used_at = datetime('now') WHERE id = ? AND used_at IS NULL AND attempts < 5"
      )
        .bind(resetRow.id)
        .run();
      if (Number(consumeRes.meta?.changes ?? 1) === 0) {
        return errorResponse('Invalid or expired verification code.', 400);
      }

      const nextHash = await hashPassword(newPassword);
      const updateCustStmt = shouldUpdateUsername
        ? env.DB.prepare(
            "UPDATE customers SET username = ?, password_hash = ?, token_version = COALESCE(token_version, 1) + 1, updated_at = datetime('now') WHERE id = ?"
          ).bind(newUsername, nextHash, resetRow.user_id)
        : env.DB.prepare(
            "UPDATE customers SET password_hash = ?, token_version = COALESCE(token_version, 1) + 1, updated_at = datetime('now') WHERE id = ?"
          ).bind(nextHash, resetRow.user_id);

      // Update credentials and invalidate ALL prior unused OTPs for this user
      await env.DB.batch([
        updateCustStmt,
        env.DB.prepare(
          "UPDATE password_resets SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL"
        ).bind(resetRow.user_id),
      ]);

      const activeAuth = extractAuthToken(request);
      if (activeAuth?.token) {
        await revokeAuthToken(env.DB, activeAuth.token, Date.now() + CUSTOMER_SESSION_TOKEN_TTL_MS);
      }

      return withClearedSessionCookie(
        jsonResponse({ ok: true, ...(resolvedUsername ? { username: resolvedUsername } : {}) }),
        request
      );
    }

    // Legacy public Admin password reset endpoint retired — Admin recovery is exclusively at POST /api/auth/owner-vault-recovery
    if (path === '/api/auth/admin-reset-password' && method === 'POST') {
      return errorResponse('This endpoint has been retired.', 410);
    }

    // Hidden Owner Vault Admin Recovery endpoint (intended to be protected by Cloudflare Access on /owner-vault-recovery)
    if (path === '/api/auth/owner-vault-recovery' && method === 'POST') {
      const clientIp = resolveClientIp(request, env);
      const reqGeo = extractRequestGeo(request);
      if (!(await d1RateLimitAllow(env.DB, `ownervault_ip:${clientIp}`, RATE_LIMIT_WINDOW_15M_MS, 8))) {
        await recordSecurityAuditEvent(
          env,
          {
            eventType: 'admin_lockout',
            username: 'admin',
            ip: clientIp,
            geo: reqGeo,
            details: 'Owner vault recovery IP rate limit exceeded',
          },
          ctx
        );
        return errorResponse('Too many recovery attempts. Please wait 15 minutes.', 429);
      }

      // Fail closed whenever the server recovery secret is not configured (never leak env var name)
      const configuredRecoverySecret = env.ADMIN_RECOVERY_SECRET?.trim() || '';
      if (!configuredRecoverySecret) {
        return errorResponse('Recovery service is currently unavailable.', 503);
      }

      const body = await readJsonBody<{
        username?: string;
        recoveryCode?: string;
        recoverySecret?: string;
        newPassword?: string;
        turnstileToken?: string;
      }>(request, AUTH_JSON_MAX_BYTES);

      const turnstileCheck = await verifyTurnstileIfConfigured(
        request,
        body?.turnstileToken,
        clientIp,
        env
      );
      if (!turnstileCheck.ok) {
        return errorResponse(turnstileCheck.error || 'Security verification failed. Please retry.', 403);
      }

      const username = normalizeUsername(body?.username);
      const recoveryCodeInput =
        typeof body?.recoveryCode === 'string' ? normalizeRecoveryCode(body.recoveryCode) : '';
      const recoverySecretInput =
        typeof body?.recoverySecret === 'string' ? body.recoverySecret.trim() : '';
      const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

      if (!username || !recoveryCodeInput) {
        return errorResponse('Username and one-time recovery code are required.', 400);
      }
      const adminPwErr = validateAdminPassword(newPassword, username);
      if (adminPwErr) {
        return errorResponse(adminPwErr, 400);
      }

      const accountKey = `ownervault_acct:${username}`;
      if (!(await d1RateLimitIsAllowed(env.DB, accountKey, 5))) {
        await recordSecurityAuditEvent(
          env,
          {
            eventType: 'admin_lockout',
            username,
            ip: clientIp,
            geo: reqGeo,
            details: 'Owner vault recovery account locked out',
          },
          ctx
        );
        return errorResponse('Too many failed recovery attempts. Please wait 15 minutes.', 429);
      }

      const GENERIC_VAULT_FAILURE = 'Invalid recovery credentials.';
      const recordVaultFailure = async (reason: string) => {
        await d1RateLimitRecord(env.DB, accountKey, RATE_LIMIT_WINDOW_15M_MS, 5);
        await recordSecurityAuditEvent(
          env,
          {
            eventType: 'admin_login_failed',
            username,
            ip: clientIp,
            geo: reqGeo,
            details: reason,
          },
          ctx
        );
      };

      // Strictly require a non-empty submitted secret matching the server secret before checking or consuming any 1-time code
      if (
        !recoverySecretInput ||
        !(await timingSafeCompareStrings(recoverySecretInput, configuredRecoverySecret))
      ) {
        await recordVaultFailure('Owner vault recovery failed (recovery secret mismatch)');
        return errorResponse(GENERIC_VAULT_FAILURE, 401);
      }

      const adminRow = await env.DB.prepare(
        "SELECT username, email, recovery_codes_json FROM admin_credentials WHERE id = 'primary' LIMIT 1"
      ).first<{ username?: string; email?: string; recovery_codes_json?: string }>();
      const activeAdminUsername = adminRow
        ? normalizeUsername(adminRow.username || adminRow.email) || 'admintokra'
        : getEnvAdminUsername(env);

      if (username !== activeAdminUsername) {
        await recordVaultFailure('Owner vault recovery failed (username mismatch)');
        return errorResponse(GENERIC_VAULT_FAILURE, 401);
      }

      const storedCodes = await loadAdminRecoveryCodes(env.DB);
      if (storedCodes.length === 0) {
        await recordVaultFailure('Owner vault recovery failed (no codes configured)');
        return errorResponse(GENERIC_VAULT_FAILURE, 401);
      }

      let matchedIndex = -1;
      for (let i = 0; i < storedCodes.length; i++) {
        const entry = storedCodes[i];
        if (entry.used) continue;
        const candidateHash = await sha256Hex(`${entry.salt}::${recoveryCodeInput}`);
        if (await timingSafeCompareStrings(candidateHash, entry.hash)) {
          matchedIndex = i;
          break;
        }
      }

      if (matchedIndex === -1) {
        await recordVaultFailure('Owner vault recovery failed (invalid or used code)');
        return errorResponse(GENERIC_VAULT_FAILURE, 401);
      }

      const nextPasswordHash = await hashPassword(newPassword);
      const { plaintextCodes: freshCodes, hashedEntries: freshHashedEntries } =
        await generateAdminRecoveryCodes();
      const freshSerialized = JSON.stringify(freshHashedEntries);

      const expectedAdminCodesJson = adminRow?.recovery_codes_json ?? null;
      if (adminRow) {
        const casRes = await env.DB.prepare(
          `UPDATE admin_credentials
           SET username = ?,
               email = ?,
               password_hash = ?,
               recovery_codes_json = ?,
               token_version = COALESCE(token_version, 1) + 1,
               updated_at = datetime('now')
           WHERE id = 'primary' AND recovery_codes_json = ?`
        )
          .bind(
            activeAdminUsername,
            activeAdminUsername,
            nextPasswordHash,
            freshSerialized,
            expectedAdminCodesJson ?? '[]'
          )
          .run();
        if (Number(casRes.meta?.changes ?? 1) === 0) {
          return errorResponse(GENERIC_VAULT_FAILURE, 409);
        }
        await env.DB.prepare(
          `INSERT INTO business_settings (id, admin_recovery_codes_json, updated_at)
           VALUES ('business', ?, datetime('now'))
           ON CONFLICT(id) DO UPDATE SET admin_recovery_codes_json = excluded.admin_recovery_codes_json, updated_at = datetime('now')`
        )
          .bind(freshSerialized)
          .run();
      } else {
        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO admin_credentials (id, username, email, password_hash, recovery_codes_json, token_version, updated_at, created_at)
             VALUES ('primary', ?, ?, ?, ?, 2, datetime('now'), datetime('now'))
             ON CONFLICT(id) DO UPDATE SET
               username = excluded.username,
               email = excluded.email,
               password_hash = excluded.password_hash,
               recovery_codes_json = excluded.recovery_codes_json,
               token_version = COALESCE(admin_credentials.token_version, 1) + 1,
               updated_at = datetime('now')`
          ).bind(activeAdminUsername, activeAdminUsername, nextPasswordHash, freshSerialized),
          env.DB.prepare(
            `INSERT INTO business_settings (id, admin_recovery_codes_json, updated_at)
             VALUES ('business', ?, datetime('now'))
             ON CONFLICT(id) DO UPDATE SET admin_recovery_codes_json = excluded.admin_recovery_codes_json, updated_at = datetime('now')`
          ).bind(freshSerialized),
        ]);
      }

      await recordAuditLog(env.DB, {
        actorId: activeAdminUsername,
        actorRole: 'admin',
        action: 'owner_vault_password_reset',
        entityType: 'admin_account',
        entityId: 'primary',
        details: { username: activeAdminUsername, ip: clientIp },
      });
      await recordSecurityAuditEvent(
        env,
        {
          eventType: 'password_reset_requested',
          username: activeAdminUsername,
          ip: clientIp,
          geo: reqGeo,
          details: 'Admin password reset completed via /owner-vault-recovery',
        },
        ctx
      );
      await d1RateLimitReset(env.DB, accountKey);

      const activeAuth = extractAuthToken(request);
      if (activeAuth?.token) {
        await revokeAuthToken(env.DB, activeAuth.token, Date.now() + SESSION_TOKEN_TTL_MS);
      }

      const alertTask = sendAdminRecoveryAlertEmail(
        env,
        activeAdminUsername,
        clientIp,
        reqGeo || ''
      ).catch(() => false);
      if (ctx?.waitUntil) {
        ctx.waitUntil(alertTask);
      } else {
        await alertTask;
      }

      return withClearedSessionCookie(
        jsonResponse({
          ok: true,
          username: activeAdminUsername,
          recoveryCodes: freshCodes,
        }),
        request
      );
    }

    if ((path === '/api/auth/me' && method === 'GET') || (path === '/api/auth/refresh' && method === 'POST')) {
      const hasCookie = Boolean(parseCookieValue(request, SESSION_COOKIE_NAME));
      const authUser = await authenticateRequest(request, env);
      if (!authUser) {
        const res401 = errorResponse('Unauthorized', 401);
        return hasCookie ? withClearedSessionCookie(res401, request) : res401;
      }

      if (authUser.role === 'rider') {
        const riderRow = await env.DB.prepare(
          'SELECT id, uid, name, username, email, phone, cnic, vehicle_type, vehicle_plate, zone, emergency_contact, active, token_version, created_at FROM riders WHERE uid = ? AND active = 1'
        )
          .bind(authUser.uid)
          .first();
        if (!riderRow) {
          const res401 = errorResponse('Unauthorized', 401);
          return hasCookie ? withClearedSessionCookie(res401, request) : res401;
        }
        const mappedRider = mapRiderRow(riderRow);
        const refreshedToken = await signAuthToken(
          {
            uid: authUser.uid,
            username: mappedRider.username,
            email: mappedRider.username,
            role: authUser.role,
            exp: Date.now() + RIDER_SESSION_TOKEN_TTL_MS,
            tv: Number((riderRow as { token_version?: number }).token_version ?? 1),
            jti: crypto.randomUUID(),
          },
          await getSigningSecret(request, env)
        );
        return withSessionCookie(
          jsonResponse({
            token: refreshedToken,
            user: { uid: authUser.uid, username: mappedRider.username, email: mappedRider.username, role: authUser.role },
            riderProfile: mappedRider,
            customerProfile: null,
          }),
          refreshedToken,
          RIDER_SESSION_TOKEN_TTL_MS,
          request
        );
      }

      if (authUser.role === 'customer') {
        const customerRow = await env.DB.prepare(
          "SELECT * FROM customers WHERE id = ? AND password_hash != '' LIMIT 1"
        )
          .bind(authUser.uid)
          .first<Record<string, unknown>>();
        if (!customerRow) {
          const res401 = errorResponse('Unauthorized', 401);
          return hasCookie ? withClearedSessionCookie(res401, request) : res401;
        }
        const mappedCustomer = mapCustomerRow(customerRow);
        const custUsername = mappedCustomer.username || authUser.username;
        const custEmail = mappedCustomer.email || authUser.email;
        const refreshedToken = await signAuthToken(
          {
            uid: mappedCustomer.id,
            username: custUsername,
            email: custEmail,
            role: 'customer',
            exp: Date.now() + CUSTOMER_SESSION_TOKEN_TTL_MS,
            tv: Number(customerRow.token_version ?? 1),
            jti: crypto.randomUUID(),
          },
          await getSigningSecret(request, env)
        );
        return withSessionCookie(
          jsonResponse({
            token: refreshedToken,
            user: { uid: mappedCustomer.id, username: custUsername, email: custEmail, role: 'customer' },
            riderProfile: null,
            customerProfile: mappedCustomer,
          }),
          refreshedToken,
          CUSTOMER_SESSION_TOKEN_TTL_MS,
          request
        );
      }

      const adminRow = await env.DB.prepare(
        "SELECT username, email, token_version FROM admin_credentials WHERE id = 'primary' LIMIT 1"
      ).first<{ username?: string; email?: string; token_version?: number }>();
      const currentAdminUsername = adminRow
        ? normalizeUsername(adminRow.username || adminRow.email)
        : authUser.username;
      const refreshedToken = await signAuthToken(
        {
          uid: authUser.uid,
          username: currentAdminUsername,
          email: currentAdminUsername,
          role: authUser.role,
          exp: Date.now() + SESSION_TOKEN_TTL_MS,
          tv: Number(adminRow?.token_version ?? 1),
          jti: crypto.randomUUID(),
        },
        await getSigningSecret(request, env)
      );
      return withSessionCookie(
        jsonResponse({
          token: refreshedToken,
          user: { uid: authUser.uid, username: currentAdminUsername, email: currentAdminUsername, role: authUser.role },
          riderProfile: null,
          customerProfile: null,
        }),
        refreshedToken,
        SESSION_TOKEN_TTL_MS,
        request
      );
    }

    if (path === '/api/auth/logout' && method === 'POST') {
      const candidateTokens = new Set<string>();
      const cookieToken = parseCookieValue(request, SESSION_COOKIE_NAME);
      if (cookieToken) candidateTokens.add(cookieToken);
      const authHeader = request.headers.get('Authorization') || '';
      if (authHeader.startsWith('Bearer ')) {
        const bearerToken = authHeader.slice(7).trim();
        if (bearerToken) candidateTokens.add(bearerToken);
      }
      if (candidateTokens.size > 0) {
        const secret = await getSigningSecret(request, env);
        for (const rawToken of candidateTokens) {
          const verified = await verifyAuthToken(rawToken, secret);
          if (verified) {
            const maxTtl =
              verified.role === 'rider'
                ? RIDER_SESSION_TOKEN_TTL_MS
                : verified.role === 'customer'
                ? CUSTOMER_SESSION_TOKEN_TTL_MS
                : SESSION_TOKEN_TTL_MS;
            const boundedExp = Math.min(verified.exp, Date.now() + maxTtl);
            await revokeAuthToken(env.DB, rawToken, boundedExp);
          }
        }
      }
      return withClearedSessionCookie(jsonResponse({ ok: true }), request);
    }

    // ---------- CUSTOMER PROTECTED ROUTES ----------

    if (path === '/api/customer/orders' && method === 'GET') {
      const authUser = await authenticateRequest(request, env);
      if (!authUser) {
        return unauthorizedResponse('Customer authentication required');
      }
      if (authUser.role !== 'customer') {
        return errorResponse('Customer access required', 403);
      }

      const custRow = await env.DB.prepare('SELECT id, phone FROM customers WHERE id = ? LIMIT 1')
        .bind(authUser.uid)
        .first<{ id: string; phone: string }>();
      if (!custRow) return errorResponse('Customer profile not found', 404);

      const includeArchived = url.searchParams.get('includeArchived') === '1';
      if (!includeArchived) {
        const cutoffDateKey = getYesterdayDateKey(); // Strictly show last 2 days (Today + Yesterday)
        const activeRes = await env.DB.prepare(
          'SELECT * FROM orders WHERE customer_id = ? AND date_key >= ? ORDER BY created_at DESC LIMIT 100'
        )
          .bind(custRow.id, cutoffDateKey)
          .all();

        const activeOrders = (activeRes.results ?? []).map(mapOrderRow);
        return jsonResponse({ orders: activeOrders });
      }

      // Extended history: active orders + archived order summaries from indexed archived_customer_orders (no full 60-day scan!)
      const [allActiveRes, archivedCustRes] = await Promise.all([
        env.DB.prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY created_at DESC LIMIT 100')
          .bind(custRow.id)
          .all(),
        env.DB.prepare(
          'SELECT compressed_payload FROM archived_customer_orders WHERE customer_key = ? ORDER BY date_key DESC LIMIT 60'
        )
          .bind(custRow.id)
          .all<{ compressed_payload: string }>(),
      ]);

      const merged = new Map<string, Order>();
      for (const row of allActiveRes.results ?? []) {
        const mapped = mapOrderRow(row);
        merged.set(mapped.id, mapped);
      }
      for (const aRow of archivedCustRes.results ?? []) {
        if (!aRow.compressed_payload) continue;
        try {
          const compactList = JSON.parse(aRow.compressed_payload) as CompactArchivedOrder[];
          for (const compact of compactList) {
            if (compact.cid && compact.cid === custRow.id && !merged.has(compact.id)) {
              merged.set(compact.id, expandArchivedOrder(compact));
            }
          }
        } catch {
          // ignore malformed archive row
        }
      }

      const orders = Array.from(merged.values())
        .sort((a, b) => String(b.createdAt ?? b.dateKey).localeCompare(String(a.createdAt ?? a.dateKey)))
        .slice(0, 100);
      return jsonResponse({ orders });
    }

    if (path === '/api/customer/profile' && method === 'PUT') {
      const authUser = await authenticateRequest(request, env);
      if (!authUser) {
        return unauthorizedResponse('Customer authentication required');
      }
      if (authUser.role !== 'customer') {
        return errorResponse('Customer access required', 403);
      }

      const body = await readJsonBody<{
        name?: string;
        phone?: string;
        email?: string;
        houseNo?: string;
        lat?: number | null;
        lng?: number | null;
      }>(request, AUTH_JSON_MAX_BYTES);

      const existing = await env.DB.prepare('SELECT * FROM customers WHERE id = ? LIMIT 1')
        .bind(authUser.uid)
        .first<Record<string, unknown>>();
      if (!existing) return errorResponse('Customer profile not found', 404);

      const name =
        typeof body?.name === 'string'
          ? sanitizePlainText(body.name, 100)
          : sanitizePlainText(existing.name ?? '', 100);
      const phoneClean =
        typeof body?.phone === 'string'
          ? normalizePakistaniPhone(body.phone)
          : normalizePakistaniPhone(String(existing.phone ?? ''));
      const email =
        body?.email !== undefined ? normalizeEmail(body.email) : normalizeEmail(existing.email);
      const houseNo =
        typeof body?.houseNo === 'string'
          ? sanitizePlainText(body.houseNo, 200)
          : sanitizePlainText(existing.last_house_no ?? '', 200);
      const latVal =
        body?.lat === null
          ? null
          : typeof body?.lat === 'number' && Number.isFinite(body.lat) && body.lat >= -90 && body.lat <= 90
          ? Number(body.lat.toFixed(6))
          : existing.last_lat == null
          ? null
          : Number(existing.last_lat);
      const lngVal =
        body?.lng === null
          ? null
          : typeof body?.lng === 'number' && Number.isFinite(body.lng) && body.lng >= -180 && body.lng <= 180
          ? Number(body.lng.toFixed(6))
          : existing.last_lng == null
          ? null
          : Number(existing.last_lng);

      if (!name || name.length < 2 || name.length > 100) {
        return errorResponse('First name (2-100 characters) is required.', 400);
      }
      if (!PHONE_REGEX.test(phoneClean)) {
        return errorResponse('Valid 11-digit Pakistani mobile number starting with 03 is required.', 400);
      }
      if (email && (email.length > 120 || !EMAIL_REGEX.test(email))) {
        return errorResponse('Please enter a valid email address or leave it blank.', 400);
      }

      const sanitizedPhoneId = sanitizePhone(phoneClean) || phoneClean;
      const phoneOwner = await env.DB.prepare(
        "SELECT id FROM customers WHERE (phone = ? OR id = ?) AND id != ? AND COALESCE(password_hash, '') != '' LIMIT 1"
      )
        .bind(phoneClean, sanitizedPhoneId, authUser.uid)
        .first<{ id: string }>();
      if (phoneOwner) {
        return errorResponse('This phone number is already registered to another account.', 409);
      }

      if (email) {
        const emailOwner = await env.DB.prepare(
          "SELECT id FROM customers WHERE email = ? AND id != ? AND COALESCE(password_hash, '') != '' LIMIT 1"
        )
          .bind(email, authUser.uid)
          .first<{ id: string }>();
        if (emailOwner) {
          return errorResponse('This email address is already registered to another account.', 409);
        }
      }

      await env.DB.prepare(
        `UPDATE customers
         SET name = ?, phone = ?, email = ?, last_house_no = ?, last_lat = ?, last_lng = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
        .bind(name, phoneClean, email, houseNo, latVal, lngVal, authUser.uid)
        .run();

      const updatedRow = await env.DB.prepare('SELECT * FROM customers WHERE id = ? LIMIT 1')
        .bind(authUser.uid)
        .first<Record<string, unknown>>();

      return jsonResponse({
        ok: true,
        customerProfile: updatedRow ? mapCustomerRow(updatedRow) : null,
      });
    }

    if (path === '/api/customer/change-password' && method === 'POST') {
      const authUser = await authenticateRequest(request, env);
      if (!authUser) {
        return unauthorizedResponse('Customer authentication required');
      }
      if (authUser.role !== 'customer') {
        return errorResponse('Customer access required', 403);
      }

      const clientIp = resolveClientIp(request, env);
      const [uidOk, ipOk] = await Promise.all([
        d1RateLimitAllow(env.DB, `changepw_uid:${authUser.uid}`, RATE_LIMIT_WINDOW_15M_MS, 6),
        d1RateLimitAllow(env.DB, `changepw_ip:${clientIp}`, RATE_LIMIT_WINDOW_15M_MS, 15),
      ]);
      if (!uidOk || !ipOk) {
        return errorResponse('Too many password change attempts. Please wait 15 minutes.', 429);
      }

      const body = await readJsonBody<{ currentPassword?: string; newPassword?: string }>(
        request,
        AUTH_JSON_MAX_BYTES
      );
      const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
      const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

      if (!currentPassword || !newPassword) {
        return errorResponse('Current password and new password are required.', 400);
      }
      const pwErr = validateUserPassword(newPassword, authUser.username);
      if (pwErr) {
        return errorResponse(pwErr, 400);
      }
      if (currentPassword === newPassword) {
        return errorResponse('New password must be different from your current password.', 400);
      }

      const custRow = await env.DB.prepare(
        'SELECT id, username, email, password_hash, token_version FROM customers WHERE id = ? LIMIT 1'
      )
        .bind(authUser.uid)
        .first<{
          id: string;
          username: string;
          email: string;
          password_hash: string;
          token_version?: number;
        }>();
      if (!custRow || !custRow.password_hash) {
        return errorResponse('Customer account not found.', 404);
      }

      const valid = await verifyPassword(currentPassword, custRow.password_hash);
      if (!valid) {
        return errorResponse('Current password is incorrect.', 401);
      }

      const nextHash = await hashPassword(newPassword);
      const nextTv = Number(custRow.token_version ?? 1) + 1;
      await env.DB.prepare(
        "UPDATE customers SET password_hash = ?, token_version = ?, updated_at = datetime('now') WHERE id = ?"
      )
        .bind(nextHash, nextTv, custRow.id)
        .run();

      const oldAuth = extractAuthToken(request);
      if (oldAuth?.token) {
        await revokeAuthToken(env.DB, oldAuth.token, authUser.exp);
      }

      const freshToken = await signAuthToken(
        {
          uid: custRow.id,
          username: custRow.username,
          email: custRow.email || custRow.username,
          role: 'customer',
          exp: Date.now() + CUSTOMER_SESSION_TOKEN_TTL_MS,
          tv: nextTv,
          jti: crypto.randomUUID(),
        },
        await getSigningSecret(request, env)
      );

      return withSessionCookie(
        jsonResponse({ ok: true, token: freshToken }),
        freshToken,
        CUSTOMER_SESSION_TOKEN_TTL_MS,
        request
      );
    }

    // ---------- PUBLIC CATALOG & ORDERING ----------

    if (path.startsWith('/api/products/') && path.endsWith('/image') && method === 'GET') {
      const prodId = decodeURIComponent(path.slice('/api/products/'.length, -'/image'.length)).trim();
      if (!prodId || prodId.includes('/')) {
        return errorResponse('Invalid product ID', 400);
      }
      const edgeCache = getEdgeCache();
      const imgCacheKey = new Request(url.toString(), { method: 'GET' });
      if (edgeCache) {
        try {
          const cachedImg = await edgeCache.match(imgCacheKey);
          if (cachedImg) {
            const cachedEtag = cachedImg.headers.get('ETag') || '';
            if (cachedEtag && matchesIfNoneMatch(request.headers.get('If-None-Match'), cachedEtag)) {
              return new Response(null, { status: 304, headers: cachedImg.headers });
            }
            return cachedImg;
          }
        } catch {
          // Fall back to D1 query
        }
      }

      const row = await env.DB.prepare('SELECT image_url, image_version FROM products WHERE id = ? LIMIT 1')
        .bind(prodId)
        .first<{ image_url?: string; image_version?: string }>();
      const rawUrl = String(row?.image_url ?? '').trim();
      const match = rawUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
      if (!match) {
        return errorResponse('Product image not found', 404);
      }
      const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
      const b64 = match[2].replace(/\s+/g, '');
      const versionTag = String(row?.image_version ?? '').trim() || (await sha256Hex(rawUrl)).slice(0, 16);
      const etag = `"pimg-${versionTag}"`;
      if (matchesIfNoneMatch(request.headers.get('If-None-Match'), etag)) {
        return new Response(null, {
          status: 304,
          headers: {
            ETag: etag,
            'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
            'CDN-Cache-Control': 'public, max-age=86400',
            ...SECURITY_RESPONSE_HEADERS,
          },
        });
      }
      let binaryStr: string;
      try {
        binaryStr = atob(b64);
      } catch {
        return errorResponse('Malformed product image data', 400);
      }
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i += 1) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      const imgResponse = new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': mimeType,
          ETag: etag,
          'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
          'CDN-Cache-Control': 'public, max-age=86400',
          ...SECURITY_RESPONSE_HEADERS,
        },
      });
      if (edgeCache) {
        try {
          await edgeCache.put(imgCacheKey, imgResponse.clone());
        } catch {
          // Ignore edge cache write failures
        }
      }
      return imgResponse;
    }

    if (path === '/api/products' && method === 'GET') {
      const requestedFresh = url.searchParams.get('fresh') === '1';
      const bypassCache = requestedFresh && productsFreshLimiter.allow(`fresh:${resolveClientIp(request, env)}`);
      const ifNoneMatch = request.headers.get('If-None-Match');
      const now = Date.now();
      const cacheKey = getProductsCacheKey(url.origin);
      const edgeCache = getEdgeCache();
      const memCache = productsMemoryCacheByDb.get(env.DB);

      if (!bypassCache && memCache && memCache.expiresAt > now) {
        if (matchesIfNoneMatch(ifNoneMatch, memCache.etag)) {
          return new Response(null, {
            status: 304,
            headers: {
              ETag: memCache.etag,
              'Cache-Control': PUBLIC_CACHE_CONTROL,
              'CDN-Cache-Control': PUBLIC_CDN_CACHE_CONTROL,
              ...SECURITY_RESPONSE_HEADERS,
            },
          });
        }
        return new Response(memCache.bodyJson, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ETag: memCache.etag,
            'Cache-Control': PUBLIC_CACHE_CONTROL,
            'CDN-Cache-Control': PUBLIC_CDN_CACHE_CONTROL,
            ...SECURITY_RESPONSE_HEADERS,
          },
        });
      }

      if (!bypassCache && edgeCache) {
        try {
          const edgeHit = await edgeCache.match(cacheKey);
          if (edgeHit) {
            const bodyJson = await edgeHit.text();
            const edgeEtag = edgeHit.headers.get('ETag') || `"prod-${(await sha256Hex(bodyJson)).slice(0, 16)}"`;
            productsMemoryCacheByDb.set(env.DB, {
              etag: edgeEtag,
              bodyJson,
              expiresAt: now + PUBLIC_CACHE_TTL_MS,
            });
            if (matchesIfNoneMatch(ifNoneMatch, edgeEtag)) {
              return new Response(null, {
                status: 304,
                headers: {
                  ETag: edgeEtag,
                  'Cache-Control': PUBLIC_CACHE_CONTROL,
                  'CDN-Cache-Control': PUBLIC_CDN_CACHE_CONTROL,
                  ...SECURITY_RESPONSE_HEADERS,
                },
              });
            }
            return new Response(bodyJson, {
              status: 200,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                ETag: edgeEtag,
                'Cache-Control': PUBLIC_CACHE_CONTROL,
                'CDN-Cache-Control': PUBLIC_CDN_CACHE_CONTROL,
                ...SECURITY_RESPONSE_HEADERS,
              },
            });
          }
        } catch {
          // Fall back to D1 query
        }
      }

      // Avoid transferring large inline base64 blobs on list queries; rely on stored image_version for cache-busting
      const res = await env.DB.prepare(
        `SELECT id, name_en, name_ur, category, price_per_unit, unit, in_stock, stock_qty, show_on_home,
                CASE WHEN image_url LIKE 'data:image/%' THEN '' ELSE image_url END AS image_url,
                CASE WHEN image_url LIKE 'data:image/%' THEN 1 ELSE 0 END AS has_inline_image,
                image_version, sort_order, updated_at
         FROM products
         ORDER BY sort_order ASC, name_en ASC
         LIMIT 200`
      ).all<Record<string, unknown>>();
      const mappedProducts = await Promise.all(
        (res.results ?? []).map(async (row) => {
          const prod = mapProductRow(row);
          if (Number(row.has_inline_image ?? 0) === 1) {
            const storedVer = String(row.image_version ?? '').trim();
            const ver =
              storedVer ||
              (await sha256Hex(`${prod.id}:${String(row.updated_at ?? '')}`)).slice(0, 12);
            return {
              ...prod,
              imageUrl: `/api/products/${encodeURIComponent(prod.id)}/image?v=${ver}`,
            };
          }
          return prod;
        })
      );
      const bodyJson = JSON.stringify({ products: mappedProducts });
      const etag = `"prod-${(await sha256Hex(bodyJson)).slice(0, 16)}"`;
      productsMemoryCacheByDb.set(env.DB, { etag, bodyJson, expiresAt: now + PUBLIC_CACHE_TTL_MS });

      const response = new Response(bodyJson, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ETag: etag,
          'Cache-Control': PUBLIC_CACHE_CONTROL,
          'CDN-Cache-Control': PUBLIC_CDN_CACHE_CONTROL,
          ...SECURITY_RESPONSE_HEADERS,
        },
      });

      if (edgeCache) {
        try {
          await edgeCache.put(cacheKey, response.clone());
        } catch {
          // Ignore edge cache write failures
        }
      }

      if (!bypassCache && matchesIfNoneMatch(ifNoneMatch, etag)) {
        return new Response(null, {
          status: 304,
          headers: {
            ETag: etag,
            'Cache-Control': PUBLIC_CACHE_CONTROL,
            'CDN-Cache-Control': PUBLIC_CDN_CACHE_CONTROL,
            ...SECURITY_RESPONSE_HEADERS,
          },
        });
      }

      return response;
    }

    if (path === '/api/settings' && method === 'GET') {
      const requestedFresh = url.searchParams.get('fresh') === '1';
      const bypassCache = requestedFresh && settingsFreshLimiter.allow(`sfresh:${resolveClientIp(request, env)}`);
      const ifNoneMatch = request.headers.get('If-None-Match');
      const now = Date.now();
      const cacheKey = getSettingsCacheKey(url.origin);
      const edgeCache = getEdgeCache();
      const memCache = settingsMemoryCacheByDb.get(env.DB);

      if (!bypassCache && memCache && memCache.expiresAt > now) {
        if (matchesIfNoneMatch(ifNoneMatch, memCache.etag)) {
          return new Response(null, {
            status: 304,
            headers: {
              ETag: memCache.etag,
              'Cache-Control': PUBLIC_CACHE_CONTROL,
              'CDN-Cache-Control': PUBLIC_CDN_CACHE_CONTROL,
              ...SECURITY_RESPONSE_HEADERS,
            },
          });
        }
        return new Response(memCache.bodyJson, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ETag: memCache.etag,
            'Cache-Control': PUBLIC_CACHE_CONTROL,
            'CDN-Cache-Control': PUBLIC_CDN_CACHE_CONTROL,
            ...SECURITY_RESPONSE_HEADERS,
          },
        });
      }

      if (!bypassCache && edgeCache) {
        try {
          const edgeHit = await edgeCache.match(cacheKey);
          if (edgeHit) {
            const bodyJson = await edgeHit.text();
            const edgeEtag = edgeHit.headers.get('ETag') || `"set-${(await sha256Hex(bodyJson)).slice(0, 16)}"`;
            settingsMemoryCacheByDb.set(env.DB, {
              etag: edgeEtag,
              bodyJson,
              expiresAt: now + PUBLIC_CACHE_TTL_MS,
            });
            if (matchesIfNoneMatch(ifNoneMatch, edgeEtag)) {
              return new Response(null, {
                status: 304,
                headers: {
                  ETag: edgeEtag,
                  'Cache-Control': PUBLIC_CACHE_CONTROL,
                  'CDN-Cache-Control': PUBLIC_CDN_CACHE_CONTROL,
                  ...SECURITY_RESPONSE_HEADERS,
                },
              });
            }
            return new Response(bodyJson, {
              status: 200,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                ETag: edgeEtag,
                'Cache-Control': PUBLIC_CACHE_CONTROL,
                'CDN-Cache-Control': PUBLIC_CDN_CACHE_CONTROL,
                ...SECURITY_RESPONSE_HEADERS,
              },
            });
          }
        } catch {
          // Fall back to D1
        }
      }

      const row = await env.DB.prepare('SELECT * FROM business_settings WHERE id = ?')
        .bind('business')
        .first();
      const bodyJson = JSON.stringify({ settings: mapSettingsRow(row) });
      const etag = `"set-${(await sha256Hex(bodyJson)).slice(0, 16)}"`;
      settingsMemoryCacheByDb.set(env.DB, { etag, bodyJson, expiresAt: now + PUBLIC_CACHE_TTL_MS });

      const response = new Response(bodyJson, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ETag: etag,
          'Cache-Control': PUBLIC_CACHE_CONTROL,
          'CDN-Cache-Control': PUBLIC_CDN_CACHE_CONTROL,
          ...SECURITY_RESPONSE_HEADERS,
        },
      });
      if (edgeCache) {
        try {
          await edgeCache.put(cacheKey, response.clone());
        } catch {
          // Ignore edge cache write failures
        }
      }

      if (!bypassCache && matchesIfNoneMatch(ifNoneMatch, etag)) {
        return new Response(null, {
          status: 304,
          headers: {
            ETag: etag,
            'Cache-Control': PUBLIC_CACHE_CONTROL,
            'CDN-Cache-Control': PUBLIC_CDN_CACHE_CONTROL,
            ...SECURITY_RESPONSE_HEADERS,
          },
        });
      }

      return response;
    }

    // ---------- PUBLIC & CUSTOMER REVIEWS ----------

    if (path === '/api/reviews' && method === 'GET') {
      const res = await env.DB.prepare(
        `SELECT id, customer_name, rating, comment, admin_reply, replied_at, created_at
         FROM reviews
         ORDER BY created_at DESC, id DESC
         LIMIT 200`
      ).all();
      const reviews = (res.results ?? []).map(mapPublicReviewRow);
      const summary = computeReviewSummary(reviews);
      return jsonResponse({
        reviews,
        averageRating: summary.averageRating,
        totalReviews: summary.totalReviews,
      });
    }

    if (path === '/api/reviews' && method === 'POST') {
      const authUser = await authenticateRequest(request, env);
      if (!authUser) {
        return unauthorizedResponse('Please sign in with your customer account to write a review.');
      }
      if (authUser.role !== 'customer') {
        return errorResponse('Only customer accounts can submit store reviews.', 403);
      }

      const clientIp = resolveClientIp(request, env);
      if (!reviewSubmitLimiter.allow(`rev:${authUser.uid}`) || !reviewSubmitLimiter.allow(`rev_ip:${clientIp}`)) {
        return errorResponse('You have submitted several reviews recently. Please try again later.', 429);
      }

      const body = await readJsonBody<{ rating?: unknown; comment?: unknown; turnstileToken?: unknown }>(
        request,
        AUTH_JSON_MAX_BYTES
      );
      const turnstileCheck = await verifyTurnstileIfConfigured(request, body?.turnstileToken, clientIp, env);
      if (!turnstileCheck.ok) {
        return turnstileErrorResponse(turnstileCheck);
      }

      const ratingNum = Number(body?.rating);
      const rawComment = typeof body?.comment === 'string' ? body.comment : '';
      const comment = sanitizePlainText(rawComment, 1001, { preserveNewlines: true });

      if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
        return errorResponse('Please select a star rating between 1 and 5.', 400);
      }
      if (comment.length < 3 || comment.length > 1000) {
        return errorResponse('Please write a review between 3 and 1000 characters.', 400);
      }

      const custRow = await env.DB.prepare(
        'SELECT id, name, phone, total_orders FROM customers WHERE id = ? LIMIT 1'
      )
        .bind(authUser.uid)
        .first<{ id: string; name?: string; phone?: string; total_orders?: number }>();

      if (!custRow) {
        return errorResponse('Customer profile not found.', 404);
      }

      const cleanPhone = normalizePakistaniPhone(String(custRow.phone ?? ''));

      // Verify this logged-in customer has at least 1 delivered order (active or archived) owned by customer_id that has not yet been reviewed
      let eligibleOrderId = '';
      let hadAnyDeliveredOrder = false;

      const deliveredOrder = await env.DB.prepare(
        `SELECT id FROM orders
         WHERE customer_id = ?
           AND status = 'delivered'
           AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.order_id = orders.id)
         ORDER BY created_at DESC
         LIMIT 1`
      )
        .bind(custRow.id)
        .first<{ id: string }>();

      if (deliveredOrder?.id) {
        eligibleOrderId = String(deliveredOrder.id);
        hadAnyDeliveredOrder = true;
      } else {
        const anyActiveDelivered = await env.DB.prepare(
          `SELECT id FROM orders
           WHERE customer_id = ? AND status = 'delivered'
           LIMIT 1`
        )
          .bind(custRow.id)
          .first<{ id: string }>();
        if (anyActiveDelivered?.id) {
          hadAnyDeliveredOrder = true;
        }

        // Also check archived_customer_orders for delivered orders older than 2 days
        const archCustRows = await env.DB.prepare(
          `SELECT compressed_payload FROM archived_customer_orders
           WHERE customer_key = ?
           ORDER BY date_key DESC
           LIMIT 60`
        )
          .bind(custRow.id)
          .all<{ compressed_payload: string }>();

        const archivedDeliveredIds: string[] = [];
        for (const aRow of archCustRows.results ?? []) {
          try {
            const items = JSON.parse(aRow.compressed_payload) as CompactArchivedOrder[];
            if (!Array.isArray(items)) continue;
            for (const item of items) {
              if (item?.id && item.st === 'delivered') {
                archivedDeliveredIds.push(String(item.id));
              }
            }
          } catch {
            // ignore malformed archived payload
          }
        }

        if (archivedDeliveredIds.length > 0) {
          hadAnyDeliveredOrder = true;
          const reviewedRes = await env.DB.prepare(
            'SELECT order_id FROM reviews WHERE customer_id = ? LIMIT 500'
          )
            .bind(custRow.id)
            .all<{ order_id: string }>();
          const reviewedSet = new Set((reviewedRes.results ?? []).map((r) => String(r.order_id)));
          const unreviewedArchivedId = archivedDeliveredIds.find((oid) => !reviewedSet.has(oid));
          if (unreviewedArchivedId) {
            eligibleOrderId = unreviewedArchivedId;
          }
        }
      }

      if (!eligibleOrderId) {
        if (hadAnyDeliveredOrder) {
          return errorResponse('You have already submitted a review for your delivered order.', 409);
        }
        return errorResponse('Verified reviews are available after an order has been delivered.', 403);
      }

      const reviewId = `rev_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
      const customerName = String(custRow.name || authUser.username || 'Tokra Customer').trim().slice(0, 100);
      const orderId = eligibleOrderId;
      const createdAtIso = new Date().toISOString();

      try {
        await env.DB.prepare(
          `INSERT INTO reviews (id, customer_id, order_id, customer_name, phone, rating, comment, admin_reply, replied_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, '', '', ?)`
        )
          .bind(reviewId, custRow.id, orderId, customerName, cleanPhone, ratingNum, comment, createdAtIso)
          .run();
      } catch (reviewErr) {
        const msg = reviewErr instanceof Error ? reviewErr.message : '';
        if (msg.toLowerCase().includes('unique') || msg.toLowerCase().includes('constraint')) {
          return errorResponse('You have already submitted a review for this delivered order.', 409);
        }
        throw reviewErr;
      }

      const createdReview: CustomerReview = {
        id: reviewId,
        customerName,
        rating: ratingNum,
        comment,
        adminReply: '',
        repliedAt: '',
        createdAt: createdAtIso,
        verifiedBuyer: true,
      };

      return jsonResponse({ review: createdReview }, 201);
    }

    if (path === '/api/orders' && method === 'POST') {
      const clientIp = resolveClientIp(request, env);
      const secCtrl = await env.DB.prepare(
        'SELECT turnstile_enabled, maintenance_mode, maintenance_message FROM business_settings WHERE id = ? LIMIT 1'
      )
        .bind('business')
        .first<{ turnstile_enabled?: number; maintenance_mode?: number; maintenance_message?: string }>()
        .catch(() => null);
      if (secCtrl?.maintenance_mode) {
        return errorResponse(
          String(secCtrl.maintenance_message || '').trim() ||
            'Tokra is temporarily paused for maintenance. Please try again shortly.',
          503
        );
      }
      const body = await readJsonBody<
        { id?: string; turnstileToken?: unknown } & Omit<Order, 'id' | 'createdAt' | 'updatedAt'>
      >(request, PUBLIC_JSON_MAX_BYTES);
      const orderTurnstileEnabled = isProductionRuntime(request, env)
        ? true
        : secCtrl?.turnstile_enabled == null || Boolean(secCtrl.turnstile_enabled);
      if (orderTurnstileEnabled) {
        const turnstileCheck = await verifyTurnstileIfConfigured(request, body?.turnstileToken, clientIp, env);
        if (!turnstileCheck.ok) {
          return turnstileErrorResponse(turnstileCheck);
        }
      }
      if (!body || typeof body.id !== 'string' || !ORDER_ID_REGEX.test(body.id)) {
        return errorResponse('Valid unguessable order ID is required.');
      }
      const customerName = sanitizePlainText(body.customerName, 101);
      const customerPhoneRaw = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '';
      const normalizedOrderPhone = normalizePakistaniPhone(customerPhoneRaw);
      if (normalizedOrderPhone) {
        const blockedRow = await env.DB.prepare(
          'SELECT blocked FROM customers WHERE phone = ? AND blocked = 1 LIMIT 1'
        )
          .bind(normalizedOrderPhone)
          .first<{ blocked?: number }>()
          .catch(() => null);
        if (blockedRow?.blocked) {
          return errorResponse('Your account has been restricted. Please contact Tokra support.', 403);
        }
      }
      const houseNo = sanitizePlainText(body.houseNo, 201);
      const note = sanitizePlainText(body.note, 301, { preserveNewlines: true });
      const orderNow = options?.now ?? new Date();
      const pktNow = getPktNowParts(orderNow);
      const prodRuntime = isProductionRuntime(request, env);
      const clientDateKey = typeof body.dateKey === 'string' && isValidDateKey(body.dateKey.trim()) ? body.dateKey.trim() : '';
      const dateKey = prodRuntime ? pktNow.dateKey : clientDateKey || pktNow.dateKey;
      const rawSlotEarly = typeof body.deliverySlot === 'string' ? body.deliverySlot.trim().toLowerCase() : 'morning';
      const resolvedSlotEarly: DeliverySlot = body.isUrgent
        ? 'urgent'
        : VALID_DELIVERY_SLOTS.has(rawSlotEarly as DeliverySlot)
        ? (rawSlotEarly as DeliverySlot)
        : 'morning';
      if (resolvedSlotEarly === 'urgent' && !isUrgentSlotAvailablePkt(orderNow)) {
        return errorResponse(
          'Urgent delivery is available from 9:00 AM to 5:00 PM PKT. Please select Morning (10 AM – 1 PM) or Evening (3 PM – 5 PM).',
          400
        );
      }
      const pktMinutes = pktNow.hour * 60 + pktNow.minute;
      const tomorrowPktDateKey = getTodayDateKey(new Date(orderNow.getTime() + 24 * 60 * 60 * 1000));
      const serverDeliveryDate =
        (resolvedSlotEarly === 'morning' && pktMinutes >= 13 * 60) ||
        (resolvedSlotEarly === 'evening' && pktMinutes >= 17 * 60)
          ? tomorrowPktDateKey
          : pktNow.dateKey;
      const deliveryDateRaw = typeof body.deliveryDate === 'string' ? body.deliveryDate.trim() : '';
      const deliveryDate = prodRuntime ? serverDeliveryDate : deliveryDateRaw || serverDeliveryDate;

      if (
        customerName.length < 2 ||
        customerName.length > 100 ||
        !customerPhoneRaw ||
        houseNo.length > 200 ||
        note.length > 300 ||
        !Array.isArray(body.items) ||
        body.items.length === 0
      ) {
        return errorResponse('Invalid or missing required order fields.');
      }

      if (body.items.length > 60) {
        return errorResponse('Maximum 60 items are allowed per order.');
      }

      if (!isReasonableOrderDateKey(dateKey)) {
        return errorResponse('Invalid order date.');
      }
      if (!isReasonableDeliveryDateKey(deliveryDate)) {
        return errorResponse('Invalid delivery date (must be within the next 14 days).');
      }

      const phoneClean = normalizePakistaniPhone(customerPhoneRaw);
      if (!PHONE_REGEX.test(phoneClean)) {
        return errorResponse('Please enter a valid 11-digit Pakistani mobile number starting with 03 (e.g. 03001234567).');
      }

      let latVal: number | null = null;
      let lngVal: number | null = null;
      if (body.lat != null || body.lng != null) {
        const parsedLat = Number(body.lat);
        const parsedLng = Number(body.lng);
        if (
          !Number.isFinite(parsedLat) ||
          !Number.isFinite(parsedLng) ||
          parsedLat < -90 ||
          parsedLat > 90 ||
          parsedLng < -180 ||
          parsedLng > 180
        ) {
          return errorResponse('Invalid GPS coordinates.');
        }
        const geo = isWithinArifwalaDeliveryZone(parsedLat, parsedLng);
        if (!geo.inside) {
          return errorResponse(
            `Delivery location is ${geo.distanceKm} km from Arifwala — outside our Arifwala delivery zone (15 km radius).`,
            400
          );
        }
        latVal = Number(parsedLat.toFixed(6));
        lngVal = Number(parsedLng.toFixed(6));
      }

      if ((latVal === null || lngVal === null) && houseNo.length === 0) {
        return errorResponse('Address is required when no delivery map pin is selected.');
      }

      const rawIdempotencyKey = (request.headers.get('Idempotency-Key') || '').trim();
      const idempotencyKey = rawIdempotencyKey || null;
      if (idempotencyKey && !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
        return errorResponse('Invalid Idempotency-Key header format.', 400);
      }

      if (body.paymentMethod !== undefined && !VALID_PAYMENT_METHODS.has(body.paymentMethod)) {
        return errorResponse('Invalid payment method. Choose Cash on Delivery or Online Payment on Delivery.', 400);
      }
      const paymentMethod: PaymentMethod =
        body.paymentMethod === 'online_on_delivery' ? 'online_on_delivery' : 'cod';

      const rawSlot = typeof body.deliverySlot === 'string' ? body.deliverySlot.trim().toLowerCase() : 'morning';
      const deliverySlot: DeliverySlot = VALID_DELIVERY_SLOTS.has(rawSlot as DeliverySlot)
        ? (rawSlot as DeliverySlot)
        : body.isUrgent
        ? 'urgent'
        : 'morning';
      const isUrgent = deliverySlot === 'urgent' || Boolean(body.isUrgent);

      interface RawRequestedLine {
        productId: string;
        hasPackMeta: boolean;
        packMultiplier?: number;
        packCount?: number;
        qty: number;
      }
      const requestedLinesMap = new Map<string, RawRequestedLine>();
      const productIdSet = new Set<string>();
      for (const rawItem of body.items) {
        if (!rawItem || typeof rawItem.productId !== 'string') {
          return errorResponse('Invalid item in basket.');
        }
        const pid = rawItem.productId.trim();
        if (!pid || pid.length > 80) {
          return errorResponse('Order contains an invalid product or quantity.');
        }

        const rawPackMultPresent = rawItem.packMultiplier !== undefined && rawItem.packMultiplier !== null;
        const rawPackCountPresent = rawItem.packCount !== undefined && rawItem.packCount !== null;
        const hasPackMeta = rawPackMultPresent || rawPackCountPresent;

        if (hasPackMeta) {
          const packMultiplier = Number(rawItem.packMultiplier);
          const packCount = Number(rawItem.packCount ?? 1);
          if (
            !Number.isFinite(packMultiplier) ||
            packMultiplier <= 0 ||
            !Number.isInteger(packCount) ||
            packCount < 1 ||
            packCount > 100
          ) {
            return errorResponse('Order contains an invalid pack size or quantity.');
          }
          const normMult = Number(packMultiplier.toFixed(3));
          const lineKey = `${pid}::${normMult}`;
          const prev = requestedLinesMap.get(lineKey);
          const nextPackCount = (prev?.packCount ?? 0) + packCount;
          if (nextPackCount > 100) {
            return errorResponse('Item quantity exceeds maximum allowed per order.');
          }
          const lineQty = Number((normMult * nextPackCount).toFixed(3));
          if (lineQty < 0.05 || lineQty > 200) {
            return errorResponse('Item quantity exceeds maximum allowed per order.');
          }
          requestedLinesMap.set(lineKey, {
            productId: pid,
            hasPackMeta: true,
            packMultiplier: normMult,
            packCount: nextPackCount,
            qty: lineQty,
          });
        } else {
          const qtyNum = Number(rawItem.qty);
          if (!Number.isFinite(qtyNum) || qtyNum < 0.05 || qtyNum > 200) {
            return errorResponse('Order contains an invalid product or quantity.');
          }
          const lineKey = `${pid}::legacy`;
          const prev = requestedLinesMap.get(lineKey);
          const combinedQty = Number(((prev?.qty ?? 0) + qtyNum).toFixed(3));
          if (combinedQty > 200) {
            return errorResponse('Item quantity exceeds maximum allowed per order.');
          }
          requestedLinesMap.set(lineKey, {
            productId: pid,
            hasPackMeta: false,
            qty: combinedQty,
          });
        }
        productIdSet.add(pid);
      }

      const productIds = Array.from(productIdSet);
      if (productIds.length === 0) {
        return errorResponse('Order must contain at least one valid item.');
      }

      // Compute canonical payload hash & atomically claim Idempotency-Key BEFORE rate-limit/stock mutations
      let idempotencyClaimed = false;
      let idempotencyCompleted = false;
      if (idempotencyKey) {
        const nowMs = Date.now();
        const expiresAt = nowMs + ORDER_IDEMPOTENCY_TTL_MS;
        await maybePurgeExpiredIdempotency(env.DB, nowMs);
        const canonicalRequestedLines = Array.from(requestedLinesMap.values())
          .map((l) => ({
            p: l.productId,
            m: l.hasPackMeta ? l.packMultiplier ?? null : null,
            c: l.hasPackMeta ? l.packCount ?? null : null,
            q: l.qty,
          }))
          .sort((a, b) => a.p.localeCompare(b.p) || (a.m ?? 0) - (b.m ?? 0) || a.q - b.q);
        const payloadHash = await sha256Hex(
          JSON.stringify({
            customerName,
            customerPhone: phoneClean,
            houseNo,
            deliverySlot,
            deliveryDate,
            paymentMethod,
            note,
            lat: latVal,
            lng: lngVal,
            items: canonicalRequestedLines,
          })
        );

        let claimRes = await env.DB.prepare(
          `INSERT OR IGNORE INTO order_idempotency (
             idempotency_key, payload_hash, status, order_id, response_json, created_at, expires_at
           ) VALUES (?, ?, 'pending', '', '', datetime('now'), ?)`
        )
          .bind(idempotencyKey, payloadHash, expiresAt)
          .run();

        if (Number(claimRes.meta?.changes ?? 0) === 0) {
          const existing = await env.DB.prepare(
            'SELECT payload_hash, status, order_id, response_json, expires_at FROM order_idempotency WHERE idempotency_key = ? LIMIT 1'
          )
            .bind(idempotencyKey)
            .first<{
              payload_hash: string;
              status: string;
              order_id: string;
              response_json: string;
              expires_at: number;
            }>();

          if (existing && Number(existing.expires_at ?? 0) <= nowMs) {
            await env.DB.prepare('DELETE FROM order_idempotency WHERE idempotency_key = ? AND expires_at <= ?')
              .bind(idempotencyKey, nowMs)
              .run();
            claimRes = await env.DB.prepare(
              `INSERT OR IGNORE INTO order_idempotency (
                 idempotency_key, payload_hash, status, order_id, response_json, created_at, expires_at
               ) VALUES (?, ?, 'pending', '', '', datetime('now'), ?)`
            )
              .bind(idempotencyKey, payloadHash, expiresAt)
              .run();
          }

          if (Number(claimRes.meta?.changes ?? 0) === 0) {
            const current =
              existing && Number(existing.expires_at ?? 0) > nowMs
                ? existing
                : await env.DB.prepare(
                    'SELECT payload_hash, status, order_id, response_json, expires_at FROM order_idempotency WHERE idempotency_key = ? LIMIT 1'
                  )
                    .bind(idempotencyKey)
                    .first<{
                      payload_hash: string;
                      status: string;
                      order_id: string;
                      response_json: string;
                      expires_at: number;
                    }>();

            if (current) {
              if (current.payload_hash !== payloadHash) {
                return errorResponse('Idempotency-Key was already used with different order details.', 409);
              }
              if (current.status === 'completed' && current.response_json) {
                try {
                  const cachedPayload = JSON.parse(current.response_json);
                  const replayRes = jsonResponse(cachedPayload, 201);
                  replayRes.headers.set('X-Idempotent-Replay', 'true');
                  return replayRes;
                } catch {
                  // Fall through to conflict if stored JSON was corrupted
                }
              }
              return errorResponse('This order submission is already in progress. Please wait a moment.', 409);
            }
          }
        }
        idempotencyClaimed = true;
      }

      const releaseIdempotencyClaim = async () => {
        if (!idempotencyKey || !idempotencyClaimed || idempotencyCompleted) return;
        try {
          await env.DB.prepare(
            "DELETE FROM order_idempotency WHERE idempotency_key = ? AND status = 'pending'"
          )
            .bind(idempotencyKey)
            .run();
        } catch {
          // Non-fatal cleanup
        }
        idempotencyClaimed = false;
      };

      try {
        const [orderIpAllowed, orderPhoneAllowed] = await Promise.all([
          d1RateLimitIsAllowed(env.DB, `order_ip:${clientIp}`, 10),
          d1RateLimitIsAllowed(env.DB, `order_phone:${phoneClean}`, 4),
        ]);
        if (!orderIpAllowed || !orderPhoneAllowed) {
          return errorResponse('Too many orders placed from this device/number. Please try again after 15 minutes.', 429);
        }

        const placeholders = productIds.map(() => '?').join(', ');
        const [productsRes, settingsRow] = await Promise.all([
          env.DB.prepare(
            `SELECT id, name_en, name_ur, price_per_unit, unit, in_stock, stock_qty FROM products WHERE id IN (${placeholders})`
          )
            .bind(...productIds)
            .all<{
              id: string;
              name_en: string;
              name_ur: string;
              price_per_unit: number;
              unit: string;
              in_stock: number;
              stock_qty?: number | null;
            }>(),
          env.DB.prepare(
            `SELECT delivery_fee, standard_delivery_fee, free_delivery_above, minimum_order_amount, urgent_delivery_fee, online_payment_enabled
             FROM business_settings WHERE id = ?`
          )
            .bind('business')
            .first<{
              delivery_fee?: number;
              standard_delivery_fee?: number;
              free_delivery_above?: number;
              minimum_order_amount?: number;
              urgent_delivery_fee?: number;
              online_payment_enabled?: number;
            }>(),
        ]);

        const dbProductMap = new Map<
          string,
          {
            id: string;
            name_en: string;
            name_ur: string;
            price_per_unit: number;
            unit: string;
            in_stock: number;
            stock_qty?: number | null;
          }
        >();
        for (const row of productsRes.results ?? []) {
          dbProductMap.set(String(row.id), row);
        }

        const { byPid: latestCostByPid, byName: latestCostByName } = await getLatestPurchaseCostMaps(env.DB);

        const cleanItems: OrderItem[] = [];
        const totalRequestedQtyByProduct = new Map<string, number>();

        for (const reqLine of requestedLinesMap.values()) {
          const dbProd = dbProductMap.get(reqLine.productId);
          if (!dbProd || !dbProd.in_stock || !(Number(dbProd.price_per_unit) > 0)) {
            return errorResponse('One or more items in your basket are unavailable or out of stock. Please refresh.', 400);
          }
          const unit = normalizeProductUnit(dbProd.unit);
          const pricePerUnit = Number(dbProd.price_per_unit);

          let qty = reqLine.qty;
          let lineTotal = 0;
          let packMultiplier: number | undefined;
          let packCount: number | undefined;
          let packLabel: string | undefined;

          if (reqLine.hasPackMeta && reqLine.packMultiplier !== undefined && reqLine.packCount !== undefined) {
            if (!isValidPackMultiplier(unit, reqLine.packMultiplier)) {
              return errorResponse(
                `Invalid pack size selected for ${dbProd.name_en}. Please refresh and try again.`,
                400
              );
            }
            packMultiplier = reqLine.packMultiplier;
            packCount = reqLine.packCount;
            qty = Number((packMultiplier * packCount).toFixed(3));
            lineTotal = calculatePackLineTotal(pricePerUnit, packMultiplier, packCount);
            packLabel = formatPackShortLabel(packMultiplier, unit);
          } else {
            if (!isValidSteppedQty(unit, qty)) {
              return errorResponse(
                `Invalid quantity selected for ${dbProd.name_en}. Please refresh and try again.`,
                400
              );
            }
            lineTotal = Math.round(pricePerUnit * qty);
          }

          if (lineTotal <= 0) {
            return errorResponse('Order item quantity is too small to calculate a valid total.', 400);
          }

          const nextCombinedQty = Number(
            ((totalRequestedQtyByProduct.get(dbProd.id) ?? 0) + qty).toFixed(3)
          );
          if (nextCombinedQty > 200) {
            return errorResponse('Item quantity exceeds maximum allowed per order.', 400);
          }
          totalRequestedQtyByProduct.set(dbProd.id, nextCombinedQty);

          const snapCost =
            latestCostByPid.get(dbProd.id) ??
            latestCostByName.get(String(dbProd.name_en).trim().toLowerCase());
          cleanItems.push({
            productId: dbProd.id,
            nameEn: String(dbProd.name_en),
            nameUr: String(dbProd.name_ur),
            unit,
            qty,
            ...(packMultiplier !== undefined ? { packMultiplier, packCount, packLabel } : {}),
            pricePerUnit,
            lineTotal,
            ...(snapCost && snapCost > 0 ? { costPrice: snapCost } : {}),
          });
        }

        const stockUpdateStmts: D1PreparedStatementLike[] = [];
        const stockDeductedList: Array<{ productId: string; qty: number }> = [];
        for (const [pid, totalQty] of totalRequestedQtyByProduct.entries()) {
          const dbProd = dbProductMap.get(pid);
          if (!dbProd) continue;
          if (dbProd.stock_qty !== null && dbProd.stock_qty !== undefined) {
            const available = Number(dbProd.stock_qty);
            if (!Number.isFinite(available) || available <= 0) {
              return errorResponse(`${dbProd.name_en} is currently out of stock.`, 400);
            }
            if (totalQty > available + 0.0001) {
              return errorResponse(
                `Only ${available} ${dbProd.unit} of ${dbProd.name_en} available in stock.`,
                400
              );
            }
            stockDeductedList.push({ productId: dbProd.id, qty: totalQty });
            stockUpdateStmts.push(
              env.DB.prepare(
                `UPDATE products
                 SET stock_qty = ROUND(MAX(0, stock_qty - ?), 3),
                     in_stock = CASE WHEN stock_qty - ? <= 0.0001 THEN 0 ELSE in_stock END,
                     updated_at = datetime('now')
                 WHERE id = ? AND stock_qty IS NOT NULL AND stock_qty >= ?`
              ).bind(totalQty, totalQty, dbProd.id, totalQty - 0.0001)
            );
          }
        }

        const subtotal = cleanItems.reduce((s, item) => s + item.lineTotal, 0);
        if (cleanItems.length === 0 || subtotal <= 0) {
          return errorResponse('Order subtotal must be greater than Rs 0.', 400);
        }

        const cfgFee = Number(
          settingsRow?.standard_delivery_fee ?? settingsRow?.delivery_fee ?? DEFAULT_SETTINGS.standardDeliveryFee
        );
        const cfgFreeAbove = Number(settingsRow?.free_delivery_above ?? DEFAULT_SETTINGS.freeDeliveryAbove);
        const cfgMinOrder = Math.max(
          0,
          Number(settingsRow?.minimum_order_amount ?? DEFAULT_SETTINGS.minimumOrderAmount ?? 0)
        );
        const cfgUrgentFee =
          settingsRow?.urgent_delivery_fee == null
            ? DEFAULT_SETTINGS.urgentDeliveryFee
            : Number(settingsRow.urgent_delivery_fee);

        if (cfgMinOrder > 0 && subtotal < cfgMinOrder) {
          return errorResponse(
            `Minimum order amount is Rs ${Math.round(cfgMinOrder).toLocaleString('en-PK')}. Please add more items to continue.`,
            400
          );
        }

        // Charge urgent fee directly on urgent orders instead of stacking standard + urgent fees together.
        const deliveryFee = isUrgent ? 0 : cfgFreeAbove > 0 && subtotal >= cfgFreeAbove ? 0 : Math.max(0, cfgFee);
        const urgentFee = isUrgent ? Math.max(0, cfgUrgentFee) : 0;
        const total = subtotal + deliveryFee + urgentFee;

        const onlinePaymentAllowed = settingsRow
          ? Boolean(settingsRow.online_payment_enabled)
          : Boolean(DEFAULT_SETTINGS.onlinePaymentEnabled);
        if (paymentMethod === 'online_on_delivery' && !onlinePaymentAllowed) {
          return errorResponse('Online payment is currently disabled. Please choose Cash on Delivery.', 400);
        }

        const itemsSig = cleanItems.map((i) => `${i.productId}:${i.qty}`).join(',');
        const dupFingerprint = `${phoneClean}|${deliverySlot}|${deliveryDate}|${total}|${itemsSig}`;

        // Attach authenticated customer ID if logged in, otherwise link by sanitized phone
        const maybeAuth = await authenticateRequest(request, env);
        const cleanCustomerId =
          maybeAuth?.role === 'customer' ? maybeAuth.uid : sanitizePhone(customerPhoneRaw) || phoneClean;

        const paymentStatus: PaymentStatus = paymentMethod === 'cod' ? 'pending' : 'pending_verification';
        const safeTxId = paymentMethod === 'cod' ? '' : sanitizePlainText(body.transactionId ?? '', 64);
        const safeSender = paymentMethod === 'cod' ? '' : sanitizePlainText(body.senderNumber ?? '', 32);

        const rollbackStockDeductions = async (itemsToRestore: Array<{ productId: string; qty: number }>) => {
          if (itemsToRestore.length === 0) return;
          const restoreStmts = itemsToRestore.map((it) =>
            env.DB.prepare(
              `UPDATE products
               SET stock_qty = ROUND(stock_qty + ?, 3),
                   in_stock = CASE WHEN stock_qty <= 0.0001 AND stock_qty + ? > 0.0001 THEN 1 ELSE in_stock END,
                   updated_at = datetime('now')
               WHERE id = ? AND stock_qty IS NOT NULL`
            ).bind(it.qty, it.qty, it.productId)
          );
          try {
            const restoreResults = await env.DB.batch(restoreStmts);
            const unrolledItems: Array<{ productId: string; qty: number }> = [];
            for (let i = 0; i < restoreResults.length; i++) {
              if (Number(restoreResults[i]?.meta?.changes ?? 0) === 0) {
                unrolledItems.push(itemsToRestore[i]);
              }
            }
            if (unrolledItems.length > 0) {
              await Promise.allSettled([
                recordAuditLog(env.DB, {
                  actorId: cleanCustomerId || phoneClean || 'system',
                  actorRole: 'system',
                  action: 'order_stock_rollback_partial_failure',
                  entityType: 'order',
                  entityId: String(body.id || ''),
                  details: { unrolledItems, reason: 'Zero rows updated during stock rollback' },
                }),
                recordSecurityAuditEvent(
                  env,
                  {
                    eventType: 'server_500',
                    username: cleanCustomerId || phoneClean || 'system',
                    ip: clientIp,
                    geo: extractRequestGeo(request),
                    details: `Stock rollback incomplete for order ${body.id}: ${JSON.stringify(unrolledItems)}`,
                  },
                  ctx
                ),
              ]);
            }
          } catch (rollbackErr) {
            const errMsg = rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr);
            await Promise.allSettled([
              recordAuditLog(env.DB, {
                actorId: cleanCustomerId || phoneClean || 'system',
                actorRole: 'system',
                action: 'order_stock_rollback_failed',
                entityType: 'order',
                entityId: String(body.id || ''),
                details: { itemsToRestore, error: errMsg },
              }),
              recordSecurityAuditEvent(
                env,
                {
                  eventType: 'server_500',
                  username: cleanCustomerId || phoneClean || 'system',
                  ip: clientIp,
                  geo: extractRequestGeo(request),
                  details: `Stock rollback failed for order ${body.id} (${errMsg}): ${JSON.stringify(itemsToRestore)}`,
                },
                ctx
              ),
            ]);
          }
        };

        const appliedDeductions: Array<{ productId: string; qty: number }> = [];
        if (stockUpdateStmts.length > 0) {
          const stockResults = await env.DB.batch(stockUpdateStmts);
          let stockFailed = false;
          for (let i = 0; i < stockResults.length; i++) {
            const changes = Number(stockResults[i]?.meta?.changes ?? 0);
            if (changes > 0) {
              appliedDeductions.push(stockDeductedList[i]);
            } else {
              stockFailed = true;
            }
          }
          if (stockFailed) {
            await rollbackStockDeductions(appliedDeductions);
            return errorResponse('One or more items just ran out of stock. Please refresh your basket.', 409);
          }
        }

        if (!checkDuplicateOrderFingerprint(dupFingerprint)) {
          await rollbackStockDeductions(appliedDeductions);
          return errorResponse('Duplicate order detected. Please wait a minute before placing the same order again.', 429);
        }

        let orderNumber = '';
        let responsePayload: Record<string, unknown>;
        try {
          orderNumber = await allocateMonthlyOrderNumber(env.DB, orderNow);
          responsePayload = {
            ok: true,
            id: body.id,
            orderNumber,
            status: 'pending',
            subtotal,
            total,
            deliveryFee,
            urgentFee,
            isUrgent,
            deliverySlot,
            deliveryDate,
            items: cleanItems,
          };

          const orderInsertStmt = schemaCaps.ordersHasLegacyColonyCols
            ? env.DB.prepare(
                `INSERT INTO orders (
                  id, order_number, colony_id, colony_slug, colony_name, customer_id,
                  customer_name, customer_phone, house_no, delivery_slot, delivery_date, note,
                  lat, lng, items_json, subtotal, delivery_fee, total,
                  payment_method, payment_status, transaction_id, sender_number,
                  is_urgent, urgent_fee,
                  status, rider_id, rider_name, date_key, created_at, updated_at
                ) VALUES (?, ?, '', '', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', '', ?, datetime('now'), datetime('now'))`
              ).bind(
                body.id,
                orderNumber,
                cleanCustomerId,
                customerName,
                phoneClean,
                houseNo,
                deliverySlot,
                deliveryDate,
                note,
                latVal,
                lngVal,
                JSON.stringify(cleanItems),
                subtotal,
                deliveryFee,
                total,
                paymentMethod,
                paymentStatus,
                safeTxId,
                safeSender,
                isUrgent ? 1 : 0,
                urgentFee,
                dateKey
              )
            : env.DB.prepare(
                `INSERT INTO orders (
                  id, order_number, customer_id,
                  customer_name, customer_phone, house_no, delivery_slot, delivery_date, note,
                  lat, lng, items_json, subtotal, delivery_fee, total,
                  payment_method, payment_status, transaction_id, sender_number,
                  is_urgent, urgent_fee,
                  status, rider_id, rider_name, date_key, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', '', ?, datetime('now'), datetime('now'))`
              ).bind(
                body.id,
                orderNumber,
                cleanCustomerId,
                customerName,
                phoneClean,
                houseNo,
                deliverySlot,
                deliveryDate,
                note,
                latVal,
                lngVal,
                JSON.stringify(cleanItems),
                subtotal,
                deliveryFee,
                total,
                paymentMethod,
                paymentStatus,
                safeTxId,
                safeSender,
                isUrgent ? 1 : 0,
                urgentFee,
                dateKey
              );

          const atomicBatchStmts: D1PreparedStatementLike[] = [orderInsertStmt];

          if (cleanCustomerId.length >= 7) {
            const customerUpsertStmt = schemaCaps.customersHasLegacyColonyCol
              ? env.DB.prepare(
                  `INSERT INTO customers (
                    id, name, phone, last_house_no, last_colony_slug, last_lat, last_lng,
                    total_orders, total_spent, last_order_at, updated_at
                  ) VALUES (?, ?, ?, ?, '', ?, ?, 1, ?, datetime('now'), datetime('now'))
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    phone = excluded.phone,
                    last_house_no = excluded.last_house_no,
                    last_lat = COALESCE(excluded.last_lat, customers.last_lat),
                    last_lng = COALESCE(excluded.last_lng, customers.last_lng),
                    total_orders = customers.total_orders + 1,
                    total_spent = customers.total_spent + excluded.total_spent,
                    last_order_at = datetime('now'),
                    updated_at = datetime('now')`
                ).bind(cleanCustomerId, customerName, phoneClean, houseNo, latVal, lngVal, total)
              : env.DB.prepare(
                  `INSERT INTO customers (
                    id, name, phone, last_house_no, last_lat, last_lng,
                    total_orders, total_spent, last_order_at, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, datetime('now'), datetime('now'))
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    phone = excluded.phone,
                    last_house_no = excluded.last_house_no,
                    last_lat = COALESCE(excluded.last_lat, customers.last_lat),
                    last_lng = COALESCE(excluded.last_lng, customers.last_lng),
                    total_orders = customers.total_orders + 1,
                    total_spent = customers.total_spent + excluded.total_spent,
                    last_order_at = datetime('now'),
                    updated_at = datetime('now')`
                ).bind(cleanCustomerId, customerName, phoneClean, houseNo, latVal, lngVal, total);
            atomicBatchStmts.push(customerUpsertStmt);
          }

          if (idempotencyKey && idempotencyClaimed) {
            atomicBatchStmts.push(
              env.DB.prepare(
                `UPDATE order_idempotency
                 SET status = 'completed', order_id = ?, response_json = ?
                 WHERE idempotency_key = ? AND status = 'pending'`
              ).bind(body.id, JSON.stringify(responsePayload), idempotencyKey)
            );
          }

          await env.DB.batch(atomicBatchStmts);
          if (idempotencyKey && idempotencyClaimed) {
            idempotencyCompleted = true;
          }
        } catch (insertErr) {
          await rollbackStockDeductions(appliedDeductions);
          const msg = insertErr instanceof Error ? insertErr.message : '';
          if (msg.toLowerCase().includes('unique') || msg.toLowerCase().includes('constraint')) {
            return errorResponse('An order with this ID already exists.', 409);
          }
          throw insertErr;
        }

        // Consume persistent D1 rate-limit quota only after all order validations and persistence succeed
        await Promise.all([
          d1RateLimitRecord(env.DB, `order_ip:${clientIp}`, RATE_LIMIT_WINDOW_15M_MS, 10),
          d1RateLimitRecord(env.DB, `order_phone:${phoneClean}`, RATE_LIMIT_WINDOW_15M_MS, 4),
        ]);
        invalidateLiveWalletCache(env.DB);

        if (stockUpdateStmts.length > 0) {
          await invalidateProductsCache(env.DB, url.origin);
        }

        const slotText =
          deliverySlot === 'urgent' ? 'Urgent Express' : deliverySlot === 'evening' ? 'Evening' : 'Morning';
        const adminOrderPush = dispatchPushToTargets(
          env.DB,
          env,
          { role: 'admin' },
          {
            title: `New Tokra Order #${orderNumber}`,
            body: `${customerName} · Rs ${Math.round(total).toLocaleString()} · ${slotText}`,
            url: '/admin',
            tag: `order-${orderNumber}`,
          }
        ).catch(() => undefined);
        if (ctx?.waitUntil) {
          ctx.waitUntil(adminOrderPush);
        } else {
          void adminOrderPush;
        }

        return jsonResponse(responsePayload, 201);
      } finally {
        if (idempotencyClaimed && !idempotencyCompleted) {
          await releaseIdempotencyClaim();
        }
      }
    }

    // Guest / Public Order Tracking by Order Number + Phone (searches both active & archived orders, masked PII/GPS)
    if (path === '/api/orders/track' && method === 'POST') {
      const clientIp = resolveClientIp(request, env);
      if (!orderTrackIpLimiter.allow(`track:${clientIp}`)) {
        return errorResponse('Too many lookup requests. Please wait a moment.', 429);
      }
      const body = await readJsonBody<{ orderNumber?: string; phone?: string }>(request, AUTH_JSON_MAX_BYTES);
      const orderNumRaw = String(body?.orderNumber ?? '').trim().replace(/^#/, '');
      const phoneClean = normalizePakistaniPhone(String(body?.phone ?? ''));
      if (!orderNumRaw || orderNumRaw.length > 40) {
        return errorResponse('Please enter a valid order number (e.g. TK-1223-0001).', 400);
      }
      if (!PHONE_REGEX.test(phoneClean)) {
        return errorResponse('Please enter the 11-digit phone number used for this order.', 400);
      }
      const phone92 = sanitizePhone(phoneClean) || phoneClean;
      const upperOrderNum = orderNumRaw.toUpperCase();

      const candidateRows = await env.DB.prepare(
        `SELECT * FROM orders
         WHERE order_number IN (?, ?, ?, ?)
         LIMIT 5`
      )
        .bind(orderNumRaw, upperOrderNum, `#${orderNumRaw}`, `#${upperOrderNum}`)
        .all<Record<string, unknown>>();
      const matchedActive = (candidateRows.results ?? []).find((r) => {
        const ph = normalizePakistaniPhone(String(r.customer_phone ?? ''));
        return ph === phoneClean || sanitizePhone(ph) === phone92;
      });
      if (matchedActive) {
        return jsonResponse({
          order: { ...mapPublicOrderRow(matchedActive), houseNo: '' },
          isArchived: false,
        });
      }

      const archiveRes = await env.DB.prepare(
        'SELECT compressed_payload FROM archived_orders ORDER BY date_key DESC LIMIT 60'
      ).all<{ compressed_payload: string }>();
      const targetNumLower = orderNumRaw.toLowerCase();
      for (const aRow of archiveRes.results ?? []) {
        if (!aRow.compressed_payload.toLowerCase().includes(targetNumLower)) continue;
        try {
          const items = JSON.parse(aRow.compressed_payload) as CompactArchivedOrder[];
          const found = items.find((o) => {
            const num = String(o.n || '').replace(/^#/, '').toLowerCase();
            const ph = normalizePakistaniPhone(String(o.cp || ''));
            return num === targetNumLower && (ph === phoneClean || sanitizePhone(ph) === phone92);
          });
          if (found) {
            return jsonResponse({
              order: { ...mapPublicOrderObject(expandArchivedOrder(found)), houseNo: '' },
              isArchived: true,
            });
          }
        } catch {
          // ignore malformed archive row
        }
      }
      return errorResponse('No matching order found for that order number and phone number.', 404);
    }

    // Buyer Order Cancellation Request (flags order as cancel_requested=1 until Admin approves or keeps)
    if (path === '/api/orders/cancel-request' && method === 'POST') {
      const clientIp = resolveClientIp(request, env);
      if (!orderTrackIpLimiter.allow(`cancelreq:${clientIp}`)) {
        return errorResponse('Too many cancellation requests. Please wait a moment.', 429);
      }
      const body = await readJsonBody<{
        orderId?: string;
        orderNumber?: string;
        phone?: string;
        reason?: string;
      }>(request, AUTH_JSON_MAX_BYTES);

      const reason = sanitizePlainText(body?.reason ?? '', 240);
      if (!reason || reason.length < 3) {
        return errorResponse('Please provide a valid reason for cancellation (at least 3 characters).', 400);
      }

      const authUser = await authenticateRequest(request, env).catch(() => null);
      const orderIdRaw = String(body?.orderId ?? '').trim();
      const orderNumRaw = String(body?.orderNumber ?? '').trim().replace(/^#/, '');
      const phoneClean = normalizePakistaniPhone(String(body?.phone ?? ''));

      let orderRow: Record<string, unknown> | null = null;
      if (orderIdRaw && ORDER_ID_REGEX.test(orderIdRaw)) {
        orderRow = await env.DB.prepare('SELECT * FROM orders WHERE id = ? LIMIT 1')
          .bind(orderIdRaw)
          .first<Record<string, unknown>>();
      } else if (orderNumRaw && orderNumRaw.length <= 40) {
        const upperNum = orderNumRaw.toUpperCase();
        const cand = await env.DB.prepare(
          'SELECT * FROM orders WHERE order_number IN (?, ?, ?, ?) LIMIT 5'
        )
          .bind(orderNumRaw, upperNum, `#${orderNumRaw}`, `#${upperNum}`)
          .all<Record<string, unknown>>();
        orderRow = (cand.results ?? []).find((r) => {
          if (authUser && authUser.role === 'customer' && String(r.customer_id ?? '') === authUser.uid) {
            return true;
          }
          if (PHONE_REGEX.test(phoneClean)) {
            const ph = normalizePakistaniPhone(String(r.customer_phone ?? ''));
            return ph === phoneClean || sanitizePhone(ph) === sanitizePhone(phoneClean);
          }
          return false;
        }) ?? null;
      }

      if (!orderRow) {
        return errorResponse('Active order not found.', 404);
      }

      // Verify caller owns this order (authenticated customer OR matching phone number)
      const rowCustomerId = String(orderRow.customer_id ?? '');
      const rowPhoneNorm = normalizePakistaniPhone(String(orderRow.customer_phone ?? ''));
      const ownsByAuth = Boolean(authUser && authUser.role === 'customer' && rowCustomerId && rowCustomerId === authUser.uid);
      const ownsByPhone = Boolean(
        PHONE_REGEX.test(phoneClean) &&
          (rowPhoneNorm === phoneClean || sanitizePhone(rowPhoneNorm) === sanitizePhone(phoneClean))
      );
      if (!ownsByAuth && !ownsByPhone) {
        return errorResponse('Please verify with the phone number used to place this order.', 403);
      }

      const curStatus = String(orderRow.status ?? 'pending');
      if (curStatus === 'delivered' || curStatus === 'cancelled' || curStatus === 'failed') {
        return errorResponse(`Cannot request cancellation for an order that is already ${curStatus}.`, 409);
      }

      await env.DB.prepare(
        `UPDATE orders
         SET cancel_requested = 1,
             cancel_reason = ?,
             cancel_requested_at = datetime('now'),
             updated_at = datetime('now')
         WHERE id = ? AND status IN ('pending', 'confirmed')`
      )
        .bind(reason, String(orderRow.id))
        .run();

      const updatedRow = await env.DB.prepare('SELECT * FROM orders WHERE id = ? LIMIT 1')
        .bind(String(orderRow.id))
        .first<Record<string, unknown>>();

      const cancelOrderNum = String(orderRow.order_number || orderRow.id);
      const cancelCustName = String(orderRow.customer_name || 'Customer').slice(0, 60);
      const cancelPush = dispatchPushToTargets(
        env.DB,
        env,
        { role: 'admin' },
        {
          title: `Cancel Request · #${cancelOrderNum}`,
          body: `${cancelCustName}: ${reason.slice(0, 120)}`,
          url: '/admin',
          tag: `cancel-${cancelOrderNum}`,
        }
      ).catch(() => undefined);
      if (ctx?.waitUntil) {
        ctx.waitUntil(cancelPush);
      } else {
        void cancelPush;
      }

      return jsonResponse({
        ok: true,
        order: updatedRow ? { ...mapPublicOrderRow(updatedRow), houseNo: '' } : null,
      });
    }

    if (path.startsWith('/api/orders/') && method === 'GET') {
      const clientIp = resolveClientIp(request, env);
      if (!orderLookupIpLimiter.allow(`lookup:${clientIp}`)) {
        return errorResponse('Too many lookup requests. Please wait a moment.', 429);
      }
      const orderId = safeDecodePathParam(path.slice('/api/orders/'.length));
      if (!orderId || !ORDER_ID_REGEX.test(orderId)) {
        return errorResponse('Invalid order ID', 400);
      }
      const viewer = await authenticateRequest(request, env).catch(() => null);
      const row = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
      if (row) {
        const fullMapped = mapOrderRow(row);
        const publicOrder = mapPublicOrderObject(fullMapped);
        return jsonResponse({
          order: canViewFullOrderAddress(viewer, fullMapped) ? publicOrder : { ...publicOrder, houseNo: '' },
        });
      }
      // Fallback lookup in recent archived_orders (last 30 days)
      const archiveRes = await env.DB.prepare(
        'SELECT compressed_payload FROM archived_orders ORDER BY date_key DESC LIMIT 30'
      ).all<{ compressed_payload: string }>();
      for (const aRow of archiveRes.results ?? []) {
        if (!aRow.compressed_payload.includes(orderId)) continue;
        try {
          const items = JSON.parse(aRow.compressed_payload) as CompactArchivedOrder[];
          const found = items.find((o) => o.id === orderId);
          if (found) {
            const expanded = expandArchivedOrder(found);
            const publicOrder = mapPublicOrderObject(expanded);
            return jsonResponse({
              order: canViewFullOrderAddress(viewer, expanded) ? publicOrder : { ...publicOrder, houseNo: '' },
            });
          }
        } catch {
          // Ignore malformed row
        }
      }
      return errorResponse('Order not found', 404);
    }

    // ---------- RIDER PROTECTED ROUTES ----------

    if (path.startsWith('/api/rider/')) {
      const user = await authenticateRequest(request, env);
      if (!user) {
        return unauthorizedResponse('Rider authentication required');
      }
      if (user.role !== 'rider') {
        return errorResponse('Rider access required', 403);
      }

      if (path === '/api/rider/orders' && method === 'GET') {
        const res = await env.DB.prepare(
          `SELECT * FROM (
             SELECT * FROM orders
             WHERE rider_id = ? AND status IN ('pending', 'confirmed')
             UNION ALL
             SELECT * FROM (
               SELECT * FROM orders
               WHERE rider_id = ?
                 AND status IN ('delivered', 'failed')
                 AND created_at >= datetime('now', '-3 days')
                 AND date_key >= date('now', '-2 days')
               ORDER BY created_at DESC
               LIMIT 40
             )
           )
           ORDER BY CASE WHEN status IN ('delivered', 'failed') THEN 1 ELSE 0 END ASC, is_urgent DESC, created_at DESC
           LIMIT 80`
        )
          .bind(user.uid, user.uid)
          .all();
        return jsonResponse({ orders: (res.results ?? []).map(mapOrderRow) });
      }

      if (path === '/api/rider/settlements' && method === 'GET') {
        const [unsettledRes, settlementsRes] = await Promise.all([
          env.DB.prepare(
            `SELECT id, order_number, customer_name, total, date_key
             FROM orders
             WHERE rider_id = ?
               AND status = 'delivered'
               AND payment_collected_method = 'cash'
               AND rider_settled_at IS NULL
             ORDER BY created_at DESC
             LIMIT 100`
          )
            .bind(user.uid)
            .all<{ id: string; order_number: string; customer_name: string; total: number; date_key: string }>(),
          env.DB.prepare(
            `SELECT * FROM rider_cash_settlements WHERE rider_id = ? ORDER BY created_at DESC LIMIT 30`
          )
            .bind(user.uid)
            .all<Record<string, unknown>>(),
        ]);

        const unsettledOrders = (unsettledRes.results ?? []).map((r) => ({
          id: String(r.id),
          orderNumber: String(r.order_number),
          customerName: String(r.customer_name),
          total: Number(r.total ?? 0),
          dateKey: String(r.date_key),
        }));
        const unsettledCashTotal = unsettledOrders.reduce((s, o) => s + Math.round(o.total), 0);
        const settlements: RiderCashSettlement[] = (settlementsRes.results ?? []).map((r) => {
          let orderIds: string[] = [];
          try {
            orderIds = JSON.parse(String(r.order_ids_json ?? '[]')) as string[];
          } catch {
            orderIds = [];
          }
          return {
            id: String(r.id),
            riderId: String(r.rider_id),
            riderName: String(r.rider_name ?? ''),
            amount: Number(r.amount ?? 0),
            dateKey: String(r.date_key ?? ''),
            orderIds,
            note: String(r.note ?? ''),
            settledBy: String(r.settled_by ?? ''),
            createdAt: r.created_at ? String(r.created_at) : undefined,
          };
        });

        return jsonResponse({ unsettledCashTotal, unsettledOrders, settlements });
      }

      // Rider Failed Delivery status update
      const failedDeliveryMatch = path.match(/^\/api\/rider\/orders\/([^/]+)\/failed-delivery$/);
      if (failedDeliveryMatch && method === 'PATCH') {
        const orderId = decodeURIComponent(failedDeliveryMatch[1]);
        const body = await readJsonBody<{ reason?: string }>(request, AUTH_JSON_MAX_BYTES);
        const reason = sanitizePlainText(body?.reason ?? '', 200);
        if (!reason || reason.length < 3) {
          return errorResponse('Please provide a reason for the failed delivery.', 400);
        }

        const orderRow = await env.DB.prepare(
          "SELECT * FROM orders WHERE id = ? AND rider_id = ? AND status NOT IN ('delivered', 'cancelled') LIMIT 1"
        )
          .bind(orderId, user.uid)
          .first<Record<string, unknown>>();
        if (!orderRow) {
          return errorResponse('Active order not found or not assigned to you.', 404);
        }

        await env.DB.batch([
          env.DB.prepare(
            `UPDATE orders
             SET status = 'failed',
                 failed_reason = ?,
                 updated_at = datetime('now')
             WHERE id = ? AND rider_id = ? AND status NOT IN ('delivered', 'cancelled')`
          ).bind(reason, orderId, user.uid),
          buildDeleteCashbookStmt(env.DB, `order_${orderId}`),
          env.DB.prepare('DELETE FROM customer_credit WHERE id = ?').bind(`cc_ord_${orderId}`),
        ]);
        invalidateLiveWalletCache(env.DB);

        return jsonResponse({ ok: true, status: 'failed', failedReason: reason });
      }

      // Rider 3-Option Delivery Completion (Naqad Cash | Online/Bank Account | Udhaar)
      const completeDeliveryMatch = path.match(/^\/api\/rider\/orders\/([^/]+)\/complete-delivery$/);
      if (completeDeliveryMatch && method === 'PATCH') {
        const orderId = decodeURIComponent(completeDeliveryMatch[1]);
        const body = await readJsonBody<{
          method?: PaymentCollectedMethod;
          note?: string;
          transactionId?: string;
        }>(request, AUTH_JSON_MAX_BYTES);
        const collectedMethod = normalizePaymentCollectedMethod(body?.method);
        if (!collectedMethod) {
          return errorResponse('Valid payment collection method (cash, online_bank, or udhaar) is required');
        }
        const collectedNote = sanitizePlainText(body?.note || '', 200);
        const verifiedTxnId = sanitizePlainText(body?.transactionId || '', 64);

        const orderRow = await env.DB.prepare(
          "SELECT * FROM orders WHERE id = ? AND rider_id = ? AND status != 'cancelled' LIMIT 1"
        )
          .bind(orderId, user.uid)
          .first<Record<string, unknown>>();
        if (!orderRow) {
          return errorResponse('Order not found, cancelled, or not assigned to you', 404);
        }
        if (orderRow.status === 'delivered' && orderRow.rider_settled_at) {
          return errorResponse('This delivery has already been settled with admin and cannot be modified.', 409);
        }
        const order = mapOrderRow(orderRow);

        if (collectedMethod === 'udhaar') {
          const creditId = `cc_ord_${order.id}`;
          const creditNote = collectedNote
            ? `Online Order #${order.orderNumber} · ${collectedNote}`
            : `Online Order #${order.orderNumber}`;
          const creditDateKey = isValidDateKey(order.dateKey) ? order.dateKey : getTodayDateKey();

          await env.DB.batch([
            env.DB.prepare(
              `UPDATE orders
               SET status = 'delivered',
                   payment_status = 'credit',
                   payment_method = 'Credit / Udhaar',
                   payment_collected_method = 'udhaar',
                   payment_collected_note = ?,
                   failed_reason = '',
                   updated_at = datetime('now')
               WHERE id = ? AND rider_id = ? AND status != 'cancelled' AND rider_settled_at IS NULL`
            ).bind(collectedNote, order.id, user.uid),
            env.DB.prepare(
              `INSERT INTO customer_credit (
                 id, customer_name, customer_phone, channel, order_id,
                 amount_due, amount_paid, balance, note, date_key, updated_at
               ) VALUES (?, ?, ?, 'online', ?, ?, 0, ?, ?, ?, datetime('now'))
               ON CONFLICT(id) DO UPDATE SET
                 customer_name = excluded.customer_name,
                 customer_phone = excluded.customer_phone,
                 channel = 'online',
                 order_id = excluded.order_id,
                 amount_due = excluded.amount_due,
                 balance = MAX(0, excluded.amount_due - customer_credit.amount_paid),
                 note = excluded.note,
                 updated_at = datetime('now')`
            ).bind(
              creditId,
              order.customerName.trim().slice(0, 100),
              order.customerPhone.trim().slice(0, 32),
              order.id,
              order.total,
              order.total,
              creditNote.slice(0, 300),
              creditDateKey
            ),
            buildDeleteCashbookStmt(env.DB, `order_${order.id}`),
          ]);
          invalidateLiveWalletCache(env.DB);
          return jsonResponse({ ok: true, paymentCollectedMethod: 'udhaar', creditId });
        }

        const cbMode: PaymentChannel = collectedMethod === 'online_bank' ? 'bank' : 'cash';
        const cbDateKey = isValidDateKey(order.dateKey) ? order.dateKey : getTodayDateKey();
        const finalTxnId =
          collectedMethod === 'online_bank' ? verifiedTxnId || order.transactionId || '' : order.transactionId || '';
        const finalNote =
          collectedMethod === 'online_bank' && finalTxnId
            ? [collectedNote, `Txn: ${finalTxnId}`].filter(Boolean).join(' · ')
            : collectedNote;

        await env.DB.batch([
          env.DB.prepare(
            `UPDATE orders
             SET status = 'delivered',
                 payment_status = 'paid',
                 payment_collected_method = ?,
                 payment_collected_note = ?,
                 transaction_id = ?,
                 failed_reason = '',
                 updated_at = datetime('now')
             WHERE id = ? AND rider_id = ? AND status != 'cancelled' AND rider_settled_at IS NULL`
          ).bind(collectedMethod, finalNote, finalTxnId, order.id, user.uid),
          env.DB.prepare('DELETE FROM customer_credit WHERE id = ? AND amount_paid <= 0').bind(`cc_ord_${order.id}`),
          buildUpsertCashbookStmt(env.DB, {
            refId: `order_${order.id}`,
            dateKey: cbDateKey,
            direction: 'in',
            amount: order.total,
            paymentMode: cbMode,
            category: 'online_order',
            sourceType: 'order',
            sourceId: order.id,
            partyName: order.customerName,
            note: finalNote
              ? `Online Order #${order.orderNumber} · ${finalNote}`
              : `Online Order #${order.orderNumber}`,
          }),
        ]);
        invalidateLiveWalletCache(env.DB);

        return jsonResponse({ ok: true, paymentCollectedMethod: collectedMethod, transactionId: finalTxnId });
      }

      const deliveredMatch = path.match(/^\/api\/rider\/orders\/([^/]+)\/delivered$/);
      if (deliveredMatch && method === 'PATCH') {
        const orderId = decodeURIComponent(deliveredMatch[1]);
        const orderRow = await env.DB.prepare(
          "SELECT * FROM orders WHERE id = ? AND rider_id = ? AND status != 'cancelled' LIMIT 1"
        )
          .bind(orderId, user.uid)
          .first<Record<string, unknown>>();
        if (!orderRow) {
          return errorResponse('Order not found, cancelled, or not assigned to you', 404);
        }
        const order = mapOrderRow(orderRow);
        const stmts: D1PreparedStatementLike[] = [
          env.DB.prepare(
            "UPDATE orders SET status = 'delivered', updated_at = datetime('now') WHERE id = ? AND rider_id = ? AND status != 'cancelled'"
          ).bind(orderId, user.uid),
        ];
        if (order.paymentStatus === 'paid') {
          const cbMode: PaymentChannel =
            order.paymentCollectedMethod === 'online_bank' || order.paymentMethod === 'online_on_delivery'
              ? 'bank'
              : 'cash';
          stmts.push(
            buildUpsertCashbookStmt(env.DB, {
              refId: `order_${order.id}`,
              dateKey: isValidDateKey(order.dateKey) ? order.dateKey : getTodayDateKey(),
              direction: 'in',
              amount: order.total,
              paymentMode: cbMode,
              category: 'online_order',
              sourceType: 'order',
              sourceId: order.id,
              partyName: order.customerName,
              note: `Online Order #${order.orderNumber}`,
            })
          );
        }
        await env.DB.batch(stmts);
        invalidateLiveWalletCache(env.DB);
        return jsonResponse({ ok: true });
      }

      const paymentReceivedMatch = path.match(/^\/api\/rider\/orders\/([^/]+)\/payment-received$/);
      if (paymentReceivedMatch && method === 'PATCH') {
        const orderId = decodeURIComponent(paymentReceivedMatch[1]);
        const orderRow = await env.DB.prepare(
          "SELECT * FROM orders WHERE id = ? AND rider_id = ? AND status != 'cancelled' LIMIT 1"
        )
          .bind(orderId, user.uid)
          .first<Record<string, unknown>>();
        if (!orderRow) {
          return errorResponse('Order not found, cancelled, or not assigned to you', 404);
        }
        if (orderRow.status === 'delivered' && orderRow.rider_settled_at) {
          return errorResponse('This delivery has already been settled with admin and cannot be modified.', 409);
        }
        const order = mapOrderRow(orderRow);
        const resolvedMethod: PaymentCollectedMethod =
          order.paymentCollectedMethod ||
          (order.paymentMethod === 'online_on_delivery' ? 'online_bank' : 'cash');
        const cbMode: PaymentChannel = resolvedMethod === 'online_bank' ? 'bank' : 'cash';
        await env.DB.batch([
          env.DB.prepare(
            `UPDATE orders
             SET payment_status = 'paid',
                 payment_collected_method = ?,
                 updated_at = datetime('now')
             WHERE id = ? AND rider_id = ? AND status != 'cancelled' AND rider_settled_at IS NULL`
          ).bind(resolvedMethod, orderId, user.uid),
          env.DB.prepare('DELETE FROM customer_credit WHERE id = ? AND amount_paid <= 0').bind(`cc_ord_${order.id}`),
          buildUpsertCashbookStmt(env.DB, {
            refId: `order_${order.id}`,
            dateKey: isValidDateKey(order.dateKey) ? order.dateKey : getTodayDateKey(),
            direction: 'in',
            amount: order.total,
            paymentMode: cbMode,
            category: 'online_order',
            sourceType: 'order',
            sourceId: order.id,
            partyName: order.customerName,
            note: `Online Order #${order.orderNumber}`,
          }),
        ]);
        invalidateLiveWalletCache(env.DB);
        return jsonResponse({ ok: true });
      }

      // Rider Credit / Udhaar Delivery (Hidden from customers; auto-creates idempotent Customer Udhaar entry)
      const creditDeliveredMatch = path.match(/^\/api\/rider\/orders\/([^/]+)\/credit-delivered$/);
      if (creditDeliveredMatch && method === 'PATCH') {
        const orderId = decodeURIComponent(creditDeliveredMatch[1]);
        const orderRow = await env.DB.prepare(
          "SELECT * FROM orders WHERE id = ? AND rider_id = ? AND status != 'cancelled' LIMIT 1"
        )
          .bind(orderId, user.uid)
          .first<Record<string, unknown>>();
        if (!orderRow) {
          return errorResponse('Order not found, cancelled, or not assigned to you', 404);
        }
        if (orderRow.status === 'delivered' && orderRow.rider_settled_at) {
          return errorResponse('This delivery has already been settled with admin and cannot be modified.', 409);
        }
        const order = mapOrderRow(orderRow);
        const creditId = `cc_ord_${order.id}`;
        const creditNote = `Online Order #${order.orderNumber}`;
        const creditDateKey = isValidDateKey(order.dateKey) ? order.dateKey : getTodayDateKey();

        await env.DB.batch([
          env.DB.prepare(
            "UPDATE orders SET status = 'delivered', payment_status = 'credit', payment_method = 'Credit / Udhaar', payment_collected_method = 'udhaar', updated_at = datetime('now') WHERE id = ? AND rider_id = ? AND status != 'cancelled' AND rider_settled_at IS NULL"
          ).bind(order.id, user.uid),
          env.DB.prepare(
            `INSERT INTO customer_credit (
               id, customer_name, customer_phone, channel, order_id,
               amount_due, amount_paid, balance, note, date_key, updated_at
             ) VALUES (?, ?, ?, 'online', ?, ?, 0, ?, ?, ?, datetime('now'))
             ON CONFLICT(id) DO UPDATE SET
               customer_name = excluded.customer_name,
               customer_phone = excluded.customer_phone,
               channel = 'online',
               order_id = excluded.order_id,
               amount_due = excluded.amount_due,
               balance = MAX(0, excluded.amount_due - customer_credit.amount_paid),
               note = excluded.note,
               updated_at = datetime('now')`
          ).bind(
            creditId,
            order.customerName.trim().slice(0, 100),
            order.customerPhone.trim().slice(0, 32),
            order.id,
            order.total,
            order.total,
            creditNote.slice(0, 300),
            creditDateKey
          ),
          buildDeleteCashbookStmt(env.DB, `order_${order.id}`),
        ]);
        invalidateLiveWalletCache(env.DB);

        return jsonResponse({ ok: true, creditId });
      }

      return errorResponse('Not found', 404);
    }

    // ---------- ADMIN PROTECTED ROUTES ----------

    if (path.startsWith('/api/admin/')) {
      const user = await authenticateRequest(request, env);
      if (!user) {
        return unauthorizedResponse('Admin authentication required');
      }
      if (user.role !== 'admin') {
        return errorResponse('Admin access required', 403);
      }

      // Read-only Admin Activity / Audit Log viewer
      if (path === '/api/admin/audit-log' && method === 'GET') {
        const limitVal = parseBoundedInt(url.searchParams.get('limit'), 80, 1, 200);
        const entityType = url.searchParams.get('entityType')?.trim() || '';
        const logs = await listAuditLogs(env.DB, { limit: limitVal, entityType });
        return jsonResponse({ logs });
      }

      // Strictly Read-Only Watchdog Site Health, Performance, Uptime & Security Report + Test Dispatcher
      if (path === '/api/admin/watchdog-report' && method === 'GET') {
        const forceFresh = url.searchParams.get('fresh') === '1';
        const report = await compileWatchdogReport(env, {
          forceFreshUptime: forceFresh,
        });
        return jsonResponse(report);
      }

      if (path === '/api/admin/watchdog-report/send' && method === 'POST') {
        const clientIp = resolveClientIp(request, env);
        if (!watchdogManualSendLimiter.allow(`wdsend:${user.uid}:${clientIp}`)) {
          return errorResponse('Report was just sent. Please wait a few minutes before sending again.', 429);
        }
        const { report, delivery } = await runDailyWatchdogReport(env, 'manual_test');
        return jsonResponse({ ok: true, delivery, report });
      }

      if (path === '/api/admin/security-controls' && method === 'GET') {
        const row = await env.DB.prepare(
          'SELECT turnstile_enabled, rate_limit_enabled, maintenance_mode, maintenance_message FROM business_settings WHERE id = ? LIMIT 1'
        )
          .bind('business')
          .first<Record<string, unknown>>()
          .catch(() => null);
        return jsonResponse({
          turnstileEnabled: isProductionRuntime(request, env)
            ? true
            : row?.turnstile_enabled == null
            ? true
            : Boolean(row.turnstile_enabled),
          rateLimitEnabled: row?.rate_limit_enabled == null ? true : Boolean(row.rate_limit_enabled),
          maintenanceMode: Boolean(row?.maintenance_mode),
          maintenanceMessage:
            String(row?.maintenance_message ?? '').trim() ||
            'Tokra is temporarily paused for maintenance. Please try again shortly.',
        });
      }

      if (path === '/api/admin/security-controls' && method === 'PUT') {
        const body = await readJsonBody<{
          turnstileEnabled?: boolean;
          rateLimitEnabled?: boolean;
          maintenanceMode?: boolean;
          maintenanceMessage?: string;
        }>(request, AUTH_JSON_MAX_BYTES);
        if (!body) return errorResponse('Invalid security controls payload.', 400);

        if (body.turnstileEnabled === false && isProductionRuntime(request, env)) {
          return errorResponse('Turnstile bot protection cannot be disabled in production.', 400);
        }

        const existing = await env.DB.prepare(
          'SELECT turnstile_enabled, rate_limit_enabled, maintenance_mode, maintenance_message FROM business_settings WHERE id = ? LIMIT 1'
        )
          .bind('business')
          .first<Record<string, unknown>>()
          .catch(() => null);

        const nextTurnstile = isProductionRuntime(request, env)
          ? true
          : body.turnstileEnabled !== undefined
          ? Boolean(body.turnstileEnabled)
          : existing?.turnstile_enabled == null
          ? true
          : Boolean(existing.turnstile_enabled);
        const nextRateLimit =
          body.rateLimitEnabled !== undefined
            ? Boolean(body.rateLimitEnabled)
            : existing?.rate_limit_enabled == null
            ? true
            : Boolean(existing.rate_limit_enabled);
        const nextMaintenance =
          body.maintenanceMode !== undefined
            ? Boolean(body.maintenanceMode)
            : Boolean(existing?.maintenance_mode);
        const nextMessage =
          body.maintenanceMessage !== undefined
            ? sanitizePlainText(body.maintenanceMessage, 240) ||
              'Tokra is temporarily paused for maintenance. Please try again shortly.'
            : String(existing?.maintenance_message ?? '').trim() ||
              'Tokra is temporarily paused for maintenance. Please try again shortly.';

        await env.DB.prepare(
          `INSERT INTO business_settings (id, turnstile_enabled, rate_limit_enabled, maintenance_mode, maintenance_message, updated_at)
           VALUES ('business', ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(id) DO UPDATE SET
             turnstile_enabled = excluded.turnstile_enabled,
             rate_limit_enabled = excluded.rate_limit_enabled,
             maintenance_mode = excluded.maintenance_mode,
             maintenance_message = excluded.maintenance_message,
             updated_at = datetime('now')`
        )
          .bind(nextTurnstile ? 1 : 0, nextRateLimit ? 1 : 0, nextMaintenance ? 1 : 0, nextMessage)
          .run();

        await invalidateSettingsCache(env.DB, url.origin);
        await recordAuditLog(env.DB, {
          actorId: user.username || user.uid,
          actorRole: 'admin',
          action: 'security_controls_update',
          entityType: 'security_controls',
          entityId: 'main',
          details: {
            turnstileEnabled: nextTurnstile,
            rateLimitEnabled: nextRateLimit,
            maintenanceMode: nextMaintenance,
          },
        });

        return jsonResponse({
          ok: true,
          controls: {
            turnstileEnabled: nextTurnstile,
            rateLimitEnabled: nextRateLimit,
            maintenanceMode: nextMaintenance,
            maintenanceMessage: nextMessage,
          },
        });
      }

      if (path === '/api/admin/sessions/revoke-all' && method === 'POST') {
        const credRow = await env.DB.prepare(
          'SELECT id, username, token_version FROM admin_credentials LIMIT 1'
        )
          .first<{ id: string; username: string; token_version?: number }>()
          .catch(() => null);

        const nextVersion = Math.max(1, Number(credRow?.token_version ?? 1)) + 1;
        const adminUsername = String(credRow?.username || user.username || env.ADMIN_USERNAME || 'admintokra');
        if (credRow?.id) {
          await env.DB.prepare(
            "UPDATE admin_credentials SET token_version = ?, updated_at = datetime('now') WHERE id = ?"
          )
            .bind(nextVersion, credRow.id)
            .run();
        } else if (env.ADMIN_PASSWORD) {
          const passwordHash = await hashPassword(env.ADMIN_PASSWORD);
          await env.DB.prepare(
            `INSERT INTO admin_credentials (id, username, email, password_hash, token_version, updated_at)
             VALUES ('primary', ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(id) DO UPDATE SET token_version = excluded.token_version, updated_at = datetime('now')`
          )
            .bind(adminUsername, adminUsername, passwordHash, nextVersion)
            .run();
        }
        const oldAuth = extractAuthToken(request);
        if (oldAuth?.token) {
          const safeExp = Math.min(Number(user.exp) || Date.now() + 3600_000, Date.now() + 86400_000);
          await revokeAuthToken(env.DB, oldAuth.token, safeExp);
        }

        const freshToken = await signAuthToken(
          {
            uid: 'admin',
            username: adminUsername,
            email: adminUsername,
            role: 'admin',
            exp: Date.now() + SESSION_TOKEN_TTL_MS,
            tv: nextVersion,
            jti: crypto.randomUUID(),
          },
          await getSigningSecret(request, env)
        );

        await recordAuditLog(env.DB, {
          actorId: adminUsername,
          actorRole: 'admin',
          action: 'admin_sessions_revoke_all',
          entityType: 'admin_account',
          entityId: 'primary',
          details: { nextTokenVersion: nextVersion },
        });

        return withSessionCookie(
          jsonResponse({
            ok: true,
            token: freshToken,
            user: { uid: 'admin', username: adminUsername, email: adminUsername, role: 'admin' },
            revokedOtherSessions: true,
          }),
          freshToken,
          SESSION_TOKEN_TTL_MS,
          request
        );
      }

      if (path === '/api/admin/watchdog-logs' && method === 'DELETE') {
        const deleted = await clearWatchdogSecurityLogs(env.DB);
        await recordAuditLog(env.DB, {
          actorId: user.username || user.uid,
          actorRole: 'admin',
          action: 'watchdog_logs_clear',
          entityType: 'security_logs',
          entityId: 'watchdog',
          details: { deletedCount: deleted },
        });
        return jsonResponse({ ok: true, deleted });
      }

      if (path === '/api/admin/watchdog-diagnostics' && method === 'POST') {
        const report = await compileWatchdogReport(env, { forceFreshUptime: true });
        return jsonResponse({
          ok: true,
          ranAt: new Date().toISOString(),
          report,
        });
      }

      // Refunds & Returns (modular Khata-integrated route handler)
      if (path === '/api/admin/refunds' || path.startsWith('/api/admin/refunds/')) {
        const refundRes = await handleAdminRefundRoutes(path, method, request, {
          db: env.DB,
          user,
          readJsonBody,
          jsonResponse,
          errorResponse,
          isValidDateKey,
          buildUpsertCashbookStmt,
          buildDeleteCashbookStmt,
          sanitizePlainText,
          adminJsonMaxBytes: ADMIN_JSON_MAX_BYTES,
          onWalletMutated: () => invalidateLiveWalletCache(env.DB),
        });
        if (refundRes) return refundRes;
      }

      let explicitAuditRecorded = false;
      const adminResponse = await (async (): Promise<Response> => {
      // Products CRUD
      if (path.startsWith('/api/admin/products/')) {
        const id = decodeURIComponent(path.slice('/api/admin/products/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Valid product ID required');

        if (method === 'PUT') {
          const body = await readJsonBody<Omit<Product, 'id' | 'updatedAt'>>(request, ADMIN_JSON_MAX_BYTES);
          const price = Number(body?.pricePerUnit);
          const nameEnClean = body?.nameEn?.trim() || '';
          const nameUrClean = body?.nameUr?.trim() || nameEnClean;
          if (
            !body ||
            !nameEnClean ||
            nameEnClean.length > 120 ||
            nameUrClean.length > 120 ||
            !Number.isFinite(price) ||
            price <= 0 ||
            price > 1_000_000
          ) {
            return errorResponse('Valid product name and positive price required');
          }
          const category = VALID_PRODUCT_CATEGORIES.has(body.category) ? body.category : 'everyday';
          const unit = VALID_PRODUCT_UNITS.has(body.unit) ? body.unit : 'kg';
          const sortOrder = Number.isFinite(Number(body.sortOrder))
            ? Math.min(10000, Math.max(0, Math.round(Number(body.sortOrder))))
            : 10;
          const showOnHome = body.showOnHome === false ? 0 : 1;
          let stockQty: number | null = null;
          if (body.stockQty !== undefined && body.stockQty !== null && String(body.stockQty).trim() !== '') {
            const parsedStock = Number(body.stockQty);
            if (!Number.isFinite(parsedStock) || parsedStock < 0 || parsedStock > 1_000_000) {
              return errorResponse('Available stock must be 0 or a positive number (leave blank for unlimited).', 400);
            }
            stockQty = Number(parsedStock.toFixed(3));
          }
          const effectiveInStock = stockQty !== null && stockQty <= 0 ? 0 : body.inStock ? 1 : 0;
          let img = String(body.imageUrl ?? '').trim();
          if (img.length > MAX_IMAGE_DATA_LEN) {
            return errorResponse('Product image is too large.');
          }
          if (!isSafeImageUrl(img)) {
            return errorResponse('Invalid image URL format (external URLs must use https://)');
          }
          const proxyImagePrefix = `/api/products/${encodeURIComponent(id)}/image`;
          const rawProxyPrefix = `/api/products/${id}/image`;
          if (img.startsWith(proxyImagePrefix) || img.startsWith(rawProxyPrefix)) {
            const existingProd = await env.DB.prepare('SELECT image_url FROM products WHERE id = ? LIMIT 1')
              .bind(id)
              .first<{ image_url?: string }>();
            if (existingProd?.image_url) {
              img = String(existingProd.image_url);
            }
          }
          const imageVersion = img.startsWith('data:image/') ? (await sha256Hex(img)).slice(0, 12) : '';
          await env.DB.prepare(
            `INSERT INTO products (id, name_en, name_ur, category, price_per_unit, unit, in_stock, stock_qty, show_on_home, image_url, image_version, sort_order, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(id) DO UPDATE SET
               name_en = excluded.name_en,
               name_ur = excluded.name_ur,
               category = excluded.category,
               price_per_unit = excluded.price_per_unit,
               unit = excluded.unit,
               in_stock = excluded.in_stock,
               stock_qty = excluded.stock_qty,
               show_on_home = excluded.show_on_home,
               image_url = excluded.image_url,
               image_version = excluded.image_version,
               sort_order = excluded.sort_order,
               updated_at = datetime('now')`
          )
            .bind(
              id,
              nameEnClean,
              nameUrClean,
              category,
              price,
              unit,
              effectiveInStock,
              stockQty,
              showOnHome,
              img,
              imageVersion,
              sortOrder
            )
            .run();
          await invalidateProductsCache(env.DB, url.origin);
          await recordAuditLog(env.DB, {
            actorId: user.username || user.uid,
            actorRole: user.role,
            action: 'product_upsert',
            entityType: 'product',
            entityId: id,
            details: {
              name: nameEnClean,
              pricePerUnit: price,
              unit,
              inStock: Boolean(effectiveInStock),
              stockQty,
            },
          });
          explicitAuditRecorded = true;
          return jsonResponse({ ok: true });
        }

        if (method === 'DELETE') {
          await env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id).run();
          await invalidateProductsCache(env.DB, url.origin);
          await recordAuditLog(env.DB, {
            actorId: user.username || user.uid,
            actorRole: user.role,
            action: 'product_delete',
            entityType: 'product',
            entityId: id,
          });
          explicitAuditRecorded = true;
          return jsonResponse({ ok: true });
        }
      }

      // Settings
      if (path === '/api/admin/settings' && method === 'PUT') {
        const body = await readJsonBody<Omit<BusinessSettings, 'updatedAt'>>(request, ADMIN_JSON_MAX_BYTES);
        if (!body) return errorResponse('Invalid settings payload');
        const onlineQr = String(body.onlineQrCode ?? '').trim();
        if (!isSafeImageUrl(onlineQr)) {
          return errorResponse('Invalid QR image URL');
        }
        if (onlineQr.length > 260_000) {
          return errorResponse('QR image is too large. Please upload a smaller or compressed QR image.');
        }

        const facebookUrl = String(body.facebookUrl ?? '').trim();
        const tiktokUrl = String(body.tiktokUrl ?? '').trim();
        if (!isSafeUrlOrEmpty(facebookUrl) || !isSafeUrlOrEmpty(tiktokUrl)) {
          return errorResponse('Social URLs must start with http:// or https://');
        }

        const onlineMode: OnlinePaymentMode = body.onlinePaymentMode === 'business' ? 'business' : 'personal';
        const onlineEnabled = body.onlinePaymentEnabled ? 1 : 0;
        const standardDeliveryFee = Number.isFinite(Number(body.standardDeliveryFee ?? body.deliveryFee))
          ? Math.max(0, Number(body.standardDeliveryFee ?? body.deliveryFee))
          : DEFAULT_SETTINGS.standardDeliveryFee;

        let nextCategoryAvailabilityJson: string;
        if (body.categoryAvailability && typeof body.categoryAvailability === 'object') {
          nextCategoryAvailabilityJson = JSON.stringify(normalizeCategoryAvailability(body.categoryAvailability));
        } else {
          const existingCatRow = await env.DB.prepare(
            'SELECT category_availability_json FROM business_settings WHERE id = ? LIMIT 1'
          )
            .bind('business')
            .first<{ category_availability_json?: string }>()
            .catch(() => null);
          nextCategoryAvailabilityJson = JSON.stringify(
            normalizeCategoryAvailability(existingCatRow?.category_availability_json)
          );
        }

        await env.DB.prepare(
          `INSERT INTO business_settings (
             id, business_name_en, business_name_ur, whatsapp_number, facebook_url, tiktok_url,
             delivery_fee, standard_delivery_fee, free_delivery_above, minimum_order_amount, urgent_delivery_fee,
             online_payment_enabled, online_payment_mode, online_account_name, online_account_number,
             online_business_name, online_qr_code, online_till_id, category_availability_json, updated_at
           ) VALUES ('business', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(id) DO UPDATE SET
             business_name_en = excluded.business_name_en,
             business_name_ur = excluded.business_name_ur,
             whatsapp_number = excluded.whatsapp_number,
             facebook_url = excluded.facebook_url,
             tiktok_url = excluded.tiktok_url,
             delivery_fee = excluded.delivery_fee,
             standard_delivery_fee = excluded.standard_delivery_fee,
             free_delivery_above = excluded.free_delivery_above,
             minimum_order_amount = excluded.minimum_order_amount,
             urgent_delivery_fee = excluded.urgent_delivery_fee,
             online_payment_enabled = excluded.online_payment_enabled,
             online_payment_mode = excluded.online_payment_mode,
             online_account_name = excluded.online_account_name,
             online_account_number = excluded.online_account_number,
             online_business_name = excluded.online_business_name,
             online_qr_code = excluded.online_qr_code,
             online_till_id = excluded.online_till_id,
             category_availability_json = excluded.category_availability_json,
             updated_at = datetime('now')`
        )
          .bind(
            String(body.businessNameEn || 'Tokra').trim().slice(0, 100),
            String(body.businessNameUr || 'ٹوکرہ').trim().slice(0, 100),
            String(body.whatsappNumber || '').trim().slice(0, 32),
            facebookUrl,
            tiktokUrl,
            standardDeliveryFee,
            standardDeliveryFee,
            Number.isFinite(Number(body.freeDeliveryAbove))
              ? Math.max(0, Number(body.freeDeliveryAbove))
              : DEFAULT_SETTINGS.freeDeliveryAbove,
            Number.isFinite(Number(body.minimumOrderAmount))
              ? Math.max(0, Number(body.minimumOrderAmount))
              : Number(DEFAULT_SETTINGS.minimumOrderAmount ?? 0),
            Number.isFinite(Number(body.urgentDeliveryFee))
              ? Math.max(0, Number(body.urgentDeliveryFee))
              : DEFAULT_SETTINGS.urgentDeliveryFee,
            onlineEnabled,
            onlineMode,
            String(body.onlineAccountName || '').trim().slice(0, 100),
            String(body.onlineAccountNumber || '').trim().slice(0, 40),
            String(body.onlineBusinessName || '').trim().slice(0, 100),
            onlineQr,
            String(body.onlineTillId || '').trim().slice(0, 50),
            nextCategoryAvailabilityJson
          )
          .run();
        await invalidateSettingsCache(env.DB, url.origin);
        return jsonResponse({ ok: true });
      }

      // Admin Rider Cash Settlement Tracking
      if (path === '/api/admin/rider-settlements' && method === 'GET') {
        const [unsettledRes, settlementsRes] = await Promise.all([
          env.DB.prepare(
            `SELECT id, order_number, rider_id, rider_name, customer_name, total, date_key
             FROM orders
             WHERE status = 'delivered'
               AND payment_collected_method = 'cash'
               AND rider_settled_at IS NULL
               AND COALESCE(rider_id, '') != ''
             ORDER BY created_at DESC
             LIMIT 300`
          ).all<{
            id: string;
            order_number: string;
            rider_id: string;
            rider_name: string;
            customer_name: string;
            total: number;
            date_key: string;
          }>(),
          env.DB.prepare('SELECT * FROM rider_cash_settlements ORDER BY created_at DESC LIMIT 60').all<
            Record<string, unknown>
          >(),
        ]);

        const byRider = new Map<
          string,
          { riderId: string; riderName: string; unsettledCashTotal: number; orderIds: string[]; orderCount: number }
        >();
        for (const r of unsettledRes.results ?? []) {
          const rid = String(r.rider_id);
          const existing = byRider.get(rid) || {
            riderId: rid,
            riderName: String(r.rider_name || ''),
            unsettledCashTotal: 0,
            orderIds: [],
            orderCount: 0,
          };
          existing.unsettledCashTotal += Math.round(Number(r.total ?? 0));
          existing.orderIds.push(String(r.id));
          existing.orderCount += 1;
          byRider.set(rid, existing);
        }

        const settlements: RiderCashSettlement[] = (settlementsRes.results ?? []).map((r) => {
          let orderIds: string[] = [];
          try {
            orderIds = JSON.parse(String(r.order_ids_json ?? '[]')) as string[];
          } catch {
            orderIds = [];
          }
          return {
            id: String(r.id),
            riderId: String(r.rider_id),
            riderName: String(r.rider_name ?? ''),
            amount: Number(r.amount ?? 0),
            dateKey: String(r.date_key ?? ''),
            orderIds,
            note: String(r.note ?? ''),
            settledBy: String(r.settled_by ?? ''),
            createdAt: r.created_at ? String(r.created_at) : undefined,
          };
        });

        return jsonResponse({
          unsettledByRider: Array.from(byRider.values()),
          settlements,
        });
      }

      if (path === '/api/admin/rider-settlements' && method === 'POST') {
        const body = await readJsonBody<{
          riderId?: string;
          note?: string;
          amount?: number;
          receivedIn?: 'cash' | 'bank';
          receivedBy?: string;
        }>(request, AUTH_JSON_MAX_BYTES);
        const riderId = String(body?.riderId ?? '').trim();
        const rawNote = sanitizePlainText(body?.note ?? '', 200);
        const receivedIn: 'cash' | 'bank' = body?.receivedIn === 'bank' ? 'bank' : 'cash';
        const receivedBy = sanitizePlainText(body?.receivedBy ?? '', 80) || user.username || user.uid;
        if (!riderId) {
          return errorResponse('riderId is required.', 400);
        }

        const settlementId = `rset_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
        const claimToken = `${new Date().toISOString()}|${settlementId}`;
        const claimRes = await env.DB.prepare(
          `UPDATE orders
           SET rider_settled_at = ?, updated_at = datetime('now')
           WHERE rider_id = ?
             AND status = 'delivered'
             AND payment_collected_method = 'cash'
             AND rider_settled_at IS NULL`
        )
          .bind(claimToken, riderId)
          .run();

        if (Number(claimRes.meta?.changes ?? 0) === 0) {
          return errorResponse('No unsettled cash deliveries found for this rider.', 400);
        }

        const claimedRows = await env.DB.prepare(
          `SELECT id, rider_name, total
           FROM orders
           WHERE rider_id = ? AND rider_settled_at = ?
           ORDER BY created_at ASC
           LIMIT 1000`
        )
          .bind(riderId, claimToken)
          .all<{ id: string; rider_name: string; total: number }>();

        const rows = claimedRows.results ?? [];
        if (rows.length === 0) {
          return errorResponse('No unsettled cash deliveries found for this rider.', 400);
        }

        const fullAmount = rows.reduce((s, r) => s + Math.round(Number(r.total ?? 0)), 0);
        const requestedAmt =
          body?.amount != null && Number.isFinite(Number(body.amount)) && Number(body.amount) > 0
            ? Math.round(Number(body.amount))
            : fullAmount;
        const totalAmount = Math.min(fullAmount, requestedAmt);
        const isPartial = totalAmount < fullAmount;

        // If partial settlement, only keep oldest orders covered by partial amount settled; release the rest
        let settledRows = rows;
        if (isPartial) {
          let running = 0;
          const keptIds: string[] = [];
          const releaseIds: string[] = [];
          for (const r of rows) {
            const ordTotal = Math.round(Number(r.total ?? 0));
            if (running + ordTotal <= totalAmount || keptIds.length === 0) {
              keptIds.push(String(r.id));
              running += ordTotal;
            } else {
              releaseIds.push(String(r.id));
            }
          }
          if (releaseIds.length > 0) {
            const ph = releaseIds.map(() => '?').join(',');
            await env.DB.prepare(
              `UPDATE orders SET rider_settled_at = NULL WHERE id IN (${ph}) AND rider_settled_at = ?`
            )
              .bind(...releaseIds, claimToken)
              .run();
          }
          settledRows = rows.filter((r) => keptIds.includes(String(r.id)));
        }

        const orderIds = settledRows.map((r) => String(r.id));
        const riderName = String(rows[0].rider_name || '');
        const dateKey = getTodayDateKey();
        const note = [
          rawNote,
          receivedIn === 'bank' ? 'Direct Bank Deposit' : '',
          isPartial ? `Partial (${totalAmount}/${fullAmount})` : '',
        ]
          .filter(Boolean)
          .join(' · ')
          .slice(0, 200);

        try {
          const stmts: D1PreparedStatementLike[] = [
            env.DB.prepare(
              `INSERT INTO rider_cash_settlements (id, rider_id, rider_name, amount, date_key, order_ids_json, note, settled_by, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
            ).bind(
              settlementId,
              riderId,
              riderName,
              totalAmount,
              dateKey,
              JSON.stringify(orderIds),
              note,
              receivedBy
            ),
          ];
          // If rider deposited cash directly into Business Bank Account, record an automatic Cash -> Bank transfer so Galla/Bank balances stay exact
          if (receivedIn === 'bank' && totalAmount > 0) {
            const btId = `bt_${settlementId}`;
            stmts.push(
              env.DB.prepare(
                `INSERT INTO bank_transfers (id, amount, date_key, note, created_at)
                 VALUES (?, ?, ?, ?, datetime('now'))`
              ).bind(btId, totalAmount, dateKey, `Rider COD Bank Deposit (${riderName})`)
            );
          }
          await env.DB.batch(stmts);
          invalidateLiveWalletCache(env.DB);
        } catch (err) {
          await env.DB.prepare('UPDATE orders SET rider_settled_at = NULL WHERE rider_id = ? AND rider_settled_at = ?')
            .bind(riderId, claimToken)
            .run();
          throw err;
        }

        await recordAuditLog(env.DB, {
          actorId: user.username || user.uid,
          actorRole: user.role,
          action: 'rider_cash_settle',
          entityType: 'rider_settlement',
          entityId: settlementId,
          details: { riderId, riderName, amount: totalAmount, receivedIn, orderCount: orderIds.length },
        });

        return jsonResponse(
          {
            ok: true,
            settlement: {
              id: settlementId,
              riderId,
              riderName,
              amount: totalAmount,
              receivedIn,
              dateKey,
              orderIds,
              note,
              settledBy: receivedBy,
            },
          },
          201
        );
      }

      // Admin-only Auto-Backup Webhook configuration & manual trigger (never exposed on public /api/settings)
      if (path === '/api/admin/backup/config' && method === 'GET') {
        const webhookUrl = await getSavedBackupWebhookUrl(env.DB);
        return jsonResponse({ webhookUrl });
      }

      if (path === '/api/admin/backup/config' && method === 'PUT') {
        const body = await readJsonBody<{ webhookUrl?: string }>(request, AUTH_JSON_MAX_BYTES);
        if (!body) return errorResponse('Invalid backup configuration payload', 400);
        const webhookUrl = String(body.webhookUrl ?? '').trim();
        if (webhookUrl && !isValidGoogleAppsScriptWebhookUrl(webhookUrl)) {
          return errorResponse(
            'Webhook URL must start with https://script.google.com/ or https://script.googleusercontent.com/',
            400
          );
        }
        await env.DB.prepare(
          `INSERT INTO business_settings (id, backup_webhook_url, updated_at)
           VALUES ('business', ?, datetime('now'))
           ON CONFLICT(id) DO UPDATE SET
             backup_webhook_url = excluded.backup_webhook_url,
             updated_at = datetime('now')`
        )
          .bind(webhookUrl)
          .run();
        return jsonResponse({ ok: true, webhookUrl });
      }

      if (path === '/api/admin/backup/send' && method === 'POST') {
        const targetUrl = await getSavedBackupWebhookUrl(env.DB);
        if (!targetUrl) {
          return errorResponse('Please enter and save a Google Apps Script Webhook URL first.', 400);
        }
        if (!isValidGoogleAppsScriptWebhookUrl(targetUrl)) {
          return errorResponse(
            'Webhook URL must start with https://script.google.com/ or https://script.googleusercontent.com/',
            400
          );
        }
        const result = await postBackupToWebhook(env.DB, targetUrl, 'manual');
        await env.DB.prepare(
          "UPDATE business_settings SET backup_last_sent_at = datetime('now') WHERE id = 'business'"
        )
          .run()
          .catch(() => {});
        return jsonResponse({ ok: true, ...result });
      }

      if (path === '/api/admin/backup/full' && method === 'GET') {
        const payload = await buildFullBackupPayload(env.DB, 'manual');
        return jsonResponse(payload);
      }

      // Orders management with incremental ?since=<iso_timestamp> polling
      if (path === '/api/admin/orders' && method === 'GET') {
        const dateKey = url.searchParams.get('dateKey')?.trim() || '';
        const status = url.searchParams.get('status')?.trim() || '';
        const sinceRaw = url.searchParams.get('since')?.trim() || '';
        const limitVal = parseBoundedInt(url.searchParams.get('limit'), 25, 1, 200);
        const offsetVal = parseBoundedInt(url.searchParams.get('offset'), 0, 0, 100_000);

        if (dateKey && !isValidDateKey(dateKey)) {
          return errorResponse('Invalid dateKey format (expected YYYY-MM-DD)', 400);
        }

        let sinceSqlTs: string | null = null;
        if (sinceRaw) {
          sinceSqlTs = normalizeSinceTimestamp(sinceRaw);
          if (!sinceSqlTs) {
            return errorResponse('Invalid since timestamp format (expected ISO-8601 timestamp)', 400);
          }
        }

        const clauses: string[] = [];
        const bindings: unknown[] = [];
        if (dateKey) {
          clauses.push('date_key = ?');
          bindings.push(dateKey);
        }
        if (status && status !== 'all') {
          if (!VALID_ORDER_STATUSES.has(status as OrderStatus)) {
            return errorResponse('Invalid order status filter', 400);
          }
          clauses.push('status = ?');
          bindings.push(status);
        }
        if (sinceSqlTs) {
          // Use >= to prevent skipping orders committed within the same SQLite 1-second timestamp boundary
          clauses.push('(updated_at >= ? OR created_at >= ?)');
          bindings.push(sinceSqlTs, sinceSqlTs);
        }

        const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
        const orderBySql = sinceSqlTs ? 'ORDER BY updated_at DESC, created_at DESC' : 'ORDER BY created_at DESC';
        const sql = `SELECT * FROM orders ${whereSql} ${orderBySql} LIMIT ? OFFSET ?`;
        const res = await env.DB.prepare(sql)
          .bind(...bindings, limitVal + 1, offsetVal)
          .all();

        const rows = res.results ?? [];
        const hasMore = rows.length > limitVal;
        const pageRows = hasMore ? rows.slice(0, limitVal) : rows;
        const serverTime = new Date().toISOString();

        return jsonResponse({
          orders: pageRows.map(mapOrderRow),
          hasMore,
          nextOffset: offsetVal + pageRows.length,
          serverTime,
          incremental: Boolean(sinceSqlTs),
        });
      }

      if (path === '/api/admin/orders/archive' && method === 'POST') {
        const result = await archiveOldOrders(env.DB);
        return jsonResponse({ ok: true, ...result });
      }

      if (path === '/api/admin/orders/archived' && method === 'GET') {
        const dateKey = url.searchParams.get('dateKey')?.trim() || '';
        if (dateKey) {
          if (!isValidDateKey(dateKey)) {
            return errorResponse('Invalid dateKey format (expected YYYY-MM-DD)', 400);
          }
          const row = await env.DB.prepare('SELECT * FROM archived_orders WHERE date_key = ? LIMIT 1')
            .bind(dateKey)
            .first<{
              date_key: string;
              compressed_payload: string;
              order_count: number;
              total_sales: number;
              archived_at: string;
            }>();
          if (!row) {
            return jsonResponse({ archive: null });
          }
          let orders: Order[] = [];
          try {
            const parsed = JSON.parse(row.compressed_payload) as CompactArchivedOrder[];
            orders = Array.isArray(parsed) ? parsed.map(expandArchivedOrder) : [];
          } catch {
            orders = [];
          }
          const archive: ArchivedOrdersDay = {
            dateKey: row.date_key,
            orderCount: Number(row.order_count ?? 0),
            totalSales: Number(row.total_sales ?? 0),
            archivedAt: row.archived_at,
            orders,
          };
          return jsonResponse({ archive });
        }

        const limitVal = parseBoundedInt(url.searchParams.get('limit'), 30, 1, 90);
        const res = await env.DB.prepare(
          'SELECT date_key, order_count, total_sales, archived_at FROM archived_orders ORDER BY date_key DESC LIMIT ?'
        )
          .bind(limitVal)
          .all<{
            date_key: string;
            order_count: number;
            total_sales: number;
            archived_at: string;
          }>();
        const archives: ArchivedOrdersDay[] = (res.results ?? []).map((r) => ({
          dateKey: String(r.date_key),
          orderCount: Number(r.order_count ?? 0),
          totalSales: Number(r.total_sales ?? 0),
          archivedAt: String(r.archived_at ?? ''),
        }));
        return jsonResponse({ archives });
      }

      if (path === '/api/admin/orders/active-riders' && method === 'GET') {
        const res = await env.DB.prepare(
          'SELECT uid, name, username, active FROM riders WHERE active = 1 ORDER BY name ASC'
        ).all<{ uid: string; name: string; username?: string; active: number }>();
        const riders = (res.results ?? []).map((r) => ({
          uid: String(r.uid),
          name: String(r.name),
          username: String(r.username ?? ''),
          active: Boolean(r.active),
        }));
        return jsonResponse({ riders });
      }

      if (path.startsWith('/api/admin/orders/') && method === 'PATCH') {
        const orderId = decodeURIComponent(path.slice('/api/admin/orders/'.length)).trim();
        if (!orderId || orderId.length > 100) {
          return errorResponse('Invalid order ID', 400);
        }
        const body = await readJsonBody<{
          status?: OrderStatus;
          riderId?: string;
          riderName?: string;
          paymentStatus?: PaymentStatus;
          cancelAction?: 'approve' | 'keep';
        }>(request, ADMIN_JSON_MAX_BYTES);
        if (!body) return errorResponse('Invalid update payload');

        if (body.cancelAction === 'approve') {
          body.status = 'cancelled';
        }

        const existingOrderForStats = await env.DB.prepare(
          'SELECT id, order_number, date_key, customer_name, status, customer_id, customer_phone, rider_id, total, items_json, payment_method, payment_status, payment_collected_method FROM orders WHERE id = ?'
        )
          .bind(orderId)
          .first<{
            id: string;
            order_number?: string;
            date_key?: string;
            customer_name?: string;
            status: string;
            customer_id?: string;
            customer_phone: string;
            rider_id?: string;
            total: number;
            items_json?: string;
            payment_method: string;
            payment_status: string;
            payment_collected_method?: string;
          }>();
        if (!existingOrderForStats) {
          return errorResponse('Order not found', 404);
        }

        const sets: string[] = ["updated_at = datetime('now')"];
        const vals: unknown[] = [];

        if (body.cancelAction === 'keep') {
          sets.push('cancel_requested = 0', "cancel_reason = ''", 'cancel_requested_at = NULL');
        } else if (body.cancelAction === 'approve') {
          sets.push('cancel_requested = 0');
        }

        if (body.status !== undefined) {
          if (!VALID_ORDER_STATUSES.has(body.status)) {
            return errorResponse('Invalid order status (allowed: pending, confirmed, delivered, failed, cancelled)', 400);
          }
          sets.push('status = ?');
          vals.push(body.status);
          if (body.status === 'cancelled') {
            sets.push('cancel_requested = 0');
          }
          if (existingOrderForStats.status === 'failed' && body.status !== 'failed') {
            sets.push("failed_reason = ''");
          }
        }
        if (body.riderId !== undefined) {
          const requestedRiderId = String(body.riderId).trim();
          if (requestedRiderId === '') {
            sets.push('rider_id = ?', 'rider_name = ?');
            vals.push('', '');
          } else {
            const riderRow = await env.DB.prepare('SELECT uid, name, active FROM riders WHERE uid = ?')
              .bind(requestedRiderId)
              .first<{ uid: string; name: string; active: number }>();
            if (!riderRow || !riderRow.active) {
              return errorResponse('Selected rider is invalid or disabled.', 400);
            }
            sets.push('rider_id = ?', 'rider_name = ?');
            vals.push(riderRow.uid, String(riderRow.name));
          }
        } else if (body.riderName !== undefined) {
          sets.push('rider_name = ?');
          vals.push(String(body.riderName).trim().slice(0, 100));
        }
        if (body.paymentStatus !== undefined) {
          if (!VALID_PAYMENT_STATUSES.has(body.paymentStatus)) {
            return errorResponse('Invalid payment status', 400);
          }
          sets.push('payment_status = ?');
          vals.push(body.paymentStatus);
        }

        let parsedOrderItems: OrderItem[] = [];
        try {
          const raw = JSON.parse(existingOrderForStats.items_json || '[]');
          if (Array.isArray(raw)) parsedOrderItems = raw as OrderItem[];
        } catch {
          parsedOrderItems = [];
        }

        const isStatusChanging = body.status !== undefined && existingOrderForStats.status !== body.status;
        const isUncancelling =
          isStatusChanging && existingOrderForStats.status === 'cancelled' && body.status !== 'cancelled';

        const rollbackUncancelStock = async (deductions: Array<{ productId: string; qty: number }>) => {
          if (deductions.length === 0) return;
          await env.DB.batch(
            deductions.map((d) =>
              env.DB.prepare(
                `UPDATE products
                 SET stock_qty = ROUND(stock_qty + ?, 3),
                     in_stock = CASE WHEN stock_qty <= 0.0001 AND stock_qty + ? > 0.0001 THEN 1 ELSE in_stock END,
                     updated_at = datetime('now')
                 WHERE id = ? AND stock_qty IS NOT NULL`
              ).bind(d.qty, d.qty, d.productId)
            )
          );
        };

        // Enforce stock availability check BEFORE un-cancelling an order
        const uncancellingDeductions: Array<{ productId: string; qty: number }> = [];
        if (isUncancelling && parsedOrderItems.length > 0) {
          const deductStmts: D1PreparedStatementLike[] = [];
          const deductMeta: Array<{ productId: string; qty: number; nameEn: string }> = [];
          const validItems = parsedOrderItems.filter(
            (item) =>
              Boolean(item?.productId) && Number.isFinite(Number(item?.qty ?? 0)) && Number(item?.qty ?? 0) > 0
          );
          const uniqueProdIds = Array.from(new Set(validItems.map((it) => String(it.productId))));
          const prodMap = new Map<string, { id: string; name_en: string; in_stock: number; stock_qty?: number | null }>();
          for (let i = 0; i < uniqueProdIds.length; i += 50) {
            const chunk = uniqueProdIds.slice(i, i + 50);
            const ph = chunk.map(() => '?').join(', ');
            const prodRes = await env.DB.prepare(
              `SELECT id, name_en, in_stock, stock_qty FROM products WHERE id IN (${ph}) LIMIT 50`
            )
              .bind(...chunk)
              .all<{ id: string; name_en: string; in_stock: number; stock_qty?: number | null }>();
            for (const p of prodRes.results ?? []) {
              prodMap.set(String(p.id), p);
            }
          }
          for (const item of validItems) {
            const qty = Number(item.qty);
            const prod = prodMap.get(String(item.productId));
            if (!prod) continue;
            if (prod.stock_qty !== null && prod.stock_qty !== undefined) {
              const avail = Number(prod.stock_qty);
              if (!prod.in_stock || !Number.isFinite(avail) || avail < qty - 0.0001) {
                return errorResponse(
                  `Insufficient stock to un-cancel order (${prod.name_en}: ${avail} available, ${qty} needed).`,
                  409
                );
              }
              deductMeta.push({ productId: prod.id, qty, nameEn: prod.name_en });
              deductStmts.push(
                env.DB.prepare(
                  `UPDATE products
                   SET stock_qty = ROUND(MAX(0, stock_qty - ?), 3),
                       in_stock = CASE WHEN stock_qty - ? <= 0.0001 THEN 0 ELSE in_stock END,
                       updated_at = datetime('now')
                   WHERE id = ? AND stock_qty IS NOT NULL AND stock_qty >= ?`
                ).bind(qty, qty, prod.id, qty - 0.0001)
              );
            }
          }
          if (deductStmts.length > 0) {
            const res = await env.DB.batch(deductStmts);
            let failedName = '';
            for (let i = 0; i < res.length; i++) {
              if (Number(res[i]?.meta?.changes ?? 0) > 0) {
                uncancellingDeductions.push({ productId: deductMeta[i].productId, qty: deductMeta[i].qty });
              } else if (!failedName) {
                failedName = deductMeta[i].nameEn;
              }
            }
            if (failedName) {
              await rollbackUncancelStock(uncancellingDeductions);
              return errorResponse(`Insufficient stock to un-cancel order (${failedName}).`, 409);
            }
          }
        }

        try {
          if (isStatusChanging) {
            vals.push(orderId, existingOrderForStats.status);
            const updateRes = await env.DB.prepare(
              `UPDATE orders SET ${sets.join(', ')} WHERE id = ? AND status = ?`
            )
              .bind(...vals)
              .run();
            if (Number(updateRes.meta?.changes ?? 0) === 0) {
              await rollbackUncancelStock(uncancellingDeductions);
              if (body.status === 'cancelled') {
                const latestStatusRow = await env.DB.prepare('SELECT status FROM orders WHERE id = ? LIMIT 1')
                  .bind(orderId)
                  .first<{ status?: string }>();
                if (latestStatusRow?.status === 'cancelled') {
                  return jsonResponse({ ok: true });
                }
              }
              return errorResponse('Order status was updated concurrently. Please refresh.', 409);
            }
          } else {
            vals.push(orderId);
            await env.DB.prepare(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
          }
        } catch (updateErr) {
          await rollbackUncancelStock(uncancellingDeductions);
          throw updateErr;
        }

        // Idempotent Cashbook & Customer Udhaar Auto-Sync (Zero Double-Entry)
        const nextStatus = body.status ?? existingOrderForStats.status;
        const nextPaymentStatus = body.paymentStatus ?? existingOrderForStats.payment_status;
        const orderDateKey =
          existingOrderForStats.date_key && isValidDateKey(existingOrderForStats.date_key)
            ? existingOrderForStats.date_key
            : getTodayDateKey();
        const orderTotal = Number(existingOrderForStats.total ?? 0);
        const orderNum = String(existingOrderForStats.order_number || orderId);
        const custName = String(existingOrderForStats.customer_name || 'Customer').trim().slice(0, 100);

        if (
          nextStatus === 'cancelled' ||
          nextStatus === 'failed' ||
          nextPaymentStatus === 'credit' ||
          nextPaymentStatus === 'pending'
        ) {
          const syncStmts: D1PreparedStatementLike[] = [
            buildDeleteCashbookStmt(env.DB, `order_${orderId}`),
          ];
          if (nextStatus !== 'cancelled' && nextStatus !== 'failed' && nextPaymentStatus === 'credit') {
            syncStmts.push(
              env.DB.prepare(
                `INSERT INTO customer_credit (
                   id, customer_name, customer_phone, channel, order_id,
                   amount_due, amount_paid, balance, note, date_key, updated_at
                 ) VALUES (?, ?, ?, 'online', ?, ?, 0, ?, ?, ?, datetime('now'))
                 ON CONFLICT(id) DO UPDATE SET
                   customer_name = excluded.customer_name,
                   customer_phone = excluded.customer_phone,
                   amount_due = excluded.amount_due,
                   balance = MAX(0, excluded.amount_due - customer_credit.amount_paid),
                   note = excluded.note,
                   updated_at = datetime('now')`
              ).bind(
                `cc_ord_${orderId}`,
                custName,
                String(existingOrderForStats.customer_phone || '').trim().slice(0, 32),
                orderId,
                orderTotal,
                orderTotal,
                `Online Order #${orderNum}`,
                orderDateKey
              )
            );
          } else {
            syncStmts.push(
              env.DB.prepare('DELETE FROM customer_credit WHERE id = ?').bind(`cc_ord_${orderId}`)
            );
          }
          await env.DB.batch(syncStmts);
        } else if (nextStatus === 'delivered' && nextPaymentStatus === 'paid') {
          const coll = String(existingOrderForStats.payment_collected_method || '');
          const cbMode: PaymentChannel =
            coll === 'online_bank' ||
            coll === 'jazzcash' ||
            coll === 'easypaisa' ||
            existingOrderForStats.payment_method === 'online_on_delivery'
              ? 'bank'
              : 'cash';
          await env.DB.batch([
            env.DB.prepare('DELETE FROM customer_credit WHERE id = ? AND amount_paid <= 0').bind(`cc_ord_${orderId}`),
            buildUpsertCashbookStmt(env.DB, {
              refId: `order_${orderId}`,
              dateKey: orderDateKey,
              direction: 'in',
              amount: orderTotal,
              paymentMode: cbMode,
              category: 'online_order',
              sourceType: 'order',
              sourceId: orderId,
              partyName: custName,
              note: `Online Order #${orderNum}`,
            }),
          ]);
        }

        if (isStatusChanging) {
          const customerId =
            existingOrderForStats.customer_id ||
            sanitizePhone(existingOrderForStats.customer_phone) ||
            existingOrderForStats.customer_phone.replace(/\W/g, '');
          if (customerId.length >= 7) {
            if (existingOrderForStats.status !== 'cancelled' && body.status === 'cancelled') {
              await env.DB.prepare(
                `UPDATE customers
                 SET total_orders = MAX(0, total_orders - 1),
                     total_spent = MAX(0, total_spent - ?),
                     updated_at = datetime('now')
                 WHERE id = ?`
              )
                .bind(orderTotal, customerId)
                .run();
            } else if (existingOrderForStats.status === 'cancelled' && body.status !== 'cancelled') {
              await env.DB.prepare(
                `UPDATE customers
                 SET total_orders = total_orders + 1,
                     total_spent = total_spent + ?,
                     updated_at = datetime('now')
                 WHERE id = ?`
              )
                .bind(orderTotal, customerId)
                .run();
            }
          }

          if (existingOrderForStats.status !== 'cancelled' && body.status === 'cancelled' && parsedOrderItems.length > 0) {
            const stockAdjustStmts: D1PreparedStatementLike[] = [];
            for (const item of parsedOrderItems) {
              const qty = Number(item?.qty ?? 0);
              if (item?.productId && Number.isFinite(qty) && qty > 0) {
                stockAdjustStmts.push(
                  env.DB.prepare(
                    `UPDATE products
                     SET stock_qty = ROUND(stock_qty + ?, 3),
                         in_stock = CASE WHEN stock_qty <= 0.0001 AND stock_qty + ? > 0.0001 THEN 1 ELSE in_stock END,
                         updated_at = datetime('now')
                     WHERE id = ? AND stock_qty IS NOT NULL`
                  ).bind(qty, qty, item.productId)
                );
              }
            }
            if (stockAdjustStmts.length > 0) {
              await env.DB.batch(stockAdjustStmts);
              await invalidateProductsCache(env.DB, url.origin);
            }
          } else if (uncancellingDeductions.length > 0) {
            await invalidateProductsCache(env.DB, url.origin);
          }
        }
        invalidateLiveWalletCache(env.DB);

        await recordAuditLog(env.DB, {
          actorId: user.username || user.uid,
          actorRole: user.role,
          action: 'order_update',
          entityType: 'order',
          entityId: orderId,
          details: {
            orderNumber: orderNum,
            prevStatus: existingOrderForStats.status,
            nextStatus,
            prevPaymentStatus: existingOrderForStats.payment_status,
            nextPaymentStatus,
            total: orderTotal,
          },
        });
        explicitAuditRecorded = true;

        const nextRiderId = body.riderId !== undefined ? String(body.riderId).trim() : '';
        const prevRiderId = String(existingOrderForStats.rider_id ?? '').trim();
        if (nextRiderId && nextRiderId !== prevRiderId && nextStatus !== 'cancelled' && nextStatus !== 'delivered') {
          const riderAssignPush = dispatchPushToTargets(
            env.DB,
            env,
            { role: 'rider', userId: nextRiderId },
            {
              title: `New Delivery Assigned · #${orderNum}`,
              body: `${custName} · Rs ${Math.round(orderTotal).toLocaleString()}`,
              url: '/rider',
              tag: `rider-${orderNum}`,
            }
          ).catch(() => undefined);
          if (ctx?.waitUntil) {
            ctx.waitUntil(riderAssignPush);
          } else {
            void riderAssignPush;
          }
        }

        return jsonResponse({ ok: true });
      }

      // Main Admin Account management (with 8 one-time hashed recovery codes)
      if (path === '/api/admin/account' && method === 'GET') {
        const adminRow = await env.DB.prepare(
          "SELECT username, email, updated_at, recovery_codes_json FROM admin_credentials WHERE id = 'primary' LIMIT 1"
        ).first<{ username?: string; email?: string; updated_at?: string; recovery_codes_json?: string }>();
        const codes = await loadAdminRecoveryCodes(env.DB);
        const recoveryCodesRemaining = codes.filter((c) => !c.used).length;

        if (adminRow) {
          return jsonResponse({
            username: normalizeUsername(adminRow.username || adminRow.email) || 'admintokra',
            source: 'd1',
            updatedAt: adminRow.updated_at || null,
            recoveryCodesRemaining,
            recoverySecretEnabled: Boolean(env.ADMIN_RECOVERY_SECRET?.trim()),
          });
        }
        return jsonResponse({
          username: getEnvAdminUsername(env),
          source: 'env',
          updatedAt: null,
          recoveryCodesRemaining,
          recoverySecretEnabled: Boolean(env.ADMIN_RECOVERY_SECRET?.trim()),
        });
      }

      if (path === '/api/admin/account' && method === 'PUT') {
        const body = await readJsonBody<{
          currentPassword?: string;
          newUsername?: string;
          newPassword?: string;
          regenerateRecoveryCodes?: boolean;
        }>(request, AUTH_JSON_MAX_BYTES);

        const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
        if (!currentPassword || currentPassword.length > 128) {
          return errorResponse('Current password is required to update Main Admin account.', 400);
        }

        const adminRow = await env.DB.prepare(
          "SELECT username, email, password_hash, recovery_codes_json, token_version FROM admin_credentials WHERE id = 'primary' LIMIT 1"
        ).first<{
          username: string;
          email: string;
          password_hash: string;
          recovery_codes_json?: string;
          token_version?: number;
        }>();

        let currentUsername = '';
        let currentHash = '';
        if (adminRow) {
          const valid = await verifyPassword(currentPassword, adminRow.password_hash);
          if (!valid) {
            return errorResponse('Current password is incorrect.', 401);
          }
          currentUsername = normalizeUsername(adminRow.username || adminRow.email) || 'admintokra';
          currentHash = adminRow.password_hash;
        } else if (env.ADMIN_PASSWORD) {
          const valid = await timingSafeCompareStrings(currentPassword, env.ADMIN_PASSWORD);
          if (!valid) {
            return errorResponse('Current password is incorrect.', 401);
          }
          currentUsername = getEnvAdminUsername(env);
        } else {
          return errorResponse('Main Admin credentials are not initialized.', 400);
        }

        const requestedUsername = body?.newUsername !== undefined ? normalizeUsername(body.newUsername) : currentUsername;
        if (!requestedUsername || !USERNAME_REGEX.test(requestedUsername)) {
          return errorResponse(
            'Valid username (3-50 lowercase letters, numbers, or _ . -) is required.',
            400
          );
        }

        const requestedPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
        const wantsRegenerateCodes = Boolean(body?.regenerateRecoveryCodes);
        if (requestedPassword) {
          const adminPwErr = validateAdminPassword(requestedPassword, requestedUsername);
          if (adminPwErr) {
            return errorResponse(adminPwErr, 400);
          }
        }

        if (requestedUsername === currentUsername && !requestedPassword && !wantsRegenerateCodes) {
          return errorResponse('Please enter a new password, change username, or choose to regenerate recovery codes.', 400);
        }

        if (requestedUsername !== currentUsername) {
          if (await isUsernameTakenAnywhere(env, requestedUsername, { role: 'admin' })) {
            return errorResponse('This username is already used by another account.', 409);
          }
        }

        const nextPasswordHash = requestedPassword
          ? await hashPassword(requestedPassword)
          : currentHash || (await hashPassword(currentPassword));

        // Whenever admin changes their password, explicitly requests regeneration, or initializes D1 credentials, generate 8 fresh one-time recovery codes
        let recoveryCodesOnce: string[] | undefined;
        let nextRecoveryCodesJson = adminRow?.recovery_codes_json || '[]';
        const existingParsedCodes = parseHashedRecoveryCodes(nextRecoveryCodesJson);

        if (requestedPassword || wantsRegenerateCodes || existingParsedCodes.length === 0) {
          const generated = await generateAdminRecoveryCodes();
          recoveryCodesOnce = generated.plaintextCodes;
          nextRecoveryCodesJson = JSON.stringify(generated.hashedEntries);
        }

        const currentTv = Number(adminRow?.token_version ?? 1);
        const nextTokenVersion = requestedPassword ? currentTv + 1 : currentTv;

        await env.DB.prepare(
          `INSERT INTO admin_credentials (id, username, email, password_hash, recovery_codes_json, token_version, updated_at, created_at)
           VALUES ('primary', ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
           ON CONFLICT(id) DO UPDATE SET
             username = excluded.username,
             email = excluded.email,
             password_hash = excluded.password_hash,
             recovery_codes_json = excluded.recovery_codes_json,
             token_version = excluded.token_version,
             updated_at = datetime('now')`
        )
          .bind(requestedUsername, requestedUsername, nextPasswordHash, nextRecoveryCodesJson, nextTokenVersion)
          .run();

        if (recoveryCodesOnce) {
          await persistAdminRecoveryCodes(env.DB, parseHashedRecoveryCodes(nextRecoveryCodesJson));
        }

        if (requestedPassword) {
          const oldAuth = extractAuthToken(request);
          if (oldAuth?.token) {
            await revokeAuthToken(env.DB, oldAuth.token, user.exp);
          }
        }

        await recordAuditLog(env.DB, {
          actorId: requestedUsername,
          actorRole: 'admin',
          action: 'admin_account_update',
          entityType: 'admin_account',
          entityId: 'primary',
          details: {
            usernameChanged: requestedUsername !== currentUsername,
            passwordChanged: Boolean(requestedPassword),
            recoveryCodesRegenerated: Boolean(recoveryCodesOnce),
          },
        });
        explicitAuditRecorded = true;

        const nextToken = await signAuthToken(
          {
            uid: 'admin',
            username: requestedUsername,
            email: requestedUsername,
            role: 'admin',
            exp: Date.now() + SESSION_TOKEN_TTL_MS,
            tv: nextTokenVersion,
            jti: crypto.randomUUID(),
          },
          await getSigningSecret(request, env)
        );

        return withSessionCookie(
          jsonResponse({
            ok: true,
            token: nextToken,
            user: { uid: 'admin', username: requestedUsername, email: requestedUsername, role: 'admin' },
            ...(recoveryCodesOnce ? { recoveryCodes: recoveryCodesOnce } : {}),
          }),
          nextToken,
          SESSION_TOKEN_TTL_MS,
          request
        );
      }

      // Riders management (Admin creates riders with custom usernames, credentials & fleet metadata)
      if (path === '/api/admin/riders' && method === 'GET') {
        const res = await env.DB.prepare(
          'SELECT id, uid, name, username, email, phone, cnic, vehicle_type, vehicle_plate, zone, emergency_contact, active, created_at FROM riders ORDER BY created_at DESC LIMIT 100'
        ).all();
        return jsonResponse({ riders: (res.results ?? []).map(mapRiderRow) });
      }

      if (path === '/api/admin/riders' && method === 'POST') {
        const body = await readJsonBody<{
          name?: string;
          username?: string;
          email?: string;
          password?: string;
          phone?: string;
          cnic?: string;
          vehicleType?: string;
          vehiclePlate?: string;
          zone?: string;
          emergencyContact?: string;
          cnicPhoto?: string;
          licensePhoto?: string;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const name = body?.name?.trim() ?? '';
        const usernameClean = normalizeUsername(body?.username ?? body?.email);
        const password = typeof body?.password === 'string' ? body.password : '';
        const phone = body?.phone?.trim() ?? '';
        const cnic = sanitizePlainText(body?.cnic ?? '', 32);
        const vehicleType = sanitizePlainText(body?.vehicleType ?? '', 50) || 'Motorcycle (Bike)';
        const vehiclePlate = sanitizePlainText(body?.vehiclePlate ?? '', 40);
        const zone = sanitizePlainText(body?.zone ?? '', 80) || 'Arifwala Central';
        const emergencyContact = sanitizePlainText(body?.emergencyContact ?? '', 80);
        const cnicPhoto = typeof body?.cnicPhoto === 'string' ? body.cnicPhoto.trim() : '';
        const licensePhoto = typeof body?.licensePhoto === 'string' ? body.licensePhoto.trim() : '';

        if (!name || name.length > 100 || !usernameClean || !USERNAME_REGEX.test(usernameClean)) {
          return errorResponse(
            'Name and valid username (3-50 letters, numbers, or _ . -) are required.'
          );
        }
        const riderPwErr = validateUserPassword(password, usernameClean);
        if (riderPwErr) {
          return errorResponse(riderPwErr, 400);
        }
        if (cnicPhoto && (!isSafeImageUrl(cnicPhoto) || cnicPhoto.length > MAX_DOCUMENT_IMAGE_DATA_LEN)) {
          return errorResponse('CNIC photo must be a safe WebP/JPG/PNG image under 600 KB.', 400);
        }
        if (licensePhoto && (!isSafeImageUrl(licensePhoto) || licensePhoto.length > MAX_DOCUMENT_IMAGE_DATA_LEN)) {
          return errorResponse('License photo must be a safe WebP/JPG/PNG image under 600 KB.', 400);
        }

        if (await isUsernameTakenAnywhere(env, usernameClean)) {
          return errorResponse('This username is already in use by another account.', 409);
        }

        const randBytes = new Uint8Array(8);
        crypto.getRandomValues(randBytes);
        const uid = `rider_${bytesToHex(randBytes)}`;
        const passwordHash = await hashPassword(password);

        await env.DB.prepare(
          `INSERT INTO riders (
             id, uid, name, username, email, phone, cnic, vehicle_type, vehicle_plate, zone,
             emergency_contact, cnic_photo, license_photo, password_hash, active, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))`
        )
          .bind(
            uid,
            uid,
            name,
            usernameClean,
            usernameClean,
            phone.slice(0, 32),
            cnic,
            vehicleType,
            vehiclePlate,
            zone,
            emergencyContact,
            cnicPhoto,
            licensePhoto,
            passwordHash
          )
          .run();

        return jsonResponse({ ok: true, uid }, 201);
      }

      if (path.startsWith('/api/admin/riders/') && method === 'PATCH') {
        const uid = decodeURIComponent(path.slice('/api/admin/riders/'.length)).trim();
        if (!uid || uid.length > 100) return errorResponse('Invalid rider ID');

        const existingRider = await env.DB.prepare(
          'SELECT uid, name, username, phone, active FROM riders WHERE uid = ? LIMIT 1'
        )
          .bind(uid)
          .first<{ uid: string; name: string; username: string; phone: string; active: number }>();
        if (!existingRider) {
          return errorResponse('Rider not found', 404);
        }

        const body = await readJsonBody<{
          active?: boolean;
          name?: string;
          username?: string;
          phone?: string;
          password?: string;
          cnic?: string;
          vehicleType?: string;
          vehiclePlate?: string;
          zone?: string;
          emergencyContact?: string;
        }>(request, AUTH_JSON_MAX_BYTES);
        if (!body) return errorResponse('Invalid update payload', 400);

        const sets: string[] = [];
        const vals: unknown[] = [];

        if (body.name !== undefined) {
          const cleanName = body.name.trim();
          if (!cleanName || cleanName.length > 100) {
            return errorResponse('Rider name must be between 1 and 100 characters.', 400);
          }
          sets.push('name = ?');
          vals.push(cleanName);
        }

        if (body.username !== undefined) {
          const cleanUname = normalizeUsername(body.username);
          if (!cleanUname || !USERNAME_REGEX.test(cleanUname)) {
            return errorResponse('Valid username (3-50 letters, numbers, or _ . -) is required.', 400);
          }
          if (cleanUname !== normalizeUsername(existingRider.username)) {
            if (await isUsernameTakenAnywhere(env, cleanUname, { role: 'rider', uid })) {
              return errorResponse('This username is already in use by another account.', 409);
            }
          }
          sets.push('username = ?', 'email = ?');
          vals.push(cleanUname, cleanUname);
        }

        if (body.phone !== undefined) {
          sets.push('phone = ?');
          vals.push(String(body.phone ?? '').trim().slice(0, 32));
        }

        if (body.cnic !== undefined) {
          sets.push('cnic = ?');
          vals.push(sanitizePlainText(body.cnic, 32));
        }
        if (body.vehicleType !== undefined) {
          sets.push('vehicle_type = ?');
          vals.push(sanitizePlainText(body.vehicleType, 50));
        }
        if (body.vehiclePlate !== undefined) {
          sets.push('vehicle_plate = ?');
          vals.push(sanitizePlainText(body.vehiclePlate, 40));
        }
        if (body.zone !== undefined) {
          sets.push('zone = ?');
          vals.push(sanitizePlainText(body.zone, 80));
        }
        if (body.emergencyContact !== undefined) {
          sets.push('emergency_contact = ?');
          vals.push(sanitizePlainText(body.emergencyContact, 80));
        }

        if (body.password !== undefined && body.password !== '') {
          const newPass = typeof body.password === 'string' ? body.password : '';
          const riderPwErr = validateUserPassword(newPass, existingRider.username);
          if (riderPwErr) {
            return errorResponse(riderPwErr, 400);
          }
          const passwordHash = await hashPassword(newPass);
          sets.push('password_hash = ?', 'token_version = COALESCE(token_version, 1) + 1');
          vals.push(passwordHash);
        }

        if (body.active !== undefined) {
          sets.push('active = ?');
          vals.push(body.active ? 1 : 0);
          if (!body.active) {
            sets.push('token_version = COALESCE(token_version, 1) + 1');
          }
        }

        if (sets.length === 0) {
          return errorResponse('No update fields provided', 400);
        }

        vals.push(uid);
        await env.DB.prepare(`UPDATE riders SET ${sets.join(', ')} WHERE uid = ?`).bind(...vals).run();
        return jsonResponse({ ok: true });
      }

      if (path.startsWith('/api/admin/riders/') && method === 'DELETE') {
        const uid = decodeURIComponent(path.slice('/api/admin/riders/'.length)).trim();
        if (!uid || uid.length > 100) return errorResponse('Invalid rider ID');
        await env.DB.prepare('DELETE FROM riders WHERE uid = ?').bind(uid).run();
        return jsonResponse({ ok: true });
      }

      // Customers directory + Block/Unblock + Customer Order History
      if (path === '/api/admin/customers' && method === 'GET') {
        const limitVal = parseBoundedInt(url.searchParams.get('limit'), 150, 1, 500);
        const fetchLimit = Math.min(1000, limitVal * 3);
        const [res, ordersAggRes] = await Promise.all([
          env.DB.prepare(
            'SELECT id, name, phone, username, email, blocked, blocked_reason, zone, last_house_no, last_lat, last_lng, total_orders, total_spent, last_order_at, updated_at FROM customers ORDER BY updated_at DESC LIMIT ?'
          )
            .bind(fetchLimit)
            .all(),
          env.DB.prepare(
            "SELECT customer_phone, COUNT(*) AS order_cnt, COALESCE(SUM(total), 0) AS total_spent, MAX(created_at) AS last_order_at FROM orders WHERE status NOT IN ('cancelled', 'failed') GROUP BY customer_phone ORDER BY last_order_at DESC LIMIT 2000"
          ).all<{ customer_phone?: string; order_cnt?: number; total_spent?: number; last_order_at?: string }>(),
        ]);

        // Aggregate live non-cancelled orders strictly by normalized Pakistani phone
        const liveStatsByPhone = new Map<string, { orders: number; spent: number; lastOrderAt: string | null }>();
        for (const row of ordersAggRes.results ?? []) {
          const norm = normalizePakistaniPhone(String(row.customer_phone ?? ''));
          if (!norm) continue;
          const prev = liveStatsByPhone.get(norm);
          const cnt = Math.max(0, Math.round(Number(row.order_cnt ?? 0)));
          const spent = Math.max(0, Math.round(Number(row.total_spent ?? 0)));
          const lastAt = row.last_order_at ? String(row.last_order_at) : null;
          if (!prev) {
            liveStatsByPhone.set(norm, { orders: cnt, spent, lastOrderAt: lastAt });
          } else {
            const bestLast =
              lastAt && (!prev.lastOrderAt || Date.parse(lastAt) >= Date.parse(prev.lastOrderAt))
                ? lastAt
                : prev.lastOrderAt;
            liveStatsByPhone.set(norm, {
              orders: prev.orders + cnt,
              spent: prev.spent + spent,
              lastOrderAt: bestLast,
            });
          }
        }

        const rawCustomers = (res.results ?? []).map(mapCustomerRow);
        const dedupedByPhone = new Map<string, Customer>();
        const isAccountRecord = (c: Customer) =>
          Boolean(c.username || c.email || c.id.startsWith('cust_'));
        const toTime = (v: unknown): number => {
          if (!v) return 0;
          const t = Date.parse(String(v));
          return Number.isFinite(t) ? t : 0;
        };

        for (const c of rawCustomers) {
          const normPhone = normalizePakistaniPhone(c.phone);
          const groupKey = normPhone || normalizePakistaniPhone(c.id) || c.id;
          const displayPhone = normPhone || c.phone;
          const existing = dedupedByPhone.get(groupKey);
          if (!existing) {
            dedupedByPhone.set(groupKey, {
              ...c,
              phone: displayPhone,
            });
            continue;
          }

          const preferIncomingPrimary = !isAccountRecord(existing) && isAccountRecord(c);
          const primary = preferIncomingPrimary ? c : existing;
          const secondary = preferIncomingPrimary ? existing : c;
          const latestLastOrderAt =
            toTime(c.lastOrderAt) >= toTime(existing.lastOrderAt) ? c.lastOrderAt : existing.lastOrderAt;
          const latestUpdatedAt =
            toTime(c.updatedAt) >= toTime(existing.updatedAt) ? c.updatedAt : existing.updatedAt;
          const preferredZone =
            primary.zone && primary.zone !== 'Arifwala'
              ? primary.zone
              : secondary.zone && secondary.zone !== 'Arifwala'
              ? secondary.zone
              : primary.zone || secondary.zone || 'Arifwala';

          dedupedByPhone.set(groupKey, {
            id: primary.id,
            name: primary.name.trim() || secondary.name.trim() || 'Customer',
            phone: displayPhone,
            username: primary.username || secondary.username,
            email: primary.email || secondary.email,
            blocked: Boolean(existing.blocked || c.blocked),
            blockedReason: existing.blockedReason || c.blockedReason || '',
            zone: preferredZone,
            lastHouseNo: primary.lastHouseNo || secondary.lastHouseNo || '',
            lastLat: primary.lastLat ?? secondary.lastLat ?? null,
            lastLng: primary.lastLng ?? secondary.lastLng ?? null,
            totalOrders: Number(existing.totalOrders || 0) + Number(c.totalOrders || 0),
            totalSpent: Math.round(Number(existing.totalSpent || 0) + Number(c.totalSpent || 0)),
            lastOrderAt: latestLastOrderAt,
            updatedAt: latestUpdatedAt,
          });
        }

        // Reconcile each deduplicated customer against live non-cancelled orders so cancelled orders are excluded
        const hasLiveOrderRows = (ordersAggRes.results ?? []).length > 0;
        const customers = Array.from(dedupedByPhone.entries())
          .map(([groupKey, customer]) => {
            const live = liveStatsByPhone.get(groupKey);
            if (live) {
              return {
                ...customer,
                totalOrders: live.orders,
                totalSpent: live.spent,
                lastOrderAt: live.lastOrderAt || customer.lastOrderAt,
              };
            }
            if (hasLiveOrderRows && !customer.username && !customer.email) {
              // Customer only had cancelled/failed orders -> zero realized orders & spend
              return {
                ...customer,
                totalOrders: 0,
                totalSpent: 0,
              };
            }
            return customer;
          })
          .sort((a, b) => toTime(b.updatedAt) - toTime(a.updatedAt))
          .slice(0, limitVal);
        return jsonResponse({ customers });
      }

      const custBlockMatch = path.match(/^\/api\/admin\/customers\/([^/]+)\/block$/);
      if (custBlockMatch && method === 'PATCH') {
        const custId = decodeURIComponent(custBlockMatch[1]).trim();
        if (!custId || custId.length > 100) return errorResponse('Invalid customer ID', 400);
        const body = await readJsonBody<{ blocked?: boolean; reason?: string }>(request, AUTH_JSON_MAX_BYTES);
        if (!body || typeof body.blocked !== 'boolean') {
          return errorResponse('blocked boolean is required.', 400);
        }
        const reason = body.blocked ? sanitizePlainText(body.reason ?? '', 200) : '';
        const targetRow = await env.DB.prepare('SELECT id, phone FROM customers WHERE id = ? LIMIT 1')
          .bind(custId)
          .first<{ id: string; phone: string }>();
        if (!targetRow) {
          return errorResponse('Customer not found', 404);
        }

        const normPhone = normalizePakistaniPhone(String(targetRow.phone ?? ''));
        const idsToUpdate = new Set<string>([custId]);
        if (normPhone) {
          const tail10 = normPhone.slice(-10);
          const siblings = await env.DB.prepare(
            "SELECT id, phone FROM customers WHERE phone LIKE '%' || ? OR id LIKE '%' || ? LIMIT 50"
          )
            .bind(tail10, tail10)
            .all<{ id: string; phone: string }>();
          for (const row of siblings.results ?? []) {
            const rowNorm = normalizePakistaniPhone(String(row.phone ?? '')) || normalizePakistaniPhone(String(row.id ?? ''));
            if (rowNorm === normPhone) idsToUpdate.add(String(row.id));
          }
        }

        const idList = Array.from(idsToUpdate);
        if (idList.length > 0) {
          const blockedFlag = body.blocked ? 1 : 0;
          const ph = idList.map(() => '?').join(', ');
          await env.DB.prepare(
            `UPDATE customers
             SET blocked = ?,
                 blocked_reason = ?,
                 token_version = CASE WHEN ? = 1 THEN COALESCE(token_version, 1) + 1 ELSE token_version END,
                 updated_at = datetime('now')
             WHERE id IN (${ph})`
          )
            .bind(blockedFlag, reason, blockedFlag, ...idList)
            .run();
        }
        return jsonResponse({ ok: true, blocked: body.blocked, blockedReason: reason });
      }

      const custOrdersMatch = path.match(/^\/api\/admin\/customers\/([^/]+)\/orders$/);
      if (custOrdersMatch && method === 'GET') {
        const custId = decodeURIComponent(custOrdersMatch[1]).trim();
        if (!custId || custId.length > 100) return errorResponse('Invalid customer ID', 400);
        const custRow = await env.DB.prepare('SELECT id, phone FROM customers WHERE id = ? LIMIT 1')
          .bind(custId)
          .first<{ id: string; phone: string }>();
        const cleanPhone = normalizePakistaniPhone(String(custRow?.phone ?? ''));
        const tail10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : '';
        const activeRes = tail10
          ? await env.DB.prepare(
              `SELECT * FROM orders
               WHERE customer_id = ? OR customer_phone LIKE '%' || ?
               ORDER BY created_at DESC LIMIT 120`
            )
              .bind(custId, tail10)
              .all<Record<string, unknown>>()
          : await env.DB.prepare(
              `SELECT * FROM orders
               WHERE customer_id = ?
               ORDER BY created_at DESC LIMIT 60`
            )
              .bind(custId)
              .all<Record<string, unknown>>();
        const orders = (activeRes.results ?? [])
          .filter((row) => {
            if (String(row.customer_id ?? '') === custId) return true;
            if (!cleanPhone) return false;
            return normalizePakistaniPhone(String(row.customer_phone ?? '')) === cleanPhone;
          })
          .slice(0, 60)
          .map(mapOrderRow);
        return jsonResponse({ orders });
      }

      if (path === '/api/admin/customers/sync' && method === 'POST') {
        const body = await readJsonBody<{ orders?: Order[] }>(request, ADMIN_JSON_MAX_BYTES);
        let ordersToSync: Order[] = Array.isArray(body?.orders) ? body.orders.slice(0, 500) : [];
        if (ordersToSync.length === 0) {
          const [ordRes, archRes] = await Promise.all([
            env.DB.prepare("SELECT * FROM orders WHERE status != 'cancelled' ORDER BY created_at DESC LIMIT 200").all(),
            env.DB.prepare('SELECT compressed_payload FROM archived_orders ORDER BY date_key DESC LIMIT 60').all<{
              compressed_payload: string;
            }>(),
          ]);
          ordersToSync = (ordRes.results ?? []).map(mapOrderRow);
          for (const aRow of archRes.results ?? []) {
            try {
              const parsed = JSON.parse(aRow.compressed_payload) as CompactArchivedOrder[];
              if (Array.isArray(parsed)) {
                for (const item of parsed) {
                  if (item.st !== 'cancelled') ordersToSync.push(expandArchivedOrder(item));
                }
              }
            } catch {
              // Ignore malformed row
            }
          }
        }

        const existingCustRes = await env.DB.prepare('SELECT id, phone, username, email FROM customers LIMIT 1000').all<{
          id: string;
          phone: string;
          username?: string;
          email?: string;
        }>();
        const existingIdByNormPhone = new Map<string, string>();
        for (const row of existingCustRes.results ?? []) {
          const norm = normalizePakistaniPhone(String(row.phone ?? '')) || normalizePakistaniPhone(String(row.id ?? ''));
          if (!norm) continue;
          const prevId = existingIdByNormPhone.get(norm);
          const isAcct = Boolean(row.username || row.email || String(row.id).startsWith('cust_'));
          if (!prevId || isAcct) {
            existingIdByNormPhone.set(norm, String(row.id));
          }
        }

        const byPhone = new Map<
          string,
          { name: string; phone: string; houseNo: string; lat: number | null; lng: number | null; count: number; spent: number }
        >();
        for (const o of ordersToSync) {
          if (o.status === 'cancelled') continue;
          const normPhone = normalizePakistaniPhone(o.customerPhone);
          const cleanPhone =
            (normPhone && existingIdByNormPhone.get(normPhone)) ||
            normPhone ||
            o.customerId ||
            sanitizePhone(o.customerPhone) ||
            o.customerPhone.replace(/\W/g, '');
          if (cleanPhone.length < 7) continue;
          const prev = byPhone.get(cleanPhone);
          if (prev) {
            prev.count += 1;
            prev.spent += o.total;
            prev.name = o.customerName;
            prev.houseNo = o.houseNo;
            if (o.lat != null && o.lng != null) {
              prev.lat = o.lat;
              prev.lng = o.lng;
            }
          } else {
            byPhone.set(cleanPhone, {
              name: o.customerName,
              phone: normPhone || o.customerPhone,
              houseNo: o.houseNo,
              lat: o.lat ?? null,
              lng: o.lng ?? null,
              count: 1,
              spent: o.total,
            });
          }
        }

        const syncStmts: D1PreparedStatementLike[] = [];
        for (const [phoneId, c] of byPhone.entries()) {
          if (schemaCaps.customersHasLegacyColonyCol) {
            syncStmts.push(
              env.DB.prepare(
                `INSERT INTO customers (id, name, phone, last_house_no, last_colony_slug, last_lat, last_lng, total_orders, total_spent, last_order_at, updated_at)
                 VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, datetime('now'), datetime('now'))
                 ON CONFLICT(id) DO UPDATE SET
                   name = excluded.name,
                   phone = excluded.phone,
                   last_house_no = excluded.last_house_no,
                   last_lat = COALESCE(excluded.last_lat, customers.last_lat),
                   last_lng = COALESCE(excluded.last_lng, customers.last_lng),
                   total_orders = MAX(customers.total_orders, excluded.total_orders),
                   total_spent = MAX(customers.total_spent, excluded.total_spent),
                   last_order_at = excluded.last_order_at,
                   updated_at = datetime('now')`
              ).bind(phoneId, c.name, c.phone, c.houseNo, c.lat, c.lng, c.count, c.spent)
            );
          } else {
            syncStmts.push(
              env.DB.prepare(
                `INSERT INTO customers (id, name, phone, last_house_no, last_lat, last_lng, total_orders, total_spent, last_order_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
                 ON CONFLICT(id) DO UPDATE SET
                   name = excluded.name,
                   phone = excluded.phone,
                   last_house_no = excluded.last_house_no,
                   last_lat = COALESCE(excluded.last_lat, customers.last_lat),
                   last_lng = COALESCE(excluded.last_lng, customers.last_lng),
                   total_orders = MAX(customers.total_orders, excluded.total_orders),
                   total_spent = MAX(customers.total_spent, excluded.total_spent),
                   last_order_at = excluded.last_order_at,
                   updated_at = datetime('now')`
              ).bind(phoneId, c.name, c.phone, c.houseNo, c.lat, c.lng, c.count, c.spent)
            );
          }
        }
        for (let i = 0; i < syncStmts.length; i += 50) {
          await env.DB.batch(syncStmts.slice(i, i + 50));
        }
        return jsonResponse({ ok: true, synced: byPhone.size });
      }

      // Suppliers & Mandi Accounts
      if (path === '/api/admin/suppliers' && method === 'GET') {
        const res = await env.DB.prepare('SELECT * FROM suppliers ORDER BY name ASC LIMIT 100').all();
        return jsonResponse({ suppliers: (res.results ?? []).map(mapSupplierRow) });
      }

      if (path.startsWith('/api/admin/suppliers/') && method === 'PUT') {
        const id = decodeURIComponent(path.slice('/api/admin/suppliers/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Valid supplier ID required');
        const body = await readJsonBody<Omit<Supplier, 'id' | 'updatedAt'>>(request, ADMIN_JSON_MAX_BYTES);
        if (!body || !body.name?.trim()) return errorResponse('Supplier name is required');
        await env.DB.prepare(
          `INSERT INTO suppliers (id, name, phone, mandi_location, total_bought, total_paid, balance, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             phone = excluded.phone,
             mandi_location = excluded.mandi_location,
             total_bought = excluded.total_bought,
             total_paid = excluded.total_paid,
             balance = excluded.balance,
             updated_at = datetime('now')`
        )
          .bind(
            id,
            body.name.trim().slice(0, 120),
            String(body.phone || '').trim().slice(0, 32),
            String(body.mandiLocation || 'Sabzi Mandi').trim().slice(0, 120),
            Number.isFinite(Number(body.totalBought)) ? Number(body.totalBought) : 0,
            Number.isFinite(Number(body.totalPaid)) ? Number(body.totalPaid) : 0,
            Number.isFinite(Number(body.balance)) ? Number(body.balance) : 0
          )
          .run();
        return jsonResponse({ ok: true });
      }

      if (path === '/api/admin/suppliers/reset-balances' && method === 'POST') {
        const res = await env.DB.prepare(
          "UPDATE suppliers SET total_bought = 0, total_paid = 0, balance = 0, updated_at = datetime('now')"
        ).run();
        return jsonResponse({ ok: true, updated: res.meta?.changes ?? 0 });
      }

      if (path === '/api/admin/purchases' && method === 'GET') {
        const dateKey = url.searchParams.get('dateKey')?.trim() || '';
        if (dateKey && !isValidDateKey(dateKey)) return errorResponse('Invalid dateKey format', 400);
        const res = dateKey
          ? await env.DB.prepare('SELECT * FROM purchases WHERE date_key = ? ORDER BY created_at DESC LIMIT 200')
              .bind(dateKey)
              .all()
          : await env.DB.prepare('SELECT * FROM purchases ORDER BY date_key DESC, created_at DESC LIMIT 200').all();
        return jsonResponse({ purchases: (res.results ?? []).map(mapPurchaseRow) });
      }

      if (path === '/api/admin/purchases' && method === 'POST') {
        const body = await readJsonBody<{ id?: string; purchase?: Omit<Purchase, 'id' | 'createdAt'> }>(
          request,
          ADMIN_JSON_MAX_BYTES
        );
        const id = body?.id?.trim();
        const p = body?.purchase;
        if (!id || id.length > 100 || !p || !p.supplierId || !p.vegetableName?.trim() || !isValidDateKey(String(p.dateKey || ''))) {
          return errorResponse('Invalid purchase payload');
        }
        const totalAmount = Number(p.totalAmount);
        const rawKg = Number(p.kgBought);
        const kgBought = Number.isFinite(rawKg) && rawKg > 0 ? rawKg : 1;
        const rawRate = Number(p.ratePerKg);
        const ratePerKg = Number.isFinite(rawRate) && rawRate >= 0 ? rawRate : totalAmount;
        const paidNow = Number(p.amountPaidNow) || 0;
        if (
          !Number.isFinite(totalAmount) ||
          totalAmount <= 0 ||
          totalAmount > 100_000_000 ||
          !Number.isFinite(paidNow) ||
          paidNow < 0 ||
          paidNow > 100_000_000
        ) {
          return errorResponse('Invalid numeric values in purchase payload');
        }

        const payMethod = normalizePaymentChannel(p.paymentMethod);
        const receiptImg = String(p.receiptImage || '').trim();
        if (receiptImg.length > MAX_DOCUMENT_IMAGE_DATA_LEN) return errorResponse('Receipt image is too large');
        if (!isSafeImageUrl(receiptImg)) return errorResponse('Invalid receipt image URL');

        const purchaseStmts: D1PreparedStatementLike[] = [
          env.DB.prepare(
            `INSERT INTO purchases (
              id, date_key, vegetable_name, product_id, kg_bought, rate_per_kg,
              total_amount, supplier_id, supplier_name, amount_paid_now, payment_method, note, receipt_image, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          ).bind(
            id,
            p.dateKey,
            p.vegetableName.trim().slice(0, 120),
            String(p.productId || '').slice(0, 80),
            kgBought,
            ratePerKg,
            totalAmount,
            p.supplierId,
            String(p.supplierName || '').slice(0, 120),
            paidNow,
            payMethod,
            String(p.note || '').trim().slice(0, 300),
            receiptImg
          ),
          env.DB.prepare(
            `UPDATE suppliers
             SET total_bought = total_bought + ?,
                 total_paid = total_paid + ?,
                 balance = (total_bought + ?) - (total_paid + ?),
                 updated_at = datetime('now')
             WHERE id = ?`
          ).bind(totalAmount, paidNow, totalAmount, paidNow, p.supplierId),
        ];
        if (paidNow > 0) {
          purchaseStmts.push(
            buildUpsertCashbookStmt(env.DB, {
              refId: `purchase_${id}`,
              dateKey: p.dateKey,
              direction: 'out',
              amount: paidNow,
              paymentMode: payMethod,
              category: 'mandi_purchase',
              sourceType: 'purchase',
              sourceId: id,
              partyName: String(p.supplierName || '').slice(0, 120),
              note: p.note ? `${p.vegetableName.trim()} · ${p.note.trim()}` : p.vegetableName.trim(),
              receiptImage: receiptImg,
            })
          );
        }
        await env.DB.batch(purchaseStmts);
        invalidateLatestPurchaseCostCache(env.DB);
        return jsonResponse({ ok: true }, 201);
      }

      if (path === '/api/admin/supplier-payments' && method === 'GET') {
        const dateKey = url.searchParams.get('dateKey')?.trim() || '';
        if (dateKey && !isValidDateKey(dateKey)) return errorResponse('Invalid dateKey format', 400);
        const res = dateKey
          ? await env.DB.prepare('SELECT * FROM supplier_payments WHERE date_key = ? ORDER BY created_at DESC LIMIT 200')
              .bind(dateKey)
              .all()
          : await env.DB.prepare('SELECT * FROM supplier_payments ORDER BY date_key DESC, created_at DESC LIMIT 200').all();
        return jsonResponse({ payments: (res.results ?? []).map(mapSupplierPaymentRow) });
      }

      if (path === '/api/admin/supplier-payments' && method === 'POST') {
        const body = await readJsonBody<{
          id?: string;
          payment?: Omit<SupplierPayment, 'id' | 'createdAt'>;
          logToCashbook?: boolean;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const id = body?.id?.trim();
        const pay = body?.payment;
        const amt = Number(pay?.amount);
        if (
          !id ||
          id.length > 100 ||
          !pay ||
          !pay.supplierId ||
          !isValidDateKey(String(pay.dateKey || '')) ||
          !Number.isFinite(amt) ||
          amt <= 0 ||
          amt > 10_000_000
        ) {
          return errorResponse('Invalid supplier payment payload');
        }

        const payMethod = normalizePaymentChannel(pay.paymentMethod);
        const receiptImg = String(pay.receiptImage || '').trim();
        if (receiptImg.length > MAX_DOCUMENT_IMAGE_DATA_LEN) return errorResponse('Receipt image is too large');
        if (!isSafeImageUrl(receiptImg)) return errorResponse('Invalid receipt image URL');

        const syncWallet = body?.logToCashbook !== false ? 1 : 0;
        const suppPayStmts: D1PreparedStatementLike[] = [
          env.DB.prepare(
            `INSERT INTO supplier_payments (id, supplier_id, supplier_name, date_key, amount, payment_method, note, receipt_image, sync_wallet, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          ).bind(
            id,
            pay.supplierId,
            String(pay.supplierName || '').slice(0, 120),
            pay.dateKey,
            amt,
            payMethod,
            String(pay.note || '').trim().slice(0, 300),
            receiptImg,
            syncWallet
          ),
          env.DB.prepare(
            `UPDATE suppliers
             SET total_paid = total_paid + ?,
                 balance = total_bought - (total_paid + ?),
                 updated_at = datetime('now')
             WHERE id = ?`
          ).bind(amt, amt, pay.supplierId),
        ];
        if (syncWallet === 1) {
          suppPayStmts.push(
            buildUpsertCashbookStmt(env.DB, {
              refId: `supp_pay_${id}`,
              dateKey: pay.dateKey,
              direction: 'out',
              amount: amt,
              paymentMode: payMethod,
              category: 'supplier_payment',
              sourceType: 'supplier_payment',
              sourceId: id,
              partyName: String(pay.supplierName || '').slice(0, 120),
              note: String(pay.note || '').trim() || 'Supplier Payment',
              receiptImage: receiptImg,
            })
          );
        }
        await env.DB.batch(suppPayStmts);
        return jsonResponse({ ok: true }, 201);
      }

      // Expenses
      if (path === '/api/admin/expenses' && method === 'GET') {
        const dateKey = url.searchParams.get('dateKey')?.trim() || '';
        if (dateKey && !isValidDateKey(dateKey)) return errorResponse('Invalid dateKey format', 400);
        const res = dateKey
          ? await env.DB.prepare('SELECT * FROM expenses WHERE date_key = ? ORDER BY created_at DESC LIMIT 200')
              .bind(dateKey)
              .all()
          : await env.DB.prepare('SELECT * FROM expenses ORDER BY date_key DESC, created_at DESC LIMIT 200').all();
        return jsonResponse({ expenses: (res.results ?? []).map(mapExpenseRow) });
      }

      if (path === '/api/admin/expenses' && method === 'POST') {
        const body = await readJsonBody<{ id?: string; expense?: Omit<Expense, 'id' | 'createdAt'> }>(
          request,
          ADMIN_JSON_MAX_BYTES
        );
        const id = body?.id?.trim();
        const ex = body?.expense;
        const amt = Number(ex?.amount);
        if (
          !id ||
          id.length > 100 ||
          !ex ||
          !isValidDateKey(String(ex.dateKey || '')) ||
          !Number.isFinite(amt) ||
          amt <= 0 ||
          amt > 10_000_000
        ) {
          return errorResponse('Invalid expense payload');
        }
        const category = VALID_EXPENSE_CATEGORIES.has(ex.category) ? ex.category : 'other';
        const payMethod = normalizePaymentChannel(ex.paymentMethod);
        const receiptImg = String(ex.receiptImage || '').trim();
        if (receiptImg.length > MAX_DOCUMENT_IMAGE_DATA_LEN) return errorResponse('Receipt image is too large');
        if (!isSafeImageUrl(receiptImg)) return errorResponse('Invalid receipt image URL');

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO expenses (id, date_key, category, amount, payment_method, note, receipt_image, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          ).bind(id, ex.dateKey, category, amt, payMethod, String(ex.note || '').trim().slice(0, 300), receiptImg),
          buildUpsertCashbookStmt(env.DB, {
            refId: `expense_${id}`,
            dateKey: ex.dateKey,
            direction: 'out',
            amount: amt,
            paymentMode: payMethod,
            category,
            sourceType: 'expense',
            sourceId: id,
            partyName: '',
            note: String(ex.note || '').trim().slice(0, 300) || category,
            receiptImage: receiptImg,
          }),
        ]);
        return jsonResponse({ ok: true }, 201);
      }

      if (path.startsWith('/api/admin/expenses/') && method === 'PUT') {
        const id = decodeURIComponent(path.slice('/api/admin/expenses/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Invalid expense ID');
        const body = await readJsonBody<{ expense?: Partial<Omit<Expense, 'id' | 'createdAt'>> }>(
          request,
          ADMIN_JSON_MAX_BYTES
        );
        const existing = await env.DB.prepare('SELECT * FROM expenses WHERE id = ? LIMIT 1')
          .bind(id)
          .first<Record<string, unknown>>();
        if (!existing) return errorResponse('Expense not found', 404);

        const ex = body?.expense ?? {};
        const nextDateKey = ex.dateKey ? String(ex.dateKey).trim() : String(existing.date_key);
        const nextAmt = ex.amount !== undefined ? Number(ex.amount) : Number(existing.amount);
        if (!isValidDateKey(nextDateKey) || !Number.isFinite(nextAmt) || nextAmt <= 0 || nextAmt > 10_000_000) {
          return errorResponse('Invalid expense payload');
        }
        const nextCategory =
          ex.category && VALID_EXPENSE_CATEGORIES.has(ex.category)
            ? ex.category
            : (String(existing.category || 'other') as ExpenseCategory);
        const nextPayMethod =
          ex.paymentMethod !== undefined
            ? normalizePaymentChannel(ex.paymentMethod)
            : normalizePaymentChannel(existing.payment_method);
        const nextNote =
          ex.note !== undefined ? String(ex.note).trim().slice(0, 300) : String(existing.note || '').trim().slice(0, 300);
        const nextReceipt =
          ex.receiptImage !== undefined ? String(ex.receiptImage || '').trim() : String(existing.receipt_image || '');
        if (nextReceipt.length > MAX_DOCUMENT_IMAGE_DATA_LEN) return errorResponse('Receipt image is too large');
        if (!isSafeImageUrl(nextReceipt)) return errorResponse('Invalid receipt image URL');

        await env.DB.batch([
          env.DB.prepare(
            `UPDATE expenses
             SET date_key = ?, category = ?, amount = ?, payment_method = ?, note = ?, receipt_image = ?
             WHERE id = ?`
          ).bind(nextDateKey, nextCategory, nextAmt, nextPayMethod, nextNote, nextReceipt, id),
          buildUpsertCashbookStmt(env.DB, {
            refId: `expense_${id}`,
            dateKey: nextDateKey,
            direction: 'out',
            amount: nextAmt,
            paymentMode: nextPayMethod,
            category: nextCategory,
            sourceType: 'expense',
            sourceId: id,
            partyName: '',
            note: nextNote || nextCategory,
            receiptImage: nextReceipt,
          }),
        ]);
        return jsonResponse({ ok: true });
      }

      if (path.startsWith('/api/admin/expenses/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/api/admin/expenses/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Invalid expense ID');
        await env.DB.batch([
          env.DB.prepare('DELETE FROM expenses WHERE id = ?').bind(id),
          buildDeleteCashbookStmt(env.DB, `expense_${id}`),
        ]);
        return jsonResponse({ ok: true });
      }

      // Channel Sales (Offline Dukaan Naqad & Mandi Phadi Naqad)
      if (path === '/api/admin/channel-sales' && method === 'GET') {
        const dateKey = url.searchParams.get('dateKey')?.trim() || '';
        if (dateKey && !isValidDateKey(dateKey)) return errorResponse('Invalid dateKey format', 400);
        const res = dateKey
          ? await env.DB.prepare(
              'SELECT * FROM channel_sales WHERE date_key = ? ORDER BY created_at DESC LIMIT 300'
            )
              .bind(dateKey)
              .all()
          : await env.DB.prepare(
              'SELECT * FROM channel_sales ORDER BY date_key DESC, created_at DESC LIMIT 300'
            ).all();
        return jsonResponse({ sales: (res.results ?? []).map(mapChannelSaleRow) });
      }

      if (path === '/api/admin/channel-sales' && method === 'POST') {
        const body = await readJsonBody<{
          id?: string;
          channel?: SalesChannel;
          amount?: number;
          paymentMethod?: PaymentChannel;
          dateKey?: string;
          note?: string;
          receiptImage?: string;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const id = (body?.id?.trim() || `cs_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`).slice(0, 100);
        const channel = body?.channel;
        const amt = Number(body?.amount);
        const dateKey = String(body?.dateKey || '').trim();
        const payMethod = normalizePaymentChannel(body?.paymentMethod);
        if (
          !channel ||
          !VALID_SALES_CHANNELS.has(channel) ||
          !isValidDateKey(dateKey) ||
          !Number.isFinite(amt) ||
          amt <= 0 ||
          amt > 50_000_000
        ) {
          return errorResponse('Valid sales channel, date, and positive cash amount are required');
        }
        const note = String(body?.note || '').trim().slice(0, 300);
        const receiptImg = String(body?.receiptImage || '').trim();
        if (receiptImg.length > MAX_DOCUMENT_IMAGE_DATA_LEN) return errorResponse('Receipt image is too large');
        if (!isSafeImageUrl(receiptImg)) return errorResponse('Invalid receipt image URL');

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO channel_sales (id, channel, amount, payment_method, date_key, note, receipt_image, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          ).bind(id, channel, Math.round(amt), payMethod, dateKey, note, receiptImg),
          buildUpsertCashbookStmt(env.DB, {
            refId: `sale_${id}`,
            dateKey,
            direction: 'in',
            amount: Math.round(amt),
            paymentMode: payMethod,
            category: 'offline_shop',
            sourceType: 'channel_sale',
            sourceId: id,
            partyName: 'Offline Shop',
            note: note || 'Offline Shop Cash Sale',
            receiptImage: receiptImg,
          }),
        ]);
        return jsonResponse(
          {
            ok: true,
            sale: { id, channel, amount: Math.round(amt), paymentMethod: payMethod, dateKey, note, receiptImage: receiptImg },
          },
          201
        );
      }

      if (path.startsWith('/api/admin/channel-sales/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/api/admin/channel-sales/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Invalid channel sale ID');
        await env.DB.batch([
          env.DB.prepare('DELETE FROM channel_sales WHERE id = ?').bind(id),
          buildDeleteCashbookStmt(env.DB, `sale_${id}`),
        ]);
        return jsonResponse({ ok: true });
      }

      // Customer Credit / Udhaar + Vasooli (Customer-wise ledger)
      if (path === '/api/admin/credits' && method === 'GET') {
        const res = await env.DB.prepare(
          'SELECT * FROM customer_credit ORDER BY date_key DESC, updated_at DESC LIMIT 400'
        ).all();
        return jsonResponse({ credits: (res.results ?? []).map(mapCreditRow) });
      }

      if (path === '/api/admin/credit-payments' && method === 'GET') {
        const res = await env.DB.prepare(
          'SELECT * FROM customer_credit_payments ORDER BY date_key DESC, created_at DESC LIMIT 500'
        ).all();
        return jsonResponse({ payments: (res.results ?? []).map(mapCustomerCreditPaymentRow) });
      }

      if (path === '/api/admin/credits/vasooli' && method === 'POST') {
        const body = await readJsonBody<{
          customerName?: string;
          customerPhone?: string;
          creditId?: string;
          amount?: number;
          paymentMethod?: PaymentChannel;
          dateKey?: string;
          note?: string;
          receiptImage?: string;
          logToCashbook?: boolean;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const amount = Math.round(Number(body?.amount));
        const payMethod = normalizePaymentChannel(body?.paymentMethod);
        const dateKey = String(body?.dateKey || '').trim() || getTodayDateKey();
        const customerName = String(body?.customerName || '').trim().slice(0, 100);
        const customerPhone = String(body?.customerPhone || '').trim().slice(0, 32);
        const targetCreditId = String(body?.creditId || '').trim();
        const note = String(body?.note || '').trim().slice(0, 300);
        const receiptImg = String(body?.receiptImage || '').trim();
        if (receiptImg.length > MAX_DOCUMENT_IMAGE_DATA_LEN) return errorResponse('Receipt image is too large');
        if (!isSafeImageUrl(receiptImg)) return errorResponse('Invalid receipt image URL');

        if (!Number.isFinite(amount) || amount <= 0 || amount > 50_000_000) {
          return errorResponse('Valid positive Vasooli amount is required');
        }
        if (!isValidDateKey(dateKey)) {
          return errorResponse('Valid date is required');
        }
        if (!targetCreditId && !customerName && !customerPhone) {
          return errorResponse('Customer details or credit entry ID are required');
        }

        const customerKey = normalizeCustomerKhataKey(customerPhone, customerName);
        let candidateRows: CustomerCredit[] = [];
        if (targetCreditId) {
          const r = await env.DB.prepare('SELECT * FROM customer_credit WHERE id = ? AND balance > 0 LIMIT 1')
            .bind(targetCreditId)
            .all();
          candidateRows = (r.results ?? []).map(mapCreditRow);
        } else {
          const normPhone = normalizePakistaniPhone(customerPhone);
          const phoneDigits = normPhone.replace(/\D/g, '');
          const intlPhone = phoneDigits.length >= 10 ? `92${phoneDigits.slice(-10)}` : '';
          const r =
            phoneDigits.length >= 7
              ? await env.DB.prepare(
                  `SELECT * FROM customer_credit
                   WHERE balance > 0
                     AND (customer_phone IN (?, ?, ?) OR customer_phone LIKE ? OR LOWER(TRIM(customer_name)) = LOWER(TRIM(?)))
                   ORDER BY date_key ASC, updated_at ASC`
                )
                  .bind(customerPhone, normPhone, intlPhone, `%${phoneDigits.slice(-7)}%`, customerName)
                  .all()
              : await env.DB.prepare(
                  `SELECT * FROM customer_credit
                   WHERE balance > 0 AND (customer_phone = ? OR LOWER(TRIM(customer_name)) = LOWER(TRIM(?)))
                   ORDER BY date_key ASC, updated_at ASC`
                )
                  .bind(customerPhone, customerName)
                  .all();
          candidateRows = (r.results ?? []).map(mapCreditRow);
        }

        const matched = targetCreditId
          ? candidateRows.filter((c) => c.id === targetCreditId)
          : candidateRows.filter(
              (c) => normalizeCustomerKhataKey(c.customerPhone, c.customerName) === customerKey
            );

        const totalOpen = matched.reduce((sum, c) => sum + Math.max(0, Math.round(c.balance)), 0);
        if (matched.length === 0 || totalOpen <= 0) {
          return errorResponse('No pending udhaar balance found for this customer', 400);
        }
        if (amount > totalOpen) {
          return errorResponse(`Vasooli exceeds remaining udhaar balance (Rs ${totalOpen})`, 400);
        }

        const resolvedName = customerName || matched[0].customerName;
        const resolvedPhone = customerPhone || matched[0].customerPhone;
        const resolvedKey = normalizeCustomerKhataKey(resolvedPhone, resolvedName);
        const paymentId = `ccp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const syncWallet = body?.logToCashbook !== false ? 1 : 0;

        let leftToApply = amount;
        const creditUpdateStmts: D1PreparedStatementLike[] = [];
        const creditAppliedMeta: Array<{ id: string; apply: number }> = [];
        for (const row of matched) {
          if (leftToApply <= 0) break;
          const rowBal = Math.max(0, Math.round(row.balance));
          const apply = Math.min(rowBal, leftToApply);
          if (apply <= 0) continue;
          creditAppliedMeta.push({ id: row.id, apply });
          creditUpdateStmts.push(
            env.DB.prepare(
              `UPDATE customer_credit
               SET amount_paid = amount_paid + ?,
                   balance = MAX(0, balance - ?),
                   updated_at = datetime('now')
               WHERE id = ? AND balance >= ?`
            ).bind(apply, apply, row.id, apply)
          );
          leftToApply -= apply;
        }

        const rollbackAppliedCredits = async (applied: Array<{ id: string; apply: number }>) => {
          if (applied.length === 0) return;
          await env.DB.batch(
            applied.map((u) =>
              env.DB.prepare(
                `UPDATE customer_credit
                 SET amount_paid = MAX(0, amount_paid - ?),
                     balance = MIN(amount_due, balance + ?),
                     updated_at = datetime('now')
                 WHERE id = ?`
              ).bind(u.apply, u.apply, u.id)
            )
          );
        };

        const appliedCreditUpdates: Array<{ id: string; apply: number }> = [];
        if (creditUpdateStmts.length > 0) {
          const creditResults = await env.DB.batch(creditUpdateStmts);
          let creditFailed = false;
          for (let i = 0; i < creditResults.length; i++) {
            if (Number(creditResults[i]?.meta?.changes ?? 0) > 0) {
              appliedCreditUpdates.push(creditAppliedMeta[i]);
            } else {
              creditFailed = true;
            }
          }
          if (creditFailed) {
            await rollbackAppliedCredits(appliedCreditUpdates);
            return errorResponse('Customer credit balance changed concurrently. Please refresh and try again.', 409);
          }
        }

        const stmts: D1PreparedStatementLike[] = [
          env.DB.prepare(
            `INSERT INTO customer_credit_payments (
               id, credit_id, customer_key, customer_name, customer_phone, amount, payment_method, date_key, note, receipt_image, sync_wallet, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          ).bind(
            paymentId,
            targetCreditId || matched[0].id,
            resolvedKey,
            resolvedName,
            resolvedPhone,
            amount,
            payMethod,
            dateKey,
            note || 'Vasooli received',
            receiptImg,
            syncWallet
          ),
        ];
        if (syncWallet === 1) {
          stmts.push(
            buildUpsertCashbookStmt(env.DB, {
              refId: `cust_pay_${paymentId}`,
              dateKey,
              direction: 'in',
              amount,
              paymentMode: payMethod,
              category: 'customer_vasooli',
              sourceType: 'customer_vasooli',
              sourceId: paymentId,
              partyName: resolvedName,
              note: note || 'Customer Vasooli',
              receiptImage: receiptImg,
            })
          );
        }

        try {
          await env.DB.batch(stmts);
        } catch (err) {
          await rollbackAppliedCredits(appliedCreditUpdates);
          throw err;
        }
        return jsonResponse(
          {
            ok: true,
            payment: {
              id: paymentId,
              creditId: targetCreditId || matched[0].id,
              customerKey: resolvedKey,
              customerName: resolvedName,
              customerPhone: resolvedPhone,
              amount,
              paymentMethod: payMethod,
              dateKey,
              note: note || 'Vasooli received',
              receiptImage: receiptImg,
            },
          },
          201
        );
      }

      if (path.startsWith('/api/admin/credits/') && method === 'PUT') {
        const id = decodeURIComponent(path.slice('/api/admin/credits/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Invalid credit ID');
        const body = await readJsonBody<Omit<CustomerCredit, 'id' | 'updatedAt'>>(request, ADMIN_JSON_MAX_BYTES);
        if (!body || !body.customerName?.trim() || !body.customerPhone?.trim() || !isValidDateKey(String(body.dateKey || ''))) {
          return errorResponse('Customer name, phone, and valid date are required');
        }
        const due = Number.isFinite(Number(body.amountDue)) ? Math.max(0, Number(body.amountDue)) : 0;
        const paid = Number.isFinite(Number(body.amountPaid)) ? Math.max(0, Number(body.amountPaid)) : 0;
        const balance = Number.isFinite(Number(body.balance)) ? Math.max(0, Number(body.balance)) : Math.max(0, due - paid);
        const channel: UdhaarChannel =
          body.channel && VALID_UDHAAR_CHANNELS.has(body.channel) ? body.channel : 'offline_dukaan';
        const orderId = String(body.orderId || '').trim().slice(0, 100);
        const receiptImg = String(body.receiptImage || '').trim();
        if (receiptImg.length > MAX_DOCUMENT_IMAGE_DATA_LEN) return errorResponse('Receipt image is too large');
        if (!isSafeImageUrl(receiptImg)) return errorResponse('Invalid receipt image URL');

        await env.DB.prepare(
          `INSERT INTO customer_credit (id, customer_name, customer_phone, channel, order_id, amount_due, amount_paid, balance, note, receipt_image, date_key, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(id) DO UPDATE SET
             customer_name = excluded.customer_name,
             customer_phone = excluded.customer_phone,
             channel = excluded.channel,
             order_id = excluded.order_id,
             amount_due = excluded.amount_due,
             amount_paid = excluded.amount_paid,
             balance = excluded.balance,
             note = excluded.note,
             receipt_image = excluded.receipt_image,
             date_key = excluded.date_key,
             updated_at = datetime('now')`
        )
          .bind(
            id,
            body.customerName.trim().slice(0, 100),
            body.customerPhone.trim().slice(0, 32),
            channel,
            orderId,
            due,
            paid,
            balance,
            String(body.note || '').trim().slice(0, 300),
            receiptImg,
            body.dateKey
          )
          .run();
        return jsonResponse({ ok: true });
      }

      if (path.startsWith('/api/admin/credits/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/api/admin/credits/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Invalid credit ID');
        await env.DB.prepare('DELETE FROM customer_credit WHERE id = ?').bind(id).run();
        return jsonResponse({ ok: true });
      }

      // Capital & Borrowed Loans + Repayments
      if (path === '/api/admin/capital' && method === 'GET') {
        const [loansRes, repRes] = await Promise.all([
          env.DB.prepare('SELECT * FROM capital_loans ORDER BY date_key DESC, created_at DESC LIMIT 300').all(),
          env.DB.prepare('SELECT * FROM capital_repayments ORDER BY date_key DESC, created_at DESC LIMIT 400').all(),
        ]);
        return jsonResponse({
          loans: (loansRes.results ?? []).map(mapCapitalLoanRow),
          repayments: (repRes.results ?? []).map(mapCapitalRepaymentRow),
        });
      }

      if (path === '/api/admin/capital' && method === 'POST') {
        const body = await readJsonBody<{
          id?: string;
          personName?: string;
          phone?: string;
          entryType?: CapitalEntryType;
          amount?: number;
          dateKey?: string;
          note?: string;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const personName = String(body?.personName || '').trim().slice(0, 100);
        const phone = String(body?.phone || '').trim().slice(0, 32);
        const entryType = body?.entryType;
        const amount = Math.round(Number(body?.amount));
        const dateKey = String(body?.dateKey || '').trim() || getTodayDateKey();
        const note = String(body?.note || '').trim().slice(0, 300);
        if (
          !personName ||
          !entryType ||
          !VALID_CAPITAL_ENTRY_TYPES.has(entryType) ||
          !isValidDateKey(dateKey) ||
          !Number.isFinite(amount) ||
          amount <= 0 ||
          amount > 100_000_000
        ) {
          return errorResponse('Valid person name, entry type, date, and positive amount are required');
        }
        const id = (body?.id?.trim() || `cap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`).slice(0, 100);
        await env.DB.prepare(
          `INSERT INTO capital_loans (id, person_name, phone, entry_type, amount, repaid_amount, date_key, note, created_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, datetime('now'))`
        )
          .bind(id, personName, phone, entryType, amount, dateKey, note)
          .run();
        return jsonResponse(
          {
            ok: true,
            loan: {
              id,
              personName,
              phone,
              entryType,
              amount,
              repaidAmount: 0,
              remainingBalance: amount,
              dateKey,
              note,
            },
          },
          201
        );
      }

      const repayCapitalMatch = path.match(/^\/api\/admin\/capital\/([^/]+)\/repay$/);
      if (repayCapitalMatch && method === 'POST') {
        const capitalId = decodeURIComponent(repayCapitalMatch[1]).trim();
        if (!capitalId || capitalId.length > 100) return errorResponse('Invalid capital ID');
        const body = await readJsonBody<{
          amount?: number;
          dateKey?: string;
          note?: string;
          fundingSource?: QarzFundingSource;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const amount = Math.round(Number(body?.amount));
        const dateKey = String(body?.dateKey || '').trim() || getTodayDateKey();
        const note = String(body?.note || '').trim().slice(0, 300);
        const fundingSource: QarzFundingSource =
          body?.fundingSource && VALID_QARZ_FUNDING_SOURCES.has(body.fundingSource)
            ? body.fundingSource
            : 'galla';
        if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000 || !isValidDateKey(dateKey)) {
          return errorResponse('Valid positive repayment amount and date are required');
        }
        const existingRow = await env.DB.prepare('SELECT * FROM capital_loans WHERE id = ? LIMIT 1')
          .bind(capitalId)
          .first<Record<string, unknown>>();
        if (!existingRow) {
          return errorResponse('Capital / loan entry not found', 404);
        }
        const loan = mapCapitalLoanRow(existingRow);
        if (amount > loan.remainingBalance) {
          return errorResponse(`Repayment exceeds remaining balance (Rs ${loan.remainingBalance})`, 400);
        }
        const repaymentId = `caprep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const updateRes = await env.DB.prepare(
          'UPDATE capital_loans SET repaid_amount = repaid_amount + ? WHERE id = ? AND (amount - repaid_amount) >= ?'
        )
          .bind(amount, capitalId, amount)
          .run();
        if (Number(updateRes.meta?.changes ?? 0) === 0) {
          return errorResponse('Loan balance changed concurrently. Please refresh and try again.', 409);
        }
        try {
          await env.DB.prepare(
            `INSERT INTO capital_repayments (id, capital_id, person_name, amount, funding_source, date_key, note, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          )
            .bind(repaymentId, capitalId, loan.personName, amount, fundingSource, dateKey, note || 'Qarz Wapsi')
            .run();
        } catch (err) {
          await env.DB.prepare('UPDATE capital_loans SET repaid_amount = MAX(0, repaid_amount - ?) WHERE id = ?')
            .bind(amount, capitalId)
            .run();
          throw err;
        }
        const nextRepaid = Math.round(loan.repaidAmount + amount);
        return jsonResponse(
          {
            ok: true,
            repayment: {
              id: repaymentId,
              capitalId,
              personName: loan.personName,
              amount,
              fundingSource,
              dateKey,
              note: note || 'Qarz Wapsi',
            },
            loan: {
              ...loan,
              repaidAmount: nextRepaid,
              remainingBalance: Math.max(0, Math.round(loan.amount - nextRepaid)),
            },
          },
          201
        );
      }

      if (path.startsWith('/api/admin/capital/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/api/admin/capital/'.length)).trim();
        if (!id || id.length > 100 || id.includes('/')) return errorResponse('Invalid capital ID');
        await env.DB.batch([
          env.DB.prepare('DELETE FROM capital_repayments WHERE capital_id = ?').bind(id),
          env.DB.prepare('DELETE FROM capital_loans WHERE id = ?').bind(id),
        ]);
        return jsonResponse({ ok: true });
      }

      // Staff, Partners & Owner (Mera Khata) Directory
      if (path === '/api/admin/staff-partners' && method === 'GET') {
        const res = await env.DB.prepare(
          'SELECT * FROM staff_partners ORDER BY created_at ASC LIMIT 200'
        ).all();
        return jsonResponse({ members: (res.results ?? []).map(mapStaffPartnerRow) });
      }

      if (
        (path === '/api/admin/staff-partners' && method === 'POST') ||
        (path.startsWith('/api/admin/staff-partners/') && method === 'PUT')
      ) {
        const idFromPath =
          method === 'PUT' ? decodeURIComponent(path.slice('/api/admin/staff-partners/'.length)).trim() : '';
        const body = await readJsonBody<{
          id?: string;
          personName?: string;
          role?: TeamRole;
          payType?: TeamPayType;
          payCycle?: StaffPayCycle;
          status?: PartnerStatus;
          partnerSlot?: PartnerSlot;
          sharePercentOrSalary?: number;
          phone?: string;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const personName = String(body?.personName || '').trim().slice(0, 100);
        const role = body?.role;
        const payType = body?.payType;
        const payCycle: StaffPayCycle =
          body?.payCycle && VALID_STAFF_PAY_CYCLES.has(body.payCycle) ? body.payCycle : 'monthly';
        const status: PartnerStatus =
          body?.status && VALID_PARTNER_STATUSES.has(body.status) ? body.status : 'active';
        const partnerSlot: PartnerSlot =
          body?.partnerSlot && VALID_PARTNER_SLOTS.has(body.partnerSlot) ? body.partnerSlot : '';
        const val = Number(body?.sharePercentOrSalary ?? 0);
        const phone = String(body?.phone || '').trim().slice(0, 32);

        if (
          !personName ||
          !role ||
          !VALID_TEAM_ROLES.has(role) ||
          !payType ||
          !VALID_TEAM_PAY_TYPES.has(payType) ||
          !Number.isFinite(val) ||
          val < 0 ||
          (payType === 'profit_share' && val > 100) ||
          val > 50_000_000
        ) {
          return errorResponse('Valid person name, role, pay type, and amount/percent are required');
        }

        const id = (
          idFromPath ||
          body?.id?.trim() ||
          (partnerSlot ? partnerSlot : `sp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`)
        ).slice(0, 100);
        const cleanVal = payType === 'profit_share' ? Math.round(val * 100) / 100 : Math.round(val);

        await env.DB.prepare(
          `INSERT INTO staff_partners (id, person_name, role, pay_type, pay_cycle, status, partner_slot, share_percent_or_salary, phone, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(id) DO UPDATE SET
             person_name = excluded.person_name,
             role = excluded.role,
             pay_type = excluded.pay_type,
             pay_cycle = excluded.pay_cycle,
             status = excluded.status,
             partner_slot = excluded.partner_slot,
             share_percent_or_salary = excluded.share_percent_or_salary,
             phone = excluded.phone`
        )
          .bind(id, personName, role, payType, payCycle, status, partnerSlot, cleanVal, phone)
          .run();

        return jsonResponse(
          {
            ok: true,
            member: {
              id,
              personName,
              role,
              payType,
              payCycle,
              status,
              partnerSlot,
              sharePercentOrSalary: cleanVal,
              phone,
            },
          },
          method === 'POST' ? 201 : 200
        );
      }

      if (path.startsWith('/api/admin/staff-partners/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/api/admin/staff-partners/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Invalid member ID');
        await env.DB.prepare('DELETE FROM staff_partners WHERE id = ?').bind(id).run();
        return jsonResponse({ ok: true });
      }

      // Equity, Salary & Owner Drawing Payouts
      if (path === '/api/admin/equity-payouts' && method === 'GET') {
        const res = await env.DB.prepare(
          'SELECT * FROM equity_payouts ORDER BY date_key DESC, created_at DESC LIMIT 400'
        ).all();
        return jsonResponse({ payouts: (res.results ?? []).map(mapEquityPayoutRow) });
      }

      if (path === '/api/admin/equity-payouts' && method === 'POST') {
        const body = await readJsonBody<{
          id?: string;
          personId?: string;
          personName?: string;
          role?: TeamRole;
          payoutType?: EquityPayoutType;
          amount?: number;
          paymentMethod?: PaymentChannel;
          dateKey?: string;
          note?: string;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const personId = String(body?.personId || '').trim().slice(0, 100);
        const personName = String(body?.personName || '').trim().slice(0, 100);
        const role = body?.role;
        const payoutType = body?.payoutType;
        const amount = Math.round(Number(body?.amount));
        const payMethod = normalizePaymentChannel(body?.paymentMethod);
        const dateKey = String(body?.dateKey || '').trim() || getTodayDateKey();
        const note = String(body?.note || '').trim().slice(0, 300);

        if (
          !personName ||
          !role ||
          !VALID_TEAM_ROLES.has(role) ||
          !payoutType ||
          !VALID_EQUITY_PAYOUT_TYPES.has(payoutType) ||
          !isValidDateKey(dateKey) ||
          !Number.isFinite(amount) ||
          amount <= 0 ||
          amount > 50_000_000
        ) {
          return errorResponse('Valid person, role, payout type, date, and positive amount are required');
        }

        const id = (body?.id?.trim() || `ep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`).slice(0, 100);
        const epStmts: D1PreparedStatementLike[] = [
          env.DB.prepare(
            `INSERT INTO equity_payouts (id, person_id, person_name, role, payout_type, amount, payment_method, date_key, note, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          ).bind(id, personId, personName, role, payoutType, amount, payMethod, dateKey, note),
        ];
        if (payoutType === 'salary') {
          epStmts.push(
            buildUpsertCashbookStmt(env.DB, {
              refId: `staff_sal_${id}`,
              dateKey,
              direction: 'out',
              amount,
              paymentMode: payMethod,
              category: 'staff_salary',
              sourceType: 'staff_salary',
              sourceId: id,
              partyName: personName,
              note: note || `Staff Salary (${personName})`,
            })
          );
        }
        await env.DB.batch(epStmts);

        return jsonResponse(
          {
            ok: true,
            payout: { id, personId, personName, role, payoutType, amount, paymentMethod: payMethod, dateKey, note },
          },
          201
        );
      }

      if (path.startsWith('/api/admin/equity-payouts/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/api/admin/equity-payouts/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Invalid payout ID');
        await env.DB.batch([
          env.DB.prepare('DELETE FROM equity_payouts WHERE id = ?').bind(id),
          env.DB.prepare("UPDATE peshgi_advances SET settled_id = '' WHERE settled_id = ?").bind(id),
          env.DB.prepare('DELETE FROM peshgi_advances WHERE id = ?').bind(`psh_cf_${id}`),
          buildDeleteCashbookStmt(env.DB, `staff_sal_${id}`),
        ]);
        return jsonResponse({ ok: true });
      }

      // Business Bank Transfer Log (Daily cash deposited from Galla to Business Bank Account)
      if (path === '/api/admin/bank-transfers' && method === 'GET') {
        const res = await env.DB.prepare(
          'SELECT * FROM bank_transfers ORDER BY date_key DESC, created_at DESC LIMIT 300'
        ).all();
        return jsonResponse({ transfers: (res.results ?? []).map(mapBankTransferRow) });
      }

      if (path === '/api/admin/bank-transfers' && method === 'POST') {
        const body = await readJsonBody<{ amount?: number; dateKey?: string; note?: string }>(
          request,
          ADMIN_JSON_MAX_BYTES
        );
        const amount = Math.round(Number(body?.amount));
        const dateKey = String(body?.dateKey || '').trim() || getTodayDateKey();
        const note = String(body?.note || '').trim().slice(0, 300);
        if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000 || !isValidDateKey(dateKey)) {
          return errorResponse('Valid positive transfer amount and date are required');
        }
        const id = `bt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        await env.DB.prepare(
          `INSERT INTO bank_transfers (id, amount, date_key, note, created_at)
           VALUES (?, ?, ?, ?, datetime('now'))`
        )
          .bind(id, amount, dateKey, note || 'Galla to Business Bank Account')
          .run();
        return jsonResponse(
          { ok: true, transfer: { id, amount, dateKey, note: note || 'Galla to Business Bank Account' } },
          201
        );
      }

      if (path.startsWith('/api/admin/bank-transfers/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/api/admin/bank-transfers/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Invalid bank transfer ID');
        await env.DB.prepare('DELETE FROM bank_transfers WHERE id = ?').bind(id).run();
        return jsonResponse({ ok: true });
      }

      // Live Business Wallet (Two-Bucket Business Bank + Physical Galla + Today Cash Flow Strip)
      if (path === '/api/admin/wallet' && method === 'GET') {
        const wallet = await computeLiveWalletSnapshot(env.DB);
        return jsonResponse({ wallet });
      }

      // Tijori & Qarz (Owner Investment Fund + Allah Fund + Owner Qarz Snapshot)
      if (path === '/api/admin/tijori' && method === 'GET') {
        const snap = await computeTijoriSnapshot(env.DB);
        const liveWallet = await computeLiveWalletSnapshot(env.DB, snap);
        return jsonResponse({
          summary: snap.summary,
          investmentEntries: snap.investmentEntries,
          allahEntries: snap.allahEntries,
          loans: snap.loans,
          repayments: snap.repayments,
          liveWallet,
        });
      }

      if (path === '/api/admin/investment-fund' && method === 'POST') {
        const body = await readJsonBody<{
          entryType?: InvestmentFundEntryType;
          amount?: number;
          purpose?: string;
          dateKey?: string;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const entryType = body?.entryType;
        const amount = Math.round(Number(body?.amount));
        const purpose = String(body?.purpose || '').trim().slice(0, 300);
        const dateKey = String(body?.dateKey || '').trim() || getTodayDateKey();
        if (
          !entryType ||
          !['own_investment', 'profit_deposit', 'investment_purchase', 'withdrawal'].includes(entryType) ||
          !Number.isFinite(amount) ||
          amount <= 0 ||
          amount > 100_000_000 ||
          !isValidDateKey(dateKey)
        ) {
          return errorResponse('Valid entry type, positive amount, and date are required');
        }
        if ((entryType === 'investment_purchase' || entryType === 'withdrawal') && !purpose) {
          return errorResponse('Please enter the item / purpose for this Investment purchase');
        }
        if (entryType === 'investment_purchase' || entryType === 'withdrawal') {
          const snap = await computeTijoriSnapshot(env.DB);
          const availableBucket = Math.max(0, Math.round(snap.summary.investmentFundBalance));
          if (amount > availableBucket) {
            return errorResponse(
              `Insufficient Investment Bucket balance (Available: Rs ${availableBucket})`,
              400
            );
          }
        }
        const id = `inv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const finalPurpose =
          purpose ||
          (entryType === 'own_investment'
            ? 'Owner Own Investment Deposit'
            : 'Owner Personal Profit Deposited to Business Account');
        await env.DB.prepare(
          `INSERT INTO investment_fund_entries (id, entry_type, amount, purpose, settlement_id, date_key, created_at)
           VALUES (?, ?, ?, ?, '', ?, datetime('now'))`
        )
          .bind(id, entryType, amount, finalPurpose, dateKey)
          .run();
        return jsonResponse(
          { ok: true, entry: { id, entryType, amount, purpose: finalPurpose, settlementId: '', dateKey } },
          201
        );
      }

      if (path.startsWith('/api/admin/investment-fund/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/api/admin/investment-fund/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Invalid entry ID');
        await env.DB.prepare("DELETE FROM investment_fund_entries WHERE id = ? AND COALESCE(settlement_id, '') = ''")
          .bind(id)
          .run();
        return jsonResponse({ ok: true });
      }

      if (path === '/api/admin/allah-fund/give' && method === 'POST') {
        const body = await readJsonBody<{
          amount?: number;
          paymentMethod?: PaymentChannel;
          dateKey?: string;
          note?: string;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const amount = Math.round(Number(body?.amount));
        const payMethod = normalizePaymentChannel(body?.paymentMethod);
        const dateKey = String(body?.dateKey || '').trim() || getTodayDateKey();
        const note = sanitizePlainText(body?.note || '', 300);
        if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000 || !isValidDateKey(dateKey)) {
          return errorResponse('Valid positive Sadqah amount and date are required');
        }
        const snap = await computeTijoriSnapshot(env.DB);
        const availableAllahFund = Math.max(0, snap.summary.allahFundBalance);
        if (amount > availableAllahFund) {
          return errorResponse(
            `Amount exceeds available Allah's Share Fund balance (Available: Rs ${availableAllahFund}).`,
            400
          );
        }
        const id = `sadqah_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const finalNote = note || 'Sadqah distributed';
        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO allah_fund_entries (id, entry_type, amount, payment_method, note, settlement_id, date_key, created_at)
             VALUES (?, 'sadqah_given', ?, ?, ?, '', ?, datetime('now'))`
          ).bind(id, amount, payMethod, finalNote, dateKey),
          buildUpsertCashbookStmt(env.DB, {
            refId: `sadqah_${id}`,
            dateKey,
            direction: 'out',
            amount,
            paymentMode: payMethod,
            category: 'sadqah',
            sourceType: 'sadqah',
            sourceId: id,
            partyName: "Allah's Share (Sadqah)",
            note: finalNote,
          }),
        ]);
        return jsonResponse(
          {
            ok: true,
            entry: {
              id,
              entryType: 'sadqah_given',
              amount,
              paymentMethod: payMethod,
              note: finalNote,
              dateKey,
            },
          },
          201
        );
      }

      if (path.startsWith('/api/admin/allah-fund/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/api/admin/allah-fund/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Invalid Allah Fund entry ID');
        await env.DB.batch([
          env.DB.prepare("DELETE FROM allah_fund_entries WHERE id = ? AND COALESCE(settlement_id, '') = ''").bind(id),
          buildDeleteCashbookStmt(env.DB, `sadqah_${id}`),
        ]);
        return jsonResponse({ ok: true });
      }

      // Mid-Week Peshgi / Cash Advances & Staff Salary Payment (with auto Peshgi deduction)
      if (path === '/api/admin/peshgi' && method === 'GET') {
        const res = await env.DB.prepare(
          'SELECT * FROM peshgi_advances ORDER BY date_key DESC, created_at DESC LIMIT 400'
        ).all();
        return jsonResponse({ advances: (res.results ?? []).map(mapPeshgiRow) });
      }

      if (path === '/api/admin/peshgi' && method === 'POST') {
        const body = await readJsonBody<{
          personId?: string;
          personName?: string;
          role?: TeamRole;
          amount?: number;
          paymentMethod?: PaymentChannel;
          dateKey?: string;
          note?: string;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const personId = String(body?.personId || '').trim().slice(0, 100);
        const personName = String(body?.personName || '').trim().slice(0, 100);
        const role = body?.role;
        const amount = Math.round(Number(body?.amount));
        const payMethod = normalizePaymentChannel(body?.paymentMethod);
        const dateKey = String(body?.dateKey || '').trim() || getTodayDateKey();
        const note = String(body?.note || '').trim().slice(0, 300);
        if (
          !personName ||
          !role ||
          !VALID_TEAM_ROLES.has(role) ||
          !Number.isFinite(amount) ||
          amount <= 0 ||
          amount > 50_000_000 ||
          !isValidDateKey(dateKey)
        ) {
          return errorResponse('Valid person, role, positive amount, and date are required');
        }
        const id = `psh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO peshgi_advances (id, person_id, person_name, role, amount, payment_method, is_carry_forward, date_key, note, settled_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, '', datetime('now'))`
          ).bind(id, personId, personName, role, amount, payMethod, dateKey, note || 'Mid-week Peshgi'),
          buildUpsertCashbookStmt(env.DB, {
            refId: `staff_peshgi_${id}`,
            dateKey,
            direction: 'out',
            amount,
            paymentMode: payMethod,
            category: 'staff_peshgi',
            sourceType: 'peshgi',
            sourceId: id,
            partyName: personName,
            note: note || `Peshgi (${personName})`,
          }),
        ]);
        return jsonResponse(
          {
            ok: true,
            advance: {
              id,
              personId,
              personName,
              role,
              amount,
              paymentMethod: payMethod,
              isCarryForward: false,
              dateKey,
              note: note || 'Mid-week Peshgi',
              settledId: '',
            },
          },
          201
        );
      }

      if (path.startsWith('/api/admin/peshgi/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/api/admin/peshgi/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Invalid Peshgi ID');
        await env.DB.batch([
          env.DB.prepare("DELETE FROM peshgi_advances WHERE id = ? AND COALESCE(settled_id, '') = ''").bind(id),
          buildDeleteCashbookStmt(env.DB, `staff_peshgi_${id}`),
        ]);
        return jsonResponse({ ok: true });
      }

      if (path === '/api/admin/staff-salary-pay' && method === 'POST') {
        const body = await readJsonBody<{
          personId?: string;
          personName?: string;
          grossSalary?: number;
          paymentMethod?: PaymentChannel;
          dateKey?: string;
          note?: string;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const personId = String(body?.personId || '').trim().slice(0, 100);
        const personName = String(body?.personName || '').trim().slice(0, 100);
        const grossSalary = Math.round(Number(body?.grossSalary));
        const payMethod = normalizePaymentChannel(body?.paymentMethod);
        const dateKey = String(body?.dateKey || '').trim() || getTodayDateKey();
        const note = String(body?.note || '').trim().slice(0, 260);
        if (
          !personName ||
          !Number.isFinite(grossSalary) ||
          grossSalary <= 0 ||
          grossSalary > 50_000_000 ||
          !isValidDateKey(dateKey)
        ) {
          return errorResponse('Valid worker name, positive salary amount, and date are required');
        }

        const payoutId = `sal_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        // Atomically claim all open Peshgi advances for this staff member so concurrent salary requests cannot double-deduct
        await env.DB.prepare(
          `UPDATE peshgi_advances
           SET settled_id = ?
           WHERE role = 'staff' AND COALESCE(settled_id, '') = ''
             AND (person_id = ? OR LOWER(TRIM(person_name)) = LOWER(TRIM(?)))`
        )
          .bind(payoutId, personId || '__none__', personName)
          .run();

        const claimedRes = await env.DB.prepare(
          'SELECT * FROM peshgi_advances WHERE settled_id = ?'
        )
          .bind(payoutId)
          .all();
        const claimedAdvances = (claimedRes.results ?? []).map(mapPeshgiRow);
        const totalClaimedPeshgi = claimedAdvances.reduce((s, a) => s + Math.round(a.amount), 0);
        const peshgiDeducted = Math.min(grossSalary, totalClaimedPeshgi);
        const excessPeshgiCarryForward = Math.max(0, totalClaimedPeshgi - grossSalary);
        const netPaidNow = Math.max(0, grossSalary - peshgiDeducted);
        const fullNote =
          totalClaimedPeshgi > 0
            ? `${note ? `${note} · ` : ''}Gross Rs ${grossSalary} − Peshgi Rs ${peshgiDeducted} = Net Cash Rs ${netPaidNow}${
                excessPeshgiCarryForward > 0 ? ` (Carry-forward Rs ${excessPeshgiCarryForward})` : ''
              }`
            : note || 'Staff Salary';

        const statements: D1PreparedStatementLike[] = [
          env.DB.prepare(
            `INSERT INTO equity_payouts (id, person_id, person_name, role, payout_type, amount, payment_method, date_key, note, created_at)
             VALUES (?, ?, ?, 'staff', 'salary', ?, ?, ?, ?, datetime('now'))`
          ).bind(payoutId, personId, personName, grossSalary, payMethod, dateKey, fullNote),
        ];
        if (excessPeshgiCarryForward > 0) {
          // Preserve unrecovered excess peshgi as a carry-forward advance (is_carry_forward=1 avoids double cash outflow)
          statements.push(
            env.DB.prepare(
              `INSERT INTO peshgi_advances (
                 id, person_id, person_name, role, amount, payment_method, is_carry_forward, date_key, note, settled_id, created_at
               ) VALUES (?, ?, ?, 'staff', ?, ?, 1, ?, ?, '', datetime('now'))`
            ).bind(
              `psh_cf_${payoutId}`,
              personId,
              personName,
              excessPeshgiCarryForward,
              payMethod,
              dateKey,
              `Carry-forward Peshgi after salary (${dateKey})`
            )
          );
        }
        // Individual peshgi advances were already logged as Cash Out when disbursed, so only log remaining netPaidNow!
        if (netPaidNow > 0) {
          statements.push(
            buildUpsertCashbookStmt(env.DB, {
              refId: `staff_sal_${payoutId}`,
              dateKey,
              direction: 'out',
              amount: netPaidNow,
              paymentMode: payMethod,
              category: 'staff_salary',
              sourceType: 'staff_salary',
              sourceId: payoutId,
              partyName: personName,
              note: fullNote,
            })
          );
        }

        try {
          await env.DB.batch(statements);
        } catch (err) {
          await env.DB.prepare("UPDATE peshgi_advances SET settled_id = '' WHERE settled_id = ?")
            .bind(payoutId)
            .run();
          throw err;
        }

        return jsonResponse(
          {
            ok: true,
            payout: {
              id: payoutId,
              personId,
              personName,
              role: 'staff',
              payoutType: 'salary',
              amount: grossSalary,
              paymentMethod: payMethod,
              dateKey,
              note: fullNote,
            },
            peshgiDeducted,
            excessPeshgiCarryForward,
            netPaidNow,
            netCashPaid: netPaidNow,
          },
          201
        );
      }

      // Unified Cashbook (Roznamcha — Single Source of Truth)
      if (path === '/api/admin/cashbook' && method === 'GET') {
        const dateKey = url.searchParams.get('dateKey')?.trim() || '';
        const start = url.searchParams.get('start')?.trim() || '';
        const end = url.searchParams.get('end')?.trim() || '';
        const paymentModeParam = url.searchParams.get('paymentMode')?.trim().toLowerCase() || '';
        const limitVal = parseBoundedInt(url.searchParams.get('limit'), 400, 1, 1000);

        if (dateKey && !isValidDateKey(dateKey)) return errorResponse('Invalid dateKey format', 400);
        if ((start && !isValidDateKey(start)) || (end && !isValidDateKey(end))) {
          return errorResponse('Invalid start/end date format', 400);
        }

        const clauses: string[] = [];
        const binds: unknown[] = [];
        if (dateKey) {
          clauses.push('c.date_key = ?');
          binds.push(dateKey);
        } else if (start && end) {
          clauses.push('c.date_key >= ? AND c.date_key <= ?');
          binds.push(start, end);
        }
        if (paymentModeParam === 'cash') {
          clauses.push("c.payment_mode NOT IN ('bank', 'jazzcash', 'easypaisa')");
        } else if (paymentModeParam === 'bank') {
          clauses.push("c.payment_mode IN ('bank', 'jazzcash', 'easypaisa')");
        }
        const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
        const [entriesRes, totalsRow, liveWallet] = await Promise.all([
          env.DB.prepare(
            `SELECT c.*,
                    COALESCE(
                      NULLIF(c.receipt_image, ''),
                      CASE c.source_type
                        WHEN 'expense' THEN ex.receipt_image
                        WHEN 'purchase' THEN pur.receipt_image
                        WHEN 'supplier_payment' THEN sp.receipt_image
                        WHEN 'channel_sale' THEN cs.receipt_image
                        WHEN 'customer_vasooli' THEN ccp.receipt_image
                        WHEN 'capital_purchase' THEN ct.receipt_image_url
                        ELSE ''
                      END,
                      ''
                    ) AS resolved_receipt_image
             FROM cashbook_entries c
             LEFT JOIN expenses ex ON c.source_type = 'expense' AND ex.id = c.source_id
             LEFT JOIN purchases pur ON c.source_type = 'purchase' AND pur.id = c.source_id
             LEFT JOIN supplier_payments sp ON c.source_type = 'supplier_payment' AND sp.id = c.source_id
             LEFT JOIN channel_sales cs ON c.source_type = 'channel_sale' AND cs.id = c.source_id
             LEFT JOIN customer_credit_payments ccp ON c.source_type = 'customer_vasooli' AND ccp.id = c.source_id
             LEFT JOIN capital_transactions ct ON c.source_type = 'capital_purchase' AND ct.id = c.source_id
             ${whereSql}
             ORDER BY c.date_key DESC, c.created_at DESC
             LIMIT ?`
          )
            .bind(...binds, limitVal)
            .all<Record<string, unknown>>(),
          env.DB.prepare(
            `SELECT
               COALESCE(SUM(CASE WHEN c.direction = 'in' THEN c.amount ELSE 0 END), 0) AS cash_in,
               COALESCE(SUM(CASE WHEN c.direction = 'out' THEN c.amount ELSE 0 END), 0) AS cash_out
             FROM cashbook_entries c
             ${whereSql}`
          )
            .bind(...binds)
            .first<{ cash_in: number; cash_out: number }>(),
          computeLiveWalletSnapshot(env.DB),
        ]);
        const entries = (entriesRes.results ?? []).map((row) =>
          mapCashbookEntryRow({
            ...row,
            receipt_image: row.resolved_receipt_image ?? row.receipt_image ?? '',
          })
        );
        const cashIn = Math.round(Number(totalsRow?.cash_in ?? 0));
        const cashOut = Math.round(Number(totalsRow?.cash_out ?? 0));
        return jsonResponse({
          entries,
          cashIn,
          cashOut,
          netBalance: cashIn - cashOut,
          liveWallet,
        });
      }

      if (path === '/api/admin/cashbook' && method === 'POST') {
        const body = await readJsonBody<{
          direction?: CashbookDirection;
          amount?: number;
          paymentMode?: PaymentChannel;
          category?: string;
          dateKey?: string;
          partyName?: string;
          note?: string;
          receiptImage?: string;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const direction = body?.direction === 'in' || body?.direction === 'out' ? body.direction : null;
        const amount = Math.round(Number(body?.amount));
        const dateKey = String(body?.dateKey || '').trim() || getTodayDateKey();
        const paymentMode = normalizePaymentChannel(body?.paymentMode);
        const category = String(body?.category || (direction === 'in' ? 'cash_in' : 'other')).trim().slice(0, 60);
        const partyName = String(body?.partyName || '').trim().slice(0, 120);
        const note = String(body?.note || '').trim().slice(0, 300);
        const receiptImage = String(body?.receiptImage || '').trim();
        if (receiptImage.length > MAX_DOCUMENT_IMAGE_DATA_LEN) return errorResponse('Receipt image is too large');
        if (!isSafeImageUrl(receiptImage)) return errorResponse('Invalid receipt image URL');

        if (!direction || !Number.isFinite(amount) || amount <= 0 || amount > 50_000_000 || !isValidDateKey(dateKey)) {
          return errorResponse('Valid direction (in/out), positive amount, and date are required');
        }
        const rawId = `man_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const refId = `manual_${rawId}`;
        await buildUpsertCashbookStmt(env.DB, {
          refId,
          dateKey,
          direction,
          amount,
          paymentMode,
          category,
          sourceType: 'manual',
          sourceId: rawId,
          partyName,
          note: note || (direction === 'in' ? 'Cash In' : 'Cash Out'),
          receiptImage,
        }).run();
        const savedId = `cb_${refId}`.slice(0, 110);
        return jsonResponse(
          {
            ok: true,
            entry: {
              id: savedId,
              refId,
              dateKey,
              direction,
              amount,
              paymentMode,
              category,
              sourceType: 'manual',
              sourceId: rawId,
              partyName,
              note: note || (direction === 'in' ? 'Cash In' : 'Cash Out'),
              receiptImage,
            },
          },
          201
        );
      }

      if (path.startsWith('/api/admin/cashbook/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/api/admin/cashbook/'.length)).trim();
        if (!id || id.length > 120) return errorResponse('Invalid cashbook entry ID');
        const res = await env.DB.prepare(
          "DELETE FROM cashbook_entries WHERE id = ? AND source_type = 'manual'"
        )
          .bind(id)
          .run();
        if ((res.meta?.changes ?? 0) === 0) {
          return errorResponse('Only manual cashbook entries can be deleted here; auto-synced entries follow their source record.', 400);
        }
        return jsonResponse({ ok: true });
      }

      // Staff Attendance Log (Present / Half Day / Absent)
      if (path === '/api/admin/staff-attendance' && method === 'GET') {
        const dateKey = url.searchParams.get('dateKey')?.trim() || '';
        const monthParam = url.searchParams.get('month')?.trim() || '';
        const start = url.searchParams.get('start')?.trim() || '';
        const end = url.searchParams.get('end')?.trim() || '';
        if (dateKey && !isValidDateKey(dateKey)) return errorResponse('Invalid dateKey format', 400);
        if (monthParam && !/^\d{4}-\d{2}$/.test(monthParam)) {
          return errorResponse('Invalid month format (expected YYYY-MM)', 400);
        }
        if ((start && !isValidDateKey(start)) || (end && !isValidDateKey(end))) {
          return errorResponse('Invalid start/end date format', 400);
        }
        const res = dateKey
          ? await env.DB.prepare('SELECT * FROM staff_attendance WHERE date_key = ? ORDER BY person_name ASC LIMIT 200')
              .bind(dateKey)
              .all()
          : monthParam
          ? await env.DB.prepare(
              'SELECT * FROM staff_attendance WHERE date_key >= ? AND date_key <= ? ORDER BY date_key DESC, person_name ASC LIMIT 2000'
            )
              .bind(`${monthParam}-01`, `${monthParam}-31`)
              .all()
          : start && end
          ? await env.DB.prepare(
              'SELECT * FROM staff_attendance WHERE date_key >= ? AND date_key <= ? ORDER BY date_key DESC, person_name ASC LIMIT 2000'
            )
              .bind(start, end)
              .all()
          : await env.DB.prepare('SELECT * FROM staff_attendance ORDER BY date_key DESC, person_name ASC LIMIT 1000').all();
        return jsonResponse({ records: (res.results ?? []).map(mapStaffAttendanceRow) });
      }

      if (path === '/api/admin/staff-attendance' && method === 'POST') {
        const body = await readJsonBody<{
          personId?: string;
          personName?: string;
          dateKey?: string;
          status?: 'present' | 'half_day' | 'absent';
          note?: string;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const personId = String(body?.personId || '').trim().slice(0, 100);
        const personName = String(body?.personName || '').trim().slice(0, 100);
        const dateKey = String(body?.dateKey || '').trim() || getTodayDateKey();
        const status =
          body?.status === 'present' || body?.status === 'half_day' || body?.status === 'absent'
            ? body.status
            : null;
        const note = String(body?.note || '').trim().slice(0, 200);
        if (!personId || !personName || !status || !isValidDateKey(dateKey)) {
          return errorResponse('Valid staff member, date, and attendance status are required');
        }
        const id = `att_${personId}_${dateKey}`.slice(0, 120);
        await env.DB.prepare(
          `INSERT INTO staff_attendance (id, person_id, person_name, date_key, status, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(person_id, date_key) DO UPDATE SET
             person_name = excluded.person_name,
             status = excluded.status,
             note = excluded.note`
        )
          .bind(id, personId, personName, dateKey, status, note)
          .run();
        return jsonResponse({ ok: true, record: { id, personId, personName, dateKey, status, note } }, 201);
      }

      // Tijori, Investment Capital, Partner Running Carry-Forward Ledger & Owner Loans Workspace
      if (path === '/api/admin/tijori-workspace' && method === 'GET') {
        const requestedEnd =
          url.searchParams.get('end')?.trim() ||
          url.searchParams.get('endDate')?.trim() ||
          undefined;
        const workspace = await computeTijoriWorkspace(env.DB, requestedEnd);
        return jsonResponse(workspace);
      }

      if (path === '/api/admin/capital-transactions' && method === 'POST') {
        const body = await readJsonBody<{
          personId?: string;
          personName?: string;
          role?: TeamRole;
          txType?: CapitalTxType;
          amount?: number;
          paymentMethod?: PaymentChannel;
          title?: string;
          receiptImageUrl?: string;
          dateKey?: string;
          note?: string;
        }>(request, 900_000);
        const txType = body?.txType;
        const amount = Math.round(Number(body?.amount));
        const dateKey = String(body?.dateKey || '').trim() || getTodayDateKey();
        // STRICT BANK-ONLY RULE: All Investment / Capital transactions route strictly through Business Bank Account (never Cash/Galla)
        const paymentMethod: PaymentChannel = 'bank';
        const role: TeamRole = body?.role === 'partner' ? 'partner' : 'owner';
        const personId = String(body?.personId || (role === 'owner' ? 'owner' : '')).trim().slice(0, 100);
        const personName = sanitizePlainText(
          body?.personName || (txType === 'purchase' ? 'Business Capital' : role === 'owner' ? 'Me (Owner)' : ''),
          100
        );
        const title = sanitizePlainText(body?.title || '', 160);
        const rawReceipt = typeof body?.receiptImageUrl === 'string' ? body.receiptImageUrl.trim() : '';
        if (rawReceipt.length > 700_000) {
          return errorResponse('Receipt image is too large (max 700 KB). Please compress and try again.', 400);
        }
        if (rawReceipt && !isSafeImageUrl(rawReceipt)) {
          return errorResponse('Invalid receipt image URL (SVG is not allowed).', 400);
        }
        const receiptImageUrl = rawReceipt;
        const note = sanitizePlainText(body?.note || '', 300);

        if (
          !txType ||
          !['in', 'reinvest', 'purchase', 'out'].includes(txType) ||
          !personName ||
          (txType === 'purchase' && !title) ||
          !Number.isFinite(amount) ||
          amount <= 0 ||
          amount > 100_000_000 ||
          !isValidDateKey(dateKey)
        ) {
          return errorResponse(
            txType === 'purchase'
              ? 'Item/Title, positive amount, and valid date are required for a capital purchase.'
              : 'Valid transaction type, person, positive amount, and date are required.',
            400
          );
        }

        const workspace = await computeTijoriWorkspace(env.DB);
        if (txType === 'out' || txType === 'purchase') {
          const availableBank = Math.max(0, workspace.bankBalance);
          if (amount > availableBank) {
            return errorResponse(
              `Insufficient Bank Balance (Available: Rs ${availableBank}). Investment transactions use Bank Account only.`,
              400
            );
          }
          const availableCapital = Math.max(0, workspace.totalInvestedCapital);
          if (amount > availableCapital) {
            return errorResponse(
              `${txType === 'purchase' ? 'Capital purchase' : 'Withdrawal'} exceeds Total Invested Capital (Available: Rs ${availableCapital}).`,
              400
            );
          }
          if (txType === 'out') {
            const personCap = workspace.capitalByPerson.find(
              (c) => (personId && c.personId === personId) || c.personName.toLowerCase() === personName.toLowerCase()
            );
            const personAvailable = Math.max(0, personCap?.netInvestedCapital ?? 0);
            if (!personCap || amount > personAvailable) {
              return errorResponse(
                `Withdrawal exceeds ${personName}'s invested capital (Available: Rs ${personAvailable}).`,
                400
              );
            }
          }
        } else if (txType === 'reinvest') {
          const acct = workspace.partnerAccounts.find(
            (a) => (personId && a.personId === personId) || a.personName.toLowerCase() === personName.toLowerCase()
          );
          const availableProfit = Math.max(0, acct?.currentRunningBalance ?? 0);
          if (amount > availableProfit) {
            return errorResponse(
              `Insufficient available profit balance for ${personName} to reinvest (Available: Rs ${availableProfit}).`,
              400
            );
          }
        }

        const id = `cap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const resolvedPersonId =
          txType === 'purchase' ? 'business_capital' : personId || `name:${personName.toLowerCase()}`;
        const defaultNote =
          txType === 'in'
            ? `Fresh Capital Added (${personName})`
            : txType === 'reinvest'
            ? `Profit Reinvested into Capital (${personName})`
            : txType === 'purchase'
            ? `Capital Purchase: ${title}`
            : `Capital Withdrawn (${personName})`;
        const finalNote = note || defaultNote;

        const stmts: D1PreparedStatementLike[] = [
          env.DB.prepare(
            `INSERT INTO capital_transactions (id, person_id, person_name, role, tx_type, amount, payment_method, title, receipt_image_url, date_key, note, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          ).bind(
            id,
            resolvedPersonId,
            personName,
            role,
            txType,
            amount,
            paymentMethod,
            title,
            receiptImageUrl,
            dateKey,
            finalNote
          ),
        ];

        if (txType === 'in') {
          stmts.push(
            buildUpsertCashbookStmt(env.DB, {
              refId: `cap_${id}`,
              dateKey,
              direction: 'in',
              amount,
              paymentMode: 'bank',
              category: 'capital_in',
              sourceType: 'capital',
              sourceId: id,
              partyName: personName,
              note: finalNote,
            })
          );
        } else if (txType === 'out') {
          stmts.push(
            buildUpsertCashbookStmt(env.DB, {
              refId: `cap_${id}`,
              dateKey,
              direction: 'out',
              amount,
              paymentMode: 'bank',
              category: 'capital_out',
              sourceType: 'capital',
              sourceId: id,
              partyName: personName,
              note: finalNote,
            })
          );
        } else if (txType === 'purchase') {
          stmts.push(
            buildUpsertCashbookStmt(env.DB, {
              refId: `cap_${id}`,
              dateKey,
              direction: 'out',
              amount,
              paymentMode: 'bank',
              category: 'capital_purchase',
              sourceType: 'capital_purchase',
              sourceId: id,
              partyName: title,
              note: finalNote,
              receiptImage: receiptImageUrl,
            })
          );
        } else if (txType === 'reinvest') {
          // Deduct from the person's running profit ledger without changing Cash/Bank (zero double-counting!)
          stmts.push(
            env.DB.prepare(
              `INSERT INTO partner_ledger_entries (id, person_id, person_name, role, entry_type, amount, payment_method, settlement_id, date_key, note, created_at)
               VALUES (?, ?, ?, ?, 'reinvest', ?, 'bank', '', ?, ?, datetime('now'))`
            ).bind(`pl_reinv_${id}`, resolvedPersonId, personName, role, amount, dateKey, finalNote)
          );
        }

        await env.DB.batch(stmts);
        return jsonResponse(
          {
            ok: true,
            transaction: {
              id,
              personId: resolvedPersonId,
              personName,
              role,
              txType,
              amount,
              paymentMethod,
              title,
              receiptImageUrl,
              dateKey,
              note: finalNote,
            },
          },
          201
        );
      }

      if (path.startsWith('/api/admin/capital-transactions/') && method === 'DELETE') {
        const id = safeDecodePathParam(path.slice('/api/admin/capital-transactions/'.length));
        if (!id || id.length > 100) return errorResponse('Invalid capital transaction ID', 400);
        await env.DB.batch([
          env.DB.prepare('DELETE FROM capital_transactions WHERE id = ?').bind(id),
          env.DB.prepare('DELETE FROM partner_ledger_entries WHERE id = ?').bind(`pl_reinv_${id}`),
          buildDeleteCashbookStmt(env.DB, `cap_${id}`),
        ]);
        return jsonResponse({ ok: true });
      }

      if (path === '/api/admin/partner-withdrawals' && method === 'POST') {
        const body = await readJsonBody<{
          personId?: string;
          personName?: string;
          role?: 'owner' | 'partner';
          amount?: number;
          paymentMethod?: PaymentChannel;
          dateKey?: string;
          note?: string;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const role: 'owner' | 'partner' = body?.role === 'owner' ? 'owner' : 'partner';
        const personId = String(body?.personId || (role === 'owner' ? 'owner' : '')).trim().slice(0, 100);
        const personName = sanitizePlainText(body?.personName || (role === 'owner' ? 'Me (Owner)' : ''), 100);
        const amount = Math.round(Number(body?.amount));
        const paymentMethod = normalizePaymentChannel(body?.paymentMethod);
        const dateKey = String(body?.dateKey || '').trim() || getTodayDateKey();
        const note = sanitizePlainText(body?.note || '', 300);

        if (
          !personId ||
          !personName ||
          !Number.isFinite(amount) ||
          amount <= 0 ||
          amount > 100_000_000 ||
          !isValidDateKey(dateKey)
        ) {
          return errorResponse('Valid account, positive amount, and date are required.', 400);
        }

        const id = `pwd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const finalNote = note || `Mid-week withdrawal (${personName})`;
        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO partner_ledger_entries (id, person_id, person_name, role, entry_type, amount, payment_method, settlement_id, date_key, note, created_at)
             VALUES (?, ?, ?, ?, 'withdrawal', ?, ?, '', ?, ?, datetime('now'))`
          ).bind(id, personId, personName, role, amount, paymentMethod, dateKey, finalNote),
          buildUpsertCashbookStmt(env.DB, {
            refId: `partner_wd_${id}`,
            dateKey,
            direction: 'out',
            amount,
            paymentMode: paymentMethod,
            category: 'partner_withdrawal',
            sourceType: 'partner_withdrawal',
            sourceId: id,
            partyName: personName,
            note: finalNote,
          }),
        ]);
        return jsonResponse(
          {
            ok: true,
            entry: {
              id,
              personId,
              personName,
              role,
              entryType: 'withdrawal',
              amount,
              paymentMethod,
              settlementId: '',
              dateKey,
              note: finalNote,
            },
          },
          201
        );
      }

      if (path.startsWith('/api/admin/partner-withdrawals/') && method === 'DELETE') {
        const id = safeDecodePathParam(path.slice('/api/admin/partner-withdrawals/'.length));
        if (!id || id.length > 100) return errorResponse('Invalid withdrawal ID', 400);
        const res = await env.DB.prepare(
          "DELETE FROM partner_ledger_entries WHERE id = ? AND entry_type = 'withdrawal' AND COALESCE(settlement_id, '') = ''"
        )
          .bind(id)
          .run();
        if ((res.meta?.changes ?? 0) === 0) {
          return errorResponse('Only unsettled mid-week withdrawals can be deleted.', 400);
        }
        await buildDeleteCashbookStmt(env.DB, `partner_wd_${id}`).run();
        return jsonResponse({ ok: true });
      }

      if (path === '/api/admin/owner-loans' && method === 'POST') {
        const body = await readJsonBody<{
          lenderName?: string;
          phone?: string;
          totalAmount?: number;
          depositMode?: OwnerLoanDepositMode;
          dateKey?: string;
          note?: string;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const lenderName = sanitizePlainText(body?.lenderName || '', 100);
        const phone = sanitizePlainText(body?.phone || '', 30);
        const totalAmount = Math.round(Number(body?.totalAmount));
        const rawMode = String(body?.depositMode || 'cash').trim().toLowerCase();
        const depositMode: OwnerLoanDepositMode =
          rawMode === 'bank' || rawMode === 'personal' ? rawMode : 'cash';
        const dateKey = String(body?.dateKey || '').trim() || getTodayDateKey();
        const note = sanitizePlainText(body?.note || '', 300);

        if (
          !lenderName ||
          !Number.isFinite(totalAmount) ||
          totalAmount <= 0 ||
          totalAmount > 100_000_000 ||
          !isValidDateKey(dateKey)
        ) {
          return errorResponse('Valid lender name, positive loan amount, and date are required.', 400);
        }

        const id = `qrz_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const finalNote = note || `Loan / Qarz from ${lenderName}`;
        const stmts: D1PreparedStatementLike[] = [
          env.DB.prepare(
            `INSERT INTO owner_loans (id, lender_name, phone, total_amount, repaid_amount, deposit_mode, date_key, note, created_at)
             VALUES (?, ?, ?, ?, 0, ?, ?, ?, datetime('now'))`
          ).bind(id, lenderName, phone, totalAmount, depositMode, dateKey, finalNote),
        ];

        if (depositMode === 'cash' || depositMode === 'bank') {
          stmts.push(
            buildUpsertCashbookStmt(env.DB, {
              refId: `owner_loan_${id}`,
              dateKey,
              direction: 'in',
              amount: totalAmount,
              paymentMode: depositMode,
              category: 'owner_loan_in',
              sourceType: 'owner_loan',
              sourceId: id,
              partyName: lenderName,
              note: finalNote,
            })
          );
        }

        await env.DB.batch(stmts);
        return jsonResponse(
          {
            ok: true,
            loan: {
              id,
              lenderName,
              phone,
              totalAmount,
              repaidAmount: 0,
              remainingBalance: totalAmount,
              depositMode,
              dateKey,
              note: finalNote,
            },
          },
          201
        );
      }

      const repayOwnerLoanMatch = path.match(/^\/api\/admin\/owner-loans\/([^/]+)\/repay$/);
      if (repayOwnerLoanMatch && method === 'POST') {
        const loanId = safeDecodePathParam(repayOwnerLoanMatch[1]);
        const body = await readJsonBody<{
          amount?: number;
          source?: OwnerLoanRepaymentSource;
          paymentMethod?: PaymentChannel;
          dateKey?: string;
          note?: string;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const amount = Math.round(Number(body?.amount));
        const rawSrc = String(body?.source || 'cash').trim().toLowerCase();
        const source: OwnerLoanRepaymentSource =
          rawSrc === 'profit_share' || rawSrc === 'bank' ? rawSrc : 'cash';
        const payMethod: PaymentChannel =
          source === 'bank'
            ? 'bank'
            : source === 'cash'
            ? 'cash'
            : normalizePaymentChannel(body?.paymentMethod);
        const dateKey = String(body?.dateKey || '').trim() || getTodayDateKey();
        const note = sanitizePlainText(body?.note || '', 300);

        if (!loanId || !Number.isFinite(amount) || amount <= 0 || amount > 100_000_000 || !isValidDateKey(dateKey)) {
          return errorResponse('Valid positive repayment amount and date are required.', 400);
        }

        const loanRow = await env.DB.prepare('SELECT * FROM owner_loans WHERE id = ? LIMIT 1')
          .bind(loanId)
          .first<Record<string, unknown>>();
        if (!loanRow) {
          return errorResponse('Loan record not found.', 404);
        }
        const loan = mapOwnerLoanRow(loanRow);
        if (amount > loan.remainingBalance) {
          return errorResponse(
            `Repayment exceeds remaining loan balance (Remaining: Rs ${loan.remainingBalance}).`,
            400
          );
        }

        if (source === 'profit_share') {
          const workspace = await computeTijoriWorkspace(env.DB);
          const ownerAcct = workspace.partnerAccounts.find((a) => a.role === 'owner');
          const availableOwnerProfit = Math.max(0, ownerAcct?.currentRunningBalance ?? 0);
          if (amount > availableOwnerProfit) {
            return errorResponse(
              `Insufficient Owner profit balance for Qarz repayment (Available: Rs ${availableOwnerProfit}).`,
              400
            );
          }
        }

        const repayId = `qrp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const finalNote = note || `Qarz payment to ${loan.lenderName}`;

        const loanUpdateRes = await env.DB.prepare(
          'UPDATE owner_loans SET repaid_amount = repaid_amount + ? WHERE id = ? AND (total_amount - repaid_amount) >= ?'
        )
          .bind(amount, loanId, amount)
          .run();
        if (Number(loanUpdateRes.meta?.changes ?? 0) === 0) {
          return errorResponse('Loan balance changed concurrently. Please refresh and try again.', 409);
        }

        const stmts: D1PreparedStatementLike[] = [
          env.DB.prepare(
            `INSERT INTO owner_loan_repayments (id, loan_id, lender_name, amount, source, payment_method, settlement_id, date_key, note, created_at)
             VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, datetime('now'))`
          ).bind(repayId, loanId, loan.lenderName, amount, source, payMethod, dateKey, finalNote),
          buildUpsertCashbookStmt(env.DB, {
            refId: `owner_loan_rep_${repayId}`,
            dateKey,
            direction: 'out',
            amount,
            paymentMode: payMethod,
            category: 'owner_loan_repay',
            sourceType: 'owner_loan',
            sourceId: repayId,
            partyName: loan.lenderName,
            note: finalNote,
          }),
        ];

        if (source === 'profit_share') {
          stmts.push(
            env.DB.prepare(
              `INSERT INTO partner_ledger_entries (id, person_id, person_name, role, entry_type, amount, payment_method, settlement_id, date_key, note, created_at)
               VALUES (?, 'owner', 'Me (Owner)', 'owner', 'qarz_deduction', ?, ?, '', ?, ?, datetime('now'))`
            ).bind(`pl_qrz_${repayId}`, amount, payMethod, dateKey, finalNote)
          );
        }

        try {
          await env.DB.batch(stmts);
        } catch (err) {
          await env.DB.prepare('UPDATE owner_loans SET repaid_amount = MAX(0, repaid_amount - ?) WHERE id = ?')
            .bind(amount, loanId)
            .run();
          throw err;
        }
        const newRepaid = loan.repaidAmount + amount;
        return jsonResponse(
          {
            ok: true,
            repayment: {
              id: repayId,
              loanId,
              lenderName: loan.lenderName,
              amount,
              source,
              settlementId: '',
              dateKey,
              note: finalNote,
            },
            loan: {
              ...loan,
              repaidAmount: newRepaid,
              remainingBalance: Math.max(0, loan.totalAmount - newRepaid),
            },
          },
          201
        );
      }

      if (path.startsWith('/api/admin/owner-loans/') && method === 'DELETE') {
        const loanId = safeDecodePathParam(path.slice('/api/admin/owner-loans/'.length));
        if (!loanId || loanId.length > 100) return errorResponse('Invalid loan ID', 400);
        const repRows = await env.DB.prepare('SELECT id FROM owner_loan_repayments WHERE loan_id = ? LIMIT 500')
          .bind(loanId)
          .all<{ id: string }>();
        const stmts: D1PreparedStatementLike[] = [
          env.DB.prepare('DELETE FROM owner_loans WHERE id = ?').bind(loanId),
          env.DB.prepare('DELETE FROM owner_loan_repayments WHERE loan_id = ?').bind(loanId),
          buildDeleteCashbookStmt(env.DB, `owner_loan_${loanId}`),
        ];
        for (const r of repRows.results ?? []) {
          stmts.push(buildDeleteCashbookStmt(env.DB, `owner_loan_rep_${r.id}`));
          stmts.push(env.DB.prepare('DELETE FROM partner_ledger_entries WHERE id = ?').bind(`pl_qrz_${r.id}`));
        }
        await env.DB.batch(stmts);
        return jsonResponse({ ok: true });
      }

      // Friday Hisab (Weekly Unsettled Period & 100% Profit Settlement Lock with Running Carry-Forward & Owner Qarz)
      if (path === '/api/admin/friday-hisab' && method === 'GET') {
        const requestedEnd =
          url.searchParams.get('end')?.trim() ||
          url.searchParams.get('endDate')?.trim() ||
          undefined;
        const summary = await computeFridayHisabSnapshot(env.DB, requestedEnd);
        return jsonResponse(summary);
      }

      if (path === '/api/admin/friday-hisab/settle' && method === 'POST') {
        const body = await readJsonBody<{
          periodEnd?: string;
          ownerDisposition?: OwnerSettlementDisposition;
          ownerTakeHome?: number;
          ownerQarzRepayment?: number;
          ownerQarzLoanId?: string;
          ownerQarzPayMode?: PaymentChannel;
          payoutMethod?: PaymentChannel;
          partnerDispositions?: Record<string, 'payout' | 'reinvest' | 'carry_forward'>;
          note?: string;
        }>(request, ADMIN_JSON_MAX_BYTES);
        const requestedEnd = body?.periodEnd?.trim() || getTodayDateKey();
        if (!isValidDateKey(requestedEnd)) {
          return errorResponse('Valid settlement end date (YYYY-MM-DD) is required');
        }
        const rawOwnerQarz = Number(body?.ownerQarzRepayment ?? 0);
        if (!Number.isFinite(rawOwnerQarz) || rawOwnerQarz < 0 || rawOwnerQarz > 100_000_000) {
          return errorResponse('Valid non-negative Owner Qarz repayment is required');
        }
        const ownerQarzRepayment = Math.round(rawOwnerQarz);
        const ownerQarzLoanId = String(body?.ownerQarzLoanId || '').trim().slice(0, 100);
        const ownerQarzPayMode = normalizePaymentChannel(body?.ownerQarzPayMode || body?.payoutMethod);
        const payoutMethod = normalizePaymentChannel(body?.payoutMethod);
        const partnerDispositions = body?.partnerDispositions ?? {};
        const note = sanitizePlainText(body?.note || '', 300);

        const workspaceBefore = await computeTijoriWorkspace(env.DB, requestedEnd);
        const snap = workspaceBefore.fridayHisab;
        if (!snap.hasUnsettledPeriod) {
          return errorResponse(
            `All dates up to ${snap.alreadySettledUpTo || requestedEnd} are already settled.`,
            409
          );
        }

        // Prevent overlapping settlement periods (e.g. concurrent requests with different periodEnd)
        const overlappingRow = await env.DB.prepare(
          'SELECT id, period_end FROM friday_settlements WHERE period_end >= ? LIMIT 1'
        )
          .bind(snap.periodStart)
          .first<{ id: string; period_end: string }>();
        if (overlappingRow) {
          return errorResponse(
            `Settlement period overlaps an existing settlement ending on ${overlappingRow.period_end}. Please refresh.`,
            409
          );
        }

        // Validate ownerQarzLoanId if specified
        let targetOwnerLoan: OwnerLoan | null = null;
        if (ownerQarzLoanId && ownerQarzRepayment > 0) {
          targetOwnerLoan = workspaceBefore.ownerLoans.find((l) => l.id === ownerQarzLoanId) ?? null;
          if (!targetOwnerLoan) {
            return errorResponse('Selected Qarz / loan record not found.', 404);
          }
          if (ownerQarzRepayment > targetOwnerLoan.remainingBalance) {
            return errorResponse(
              `Qarz payment exceeds remaining balance for ${targetOwnerLoan.lenderName} (Remaining: Rs ${targetOwnerLoan.remainingBalance}).`,
              400
            );
          }
        }

        const settlementId = `fri_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        // Combine open partner_ledger withdrawals & prior negative carry-forward with legacy peshgi
        const ownerAcct = workspaceBefore.partnerAccounts.find((a) => a.role === 'owner');
        const p1Acct = workspaceBefore.partnerAccounts.find((a) => a.partnerSlot === 'partner_1');
        const p2Acct = workspaceBefore.partnerAccounts.find((a) => a.partnerSlot === 'partner_2');
        const extraPartnerAccts = workspaceBefore.partnerAccounts.filter(
          (a) => a.role === 'partner' && a.partnerSlot !== 'partner_1' && a.partnerSlot !== 'partner_2' && a.active
        );

        const p1EffectiveDeduction = Math.max(
          0,
          (p1Acct?.withdrawalsThisWeek ?? snap.split.partner1Peshgi) - Math.min(0, p1Acct?.previousCarryForward ?? 0)
        );
        const p2EffectiveDeduction = Math.max(
          0,
          (p2Acct?.withdrawalsThisWeek ?? snap.split.partner2Peshgi) - Math.min(0, p2Acct?.previousCarryForward ?? 0)
        );
        const ownerEffectiveDeduction = Math.max(
          0,
          (ownerAcct?.withdrawalsThisWeek ?? snap.split.ownerPeshgi) - Math.min(0, ownerAcct?.previousCarryForward ?? 0)
        );

        const split = calculateFridaySplit({
          netProfit: snap.split.netProfit,
          partner1: {
            name: snap.split.partner1Name,
            active: snap.split.partner1Active,
            sharePercent: snap.split.partner1Percent,
            peshgi: p1EffectiveDeduction,
          },
          partner2: {
            name: snap.split.partner2Name,
            active: snap.split.partner2Active,
            sharePercent: snap.split.partner2Percent,
            peshgi: p2EffectiveDeduction,
          },
          ownerPeshgi: ownerEffectiveDeduction,
          ownerQarzRepayment,
        });

        // If >2 active partners exist, allocate their share out of the owner's residual percent (matching computeTijoriWorkspace preview)
        const extraPartnersTotalShare = extraPartnerAccts.reduce((s, ep) => s + Math.max(0, ep.weeklyProfitShare), 0);
        const effectiveOwnerGross =
          extraPartnerAccts.length > 0 && ownerAcct
            ? Math.max(0, ownerAcct.weeklyProfitShare)
            : Math.max(0, split.ownerGross - extraPartnersTotalShare);

        // Also factor in any positive carry-forward sitting on each person's ledger
        const ownerPrevPositive = Math.max(0, ownerAcct?.previousCarryForward ?? 0);
        const p1PrevPositive = Math.max(0, p1Acct?.previousCarryForward ?? 0);
        const p2PrevPositive = Math.max(0, p2Acct?.previousCarryForward ?? 0);

        const ownerNetBeforeQarz = Math.max(0, effectiveOwnerGross + ownerPrevPositive - ownerEffectiveDeduction);
        if (ownerQarzLoanId && ownerQarzRepayment > ownerNetBeforeQarz) {
          return errorResponse(
            `Owner Qarz payment (Rs ${ownerQarzRepayment}) exceeds Owner's available net profit share (Rs ${ownerNetBeforeQarz}).`,
            400
          );
        }

        const maxOwnerTakeHome = Math.max(0, ownerNetBeforeQarz - ownerQarzRepayment);
        let ownerTakeHome: number;
        let ownerDepositedToFund: number;
        let ownerDisposition: OwnerSettlementDisposition;

        if (body?.ownerTakeHome !== undefined && body?.ownerTakeHome !== null) {
          const parsedTakeHome = Number(body.ownerTakeHome);
          if (!Number.isFinite(parsedTakeHome) || parsedTakeHome < 0 || parsedTakeHome > maxOwnerTakeHome) {
            return errorResponse(
              `Owner Cash Take-Home must be between Rs 0 and Rs ${maxOwnerTakeHome}`,
              400
            );
          }
          ownerTakeHome = Math.round(parsedTakeHome);
          ownerDepositedToFund = Math.max(0, maxOwnerTakeHome - ownerTakeHome);
          ownerDisposition = ownerTakeHome === 0 && ownerDepositedToFund > 0 ? 'investment_fund' : 'personal';
        } else if (partnerDispositions?.owner === 'carry_forward') {
          ownerDisposition = 'personal';
          ownerDepositedToFund = 0;
          ownerTakeHome = 0;
        } else if (partnerDispositions?.owner === 'reinvest') {
          ownerDisposition = 'investment_fund';
          ownerDepositedToFund = maxOwnerTakeHome;
          ownerTakeHome = 0;
        } else {
          ownerDisposition = body?.ownerDisposition === 'investment_fund' ? 'investment_fund' : 'personal';
          ownerDepositedToFund = ownerDisposition === 'investment_fund' ? maxOwnerTakeHome : 0;
          ownerTakeHome = Math.max(0, maxOwnerTakeHome - ownerDepositedToFund);
        }

        const p1TotalPayable = Math.max(0, split.partner1Gross + p1PrevPositive - p1EffectiveDeduction);
        const p2TotalPayable = Math.max(0, split.partner2Gross + p2PrevPositive - p2EffectiveDeduction);

        const totalNewInvestmentAddition = split.investmentFundShare + ownerDepositedToFund;
        const walletBefore = snap.liveWallet ?? (await computeLiveWalletSnapshot(env.DB));
        const transferPlan = calculateFridayCashFlowTransfer({
          totalNewInvestmentAddition,
          cashFlowBankBalance: walletBefore.cashFlowBankBalance,
          gallaCashInHand: walletBefore.gallaCashInHand,
        });

        const membersRes = await env.DB.prepare('SELECT * FROM staff_partners ORDER BY created_at ASC LIMIT 200').all();
        const { partner1, partner2 } = resolvePartnerSlotConfigs((membersRes.results ?? []).map(mapStaffPartnerRow));

        const statements: D1PreparedStatementLike[] = [
          env.DB.prepare(
            `INSERT INTO friday_settlements (
               id, period_start, period_end, combined_sales, mandi_purchases, daily_expenses, staff_salaries, net_profit,
               partner1_name, partner1_percent, partner1_gross, partner1_peshgi, partner1_net_payable, partner1_carry_forward,
               partner2_name, partner2_percent, partner2_gross, partner2_peshgi, partner2_net_payable, partner2_carry_forward,
               investment_fund_share, allah_fund_share,
               owner_percent, owner_gross, owner_peshgi, owner_qarz_repayment, owner_net_available, owner_take_home,
               owner_disposition, owner_deposited_to_fund, transferred_from_bank, transferred_from_galla, note, settled_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          ).bind(
            settlementId,
            snap.periodStart,
            snap.periodEnd,
            snap.combinedSales,
            snap.mandiPurchases,
            snap.dailyExpenses,
            snap.staffSalaries,
            split.netProfit,
            split.partner1Name,
            split.partner1Percent,
            split.partner1Gross,
            split.partner1Peshgi,
            p1TotalPayable,
            split.partner1CarryForward,
            split.partner2Name,
            split.partner2Percent,
            split.partner2Gross,
            split.partner2Peshgi,
            p2TotalPayable,
            split.partner2CarryForward,
            split.investmentFundShare,
            split.allahFundShare,
            extraPartnerAccts.length > 0 && ownerAcct ? ownerAcct.sharePercent : split.ownerPercent,
            effectiveOwnerGross,
            split.ownerPeshgi,
            split.ownerQarzRepayment,
            maxOwnerTakeHome,
            ownerTakeHome,
            ownerDisposition,
            ownerDepositedToFund,
            transferPlan.transferredFromBank,
            transferPlan.transferredFromGalla,
            note || `Friday Settlement (${snap.periodStart} to ${snap.periodEnd})`
          ),
        ];

        // Lock all open partner & owner peshgi advances up to periodEnd
        for (const p of snap.unsettledPeshgi) {
          if (p.dateKey <= snap.periodEnd && (p.role === 'partner' || p.role === 'owner')) {
            statements.push(
              env.DB.prepare('UPDATE peshgi_advances SET settled_id = ? WHERE id = ?').bind(settlementId, p.id)
            );
          }
        }

        // Tag all open mid-week withdrawals in partner_ledger_entries with this settlementId
        statements.push(
          env.DB.prepare(
            `UPDATE partner_ledger_entries
             SET settlement_id = ?
             WHERE entry_type = 'withdrawal' AND COALESCE(settlement_id, '') = '' AND date_key <= ?`
          ).bind(settlementId, snap.periodEnd)
        );

        // Credit weekly profit_share into partner_ledger_entries for Owner & all active Partners
        if (effectiveOwnerGross > 0) {
          statements.push(
            env.DB.prepare(
              `INSERT INTO partner_ledger_entries (id, person_id, person_name, role, entry_type, amount, payment_method, settlement_id, date_key, note, created_at)
               VALUES (?, 'owner', 'Me (Owner)', 'owner', 'profit_share', ?, 'cash', ?, ?, ?, datetime('now'))`
            ).bind(
              `pl_ps_own_${settlementId}`,
              effectiveOwnerGross,
              settlementId,
              snap.periodEnd,
              `Weekly Profit Share (${extraPartnerAccts.length > 0 && ownerAcct ? ownerAcct.sharePercent : split.ownerPercent}% · ${snap.periodStart} to ${snap.periodEnd})`
            )
          );
        }
        if (split.partner1Active && split.partner1Gross > 0) {
          statements.push(
            env.DB.prepare(
              `INSERT INTO partner_ledger_entries (id, person_id, person_name, role, entry_type, amount, payment_method, settlement_id, date_key, note, created_at)
               VALUES (?, ?, ?, 'partner', 'profit_share', ?, 'cash', ?, ?, ?, datetime('now'))`
            ).bind(
              `pl_ps_p1_${settlementId}`,
              partner1.id,
              split.partner1Name,
              split.partner1Gross,
              settlementId,
              snap.periodEnd,
              `Weekly Profit Share (${split.partner1Percent}% · ${snap.periodStart} to ${snap.periodEnd})`
            )
          );
        }
        if (split.partner2Active && split.partner2Gross > 0) {
          statements.push(
            env.DB.prepare(
              `INSERT INTO partner_ledger_entries (id, person_id, person_name, role, entry_type, amount, payment_method, settlement_id, date_key, note, created_at)
               VALUES (?, ?, ?, 'partner', 'profit_share', ?, 'cash', ?, ?, ?, datetime('now'))`
            ).bind(
              `pl_ps_p2_${settlementId}`,
              partner2.id,
              split.partner2Name,
              split.partner2Gross,
              settlementId,
              snap.periodEnd,
              `Weekly Profit Share (${split.partner2Percent}% · ${snap.periodStart} to ${snap.periodEnd})`
            )
          );
        }
        for (let idx = 0; idx < extraPartnerAccts.length; idx++) {
          const ep = extraPartnerAccts[idx];
          if (ep.weeklyProfitShare > 0) {
            statements.push(
              env.DB.prepare(
                `INSERT INTO partner_ledger_entries (id, person_id, person_name, role, entry_type, amount, payment_method, settlement_id, date_key, note, created_at)
                 VALUES (?, ?, ?, 'partner', 'profit_share', ?, 'cash', ?, ?, ?, datetime('now'))`
              ).bind(
                `pl_ps_ep${idx + 3}_${settlementId}`,
                ep.personId,
                ep.personName,
                ep.weeklyProfitShare,
                settlementId,
                snap.periodEnd,
                `Weekly Profit Share (${ep.sharePercent}% · ${snap.periodStart} to ${snap.periodEnd})`
              )
            );
          }
        }

        // Legacy peshgi carry-forward only if no partner_ledger withdrawals drove the overdraw (avoid double-deducting!)
        const nextWeekDateKey = getNextDateKey(snap.periodEnd);
        const p1HasLedgerEntries = (p1Acct?.ledger.length ?? 0) > 0;
        const p2HasLedgerEntries = (p2Acct?.ledger.length ?? 0) > 0;
        if (!p1HasLedgerEntries && split.partner1Active && split.partner1CarryForward > 0) {
          statements.push(
            env.DB.prepare(
              `INSERT INTO peshgi_advances (
                 id, person_id, person_name, role, amount, payment_method, is_carry_forward, date_key, note, settled_id, created_at
               ) VALUES (?, ?, ?, 'partner', ?, 'cash', 1, ?, ?, '', datetime('now'))`
            ).bind(
              `psh_cf_p1_${settlementId}`,
              partner1.id,
              split.partner1Name,
              split.partner1CarryForward,
              nextWeekDateKey,
              `Carry-forward over-withdrawal from Friday Settlement (${snap.periodStart} to ${snap.periodEnd})`
            )
          );
        }
        if (!p2HasLedgerEntries && split.partner2Active && split.partner2CarryForward > 0) {
          statements.push(
            env.DB.prepare(
              `INSERT INTO peshgi_advances (
                 id, person_id, person_name, role, amount, payment_method, is_carry_forward, date_key, note, settled_id, created_at
               ) VALUES (?, ?, ?, 'partner', ?, 'cash', 1, ?, ?, '', datetime('now'))`
            ).bind(
              `psh_cf_p2_${settlementId}`,
              partner2.id,
              split.partner2Name,
              split.partner2CarryForward,
              nextWeekDateKey,
              `Carry-forward over-withdrawal from Friday Settlement (${snap.periodStart} to ${snap.periodEnd})`
            )
          );
        }

        // Auto-credit 10% Business Reserve Fund
        if (split.investmentFundShare > 0) {
          statements.push(
            env.DB.prepare(
              `INSERT INTO investment_fund_entries (id, entry_type, amount, purpose, settlement_id, date_key, created_at)
               VALUES (?, 'friday_allocation', ?, ?, ?, ?, datetime('now'))`
            ).bind(
              `inv_fri_${settlementId}`,
              split.investmentFundShare,
              `Friday Settlement 10% Business Reserve (${snap.periodStart} to ${snap.periodEnd})`,
              settlementId,
              snap.periodEnd
            )
          );
        }

        // Auto-credit 10% Reserve / Charity Allocation
        if (split.allahFundShare > 0) {
          statements.push(
            env.DB.prepare(
              `INSERT INTO allah_fund_entries (id, entry_type, amount, note, settlement_id, date_key, created_at)
               VALUES (?, 'friday_allocation', ?, ?, ?, ?, datetime('now'))`
            ).bind(
              `allah_fri_${settlementId}`,
              split.allahFundShare,
              `Friday Settlement 10% Allocation (${snap.periodStart} to ${snap.periodEnd})`,
              settlementId,
              snap.periodEnd
            )
          );
        }

        // Owner-only Qarz repayment from Friday Profit Share (other partners & 10% Reserve Fund untouched!)
        if (targetOwnerLoan && ownerQarzRepayment > 0) {
          const repayId = `qrp_fri_${settlementId}`;
          const qarzNote = `Friday Profit Qarz Payment to ${targetOwnerLoan.lenderName} (${snap.periodStart} to ${snap.periodEnd})`;
          statements.push(
            env.DB.prepare(
              'UPDATE owner_loans SET repaid_amount = repaid_amount + ? WHERE id = ? AND (total_amount - repaid_amount) >= ?'
            ).bind(ownerQarzRepayment, targetOwnerLoan.id, ownerQarzRepayment),
            env.DB.prepare(
              `INSERT INTO owner_loan_repayments (id, loan_id, lender_name, amount, source, payment_method, settlement_id, date_key, note, created_at)
               VALUES (?, ?, ?, ?, 'profit_share', ?, ?, ?, ?, datetime('now'))`
            ).bind(
              repayId,
              targetOwnerLoan.id,
              targetOwnerLoan.lenderName,
              ownerQarzRepayment,
              ownerQarzPayMode,
              settlementId,
              snap.periodEnd,
              qarzNote
            ),
            env.DB.prepare(
              `INSERT INTO partner_ledger_entries (id, person_id, person_name, role, entry_type, amount, payment_method, settlement_id, date_key, note, created_at)
               VALUES (?, 'owner', 'Me (Owner)', 'owner', 'qarz_deduction', ?, ?, ?, ?, ?, datetime('now'))`
            ).bind(`pl_qrz_${settlementId}`, ownerQarzRepayment, ownerQarzPayMode, settlementId, snap.periodEnd, qarzNote),
            buildUpsertCashbookStmt(env.DB, {
              refId: `owner_loan_rep_${repayId}`,
              dateKey: snap.periodEnd,
              direction: 'out',
              amount: ownerQarzRepayment,
              paymentMode: ownerQarzPayMode,
              category: 'owner_loan_repay',
              sourceType: 'owner_loan',
              sourceId: repayId,
              partyName: targetOwnerLoan.lenderName,
              note: qarzNote,
            })
          );
        }

        // Unwithdrawn Owner Profit deposited/reinvested into Investment Capital
        if (ownerDepositedToFund > 0) {
          statements.push(
            env.DB.prepare(
              `INSERT INTO investment_fund_entries (id, entry_type, amount, purpose, settlement_id, date_key, created_at)
               VALUES (?, 'profit_deposit', ?, ?, ?, ?, datetime('now'))`
            ).bind(
              `inv_own_${settlementId}`,
              ownerDepositedToFund,
              `Friday Owner Reinvested Profit (${snap.periodStart} to ${snap.periodEnd})`,
              settlementId,
              snap.periodEnd
            ),
            env.DB.prepare(
              `INSERT INTO partner_ledger_entries (id, person_id, person_name, role, entry_type, amount, payment_method, settlement_id, date_key, note, created_at)
               VALUES (?, 'owner', 'Me (Owner)', 'owner', 'reinvest', ?, 'cash', ?, ?, ?, datetime('now'))`
            ).bind(
              `pl_reinv_own_${settlementId}`,
              ownerDepositedToFund,
              settlementId,
              snap.periodEnd,
              `Reinvested Friday Profit (${snap.periodStart} to ${snap.periodEnd})`
            ),
            env.DB.prepare(
              `INSERT INTO capital_transactions (id, person_id, person_name, role, tx_type, amount, payment_method, date_key, note, created_at)
               VALUES (?, 'owner', 'Me (Owner)', 'owner', 'reinvest', ?, 'bank', ?, ?, datetime('now'))`
            ).bind(
              `cap_fri_own_${settlementId}`,
              ownerDepositedToFund,
              snap.periodEnd,
              `Reinvested Friday Profit (${snap.periodStart} to ${snap.periodEnd})`
            )
          );
        }

        // Record Owner actual Cash/Bank Take-Home
        if (ownerTakeHome > 0) {
          const ownNote = `Friday Owner Take-Home (${snap.periodStart} to ${snap.periodEnd})`;
          statements.push(
            env.DB.prepare(
              `INSERT INTO equity_payouts (id, person_id, person_name, role, payout_type, amount, payment_method, date_key, note, created_at)
               VALUES (?, 'owner', 'Me (Owner)', 'owner', 'owner_drawing', ?, ?, ?, ?, datetime('now'))`
            ).bind(`ep_own_${settlementId}`, ownerTakeHome, payoutMethod, snap.periodEnd, ownNote),
            env.DB.prepare(
              `INSERT INTO partner_ledger_entries (id, person_id, person_name, role, entry_type, amount, payment_method, settlement_id, date_key, note, created_at)
               VALUES (?, 'owner', 'Me (Owner)', 'owner', 'payout', ?, ?, ?, ?, ?, datetime('now'))`
            ).bind(`pl_pay_own_${settlementId}`, ownerTakeHome, payoutMethod, settlementId, snap.periodEnd, ownNote),
            buildUpsertCashbookStmt(env.DB, {
              refId: `partner_pay_own_${settlementId}`,
              dateKey: snap.periodEnd,
              direction: 'out',
              amount: ownerTakeHome,
              paymentMode: payoutMethod,
              category: 'partner_payout',
              sourceType: 'partner_payout',
              sourceId: `ep_own_${settlementId}`,
              partyName: 'Me (Owner)',
              note: ownNote,
            })
          );
        }

        // Record Partner 1, Partner 2, and any additional active partners (>2) settlement disposition
        const partnerSettlementRows = [
          {
            active: split.partner1Active,
            id: partner1.id,
            name: split.partner1Name,
            percent: split.partner1Percent,
            payable: p1TotalPayable,
            deducted: p1EffectiveDeduction,
            tag: 'p1',
          },
          {
            active: split.partner2Active,
            id: partner2.id,
            name: split.partner2Name,
            percent: split.partner2Percent,
            payable: p2TotalPayable,
            deducted: p2EffectiveDeduction,
            tag: 'p2',
          },
          ...extraPartnerAccts.map((ep, idx) => ({
            active: ep.active,
            id: ep.personId,
            name: ep.personName,
            percent: ep.sharePercent,
            payable: ep.netPayableThisWeek,
            deducted: Math.max(0, ep.withdrawalsThisWeek - Math.min(0, ep.previousCarryForward)),
            tag: `ep${idx + 3}`,
          })),
        ];

        for (const pr of partnerSettlementRows) {
          if (!pr.active || pr.payable <= 0) continue;
          const disp = partnerDispositions[pr.id] ?? 'payout';
          if (disp === 'reinvest') {
            const rNote = `Friday Profit Reinvested into Capital (${pr.name})`;
            statements.push(
              env.DB.prepare(
                `INSERT INTO partner_ledger_entries (id, person_id, person_name, role, entry_type, amount, payment_method, settlement_id, date_key, note, created_at)
                 VALUES (?, ?, ?, 'partner', 'reinvest', ?, 'cash', ?, ?, ?, datetime('now'))`
              ).bind(`pl_reinv_${pr.tag}_${settlementId}`, pr.id, pr.name, pr.payable, settlementId, snap.periodEnd, rNote),
              env.DB.prepare(
                `INSERT INTO capital_transactions (id, person_id, person_name, role, tx_type, amount, payment_method, date_key, note, created_at)
                 VALUES (?, ?, ?, 'partner', 'reinvest', ?, 'bank', ?, ?, datetime('now'))`
              ).bind(`cap_fri_${pr.tag}_${settlementId}`, pr.id, pr.name, pr.payable, snap.periodEnd, rNote)
            );
          } else if (disp === 'payout') {
            const pNote = `Friday Payout (${pr.percent}% · Deducted Rs ${pr.deducted})`;
            statements.push(
              env.DB.prepare(
                `INSERT INTO equity_payouts (id, person_id, person_name, role, payout_type, amount, payment_method, date_key, note, created_at)
                 VALUES (?, ?, ?, 'partner', 'profit_share', ?, ?, ?, ?, datetime('now'))`
              ).bind(`ep_${pr.tag}_${settlementId}`, pr.id, pr.name, pr.payable, payoutMethod, snap.periodEnd, pNote),
              env.DB.prepare(
                `INSERT INTO partner_ledger_entries (id, person_id, person_name, role, entry_type, amount, payment_method, settlement_id, date_key, note, created_at)
                 VALUES (?, ?, ?, 'partner', 'payout', ?, ?, ?, ?, ?, datetime('now'))`
              ).bind(`pl_pay_${pr.tag}_${settlementId}`, pr.id, pr.name, pr.payable, payoutMethod, settlementId, snap.periodEnd, pNote),
              buildUpsertCashbookStmt(env.DB, {
                refId: `partner_pay_${pr.tag}_${settlementId}`,
                dateKey: snap.periodEnd,
                direction: 'out',
                amount: pr.payable,
                paymentMode: payoutMethod,
                category: 'partner_payout',
                sourceType: 'partner_payout',
                sourceId: `ep_${pr.tag}_${settlementId}`,
                partyName: pr.name,
                note: pNote,
              })
            );
          }
          // If disp === 'carry_forward', positive profit_share remains in partner_ledger_entries for future weeks!
        }

        try {
          await env.DB.batch(statements);
        } catch (batchErr) {
          const msg = batchErr instanceof Error ? batchErr.message : '';
          if (msg.toLowerCase().includes('unique') || msg.toLowerCase().includes('constraint')) {
            return errorResponse('This Friday period has already been settled.', 409);
          }
          throw batchErr;
        }

        const updatedSnap = await computeFridayHisabSnapshot(env.DB, snap.periodEnd);
        const updatedWorkspace = await computeTijoriWorkspace(env.DB, snap.periodEnd);
        return jsonResponse(
          {
            ok: true,
            settlementId,
            ownerTakeHome,
            ownerDepositedToFund,
            totalNewInvestmentAddition,
            transferredFromBank: transferPlan.transferredFromBank,
            transferredFromGalla: transferPlan.transferredFromGalla,
            partner1CarryForward: split.partner1CarryForward,
            partner2CarryForward: split.partner2CarryForward,
            summary: updatedSnap,
            workspace: updatedWorkspace,
          },
          201
        );
      }

      // Live Unified Sales, Profit, Galla Check, Capital & Partner Share Analytics
      if (path === '/api/admin/analytics' && method === 'GET') {
        const startDate = url.searchParams.get('start')?.trim() || '';
        const endDate = url.searchParams.get('end')?.trim() || '';
        if (!isValidDateKey(startDate) || !isValidDateKey(endDate) || startDate > endDate) {
          return errorResponse('Valid start and end dateKey parameters (YYYY-MM-DD) are required.', 400);
        }

        const [
          ordRows,
          archRows,
          channelRows,
          manualCreditRows,
          creditRemainingRow,
          vasooliRow,
          purRows,
          expRows,
          payRows,
          udhaarRow,
          capitalInRangeRow,
          repayInRangeRow,
          staffMembersRes,
          payoutsInRangeRes,
          bankTransfersRow,
          peshgiInRangeRow,
          orderItemsRes,
          purchaseDetailRes,
          refundRows,
          tijoriSnap,
          productsCatRes,
          expCatRes,
        ] = await Promise.all([
          env.DB.prepare(
            `SELECT
               date_key,
               COUNT(*) AS orders_count,
               COALESCE(SUM(total), 0) AS total_sales,
               COALESCE(SUM(CASE WHEN payment_status = 'paid' AND NOT (payment_collected_method IN ('online_bank', 'jazzcash', 'easypaisa') OR (COALESCE(payment_collected_method, '') = '' AND payment_method = 'online_on_delivery')) THEN total ELSE 0 END), 0) AS paid_cash_sales,
               COALESCE(SUM(CASE WHEN payment_status = 'paid' AND (payment_collected_method IN ('online_bank', 'jazzcash', 'easypaisa') OR (COALESCE(payment_collected_method, '') = '' AND payment_method = 'online_on_delivery')) THEN total ELSE 0 END), 0) AS paid_bank_sales,
               COALESCE(SUM(CASE WHEN payment_status = 'credit' THEN total ELSE 0 END), 0) AS credit_sales
              FROM orders
             WHERE date_key >= ? AND date_key <= ? AND status = 'delivered'
             GROUP BY date_key
             ORDER BY date_key ASC
             LIMIT 3660`
          )
            .bind(startDate, endDate)
            .all<{
              date_key: string;
              orders_count: number;
              total_sales: number;
              paid_cash_sales: number;
              paid_bank_sales: number;
              credit_sales: number;
            }>(),
          env.DB.prepare(
            `SELECT date_key, order_count, total_sales, compressed_payload
             FROM archived_orders
             WHERE date_key >= ? AND date_key <= ?
             ORDER BY date_key ASC
             LIMIT 3660`
          )
            .bind(startDate, endDate)
            .all<{ date_key: string; order_count: number; total_sales: number; compressed_payload: string }>(),
          env.DB.prepare(
            `SELECT date_key, channel, COALESCE(SUM(amount), 0) AS total_amount
             FROM channel_sales
             WHERE date_key >= ? AND date_key <= ?
             GROUP BY date_key, channel
             ORDER BY date_key ASC
             LIMIT 7320`
          )
            .bind(startDate, endDate)
            .all<{ date_key: string; channel: string; total_amount: number }>(),
          env.DB.prepare(
            `SELECT date_key, channel, COALESCE(SUM(amount_due), 0) AS manual_udhaar
             FROM customer_credit
             WHERE date_key >= ? AND date_key <= ? AND COALESCE(order_id, '') = ''
             GROUP BY date_key, channel
             ORDER BY date_key ASC
             LIMIT 7320`
          )
            .bind(startDate, endDate)
            .all<{ date_key: string; channel?: string; manual_udhaar: number }>(),
          env.DB.prepare(
            `SELECT COALESCE(SUM(CASE WHEN balance > 0 THEN balance ELSE 0 END), 0) AS total_remaining
             FROM customer_credit`
          ).first<{ total_remaining: number }>(),
          env.DB.prepare(
            `SELECT COALESCE(SUM(amount), 0) AS total_vasooli
             FROM customer_credit_payments
             WHERE date_key >= ? AND date_key <= ?
               AND COALESCE(payment_method, 'cash') NOT IN ('refund_credit', 'credit_adjustment')`
          )
            .bind(startDate, endDate)
            .first<{ total_vasooli: number }>(),
          env.DB.prepare(
            `SELECT date_key, COALESCE(SUM(total_amount), 0) AS total_mandi_purchases, COALESCE(SUM(amount_paid_now), 0) AS purchases_paid
             FROM purchases
             WHERE date_key >= ? AND date_key <= ?
             GROUP BY date_key
             ORDER BY date_key ASC
             LIMIT 3660`
          )
            .bind(startDate, endDate)
            .all<{ date_key: string; total_mandi_purchases: number; purchases_paid: number }>(),
          env.DB.prepare(
            `SELECT date_key, COALESCE(SUM(amount), 0) AS total_other_expenses
             FROM expenses
             WHERE date_key >= ? AND date_key <= ?
             GROUP BY date_key
             ORDER BY date_key ASC
             LIMIT 3660`
          )
            .bind(startDate, endDate)
            .all<{ date_key: string; total_other_expenses: number }>(),
          env.DB.prepare(
            `SELECT date_key, COALESCE(SUM(amount), 0) AS extra_paid
             FROM supplier_payments
             WHERE date_key >= ? AND date_key <= ?
             GROUP BY date_key
             ORDER BY date_key ASC
             LIMIT 3660`
          )
            .bind(startDate, endDate)
            .all<{ date_key: string; extra_paid: number }>(),
          env.DB.prepare(
            `SELECT COALESCE(SUM(CASE WHEN balance > 0 THEN balance ELSE 0 END), 0) AS pending_udhaar FROM suppliers`
          ).first<{ pending_udhaar: number }>(),
          env.DB.prepare(
            `SELECT COALESCE(SUM(amount), 0) AS total_received
             FROM capital_loans
             WHERE date_key >= ? AND date_key <= ?`
          )
            .bind(startDate, endDate)
            .first<{ total_received: number }>(),
          env.DB.prepare(
            `SELECT COALESCE(SUM(amount), 0) AS total_repaid
             FROM capital_repayments
             WHERE date_key >= ? AND date_key <= ? AND COALESCE(funding_source, 'galla') = 'galla'`
          )
            .bind(startDate, endDate)
            .first<{ total_repaid: number }>(),
          env.DB.prepare('SELECT * FROM staff_partners ORDER BY created_at ASC LIMIT 200').all(),
          env.DB.prepare(
            `SELECT * FROM equity_payouts
             WHERE date_key >= ? AND date_key <= ?
             ORDER BY date_key DESC, created_at DESC
             LIMIT 2000`
          )
            .bind(startDate, endDate)
            .all(),
          env.DB.prepare(
            `SELECT COALESCE(SUM(amount), 0) AS total_transfers
             FROM bank_transfers
             WHERE date_key >= ? AND date_key <= ?`
          )
            .bind(startDate, endDate)
            .first<{ total_transfers: number }>(),
          env.DB.prepare(
            `SELECT COALESCE(SUM(amount), 0) AS total_peshgi
             FROM peshgi_advances
             WHERE date_key >= ? AND date_key <= ? AND COALESCE(settled_id, '') NOT LIKE 'sal_%'`
          )
            .bind(startDate, endDate)
            .first<{ total_peshgi: number }>(),
          env.DB.prepare(
            `SELECT items_json FROM orders WHERE date_key >= ? AND date_key <= ? AND status = 'delivered' LIMIT 2000`
          )
            .bind(startDate, endDate)
            .all<{ items_json: string }>(),
          env.DB.prepare(
            `SELECT vegetable_name, product_id, kg_bought, rate_per_kg, total_amount
             FROM purchases WHERE date_key >= ? AND date_key <= ? LIMIT 2000`
          )
            .bind(startDate, endDate)
            .all<{
              vegetable_name: string;
              product_id?: string;
              kg_bought: number;
              rate_per_kg: number;
              total_amount: number;
            }>(),
          env.DB.prepare(
            `SELECT date_key, refund_mode, COALESCE(SUM(amount), 0) AS total_refund
             FROM refunds
             WHERE date_key >= ? AND date_key <= ?
             GROUP BY date_key, refund_mode`
          )
            .bind(startDate, endDate)
            .all<{ date_key: string; refund_mode: string; total_refund: number }>(),
          computeTijoriSnapshot(env.DB),
          env.DB.prepare('SELECT id, name_en, category, unit FROM products LIMIT 500').all<{
            id: string;
            name_en: string;
            category: string;
            unit: string;
          }>(),
          env.DB.prepare(
            `SELECT category, COALESCE(SUM(amount), 0) AS total_amount
             FROM expenses
             WHERE date_key >= ? AND date_key <= ?
             GROUP BY category`
          )
            .bind(startDate, endDate)
            .all<{ category: string; total_amount: number }>(),
        ]);

        const byDate = new Map<string, DailySummary>();
        const ensureDay = (dk: string): DailySummary => {
          let row = byDate.get(dk);
          if (!row) {
            row = {
              id: dk,
              dateKey: dk,
              ordersCount: 0,
              totalSales: 0,
              totalMandiPurchases: 0,
              totalMandiPaid: 0,
              totalOtherExpenses: 0,
              grossProfit: 0,
              netProfit: 0,
            };
            byDate.set(dk, row);
          }
          return row;
        };

        let onlineOrdersCount = 0;
        let onlineOrdersTotal = 0;
        let onlinePaidCash = 0;
        let onlinePaidBank = 0;
        let onlineCreditTotal = 0;

        for (const r of ordRows.results ?? []) {
          const day = ensureDay(String(r.date_key));
          const cnt = Number(r.orders_count || 0);
          const tot = Number(r.total_sales || 0);
          day.ordersCount += cnt;
          day.totalSales += tot;
          onlineOrdersCount += cnt;
          onlineOrdersTotal += tot;
          onlinePaidCash += Number(r.paid_cash_sales || 0);
          onlinePaidBank += Number(r.paid_bank_sales || 0);
          onlineCreditTotal += Number(r.credit_sales || 0);
        }

        const archivedOrderItemLists: OrderItem[][] = [];
        for (const r of archRows.results ?? []) {
          const day = ensureDay(String(r.date_key));
          let activeCount = 0;
          let activeSales = 0;
          let activePaidCash = 0;
          let activePaidBank = 0;
          let activeCredit = 0;
          if (r.compressed_payload) {
            try {
              const parsed = JSON.parse(r.compressed_payload) as CompactArchivedOrder[];
              if (Array.isArray(parsed)) {
                for (const item of parsed) {
                  if (item.st === 'delivered') {
                    const amt = Number(item.t || 0);
                    activeCount += 1;
                    activeSales += amt;
                    if (Array.isArray(item.it) && item.it.length > 0) {
                      archivedOrderItemLists.push(
                        item.it.map((it) => ({
                          productId: String(it.productId || ''),
                          nameEn: String(it.nameEn || ''),
                          nameUr: String(it.nameUr || ''),
                          unit: normalizeProductUnit(it.unit),
                          qty: Number(it.qty || 0),
                          pricePerUnit: Number(it.pricePerUnit || 0),
                          lineTotal: Number(it.lineTotal || Math.round(Number(it.pricePerUnit || 0) * Number(it.qty || 0))),
                          ...(Number(it.costPrice || 0) > 0 ? { costPrice: Number(it.costPrice) } : {}),
                        }))
                      );
                    }
                    if (item.ps === 'paid') {
                      const pcm = String(item.pcm ?? '');
                      const pm = String(item.pm ?? '');
                      const isBank =
                        pcm === 'online_bank' ||
                        pcm === 'jazzcash' ||
                        pcm === 'easypaisa' ||
                        (!pcm && pm === 'online_on_delivery');
                      if (isBank) activePaidBank += amt;
                      else if (pcm !== 'udhaar') activePaidCash += amt;
                    }
                    if (item.ps === 'credit') activeCredit += amt;
                  }
                }
              }
            } catch {
              activeCount = Number(r.order_count || 0);
              activeSales = Number(r.total_sales || 0);
            }
          } else {
            activeCount = Number(r.order_count || 0);
            activeSales = Number(r.total_sales || 0);
          }
          day.ordersCount += activeCount;
          day.totalSales += activeSales;
          onlineOrdersCount += activeCount;
          onlineOrdersTotal += activeSales;
          onlinePaidCash += activePaidCash;
          onlinePaidBank += activePaidBank;
          onlineCreditTotal += activeCredit;
        }

        let dukaanNaqad = 0;
        let phadiNaqad = 0;
        for (const r of channelRows.results ?? []) {
          const amt = Number(r.total_amount || 0);
          const day = ensureDay(String(r.date_key));
          day.totalSales += amt;
          if (String(r.channel) === 'mandi_phadi') phadiNaqad += amt;
          else dukaanNaqad += amt;
        }

        let manualUdhaarSales = 0;
        for (const r of manualCreditRows.results ?? []) {
          const amt = Number(r.manual_udhaar || 0);
          const day = ensureDay(String(r.date_key));
          day.totalSales += amt;
          manualUdhaarSales += amt;
        }

        // Track Customer Refunds / Returns inside Total Weekly Costs (never mutate or clamp gross sales channels!)
        let refundsTotal = 0;
        let cashRefundsTotal = 0;
        for (const rf of refundRows.results ?? []) {
          const refAmt = Math.max(0, Math.round(Number(rf.total_refund || 0)));
          if (refAmt <= 0) continue;
          const day = ensureDay(String(rf.date_key));
          day.totalRefunds = (day.totalRefunds ?? 0) + refAmt;
          refundsTotal += refAmt;
          if (String(rf.refund_mode) === 'cash') {
            cashRefundsTotal += refAmt;
          }
        }

        let mandiPurchasesTotal = 0;
        let mandiCashPaid = 0;
        for (const r of purRows.results ?? []) {
          const day = ensureDay(String(r.date_key));
          const pur = Number(r.total_mandi_purchases || 0);
          const paidNow = Number(r.purchases_paid || 0);
          day.totalMandiPurchases += pur;
          day.totalMandiPaid += paidNow;
          mandiPurchasesTotal += pur;
          mandiCashPaid += paidNow;
        }

        let supplierPaymentsPaid = 0;
        for (const r of payRows.results ?? []) {
          const day = ensureDay(String(r.date_key));
          const extra = Number(r.extra_paid || 0);
          day.totalMandiPaid += extra;
          supplierPaymentsPaid += extra;
        }

        let dailyExpensesTotal = 0;
        for (const r of expRows.results ?? []) {
          const day = ensureDay(String(r.date_key));
          const exp = Number(r.total_other_expenses || 0);
          day.totalOtherExpenses += exp;
          dailyExpensesTotal += exp;
        }

        const payoutsInRange = (payoutsInRangeRes.results ?? []).map(mapEquityPayoutRow);
        let fixedStaffSalariesPaid = 0;
        let ownerDrawingsPaid = 0;
        let profitSharePayoutsPaid = 0;
        const profitSharePaidByPersonId = new Map<string, number>();
        const profitSharePaidByName = new Map<string, number>();

        for (const p of payoutsInRange) {
          if (p.payoutType === 'salary') {
            fixedStaffSalariesPaid += p.amount;
            const day = ensureDay(p.dateKey);
            day.totalOtherExpenses += p.amount;
          } else if (p.payoutType === 'owner_drawing') {
            ownerDrawingsPaid += p.amount;
          } else if (p.payoutType === 'profit_share') {
            profitSharePayoutsPaid += p.amount;
            if (p.personId) {
              profitSharePaidByPersonId.set(
                p.personId,
                (profitSharePaidByPersonId.get(p.personId) ?? 0) + p.amount
              );
            }
            const nameKey = p.personName.trim().toLowerCase();
            if (nameKey) {
              profitSharePaidByName.set(nameKey, (profitSharePaidByName.get(nameKey) ?? 0) + p.amount);
            }
          }
        }

        const staffMembers = (staffMembersRes.results ?? []).map(mapStaffPartnerRow);
        const { partner1, partner2 } = resolvePartnerSlotConfigs(staffMembers);
        const profitShareMembers = staffMembers
          .filter((m) => m.payType === 'profit_share' && m.status !== 'inactive' && m.sharePercentOrSalary > 0)
          .map((m) => ({
            id: m.id,
            personName: m.personName,
            role: m.role,
            sharePercent: m.sharePercentOrSalary,
            paidInPeriod:
              profitSharePaidByPersonId.get(m.id) ??
              profitSharePaidByName.get(m.personName.trim().toLowerCase()) ??
              0,
          }));

        const pendingSupplierUdhaar = Math.round(Number(udhaarRow?.pending_udhaar ?? 0));
        const overview = calculateSalesProfitOverview({
          onlineOrdersTotal,
          onlineOrdersCount,
          onlinePaidCash,
          onlineCreditTotal,
          dukaanNaqad,
          phadiNaqad,
          manualUdhaarSales,
          customerUdhaarVasooli: Number(vasooliRow?.total_vasooli ?? 0),
          customerUdhaarRemaining: Number(creditRemainingRow?.total_remaining ?? 0),
          mandiPurchasesTotal,
          mandiCashPaid,
          supplierPaymentsPaid,
          supplierRemainingUdhaar: pendingSupplierUdhaar,
          dailyExpensesTotal,
          fixedStaffSalariesPaid,
          refundsTotal,
          cashRefundsTotal,
          ownerDrawingsPaid,
          profitSharePayoutsPaid,
          capitalReceivedInPeriod: Number(capitalInRangeRow?.total_received ?? 0),
          loanRepaymentsInPeriod: Number(repayInRangeRow?.total_repaid ?? 0),
          bankTransfersInPeriod: Number(bankTransfersRow?.total_transfers ?? 0),
          peshgiAdvancesInPeriod: Number(peshgiInRangeRow?.total_peshgi ?? 0),
          investmentFundBalance: tijoriSnap.summary.investmentFundBalance,
          allahFundBalance: tijoriSnap.summary.allahFundBalance,
          ownerPersonalProfitBalance: tijoriSnap.summary.ownerPersonalProfitBalance,
          totalOwnCapitalAllTime: tijoriSnap.summary.totalOwnInvestment,
          totalBorrowedLoansAllTime: tijoriSnap.summary.totalLoansBorrowed,
          totalLoansRepaidAllTime: tijoriSnap.summary.totalLoansRepaid,
          remainingLoansPayableAllTime: tijoriSnap.summary.remainingLoansPayable,
          partner1Config: {
            name: partner1.name,
            active: partner1.active,
            sharePercent: partner1.sharePercent,
          },
          partner2Config: {
            name: partner2.name,
            active: partner2.active,
            sharePercent: partner2.sharePercent,
          },
          profitShareMembers,
        });

        const liveWallet = await computeLiveWalletSnapshot(env.DB, tijoriSnap);

        let manualDukaanUdhaar = 0;
        let manualPhadiUdhaar = 0;
        for (const r of manualCreditRows.results ?? []) {
          const amt = Number(r.manual_udhaar || 0);
          if (String(r.channel) === 'mandi_phadi') manualPhadiUdhaar += amt;
          else manualDukaanUdhaar += amt;
        }

        const parsedOrderItemLists: OrderItem[][] = [...archivedOrderItemLists];
        for (const r of orderItemsRes.results ?? []) {
          if (!r.items_json) continue;
          try {
            const items = JSON.parse(r.items_json);
            if (Array.isArray(items)) parsedOrderItemLists.push(items as OrderItem[]);
          } catch {
            // ignore malformed order items json
          }
        }
        const itemWiseProfit = computeItemWiseProfit({
          orderItemLists: parsedOrderItemLists,
          purchases: (purchaseDetailRes.results ?? []).map((p) => ({
            vegetableName: String(p.vegetable_name || ''),
            productId: String(p.product_id || ''),
            kgBought: Number(p.kg_bought || 0),
            ratePerKg: Number(p.rate_per_kg || 0),
            totalAmount: Number(p.total_amount || 0),
          })),
        });
        const channelComparison = computeChannelComparison({
          onlineSales: onlineOrdersTotal,
          offlineShopSales: dukaanNaqad + manualDukaanUdhaar + phadiNaqad + manualPhadiUdhaar,
          mandiStallSales: 0,
          totalCogs: mandiPurchasesTotal,
          totalOperatingExpenses: dailyExpensesTotal + fixedStaffSalariesPaid + refundsTotal,
        });

        const categorySales = computeCategorySalesBreakdown({
          orderItemLists: parsedOrderItemLists,
          products: (productsCatRes.results ?? []).map((p) => ({
            id: String(p.id || ''),
            nameEn: String(p.name_en || ''),
            category: String(p.category || 'vegetable'),
            unit: String(p.unit || 'kg'),
          })),
        });
        let deliveryExpensesTotal = 0;
        let operatingExpensesTotal = 0;
        for (const r of expCatRes.results ?? []) {
          const cat = String(r.category || '').toLowerCase();
          const amt = Math.round(Number(r.total_amount || 0));
          if (
            cat === 'fuel' ||
            cat === 'petrol' ||
            cat === 'transport' ||
            cat === 'phadi_kiraya' ||
            cat === 'mazdoori'
          ) {
            deliveryExpensesTotal += amt;
          } else {
            operatingExpensesTotal += amt;
          }
        }

        const days = Array.from(byDate.values())
          .map((d) => {
            const grossProfit = d.totalSales - d.totalMandiPurchases;
            const netProfit = grossProfit - d.totalOtherExpenses - (d.totalRefunds ?? 0);
            return { ...d, grossProfit, netProfit };
          })
          .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

        return jsonResponse({
          days,
          pendingSupplierUdhaar,
          overview: {
            ...overview,
            deliveryExpensesTotal,
            operatingExpensesTotal,
            onlinePaidBank,
            cashFlowBankBalance: liveWallet.cashFlowBankBalance,
            totalBankBalance: liveWallet.totalBankBalance,
            liveWallet,
            channelComparison,
            itemWiseProfit,
            categorySales,
          },
        });
      }

      // Daily Summaries (Mandi Accounting — combines active + archived_orders)
      if (path === '/api/admin/daily-summaries' && method === 'GET') {
        const maxDays = parseBoundedInt(url.searchParams.get('limit'), 31, 1, 365);
        const res = await env.DB.prepare(
          'SELECT * FROM daily_summary ORDER BY date_key DESC LIMIT ?'
        )
          .bind(maxDays)
          .all();
        return jsonResponse({ summaries: (res.results ?? []).map(mapSummaryRow) });
      }

      const recomputeMatch = path.match(/^\/api\/admin\/daily-summaries\/([^/]+)\/recompute$/);
      if (recomputeMatch && method === 'POST') {
        const dateKey = decodeURIComponent(recomputeMatch[1]).trim();
        if (!isValidDateKey(dateKey)) {
          return errorResponse('Invalid dateKey format (expected YYYY-MM-DD)', 400);
        }
        const [ordAgg, archRow, purAgg, expAgg, payAgg] = await Promise.all([
          env.DB.prepare(
            "SELECT COUNT(*) AS orders_count, COALESCE(SUM(total), 0) AS total_sales FROM orders WHERE date_key = ? AND status = 'delivered'"
          )
            .bind(dateKey)
            .first<{ orders_count: number; total_sales: number }>(),
          env.DB.prepare('SELECT compressed_payload, total_sales FROM archived_orders WHERE date_key = ? LIMIT 1')
            .bind(dateKey)
            .first<{ compressed_payload: string; total_sales: number }>(),
          env.DB.prepare(
            'SELECT COALESCE(SUM(total_amount), 0) AS total_mandi_purchases, COALESCE(SUM(amount_paid_now), 0) AS purchases_paid FROM purchases WHERE date_key = ?'
          )
            .bind(dateKey)
            .first<{ total_mandi_purchases: number; purchases_paid: number }>(),
          env.DB.prepare(
            'SELECT COALESCE(SUM(amount), 0) AS total_other_expenses FROM expenses WHERE date_key = ?'
          )
            .bind(dateKey)
            .first<{ total_other_expenses: number }>(),
          env.DB.prepare(
            'SELECT COALESCE(SUM(amount), 0) AS extra_paid FROM supplier_payments WHERE date_key = ?'
          )
            .bind(dateKey)
            .first<{ extra_paid: number }>(),
        ]);

        let archivedActiveCount = 0;
        let archivedActiveSales = 0;
        if (archRow?.compressed_payload) {
          try {
            const parsed = JSON.parse(archRow.compressed_payload) as CompactArchivedOrder[];
            if (Array.isArray(parsed)) {
              for (const item of parsed) {
                if (item.st !== 'cancelled' && item.st !== 'failed') {
                  archivedActiveCount += 1;
                  archivedActiveSales += Number(item.t || 0);
                }
              }
            }
          } catch {
            archivedActiveSales = Number(archRow.total_sales ?? 0);
          }
        }

        const ordersCount = Number(ordAgg?.orders_count ?? 0) + archivedActiveCount;
        const totalSales = Number(ordAgg?.total_sales ?? 0) + archivedActiveSales;
        const totalMandiPurchases = Number(purAgg?.total_mandi_purchases ?? 0);
        const totalMandiPaid = Number(purAgg?.purchases_paid ?? 0) + Number(payAgg?.extra_paid ?? 0);
        const totalOtherExpenses = Number(expAgg?.total_other_expenses ?? 0);
        const grossProfit = totalSales - totalMandiPurchases;
        const netProfit = grossProfit - totalOtherExpenses;

        const payload = {
          dateKey,
          ordersCount,
          totalSales,
          totalMandiPurchases,
          totalMandiPaid,
          totalOtherExpenses,
          grossProfit,
          netProfit,
        };

        await env.DB.prepare(
          `INSERT INTO daily_summary (
             id, date_key, orders_count, total_sales, total_mandi_purchases,
             total_mandi_paid, total_other_expenses, gross_profit, net_profit, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(id) DO UPDATE SET
             orders_count = excluded.orders_count,
             total_sales = excluded.total_sales,
             total_mandi_purchases = excluded.total_mandi_purchases,
             total_mandi_paid = excluded.total_mandi_paid,
             total_other_expenses = excluded.total_other_expenses,
             gross_profit = excluded.gross_profit,
             net_profit = excluded.net_profit,
             updated_at = datetime('now')`
        )
          .bind(
            dateKey,
            payload.dateKey,
            payload.ordersCount,
            payload.totalSales,
            payload.totalMandiPurchases,
            payload.totalMandiPaid,
            payload.totalOtherExpenses,
            payload.grossProfit,
            payload.netProfit
          )
          .run();

        return jsonResponse({ summary: { id: dateKey, ...payload } });
      }

      // Admin Customer Reviews Moderation & Replies
      if (path === '/api/admin/reviews' && method === 'GET') {
        const res = await env.DB.prepare(
          'SELECT * FROM reviews ORDER BY created_at DESC, id DESC LIMIT 300'
        ).all();
        const reviews = (res.results ?? []).map(mapAdminReviewRow);
        const summary = computeReviewSummary(reviews);
        return jsonResponse({
          reviews,
          averageRating: summary.averageRating,
          totalReviews: summary.totalReviews,
        });
      }

      if (path.startsWith('/api/admin/reviews/') && path.endsWith('/reply') && method === 'POST') {
        const idSegment = path.slice('/api/admin/reviews/'.length, -'/reply'.length);
        const reviewId = decodeURIComponent(idSegment).trim();
        if (!reviewId || reviewId.length > 100 || reviewId.includes('/')) {
          return errorResponse('Invalid review ID', 400);
        }

        const body = await readJsonBody<{ reply?: unknown; adminReply?: unknown }>(
          request,
          AUTH_JSON_MAX_BYTES
        );
        const rawReply = typeof body?.reply === 'string' ? body.reply : typeof body?.adminReply === 'string' ? body.adminReply : '';
        const reply = sanitizePlainText(rawReply, 1001, { preserveNewlines: true });
        if (reply.length < 1 || reply.length > 1000) {
          return errorResponse('Please write a reply between 1 and 1000 characters.', 400);
        }

        const existing = await env.DB.prepare('SELECT * FROM reviews WHERE id = ? LIMIT 1')
          .bind(reviewId)
          .first<Record<string, unknown>>();
        if (!existing) {
          return errorResponse('Review not found', 404);
        }

        const repliedAtIso = new Date().toISOString();
        await env.DB.prepare('UPDATE reviews SET admin_reply = ?, replied_at = ? WHERE id = ?')
          .bind(reply, repliedAtIso, reviewId)
          .run();

        const updated = mapAdminReviewRow({
          ...existing,
          admin_reply: reply,
          replied_at: repliedAtIso,
        });
        return jsonResponse({ review: updated });
      }

      if (path.startsWith('/api/admin/reviews/') && path.endsWith('/feature') && method === 'PATCH') {
        const idSegment = path.slice('/api/admin/reviews/'.length, -'/feature'.length);
        const reviewId = decodeURIComponent(idSegment).trim();
        if (!reviewId || reviewId.length > 100 || reviewId.includes('/')) {
          return errorResponse('Invalid review ID', 400);
        }
        const body = await readJsonBody<{ featured?: boolean }>(request, AUTH_JSON_MAX_BYTES);
        const existing = await env.DB.prepare('SELECT * FROM reviews WHERE id = ? LIMIT 1')
          .bind(reviewId)
          .first<Record<string, unknown>>();
        if (!existing) {
          return errorResponse('Review not found', 404);
        }
        const nextFeatured = body?.featured !== undefined ? Boolean(body.featured) : !Boolean(existing.featured);
        await env.DB.prepare('UPDATE reviews SET featured = ? WHERE id = ?')
          .bind(nextFeatured ? 1 : 0, reviewId)
          .run();
        return jsonResponse({ review: mapAdminReviewRow({ ...existing, featured: nextFeatured ? 1 : 0 }) });
      }

      if (path.startsWith('/api/admin/reviews/') && method === 'DELETE') {
        const reviewId = decodeURIComponent(path.slice('/api/admin/reviews/'.length)).trim();
        if (!reviewId || reviewId.length > 100 || reviewId.includes('/')) {
          return errorResponse('Invalid review ID', 400);
        }
        const res = await env.DB.prepare('DELETE FROM reviews WHERE id = ?').bind(reviewId).run();
        if ((res.meta?.changes ?? 0) === 0) {
          return errorResponse('Review not found', 404);
        }
        return jsonResponse({ ok: true });
      }

      // Data Export & Danger Zone Reset (100% static SQL literals; zero table-name interpolation; never exposes password hashes or recovery codes)
      const EXPORT_SQL_BY_KEY: Record<string, string> = {
        orders: 'SELECT * FROM orders ORDER BY created_at DESC LIMIT ?',
        archivedOrders: 'SELECT * FROM archived_orders ORDER BY date_key DESC LIMIT ?',
        archivedCustomerOrders: 'SELECT * FROM archived_customer_orders ORDER BY date_key DESC LIMIT ?',
        customers:
          'SELECT id, name, phone, username, email, last_house_no, last_lat, last_lng, total_orders, total_spent, last_order_at, updated_at FROM customers ORDER BY updated_at DESC LIMIT ?',
        suppliers: 'SELECT * FROM suppliers ORDER BY name ASC LIMIT ?',
        purchases: 'SELECT * FROM purchases ORDER BY date_key DESC, created_at DESC LIMIT ?',
        supplierPayments: 'SELECT * FROM supplier_payments ORDER BY date_key DESC, created_at DESC LIMIT ?',
        expenses: 'SELECT * FROM expenses ORDER BY date_key DESC, created_at DESC LIMIT ?',
        customerCredit: 'SELECT * FROM customer_credit ORDER BY date_key DESC, updated_at DESC LIMIT ?',
        customerCreditPayments: 'SELECT * FROM customer_credit_payments ORDER BY date_key DESC, created_at DESC LIMIT ?',
        channelSales: 'SELECT * FROM channel_sales ORDER BY date_key DESC, created_at DESC LIMIT ?',
        cashbookEntries: 'SELECT * FROM cashbook_entries ORDER BY date_key DESC, created_at DESC LIMIT ?',
        capitalTransactions: 'SELECT * FROM capital_transactions ORDER BY date_key DESC, created_at DESC LIMIT ?',
        capitalLoans: 'SELECT * FROM capital_loans ORDER BY date_key DESC, created_at DESC LIMIT ?',
        capitalRepayments: 'SELECT * FROM capital_repayments ORDER BY date_key DESC, created_at DESC LIMIT ?',
        ownerLoans: 'SELECT * FROM owner_loans ORDER BY date_key DESC, created_at DESC LIMIT ?',
        ownerLoanRepayments: 'SELECT * FROM owner_loan_repayments ORDER BY date_key DESC, created_at DESC LIMIT ?',
        partnerLedgerEntries: 'SELECT * FROM partner_ledger_entries ORDER BY date_key DESC, created_at DESC LIMIT ?',
        staffPartners: 'SELECT * FROM staff_partners ORDER BY created_at ASC LIMIT ?',
        staffAttendance: 'SELECT * FROM staff_attendance ORDER BY date_key DESC LIMIT ?',
        equityPayouts: 'SELECT * FROM equity_payouts ORDER BY date_key DESC, created_at DESC LIMIT ?',
        bankTransfers: 'SELECT * FROM bank_transfers ORDER BY date_key DESC, created_at DESC LIMIT ?',
        investmentFundEntries: 'SELECT * FROM investment_fund_entries ORDER BY date_key DESC, created_at DESC LIMIT ?',
        allahFundEntries: 'SELECT * FROM allah_fund_entries ORDER BY date_key DESC, created_at DESC LIMIT ?',
        peshgiAdvances: 'SELECT * FROM peshgi_advances ORDER BY date_key DESC, created_at DESC LIMIT ?',
        fridaySettlements: 'SELECT * FROM friday_settlements ORDER BY period_end DESC LIMIT ?',
        refunds: 'SELECT * FROM refunds ORDER BY date_key DESC, created_at DESC LIMIT ?',
        riderCashSettlements: 'SELECT * FROM rider_cash_settlements ORDER BY created_at DESC LIMIT ?',
        orderSequences: 'SELECT * FROM order_sequences ORDER BY month_key DESC LIMIT ?',
        auditLog: 'SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?',
        dailySummaries: 'SELECT * FROM daily_summary ORDER BY date_key DESC LIMIT ?',
        products: 'SELECT * FROM products ORDER BY sort_order ASC LIMIT ?',
        settings:
          'SELECT id, business_name_en, business_name_ur, whatsapp_number, facebook_url, tiktok_url, delivery_fee, standard_delivery_fee, free_delivery_above, minimum_order_amount, urgent_delivery_fee, online_payment_enabled, online_payment_mode, online_account_name, online_account_number, online_business_name, online_qr_code, online_till_id, updated_at FROM business_settings LIMIT ?',
        riders: 'SELECT id, uid, name, username, phone, active, created_at FROM riders ORDER BY created_at DESC LIMIT ?',
        reviews: 'SELECT * FROM reviews ORDER BY created_at DESC LIMIT ?',
      };

      const RESET_SQL_BY_KEY: Record<string, string> = {
        orders: 'DELETE FROM orders',
        archivedOrders: 'DELETE FROM archived_orders',
        archivedCustomerOrders: 'DELETE FROM archived_customer_orders',
        customers: 'DELETE FROM customers',
        suppliers: 'DELETE FROM suppliers',
        purchases: 'DELETE FROM purchases',
        supplierPayments: 'DELETE FROM supplier_payments',
        expenses: 'DELETE FROM expenses',
        customerCredit: 'DELETE FROM customer_credit',
        customerCreditPayments: 'DELETE FROM customer_credit_payments',
        channelSales: 'DELETE FROM channel_sales',
        cashbookEntries: 'DELETE FROM cashbook_entries',
        capitalTransactions: 'DELETE FROM capital_transactions',
        capitalLoans: 'DELETE FROM capital_loans',
        capitalRepayments: 'DELETE FROM capital_repayments',
        ownerLoans: 'DELETE FROM owner_loans',
        ownerLoanRepayments: 'DELETE FROM owner_loan_repayments',
        partnerLedgerEntries: 'DELETE FROM partner_ledger_entries',
        staffPartners: 'DELETE FROM staff_partners',
        staffAttendance: 'DELETE FROM staff_attendance',
        equityPayouts: 'DELETE FROM equity_payouts',
        bankTransfers: 'DELETE FROM bank_transfers',
        investmentFundEntries: 'DELETE FROM investment_fund_entries',
        allahFundEntries: 'DELETE FROM allah_fund_entries',
        peshgiAdvances: 'DELETE FROM peshgi_advances',
        fridaySettlements: 'DELETE FROM friday_settlements',
        refunds: 'DELETE FROM refunds',
        riderCashSettlements: 'DELETE FROM rider_cash_settlements',
        orderSequences: 'DELETE FROM order_sequences',
        auditLog: 'DELETE FROM audit_log',
        dailySummaries: 'DELETE FROM daily_summary',
        products: 'DELETE FROM products',
        settings: 'DELETE FROM business_settings',
        riders: 'DELETE FROM riders',
        reviews: 'DELETE FROM reviews',
      };

      if (path.startsWith('/api/admin/export/') && method === 'GET') {
        const key = safeDecodePathParam(path.slice('/api/admin/export/'.length));
        const selectSql = Object.hasOwn(EXPORT_SQL_BY_KEY, key) ? EXPORT_SQL_BY_KEY[key] : undefined;
        if (!selectSql) return errorResponse('Invalid table name', 400);
        const maxDocs = parseBoundedInt(url.searchParams.get('limit'), 2000, 1, 5000);
        const res = await env.DB.prepare(selectSql).bind(maxDocs).all();
        return jsonResponse({ rows: res.results ?? [] });
      }

      if (path.startsWith('/api/admin/reset/') && method === 'DELETE') {
        const key = safeDecodePathParam(path.slice('/api/admin/reset/'.length));
        const deleteSql = Object.hasOwn(RESET_SQL_BY_KEY, key) ? RESET_SQL_BY_KEY[key] : undefined;
        if (!deleteSql) return errorResponse('Invalid table name', 400);
        const res = await env.DB.prepare(deleteSql).run();
        let totalDeleted = res.meta?.changes ?? 0;
        if (key === 'partnerLedgerEntries') {
          const legacyRes = await env.DB.prepare(
            "DELETE FROM peshgi_advances WHERE role IN ('owner', 'partner')"
          ).run();
          totalDeleted += legacyRes.meta?.changes ?? 0;
        }
        if (key === 'products') {
          await invalidateProductsCache(env.DB, url.origin);
        } else if (key === 'settings') {
          await invalidateSettingsCache(env.DB, url.origin);
        }
        return jsonResponse({ ok: true, deleted: totalDeleted });
      }

      return errorResponse('Admin endpoint not found', 404);
      })();

      if (method !== 'GET' && adminResponse.status >= 200 && adminResponse.status < 300) {
        invalidateLiveWalletCache(env.DB);
      }

      if (
        !explicitAuditRecorded &&
        method !== 'GET' &&
        adminResponse.status >= 200 &&
        adminResponse.status < 300
      ) {
        const segments = path.slice('/api/admin/'.length).split('/').filter(Boolean);
        const entityType = segments[0] || 'admin';
        const entityId = segments.length > 1 ? segments.slice(1).join('/') : '';
        await recordAuditLog(env.DB, {
          actorId: user.username || user.uid,
          actorRole: user.role,
          action: `${entityType}_${method.toLowerCase()}`,
          entityType,
          entityId,
          details: { method, path },
        });
      }

      return adminResponse;
    }

    const POST_ONLY_PUBLIC_PATHS = new Set([
      '/api/auth/owner-vault-recovery',
      '/api/auth/login',
      '/api/login',
      '/api/auth/register',
      '/api/register',
      '/api/auth/logout',
      '/api/auth/refresh',
      '/api/auth/forgot-password',
      '/api/auth/reset-password',
      '/api/auth/forgot-change-password',
      '/api/auth/customer-reset-password',
      '/api/auth/setup-admin',
      '/api/auth/admin-reset-password',
      '/api/customer/change-password',
      '/api/orders',
      '/api/orders/track',
      '/api/orders/cancel-request',
      '/api/telemetry/beacon',
      '/api/push/subscribe',
      '/api/push/unsubscribe',
      '/api/push/test',
    ]);
    if (POST_ONLY_PUBLIC_PATHS.has(path) && method !== 'POST') {
      const methodRes = jsonResponse({ error: 'Method not allowed.' }, 405);
      methodRes.headers.set('Allow', 'POST');
      return methodRes;
    }

    return errorResponse('API route not found', 404);
    } catch (err) {
      if (err instanceof RequestValidationError) {
        return errorResponse(err.message, err.status);
      }
      if (err instanceof URIError) {
        return errorResponse('Invalid URL encoding.', 400);
      }
      const errName = err instanceof Error ? err.name : 'Error';
      const errCode =
        err && typeof err === 'object' && 'code' in err && (err as { code?: unknown }).code != null
          ? ` [${String((err as { code?: unknown }).code).slice(0, 32)}]`
          : '';
      const errMsg = sanitizeSecurityText(err instanceof Error ? err.message : String(err), 160);
      console.error(`API Handler Error: ${errName}${errCode}: ${errMsg}`);
      const clientIp = resolveClientIp(request, env);
      const reqGeo = extractRequestGeo(request);
      await recordSecurityAuditEvent(
        env,
        {
          eventType: 'server_500',
          ip: clientIp,
          geo: reqGeo,
          details: `${normalizeEndpointRoute(method, path)} — ${errMsg}`,
        },
        ctx
      );
      return errorResponse('Internal server error', 500);
    }
  })();

  recordApiRequestMetrics(
    env.DB,
    {
      method,
      path,
      elapsedMs: Date.now() - reqStartMs,
      statusCode: response.status,
    },
    ctx
  );

  if (response.status === 429) {
    let blockMsg = 'Rate limit exceeded';
    try {
      const cloned = response.clone();
      const parsed = (await cloned.json()) as { error?: string };
      if (parsed?.error) blockMsg = String(parsed.error);
    } catch {
      // ignore non-JSON 429 responses
    }
    await recordRateLimitBlockEvent(
      env,
      {
        method,
        path,
        ip: resolveClientIp(request, env),
        geo: extractRequestGeo(request),
        message: blockMsg,
      },
      ctx
    );
  }

  return response;
}
