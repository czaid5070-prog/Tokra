import { DEFAULT_SETTINGS } from './data/defaultSettings';
import type {
  ArchivedOrdersDay,
  BusinessSettings,
  Customer,
  CustomerCredit,
  DailySummary,
  DeliverySlot,
  Expense,
  ExpenseCategory,
  OnlinePaymentMode,
  Order,
  OrderItem,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Product,
  ProductCategory,
  ProductUnit,
  Purchase,
  Rider,
  Supplier,
  SupplierPayment,
} from './types';
import { getTodayDateKey, getYesterdayDateKey, sanitizePhone } from './utils/calculations';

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
  SESSION_SECRET?: string;
  ADMIN_RECOVERY_SECRET?: string;
}

export interface AuthTokenPayload {
  uid: string;
  username: string;
  email: string;
  role: 'admin' | 'rider' | 'customer';
  exp: number;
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
  ps: PaymentStatus; // paymentStatus
  u: 0 | 1; // isUrgent
  st: OrderStatus; // status
  rid?: string; // riderId
  rn?: string; // riderName
  dk: string; // dateKey
  ca?: string; // createdAt
}

// Ephemeral fallback signing key only if no env vars AND no claimed admin exist yet
let ephemeralSecretHex: string | null = null;
let cachedEnvSecretHex: string | null = null;
let cachedDbSecretKey: { sourceHash: string; derivedHex: string } | null = null;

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
]);
const VALID_PRODUCT_UNITS = new Set<ProductUnit>(['kg', 'dozen', 'bunch']);
const VALID_EXPENSE_CATEGORIES = new Set<ExpenseCategory>([
  'petrol',
  'rider_salary',
  'packing',
  'mobile_load',
  'other',
]);
const VALID_ORDER_STATUSES = new Set<OrderStatus>(['pending', 'confirmed', 'delivered', 'cancelled']);
const VALID_PAYMENT_METHODS = new Set<PaymentMethod>(['cod', 'online_on_delivery']);
const VALID_PAYMENT_STATUSES = new Set<PaymentStatus>(['pending', 'pending_verification', 'paid']);
const VALID_DELIVERY_SLOTS = new Set<DeliverySlot>(['morning', 'evening', 'urgent']);

const SESSION_TOKEN_TTL_MS = 75 * 60 * 1000; // 75m ceiling for 60m idle timeout + sliding refresh
const PUBLIC_JSON_MAX_BYTES = 64 * 1024;
const AUTH_JSON_MAX_BYTES = 16 * 1024;
const ADMIN_JSON_MAX_BYTES = 1024 * 1024;
const MAX_IMAGE_DATA_LEN = 400_000;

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

function normalizeLegacyOrderStatus(raw: unknown): OrderStatus {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'confirmed' || s === 'preparing' || s === 'out_for_delivery') return 'confirmed';
  if (s === 'delivered') return 'delivered';
  if (s === 'cancelled') return 'cancelled';
  return 'pending';
}

function normalizeLegacyPaymentMethod(raw: unknown): PaymentMethod {
  const m = String(raw ?? '').trim().toLowerCase();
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

function isSafeUrlOrEmpty(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 300) return false;
  return trimmed.startsWith('https://') || trimmed.startsWith('http://');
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

async function ensureSchemaMigrations(db: D1DatabaseLike): Promise<SchemaCapabilities> {
  const cached = migratedDbs.get(db);
  if (cached) return cached;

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

  // 2. Idempotent column additions for existing D1 tables (never drops tables or data)
  await safeRun(db, 'ALTER TABLE products ADD COLUMN show_on_home INTEGER NOT NULL DEFAULT 1');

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

  const capabilities: SchemaCapabilities = {
    ordersHasLegacyColonyCols,
    customersHasLegacyColonyCol,
  };
  migratedDbs.set(db, capabilities);
  return capabilities;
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
    .prepare('SELECT * FROM orders WHERE date_key < ? ORDER BY date_key ASC, created_at ASC LIMIT 500')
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

  const batchStmts: D1PreparedStatementLike[] = [];

  // 1. Merge and upsert into archived_orders by date_key
  for (const [dateKey, dayOrders] of byDate.entries()) {
    const existingRow = await db
      .prepare('SELECT compressed_payload FROM archived_orders WHERE date_key = ? LIMIT 1')
      .bind(dateKey)
      .first<{ compressed_payload: string }>();

    const mergedById = new Map<string, CompactArchivedOrder>();
    if (existingRow?.compressed_payload) {
      try {
        const parsed = JSON.parse(existingRow.compressed_payload) as CompactArchivedOrder[];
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
      (sum, o) => (o.st !== 'cancelled' ? sum + Number(o.t || 0) : sum),
      0
    );

    batchStmts.push(
      db
        .prepare(
          `INSERT INTO archived_orders (date_key, compressed_payload, order_count, total_sales, archived_at)
           VALUES (?, ?, ?, ?, datetime('now'))
           ON CONFLICT(date_key) DO UPDATE SET
             compressed_payload = excluded.compressed_payload,
             order_count = excluded.order_count,
             total_sales = excluded.total_sales,
             archived_at = datetime('now')`
        )
        .bind(dateKey, JSON.stringify(compactList), orderCount, totalSales)
    );
  }

  // 2. Merge and upsert into archived_customer_orders (customer profiles & repeat counts remain untouched)
  for (const [groupId, group] of byCustomerDate.entries()) {
    const existingRow = await db
      .prepare('SELECT compressed_payload FROM archived_customer_orders WHERE id = ? LIMIT 1')
      .bind(groupId)
      .first<{ compressed_payload: string }>();

    const mergedById = new Map<string, CompactArchivedOrder>();
    if (existingRow?.compressed_payload) {
      try {
        const parsed = JSON.parse(existingRow.compressed_payload) as CompactArchivedOrder[];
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
      (sum, o) => (o.st !== 'cancelled' ? sum + Number(o.t || 0) : sum),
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

  // Trigger automatic daily backup webhook (fail-safe so archival never fails)
  try {
    const webhookUrl = await getSavedBackupWebhookUrl(db);
    if (webhookUrl && isValidGoogleAppsScriptWebhookUrl(webhookUrl)) {
      await postBackupToWebhook(db, webhookUrl, 'auto_archive');
    }
  } catch (err) {
    console.error('Auto-backup webhook delivery failed during archival:', err);
  }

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
  trigger: 'manual' | 'auto_archive'
): Promise<{
  app: string;
  trigger: string;
  exportedAt: string;
  dateKey: string;
  summary: Record<string, number>;
  data: Record<string, unknown[]>;
}> {
  const [
    ordersRes,
    archivedRes,
    productsRes,
    customersRes,
    suppliersRes,
    purchasesRes,
    paymentsRes,
    expensesRes,
    creditsRes,
    summariesRes,
    settingsRes,
  ] = await Promise.all([
    db.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT 5000').all(),
    db.prepare('SELECT * FROM archived_orders ORDER BY date_key DESC LIMIT 500').all(),
    db.prepare('SELECT id, name_en, name_ur, category, price_per_unit, unit, in_stock, show_on_home, sort_order, updated_at FROM products ORDER BY sort_order ASC LIMIT 2000').all(),
    db.prepare('SELECT id, name, phone, username, email, last_house_no, last_lat, last_lng, total_orders, total_spent, last_order_at, updated_at FROM customers LIMIT 5000').all(),
    db.prepare('SELECT * FROM suppliers LIMIT 2000').all(),
    db.prepare('SELECT * FROM purchases ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT * FROM supplier_payments ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT id, date_key, category, amount, note, created_at FROM expenses ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT * FROM customer_credit ORDER BY date_key DESC LIMIT 5000').all(),
    db.prepare('SELECT * FROM daily_summary ORDER BY date_key DESC LIMIT 1000').all(),
    db.prepare('SELECT id, business_name_en, business_name_ur, whatsapp_number, facebook_url, tiktok_url, delivery_fee, standard_delivery_fee, free_delivery_above, urgent_delivery_fee, online_payment_enabled, online_payment_mode, online_account_name, online_account_number, online_business_name, online_till_id, updated_at FROM business_settings LIMIT 5').all(),
  ]);

  const data = {
    orders: ordersRes.results ?? [],
    archivedOrders: archivedRes.results ?? [],
    products: productsRes.results ?? [],
    customers: customersRes.results ?? [],
    suppliers: suppliersRes.results ?? [],
    purchases: purchasesRes.results ?? [],
    supplierPayments: paymentsRes.results ?? [],
    expenses: expensesRes.results ?? [],
    customerCredit: creditsRes.results ?? [],
    dailySummaries: summariesRes.results ?? [],
    settings: settingsRes.results ?? [],
  };

  return {
    app: 'Tokra',
    trigger,
    exportedAt: new Date().toISOString(),
    dateKey: getTodayDateKey(),
    summary: {
      orders: data.orders.length,
      archivedDays: data.archivedOrders.length,
      products: data.products.length,
      customers: data.customers.length,
      suppliers: data.suppliers.length,
      purchases: data.purchases.length,
      expenses: data.expenses.length,
      customerCredit: data.customerCredit.length,
    },
    data,
  };
}

async function postBackupToWebhook(
  db: D1DatabaseLike,
  webhookUrl: string,
  trigger: 'manual' | 'auto_archive'
): Promise<{ status: number; sentAt: string; summary: Record<string, number> }> {
  if (!isValidGoogleAppsScriptWebhookUrl(webhookUrl)) {
    throw new RequestValidationError(
      'Webhook URL must be a valid HTTPS Google Apps Script URL (https://script.google.com/...).',
      400
    );
  }

  const payload = await buildFullBackupPayload(db, trigger);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new RequestValidationError(`Backup webhook responded with HTTP ${res.status}.`, 502);
    }
    return { status: res.status, sentAt: payload.exportedAt, summary: payload.summary };
  } catch (err) {
    if (err instanceof RequestValidationError) throw err;
    throw new RequestValidationError('Could not deliver backup to the Google Apps Script URL. Check deployment permissions (Anyone).', 502);
  } finally {
    clearTimeout(timeoutId);
  }
}

async function maybeArchiveOldOrders(db: D1DatabaseLike): Promise<void> {
  const now = Date.now();
  const lastRun = lastArchiveRunByDb.get(db) ?? 0;
  if (now - lastRun < ARCHIVE_CHECK_INTERVAL_MS) return;
  lastArchiveRunByDb.set(db, now);
  try {
    await archiveOldOrders(db);
  } catch (err) {
    console.error('Background order archival error:', err);
  }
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

const orderIpLimiter = new SlidingWindowLimiter(15 * 60 * 1000, 10);
const orderPhoneLimiter = new SlidingWindowLimiter(15 * 60 * 1000, 4);
const authIpLimiter = new SlidingWindowLimiter(15 * 60 * 1000, 15);
const authAccountLimiter = new SlidingWindowLimiter(15 * 60 * 1000, 8);
const orderLookupIpLimiter = new SlidingWindowLimiter(60 * 1000, 45);
const orderFingerprintCache = new Map<string, number>();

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

function getClientIp(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const xff = request.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return '127.0.0.1';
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

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function getSigningSecret(env: WorkerEnv): Promise<string> {
  const configured = env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;

  try {
    const adminRow = await env.DB.prepare(
      "SELECT password_hash FROM admin_credentials WHERE id = 'primary' LIMIT 1"
    ).first<{ password_hash: string }>();
    if (adminRow?.password_hash) {
      if (cachedDbSecretKey && cachedDbSecretKey.sourceHash === adminRow.password_hash) {
        return cachedDbSecretKey.derivedHex;
      }
      const derivedHex = await sha256Hex(`tokra-d1-session::${adminRow.password_hash}`);
      cachedDbSecretKey = { sourceHash: adminRow.password_hash, derivedHex };
      return derivedHex;
    }
  } catch {
    // Fallback below
  }

  if (env.ADMIN_PASSWORD) {
    if (!cachedEnvSecretHex) {
      cachedEnvSecretHex = await sha256Hex(
        `tokra-env-session::${getEnvAdminUsername(env)}::${env.ADMIN_PASSWORD}`
      );
    }
    return cachedEnvSecretHex;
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
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  const secret = await getSigningSecret(env);
  const payload = await verifyAuthToken(token, secret);
  if (!payload) return null;

  await ensureSchemaMigrations(env.DB);

  if (payload.role === 'rider') {
    const rider = await env.DB.prepare('SELECT uid, active FROM riders WHERE uid = ?')
      .bind(payload.uid)
      .first<{ uid: string; active: number }>();
    if (!rider || !rider.active) return null;
  }
  if (payload.role === 'customer') {
    const customer = await env.DB.prepare(
      "SELECT id FROM customers WHERE id = ? AND password_hash != '' LIMIT 1"
    )
      .bind(payload.uid)
      .first<{ id: string }>();
    if (!customer) return null;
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
      ? await env.DB.prepare('SELECT uid FROM riders WHERE LOWER(username) = LOWER(?) AND uid != ? LIMIT 1')
          .bind(usernameClean, exclude.uid)
          .first()
      : await env.DB.prepare('SELECT uid FROM riders WHERE LOWER(username) = LOWER(?) LIMIT 1')
          .bind(usernameClean)
          .first();
  if (riderMatch) return true;

  const customerMatch =
    exclude?.role === 'customer'
      ? await env.DB.prepare(
          "SELECT id FROM customers WHERE LOWER(username) = LOWER(?) AND username != '' AND id != ? LIMIT 1"
        )
          .bind(usernameClean, exclude.id)
          .first()
      : await env.DB.prepare(
          "SELECT id FROM customers WHERE LOWER(username) = LOWER(?) AND username != '' LIMIT 1"
        )
          .bind(usernameClean)
          .first();
  if (customerMatch) return true;

  return false;
}

function isSafeImageUrl(url: string): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    return true;
  }
  if (/^\/(?!\/)/.test(trimmed)) {
    return true;
  }
  return trimmed.startsWith('https://') || trimmed.startsWith('http://');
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
  return {
    id: String(row.id),
    nameEn: String(row.name_en),
    nameUr: String(row.name_ur),
    category: String(row.category) as ProductCategory,
    pricePerUnit: Number(row.price_per_unit),
    unit: String(row.unit) as ProductUnit,
    inStock: Boolean(row.in_stock),
    showOnHome: row.show_on_home == null ? true : Boolean(row.show_on_home),
    imageUrl: String(row.image_url ?? ''),
    sortOrder: Number(row.sort_order ?? 10),
    updatedAt: row.updated_at,
  };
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
    transactionId: String(row.transaction_id ?? ''),
    senderNumber: String(row.sender_number ?? ''),
    isUrgent,
    urgentFee: Number(row.urgent_fee ?? 0),
    status: normalizeLegacyOrderStatus(row.status),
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
    note: String(row.note ?? ''),
    receiptImage: String(row.receipt_image ?? ''),
    createdAt: row.created_at,
  };
}

function mapCreditRow(row: Record<string, unknown>): CustomerCredit {
  return {
    id: String(row.id),
    customerName: String(row.customer_name),
    customerPhone: String(row.customer_phone),
    amountDue: Number(row.amount_due ?? 0),
    amountPaid: Number(row.amount_paid ?? 0),
    balance: Number(row.balance ?? 0),
    note: String(row.note ?? ''),
    dateKey: String(row.date_key),
    updatedAt: row.updated_at,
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
    updatedAt: row.updated_at,
  };
}

export async function handleApiRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  try {
    // Run safe idempotent migrations once per D1 instance
    const schemaCaps = await ensureSchemaMigrations(env.DB);

    // ---------- AUTHENTICATION ----------

    if (path === '/api/auth/status' && method === 'GET') {
      const row = await env.DB.prepare('SELECT username, email FROM admin_credentials WHERE id = ? LIMIT 1')
        .bind('primary')
        .first<{ username?: string; email?: string }>();
      if (row) {
        return jsonResponse({
          adminConfigured: true,
          mode: 'claimed',
          defaultUsername: normalizeUsername(row.username || row.email) || 'admintokra',
        });
      }
      if (env.ADMIN_PASSWORD) {
        return jsonResponse({
          adminConfigured: true,
          mode: 'env',
          defaultUsername: getEnvAdminUsername(env),
        });
      }
      return jsonResponse({ adminConfigured: false, mode: 'unclaimed', defaultUsername: 'admintokra' });
    }

    if (path === '/api/auth/setup-admin' && method === 'POST') {
      const clientIp = getClientIp(request);
      if (!authIpLimiter.allow(`setup:${clientIp}`)) {
        return errorResponse('Too many attempts. Please wait 15 minutes and try again.', 429);
      }
      if (env.ADMIN_PASSWORD) {
        return errorResponse('Admin credentials are already configured via environment variables.', 409);
      }
      const existingCheck = await env.DB.prepare('SELECT 1 AS ok FROM admin_credentials LIMIT 1').first<{ ok: number }>();
      if (existingCheck) {
        return errorResponse('Admin account is already claimed.', 409);
      }

      const body = await readJsonBody<{ username?: string; email?: string; password?: string }>(
        request,
        AUTH_JSON_MAX_BYTES
      );
      const username = normalizeUsername(body?.username ?? body?.email ?? 'admintokra');
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!username || !USERNAME_REGEX.test(username)) {
        return errorResponse('Valid username (3-50 letters, numbers, or _ . -) is required.');
      }
      if (password.length < 6 || password.length > 128) {
        return errorResponse('Password must be between 6 and 128 characters.');
      }
      if (await isUsernameTakenAnywhere(env, username, { role: 'admin' })) {
        return errorResponse('This username is already used by another account.', 409);
      }

      const passwordHash = await hashPassword(password);
      const { plaintextCodes, hashedEntries } = await generateAdminRecoveryCodes();
      const serializedCodes = JSON.stringify(hashedEntries);

      const res = await env.DB.prepare(
        "INSERT INTO admin_credentials (id, username, email, password_hash, recovery_codes_json, updated_at, created_at) SELECT 'primary', ?, ?, ?, ?, datetime('now'), datetime('now') WHERE NOT EXISTS (SELECT 1 FROM admin_credentials)"
      )
        .bind(username, username, passwordHash, serializedCodes)
        .run();

      if ((res.meta?.changes ?? 0) === 0) {
        return errorResponse('Admin account is already claimed.', 409);
      }

      await persistAdminRecoveryCodes(env.DB, hashedEntries);

      const token = await signAuthToken(
        { uid: 'admin', username, email: username, role: 'admin', exp: Date.now() + SESSION_TOKEN_TTL_MS },
        await getSigningSecret(env)
      );
      return jsonResponse({
        token,
        user: { uid: 'admin', username, email: username, role: 'admin' },
        recoveryCodes: plaintextCodes,
      });
    }

    // Unified Auto-Role Login (/api/login and /api/auth/login alias)
    if ((path === '/api/login' || path === '/api/auth/login') && method === 'POST') {
      const clientIp = getClientIp(request);
      const body = await readJsonBody<{ username?: string; email?: string; password?: string }>(
        request,
        AUTH_JSON_MAX_BYTES
      );
      const username = normalizeUsername(body?.username ?? body?.email);
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!username || !password || username.length > 100 || password.length > 128) {
        return errorResponse('Username and password are required.', 400);
      }

      const accountKey = `login:${clientIp}::${username}`;
      if (!authAccountLimiter.isAllowed(accountKey)) {
        return errorResponse('Too many failed login attempts for this account. Please wait 15 minutes.', 429);
      }

      // 1. Check Main Admin (D1 admin_credentials takes precedence once claimed/updated; otherwise env bootstrap)
      const adminRow = await env.DB.prepare(
        "SELECT username, email, password_hash FROM admin_credentials WHERE id = 'primary' LIMIT 1"
      ).first<{ username: string; email: string; password_hash: string }>();

      if (adminRow) {
        const adminUsername = normalizeUsername(adminRow.username || adminRow.email);
        if (adminUsername && username === adminUsername) {
          const valid = await verifyPassword(password, adminRow.password_hash);
          if (!valid) {
            authAccountLimiter.record(accountKey);
            return errorResponse('Invalid username or password.', 401);
          }
          authAccountLimiter.reset(accountKey);
          const token = await signAuthToken(
            { uid: 'admin', username: adminUsername, email: adminUsername, role: 'admin', exp: Date.now() + SESSION_TOKEN_TTL_MS },
            await getSigningSecret(env)
          );
          return jsonResponse({
            token,
            user: { uid: 'admin', username: adminUsername, email: adminUsername, role: 'admin' },
          });
        }
      } else if (env.ADMIN_PASSWORD) {
        const envAdminUsername = getEnvAdminUsername(env);
        if (username === envAdminUsername) {
          const valid = await timingSafeCompareStrings(password, env.ADMIN_PASSWORD);
          if (!valid) {
            authAccountLimiter.record(accountKey);
            return errorResponse('Invalid username or password.', 401);
          }
          authAccountLimiter.reset(accountKey);
          const token = await signAuthToken(
            { uid: 'admin', username: envAdminUsername, email: envAdminUsername, role: 'admin', exp: Date.now() + SESSION_TOKEN_TTL_MS },
            await getSigningSecret(env)
          );
          return jsonResponse({
            token,
            user: { uid: 'admin', username: envAdminUsername, email: envAdminUsername, role: 'admin' },
          });
        }
      }

      // 2. Check Riders table (any rider username created by admin)
      const riderRow = await env.DB.prepare(
        'SELECT id, uid, name, username, email, phone, password_hash, active, created_at FROM riders WHERE LOWER(username) = LOWER(?)'
      )
        .bind(username)
        .first<{
          id: string;
          uid: string;
          name: string;
          username: string;
          email: string;
          phone: string;
          password_hash: string;
          active: number;
          created_at: string;
        }>();

      if (riderRow) {
        const valid = await verifyPassword(password, riderRow.password_hash);
        if (!valid) {
          authAccountLimiter.record(accountKey);
          return errorResponse('Invalid username or password.', 401);
        }
        if (!riderRow.active) {
          return errorResponse('Your rider account has been disabled by admin.', 403);
        }
        authAccountLimiter.reset(accountKey);
        const riderUsername = normalizeUsername(riderRow.username || riderRow.email);
        const token = await signAuthToken(
          { uid: riderRow.uid, username: riderUsername, email: riderUsername, role: 'rider', exp: Date.now() + SESSION_TOKEN_TTL_MS },
          await getSigningSecret(env)
        );
        return jsonResponse({
          token,
          user: { uid: riderRow.uid, username: riderUsername, email: riderUsername, role: 'rider' },
          riderProfile: mapRiderRow(riderRow as unknown as Record<string, unknown>),
        });
      }

      // 3. Check Customers table (registered customer accounts)
      const customerRow = await env.DB.prepare(
        "SELECT * FROM customers WHERE LOWER(username) = LOWER(?) AND password_hash != '' LIMIT 1"
      )
        .bind(username)
        .first<Record<string, unknown>>();

      if (customerRow) {
        const valid = await verifyPassword(password, String(customerRow.password_hash ?? ''));
        if (!valid) {
          authAccountLimiter.record(accountKey);
          return errorResponse('Invalid username or password.', 401);
        }
        authAccountLimiter.reset(accountKey);
        const custUsername = normalizeUsername(customerRow.username);
        const custEmail = String(customerRow.email ?? custUsername);
        const custId = String(customerRow.id);
        const token = await signAuthToken(
          { uid: custId, username: custUsername, email: custEmail, role: 'customer', exp: Date.now() + SESSION_TOKEN_TTL_MS },
          await getSigningSecret(env)
        );
        return jsonResponse({
          token,
          user: { uid: custId, username: custUsername, email: custEmail, role: 'customer' },
          customerProfile: mapCustomerRow(customerRow),
        });
      }

      authAccountLimiter.record(accountKey);
      return errorResponse('Invalid username or password.', 401);
    }

    // Customer Registration (prevents admintokra or any rider username)
    if ((path === '/api/auth/register' || path === '/api/register') && method === 'POST') {
      const clientIp = getClientIp(request);
      if (!authIpLimiter.allow(`register:${clientIp}`)) {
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
      }>(request, AUTH_JSON_MAX_BYTES);

      const name = typeof body?.name === 'string' ? body.name.trim() : '';
      const username = normalizeUsername(body?.username);
      const email = normalizeEmail(body?.email);
      const phoneRaw = typeof body?.phone === 'string' ? body.phone.trim() : '';
      const phoneClean = phoneRaw.replace(/\D/g, '');
      const password = typeof body?.password === 'string' ? body.password : '';
      const houseNo = typeof body?.houseNo === 'string' ? body.houseNo.trim().slice(0, 200) : '';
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
      if (email && (email.length > 120 || !EMAIL_REGEX.test(email))) {
        return errorResponse('Please enter a valid email address or leave it blank.', 400);
      }
      if (!PHONE_REGEX.test(phoneClean)) {
        return errorResponse('Valid 11-digit Pakistani mobile number starting with 03 is required.', 400);
      }
      if (password.length < 6 || password.length > 128) {
        return errorResponse('Password must be between 6 and 128 characters.', 400);
      }

      if (await isUsernameTakenAnywhere(env, username)) {
        return errorResponse('This username is reserved or already taken.', 409);
      }

      const customerId = sanitizePhone(phoneClean) || phoneClean;
      const existingById = await env.DB.prepare('SELECT id, password_hash FROM customers WHERE id = ? LIMIT 1')
        .bind(customerId)
        .first<{ id: string; password_hash?: string }>();

      if (existingById && existingById.password_hash) {
        return errorResponse('An account with this phone number already exists. Please sign in or reset your password.', 409);
      }

      const passwordHash = await hashPassword(password);

      if (existingById) {
        await env.DB.prepare(
          `UPDATE customers
           SET name = ?, phone = ?, username = ?, email = ?, password_hash = ?,
               last_house_no = CASE WHEN ? != '' THEN ? ELSE last_house_no END,
               last_lat = COALESCE(?, last_lat),
               last_lng = COALESCE(?, last_lng),
               updated_at = datetime('now')
           WHERE id = ?`
        )
          .bind(name, phoneClean, username, email, passwordHash, houseNo, houseNo, latVal, lngVal, customerId)
          .run();
      } else if (schemaCaps.customersHasLegacyColonyCol) {
        await env.DB.prepare(
          `INSERT INTO customers (
            id, name, phone, username, email, password_hash, last_house_no, last_colony_slug,
            last_lat, last_lng, total_orders, total_spent, last_order_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, 0, 0, '', datetime('now'))`
        )
          .bind(customerId, name, phoneClean, username, email, passwordHash, houseNo, latVal, lngVal)
          .run();
      } else {
        await env.DB.prepare(
          `INSERT INTO customers (
            id, name, phone, username, email, password_hash, last_house_no,
            last_lat, last_lng, total_orders, total_spent, last_order_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, '', datetime('now'))`
        )
          .bind(customerId, name, phoneClean, username, email, passwordHash, houseNo, latVal, lngVal)
          .run();
      }

      const createdRow = await env.DB.prepare('SELECT * FROM customers WHERE id = ? LIMIT 1')
        .bind(customerId)
        .first<Record<string, unknown>>();

      const token = await signAuthToken(
        { uid: customerId, username, email: email || username, role: 'customer', exp: Date.now() + SESSION_TOKEN_TTL_MS },
        await getSigningSecret(env)
      );

      return jsonResponse(
        {
          token,
          user: { uid: customerId, username, email, role: 'customer' },
          customerProfile: createdRow ? mapCustomerRow(createdRow) : null,
        },
        201
      );
    }

    // Customer Forgot Password (verifies username + email + phone, or forgotUsername via email + phone)
    if (path === '/api/auth/customer-reset-password' && method === 'POST') {
      const clientIp = getClientIp(request);
      if (!authIpLimiter.allow(`custreset:${clientIp}`)) {
        return errorResponse('Too many password reset attempts. Please wait 15 minutes.', 429);
      }

      const body = await readJsonBody<{
        username?: string;
        email?: string;
        phone?: string;
        newPassword?: string;
        forgotUsername?: boolean;
      }>(request, AUTH_JSON_MAX_BYTES);

      const forgotUsername = Boolean(body?.forgotUsername);
      const username = normalizeUsername(body?.username);
      const email = normalizeEmail(body?.email);
      const phoneClean = typeof body?.phone === 'string' ? body.phone.replace(/\D/g, '') : '';
      const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

      if ((!forgotUsername && !username) || !email || !PHONE_REGEX.test(phoneClean)) {
        return errorResponse(
          forgotUsername
            ? 'Registered email and registered 11-digit phone number are required.'
            : 'Username, registered email, and registered 11-digit phone number are required.',
          400
        );
      }
      if (newPassword.length < 6 || newPassword.length > 128) {
        return errorResponse('New password must be between 6 and 128 characters.', 400);
      }

      const accountKey = `custreset:${clientIp}::${forgotUsername ? email : username}`;
      if (!authAccountLimiter.isAllowed(accountKey)) {
        return errorResponse('Too many failed reset attempts. Please wait 15 minutes.', 429);
      }

      // Strictly customer accounts only (never riders or admin)
      let customerRow: {
        id: string;
        username: string;
        email: string;
        phone: string;
        password_hash: string;
      } | null = null;

      if (forgotUsername) {
        const candidates = await env.DB.prepare(
          "SELECT id, username, email, phone, password_hash FROM customers WHERE LOWER(email) = LOWER(?) AND password_hash != '' LIMIT 10"
        )
          .bind(email)
          .all<{ id: string; username: string; email: string; phone: string; password_hash: string }>();

        customerRow =
          (candidates.results ?? []).find((row) => {
            const storedPhoneClean = String(row.phone ?? '').replace(/\D/g, '');
            return (
              Boolean(row.username) &&
              (storedPhoneClean === phoneClean || sanitizePhone(storedPhoneClean) === sanitizePhone(phoneClean))
            );
          }) ?? null;
      } else {
        const found = await env.DB.prepare(
          "SELECT id, username, email, phone, password_hash FROM customers WHERE LOWER(username) = LOWER(?) AND password_hash != '' LIMIT 1"
        )
          .bind(username)
          .first<{ id: string; username: string; email: string; phone: string; password_hash: string }>();

        const storedPhoneClean = found ? String(found.phone ?? '').replace(/\D/g, '') : '';
        const storedEmail = found ? normalizeEmail(found.email) : '';
        const phoneMatches =
          Boolean(found) &&
          (storedPhoneClean === phoneClean || sanitizePhone(storedPhoneClean) === sanitizePhone(phoneClean));

        if (found && storedEmail === email && phoneMatches) {
          customerRow = found;
        }
      }

      if (!customerRow) {
        authAccountLimiter.record(accountKey);
        return errorResponse('Account details do not match our records.', 401);
      }

      authAccountLimiter.reset(accountKey);
      const nextHash = await hashPassword(newPassword);
      await env.DB.prepare(
        "UPDATE customers SET password_hash = ?, updated_at = datetime('now') WHERE id = ?"
      )
        .bind(nextHash, customerRow.id)
        .run();

      return jsonResponse({ ok: true, username: customerRow.username });
    }

    // Admin High-Security Password Reset (username + unused 1-time recovery code + optional ADMIN_RECOVERY_SECRET)
    if (path === '/api/auth/admin-reset-password' && method === 'POST') {
      const clientIp = getClientIp(request);
      if (!authIpLimiter.allow(`adminreset:${clientIp}`)) {
        return errorResponse('Too many recovery attempts. Please wait 15 minutes.', 429);
      }

      const body = await readJsonBody<{
        username?: string;
        recoveryCode?: string;
        recoverySecret?: string;
        newPassword?: string;
      }>(request, AUTH_JSON_MAX_BYTES);

      const username = normalizeUsername(body?.username);
      const recoveryCodeInput = typeof body?.recoveryCode === 'string' ? normalizeRecoveryCode(body.recoveryCode) : '';
      const recoverySecretInput = typeof body?.recoverySecret === 'string' ? body.recoverySecret.trim() : '';
      const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

      if (!username || !recoveryCodeInput) {
        return errorResponse('Admin username and a valid recovery code are required.', 400);
      }
      if (newPassword.length < 6 || newPassword.length > 128) {
        return errorResponse('New password must be between 6 and 128 characters.', 400);
      }

      const accountKey = `adminreset:${clientIp}::${username}`;
      if (!authAccountLimiter.isAllowed(accountKey)) {
        return errorResponse('Too many failed recovery attempts. Please wait 15 minutes.', 429);
      }

      const adminRow = await env.DB.prepare(
        "SELECT username, email FROM admin_credentials WHERE id = 'primary' LIMIT 1"
      ).first<{ username?: string; email?: string }>();
      const activeAdminUsername = adminRow
        ? normalizeUsername(adminRow.username || adminRow.email) || 'admintokra'
        : getEnvAdminUsername(env);

      if (username !== activeAdminUsername) {
        authAccountLimiter.record(accountKey);
        return errorResponse('Invalid admin recovery credentials.', 401);
      }

      // Optional Cloudflare Worker secret check (enforced whenever ADMIN_RECOVERY_SECRET is configured)
      const configuredRecoverySecret = env.ADMIN_RECOVERY_SECRET?.trim() || '';
      if (configuredRecoverySecret) {
        if (!recoverySecretInput || !(await timingSafeCompareStrings(recoverySecretInput, configuredRecoverySecret))) {
          authAccountLimiter.record(accountKey);
          return errorResponse('Invalid admin recovery credentials.', 401);
        }
      }

      const storedCodes = await loadAdminRecoveryCodes(env.DB);
      if (storedCodes.length === 0) {
        authAccountLimiter.record(accountKey);
        return errorResponse('No recovery codes are configured for this admin account.', 401);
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
        authAccountLimiter.record(accountKey);
        return errorResponse('Invalid or already-used recovery code.', 401);
      }

      // Mark recovery code used immediately in D1 before updating password
      storedCodes[matchedIndex] = {
        ...storedCodes[matchedIndex],
        used: true,
        usedAt: new Date().toISOString(),
      };
      await persistAdminRecoveryCodes(env.DB, storedCodes);

      // Update admin password and rotate to 8 fresh one-time recovery codes
      const nextPasswordHash = await hashPassword(newPassword);
      const { plaintextCodes: freshCodes, hashedEntries: freshHashedEntries } = await generateAdminRecoveryCodes();
      const freshSerialized = JSON.stringify(freshHashedEntries);

      await env.DB.prepare(
        `INSERT INTO admin_credentials (id, username, email, password_hash, recovery_codes_json, updated_at, created_at)
         VALUES ('primary', ?, ?, ?, ?, datetime('now'), datetime('now'))
         ON CONFLICT(id) DO UPDATE SET
           username = excluded.username,
           email = excluded.email,
           password_hash = excluded.password_hash,
           recovery_codes_json = excluded.recovery_codes_json,
           updated_at = datetime('now')`
      )
        .bind(activeAdminUsername, activeAdminUsername, nextPasswordHash, freshSerialized)
        .run();

      await persistAdminRecoveryCodes(env.DB, freshHashedEntries);
      authAccountLimiter.reset(accountKey);

      return jsonResponse({
        ok: true,
        username: activeAdminUsername,
        recoveryCodes: freshCodes,
      });
    }

    if ((path === '/api/auth/me' && method === 'GET') || (path === '/api/auth/refresh' && method === 'POST')) {
      const authUser = await authenticateRequest(request, env);
      if (!authUser) return errorResponse('Unauthorized', 401);

      if (authUser.role === 'rider') {
        const riderRow = await env.DB.prepare(
          'SELECT id, uid, name, username, email, phone, active, created_at FROM riders WHERE uid = ? AND active = 1'
        )
          .bind(authUser.uid)
          .first();
        if (!riderRow) return errorResponse('Unauthorized', 401);
        const mappedRider = mapRiderRow(riderRow);
        const refreshedToken = await signAuthToken(
          {
            uid: authUser.uid,
            username: mappedRider.username,
            email: mappedRider.username,
            role: authUser.role,
            exp: Date.now() + SESSION_TOKEN_TTL_MS,
          },
          await getSigningSecret(env)
        );
        return jsonResponse({
          token: refreshedToken,
          user: { uid: authUser.uid, username: mappedRider.username, email: mappedRider.username, role: authUser.role },
          riderProfile: mappedRider,
          customerProfile: null,
        });
      }

      if (authUser.role === 'customer') {
        const customerRow = await env.DB.prepare(
          "SELECT * FROM customers WHERE id = ? AND password_hash != '' LIMIT 1"
        )
          .bind(authUser.uid)
          .first<Record<string, unknown>>();
        if (!customerRow) return errorResponse('Unauthorized', 401);
        const mappedCustomer = mapCustomerRow(customerRow);
        const custUsername = mappedCustomer.username || authUser.username;
        const custEmail = mappedCustomer.email || authUser.email;
        const refreshedToken = await signAuthToken(
          {
            uid: mappedCustomer.id,
            username: custUsername,
            email: custEmail,
            role: 'customer',
            exp: Date.now() + SESSION_TOKEN_TTL_MS,
          },
          await getSigningSecret(env)
        );
        return jsonResponse({
          token: refreshedToken,
          user: { uid: mappedCustomer.id, username: custUsername, email: custEmail, role: 'customer' },
          riderProfile: null,
          customerProfile: mappedCustomer,
        });
      }

      const adminRow = await env.DB.prepare(
        "SELECT username, email FROM admin_credentials WHERE id = 'primary' LIMIT 1"
      ).first<{ username?: string; email?: string }>();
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
        },
        await getSigningSecret(env)
      );
      return jsonResponse({
        token: refreshedToken,
        user: { uid: authUser.uid, username: currentAdminUsername, email: currentAdminUsername, role: authUser.role },
        riderProfile: null,
        customerProfile: null,
      });
    }

    if (path === '/api/auth/logout' && method === 'POST') {
      return jsonResponse({ ok: true });
    }

    // ---------- CUSTOMER PROTECTED ROUTES ----------

    if (path === '/api/customer/orders' && method === 'GET') {
      const authUser = await authenticateRequest(request, env);
      if (!authUser || authUser.role !== 'customer') {
        return errorResponse('Customer authentication required', 403);
      }

      const custRow = await env.DB.prepare('SELECT id, phone FROM customers WHERE id = ? LIMIT 1')
        .bind(authUser.uid)
        .first<{ id: string; phone: string }>();
      if (!custRow) return errorResponse('Customer profile not found', 404);

      const cleanPhone = String(custRow.phone ?? '').replace(/\D/g, '');
      const cutoffDateKey = getYesterdayDateKey(); // Strictly show last 2 days (Today + Yesterday)
      const activeRes = await env.DB.prepare(
        'SELECT * FROM orders WHERE (customer_id = ? OR customer_phone = ?) AND date_key >= ? ORDER BY created_at DESC LIMIT 100'
      )
        .bind(custRow.id, cleanPhone, cutoffDateKey)
        .all();

      const activeOrders = (activeRes.results ?? []).map(mapOrderRow);
      return jsonResponse({ orders: activeOrders });
    }

    if (path === '/api/customer/profile' && method === 'PUT') {
      const authUser = await authenticateRequest(request, env);
      if (!authUser || authUser.role !== 'customer') {
        return errorResponse('Customer authentication required', 403);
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

      const name = typeof body?.name === 'string' ? body.name.trim() : String(existing.name ?? '');
      const phoneClean =
        typeof body?.phone === 'string'
          ? body.phone.replace(/\D/g, '')
          : String(existing.phone ?? '').replace(/\D/g, '');
      const email =
        body?.email !== undefined ? normalizeEmail(body.email) : normalizeEmail(existing.email);
      const houseNo =
        typeof body?.houseNo === 'string'
          ? body.houseNo.trim().slice(0, 200)
          : String(existing.last_house_no ?? '');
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

    // ---------- PUBLIC CATALOG & ORDERING ----------

    if (path === '/api/products' && method === 'GET') {
      const bypassCache = url.searchParams.get('fresh') === '1';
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

      const res = await env.DB.prepare(
        'SELECT * FROM products ORDER BY sort_order ASC, name_en ASC LIMIT 200'
      ).all();
      const bodyJson = JSON.stringify({ products: (res.results ?? []).map(mapProductRow) });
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
      const bypassCache = url.searchParams.get('fresh') === '1';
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

    if (path === '/api/orders' && method === 'POST') {
      const clientIp = getClientIp(request);
      const body = await readJsonBody<{ id?: string } & Omit<Order, 'id' | 'createdAt' | 'updatedAt'>>(
        request,
        PUBLIC_JSON_MAX_BYTES
      );
      if (!body || typeof body.id !== 'string' || !ORDER_ID_REGEX.test(body.id)) {
        return errorResponse('Valid unguessable order ID is required.');
      }
      const orderNumber = typeof body.orderNumber === 'string' ? body.orderNumber.trim() : '';
      if (!ORDER_NUMBER_REGEX.test(orderNumber)) {
        return errorResponse('Valid order number is required.');
      }
      const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
      const customerPhoneRaw = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '';
      const houseNo = typeof body.houseNo === 'string' ? body.houseNo.trim() : '';
      const note = typeof body.note === 'string' ? body.note.trim() : '';
      const dateKey = typeof body.dateKey === 'string' && body.dateKey.trim() ? body.dateKey.trim() : getTodayDateKey();
      const deliveryDateRaw = typeof body.deliveryDate === 'string' ? body.deliveryDate.trim() : '';
      const deliveryDate = deliveryDateRaw || dateKey;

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
      if (!isValidDateKey(deliveryDate)) {
        return errorResponse('Invalid delivery date (expected YYYY-MM-DD).');
      }

      const phoneClean = customerPhoneRaw.replace(/\D/g, '');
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
        latVal = Number(parsedLat.toFixed(6));
        lngVal = Number(parsedLng.toFixed(6));
      }

      if ((latVal === null || lngVal === null) && houseNo.length === 0) {
        return errorResponse('Address is required when no delivery map pin is selected.');
      }

      if (!orderIpLimiter.allow(`ip:${clientIp}`) || !orderPhoneLimiter.allow(`phone:${phoneClean}`)) {
        return errorResponse('Too many orders placed from this device/number. Please try again after 15 minutes.', 429);
      }

      const requestedQtyByProduct = new Map<string, number>();
      for (const rawItem of body.items) {
        if (!rawItem || typeof rawItem.productId !== 'string') {
          return errorResponse('Invalid item in basket.');
        }
        const pid = rawItem.productId.trim();
        const qtyNum = Number(rawItem.qty);
        if (!pid || pid.length > 80 || !Number.isFinite(qtyNum) || qtyNum < 0.05 || qtyNum > 200) {
          return errorResponse('Order contains an invalid product or quantity.');
        }
        const prevQty = requestedQtyByProduct.get(pid) ?? 0;
        const combinedQty = Number((prevQty + qtyNum).toFixed(3));
        if (combinedQty > 200) {
          return errorResponse('Item quantity exceeds maximum allowed per order.');
        }
        requestedQtyByProduct.set(pid, combinedQty);
      }

      const productIds = Array.from(requestedQtyByProduct.keys());
      if (productIds.length === 0) {
        return errorResponse('Order must contain at least one valid item.');
      }

      const placeholders = productIds.map(() => '?').join(', ');
      const [productsRes, settingsRow] = await Promise.all([
        env.DB.prepare(
          `SELECT id, name_en, name_ur, price_per_unit, unit, in_stock FROM products WHERE id IN (${placeholders})`
        )
          .bind(...productIds)
          .all<{
            id: string;
            name_en: string;
            name_ur: string;
            price_per_unit: number;
            unit: string;
            in_stock: number;
          }>(),
        env.DB.prepare(
          `SELECT delivery_fee, standard_delivery_fee, free_delivery_above, urgent_delivery_fee, online_payment_enabled
           FROM business_settings WHERE id = ?`
        )
          .bind('business')
          .first<{
            delivery_fee?: number;
            standard_delivery_fee?: number;
            free_delivery_above?: number;
            urgent_delivery_fee?: number;
            online_payment_enabled?: number;
          }>(),
      ]);

      const dbProductMap = new Map<
        string,
        { id: string; name_en: string; name_ur: string; price_per_unit: number; unit: string; in_stock: number }
      >();
      for (const row of productsRes.results ?? []) {
        dbProductMap.set(String(row.id), row);
      }

      const cleanItems: OrderItem[] = [];
      for (const [pid, qty] of requestedQtyByProduct.entries()) {
        const dbProd = dbProductMap.get(pid);
        if (!dbProd || !dbProd.in_stock || !(Number(dbProd.price_per_unit) > 0)) {
          return errorResponse('One or more items in your basket are unavailable or out of stock. Please refresh.', 400);
        }
        const pricePerUnit = Number(dbProd.price_per_unit);
        const lineTotal = Math.round(pricePerUnit * qty);
        if (lineTotal <= 0) {
          return errorResponse('Order item quantity is too small to calculate a valid total.', 400);
        }
        const unit: ProductUnit =
          dbProd.unit === 'dozen' || dbProd.unit === 'bunch' ? dbProd.unit : 'kg';
        cleanItems.push({
          productId: dbProd.id,
          nameEn: String(dbProd.name_en),
          nameUr: String(dbProd.name_ur),
          unit,
          qty,
          pricePerUnit,
          lineTotal,
        });
      }

      const subtotal = cleanItems.reduce((s, item) => s + item.lineTotal, 0);
      if (cleanItems.length === 0 || subtotal <= 0) {
        return errorResponse('Order subtotal must be greater than Rs 0.', 400);
      }

      const cfgFee = Number(
        settingsRow?.standard_delivery_fee ?? settingsRow?.delivery_fee ?? DEFAULT_SETTINGS.standardDeliveryFee
      );
      const cfgFreeAbove = Number(settingsRow?.free_delivery_above ?? DEFAULT_SETTINGS.freeDeliveryAbove);
      const cfgUrgentFee =
        settingsRow?.urgent_delivery_fee == null
          ? DEFAULT_SETTINGS.urgentDeliveryFee
          : Number(settingsRow.urgent_delivery_fee);

      const rawSlot = typeof body.deliverySlot === 'string' ? body.deliverySlot.trim().toLowerCase() : 'morning';
      const deliverySlot: DeliverySlot = VALID_DELIVERY_SLOTS.has(rawSlot as DeliverySlot)
        ? (rawSlot as DeliverySlot)
        : body.isUrgent
        ? 'urgent'
        : 'morning';
      const isUrgent = deliverySlot === 'urgent' || Boolean(body.isUrgent);

      const deliveryFee = cfgFreeAbove > 0 && subtotal >= cfgFreeAbove ? 0 : Math.max(0, cfgFee);
      const urgentFee = isUrgent ? Math.max(0, cfgUrgentFee) : 0;
      const total = subtotal + deliveryFee + urgentFee;

      if (body.paymentMethod !== undefined && !VALID_PAYMENT_METHODS.has(body.paymentMethod)) {
        return errorResponse('Invalid payment method. Choose Cash on Delivery or Online Payment on Delivery.', 400);
      }
      const paymentMethod: PaymentMethod =
        body.paymentMethod === 'online_on_delivery' ? 'online_on_delivery' : 'cod';

      const onlinePaymentAllowed = settingsRow
        ? Boolean(settingsRow.online_payment_enabled)
        : Boolean(DEFAULT_SETTINGS.onlinePaymentEnabled);
      if (paymentMethod === 'online_on_delivery' && !onlinePaymentAllowed) {
        return errorResponse('Online payment is currently disabled. Please choose Cash on Delivery.', 400);
      }

      const itemsSig = cleanItems.map((i) => `${i.productId}:${i.qty}`).join(',');
      const dupFingerprint = `${phoneClean}|${deliverySlot}|${deliveryDate}|${total}|${itemsSig}`;
      if (!checkDuplicateOrderFingerprint(dupFingerprint)) {
        return errorResponse('Duplicate order detected. Please wait a minute before placing the same order again.', 429);
      }

      // Attach authenticated customer ID if logged in, otherwise link by sanitized phone
      const maybeAuth = await authenticateRequest(request, env);
      const cleanCustomerId =
        maybeAuth?.role === 'customer' ? maybeAuth.uid : sanitizePhone(customerPhoneRaw) || phoneClean;

      const paymentStatus: PaymentStatus = paymentMethod === 'cod' ? 'pending' : 'pending_verification';
      const safeTxId = paymentMethod === 'cod' ? '' : String(body.transactionId ?? '').trim().slice(0, 64);
      const safeSender = paymentMethod === 'cod' ? '' : String(body.senderNumber ?? '').trim().slice(0, 32);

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

      try {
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
          await env.DB.batch([orderInsertStmt, customerUpsertStmt]);
        } else {
          await orderInsertStmt.run();
        }
      } catch (insertErr) {
        const msg = insertErr instanceof Error ? insertErr.message : '';
        if (msg.toLowerCase().includes('unique') || msg.toLowerCase().includes('constraint')) {
          return errorResponse('An order with this ID already exists.', 409);
        }
        throw insertErr;
      }

      // Periodically compress orders older than 2 days in the background
      await maybeArchiveOldOrders(env.DB);

      return jsonResponse(
        {
          ok: true,
          id: body.id,
          status: 'pending',
          subtotal,
          total,
          deliveryFee,
          urgentFee,
          isUrgent,
          deliverySlot,
          deliveryDate,
        },
        201
      );
    }

    if (path.startsWith('/api/orders/') && method === 'GET') {
      const clientIp = getClientIp(request);
      if (!orderLookupIpLimiter.allow(`lookup:${clientIp}`)) {
        return errorResponse('Too many lookup requests. Please wait a moment.', 429);
      }
      const orderId = decodeURIComponent(path.slice('/api/orders/'.length));
      if (!orderId || !ORDER_ID_REGEX.test(orderId)) {
        return errorResponse('Invalid order ID', 400);
      }
      const row = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
      if (row) {
        return jsonResponse({ order: mapPublicOrderRow(row) });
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
            return jsonResponse({ order: mapPublicOrderObject(expandArchivedOrder(found)) });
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
      if (!user || user.role !== 'rider') {
        return errorResponse('Rider authentication required', 403);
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
                 AND status = 'delivered'
                 AND created_at >= datetime('now', '-3 days')
                 AND date_key >= date('now', '-2 days')
               ORDER BY created_at DESC
               LIMIT 40
             )
           )
           ORDER BY CASE WHEN status = 'delivered' THEN 1 ELSE 0 END ASC, is_urgent DESC, created_at DESC
           LIMIT 80`
        )
          .bind(user.uid, user.uid)
          .all();
        return jsonResponse({ orders: (res.results ?? []).map(mapOrderRow) });
      }

      const deliveredMatch = path.match(/^\/api\/rider\/orders\/([^/]+)\/delivered$/);
      if (deliveredMatch && method === 'PATCH') {
        const orderId = decodeURIComponent(deliveredMatch[1]);
        const res = await env.DB.prepare(
          "UPDATE orders SET status = 'delivered', updated_at = datetime('now') WHERE id = ? AND rider_id = ? AND status != 'cancelled'"
        )
          .bind(orderId, user.uid)
          .run();
        if ((res.meta?.changes ?? 0) === 0) {
          return errorResponse('Order not found, cancelled, or not assigned to you', 404);
        }
        return jsonResponse({ ok: true });
      }

      const paymentReceivedMatch = path.match(/^\/api\/rider\/orders\/([^/]+)\/payment-received$/);
      if (paymentReceivedMatch && method === 'PATCH') {
        const orderId = decodeURIComponent(paymentReceivedMatch[1]);
        const res = await env.DB.prepare(
          "UPDATE orders SET payment_status = 'paid', updated_at = datetime('now') WHERE id = ? AND rider_id = ? AND status != 'cancelled'"
        )
          .bind(orderId, user.uid)
          .run();
        if ((res.meta?.changes ?? 0) === 0) {
          return errorResponse('Order not found, cancelled, or not assigned to you', 404);
        }
        return jsonResponse({ ok: true });
      }

      return errorResponse('Not found', 404);
    }

    // ---------- ADMIN PROTECTED ROUTES ----------

    if (path.startsWith('/api/admin/')) {
      const user = await authenticateRequest(request, env);
      if (!user || user.role !== 'admin') {
        return errorResponse('Admin authentication required', 403);
      }

      // Products CRUD
      if (path.startsWith('/api/admin/products/')) {
        const id = decodeURIComponent(path.slice('/api/admin/products/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Valid product ID required');

        if (method === 'PUT') {
          const body = await readJsonBody<Omit<Product, 'id' | 'updatedAt'>>(request, ADMIN_JSON_MAX_BYTES);
          const price = Number(body?.pricePerUnit);
          if (
            !body ||
            !body.nameEn?.trim() ||
            !body.nameUr?.trim() ||
            body.nameEn.trim().length > 120 ||
            body.nameUr.trim().length > 120 ||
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
          const img = String(body.imageUrl ?? '').trim();
          if (img.length > MAX_IMAGE_DATA_LEN) {
            return errorResponse('Product image is too large.');
          }
          if (!isSafeImageUrl(img)) {
            return errorResponse('Invalid image URL format');
          }
          await env.DB.prepare(
            `INSERT INTO products (id, name_en, name_ur, category, price_per_unit, unit, in_stock, show_on_home, image_url, sort_order, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(id) DO UPDATE SET
               name_en = excluded.name_en,
               name_ur = excluded.name_ur,
               category = excluded.category,
               price_per_unit = excluded.price_per_unit,
               unit = excluded.unit,
               in_stock = excluded.in_stock,
               show_on_home = excluded.show_on_home,
               image_url = excluded.image_url,
               sort_order = excluded.sort_order,
               updated_at = datetime('now')`
          )
            .bind(
              id,
              body.nameEn.trim(),
              body.nameUr.trim(),
              category,
              price,
              unit,
              body.inStock ? 1 : 0,
              showOnHome,
              img,
              sortOrder
            )
            .run();
          await invalidateProductsCache(env.DB, url.origin);
          return jsonResponse({ ok: true });
        }

        if (method === 'DELETE') {
          await env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id).run();
          await invalidateProductsCache(env.DB, url.origin);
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

        await env.DB.prepare(
          `INSERT INTO business_settings (
             id, business_name_en, business_name_ur, whatsapp_number, facebook_url, tiktok_url,
             delivery_fee, standard_delivery_fee, free_delivery_above, urgent_delivery_fee,
             online_payment_enabled, online_payment_mode, online_account_name, online_account_number,
             online_business_name, online_qr_code, online_till_id, updated_at
           ) VALUES ('business', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(id) DO UPDATE SET
             business_name_en = excluded.business_name_en,
             business_name_ur = excluded.business_name_ur,
             whatsapp_number = excluded.whatsapp_number,
             facebook_url = excluded.facebook_url,
             tiktok_url = excluded.tiktok_url,
             delivery_fee = excluded.delivery_fee,
             standard_delivery_fee = excluded.standard_delivery_fee,
             free_delivery_above = excluded.free_delivery_above,
             urgent_delivery_fee = excluded.urgent_delivery_fee,
             online_payment_enabled = excluded.online_payment_enabled,
             online_payment_mode = excluded.online_payment_mode,
             online_account_name = excluded.online_account_name,
             online_account_number = excluded.online_account_number,
             online_business_name = excluded.online_business_name,
             online_qr_code = excluded.online_qr_code,
             online_till_id = excluded.online_till_id,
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
            Number.isFinite(Number(body.urgentDeliveryFee))
              ? Math.max(0, Number(body.urgentDeliveryFee))
              : DEFAULT_SETTINGS.urgentDeliveryFee,
            onlineEnabled,
            onlineMode,
            String(body.onlineAccountName || '').trim().slice(0, 100),
            String(body.onlineAccountNumber || '').trim().slice(0, 40),
            String(body.onlineBusinessName || '').trim().slice(0, 100),
            onlineQr,
            String(body.onlineTillId || '').trim().slice(0, 50)
          )
          .run();
        await invalidateSettingsCache(env.DB, url.origin);
        return jsonResponse({ ok: true });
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
        const body = await readJsonBody<{ webhookUrl?: string }>(request, AUTH_JSON_MAX_BYTES);
        const overrideUrl = typeof body?.webhookUrl === 'string' ? body.webhookUrl.trim() : '';
        const targetUrl = overrideUrl || (await getSavedBackupWebhookUrl(env.DB));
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
        return jsonResponse({ ok: true, ...result });
      }

      // Orders management with incremental ?since=<iso_timestamp> polling & auto-archival
      if (path === '/api/admin/orders' && method === 'GET') {
        await maybeArchiveOldOrders(env.DB);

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
          clauses.push('(updated_at > ? OR created_at > ?)');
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
        }>(request, ADMIN_JSON_MAX_BYTES);
        if (!body) return errorResponse('Invalid update payload');

        const existingOrderForStats = await env.DB.prepare(
          'SELECT status, customer_id, customer_phone, total, payment_method FROM orders WHERE id = ?'
        )
          .bind(orderId)
          .first<{
            status: string;
            customer_id?: string;
            customer_phone: string;
            total: number;
            payment_method: string;
          }>();
        if (!existingOrderForStats) {
          return errorResponse('Order not found', 404);
        }

        const sets: string[] = ["updated_at = datetime('now')"];
        const vals: unknown[] = [];

        if (body.status !== undefined) {
          if (!VALID_ORDER_STATUSES.has(body.status)) {
            return errorResponse('Invalid order status (allowed: pending, confirmed, delivered, cancelled)', 400);
          }
          sets.push('status = ?');
          vals.push(body.status);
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

        vals.push(orderId);
        await env.DB.prepare(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();

        if (body.status !== undefined && existingOrderForStats.status !== body.status) {
          const customerId =
            existingOrderForStats.customer_id ||
            sanitizePhone(existingOrderForStats.customer_phone) ||
            existingOrderForStats.customer_phone.replace(/\W/g, '');
          const orderTotal = Number(existingOrderForStats.total ?? 0);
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
          "SELECT username, email, password_hash, recovery_codes_json FROM admin_credentials WHERE id = 'primary' LIMIT 1"
        ).first<{ username: string; email: string; password_hash: string; recovery_codes_json?: string }>();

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
        if (requestedPassword && (requestedPassword.length < 6 || requestedPassword.length > 128)) {
          return errorResponse('New password must be between 6 and 128 characters.', 400);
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

        await env.DB.prepare(
          `INSERT INTO admin_credentials (id, username, email, password_hash, recovery_codes_json, updated_at, created_at)
           VALUES ('primary', ?, ?, ?, ?, datetime('now'), datetime('now'))
           ON CONFLICT(id) DO UPDATE SET
             username = excluded.username,
             email = excluded.email,
             password_hash = excluded.password_hash,
             recovery_codes_json = excluded.recovery_codes_json,
             updated_at = datetime('now')`
        )
          .bind(requestedUsername, requestedUsername, nextPasswordHash, nextRecoveryCodesJson)
          .run();

        if (recoveryCodesOnce) {
          await persistAdminRecoveryCodes(env.DB, parseHashedRecoveryCodes(nextRecoveryCodesJson));
        }

        const nextToken = await signAuthToken(
          {
            uid: 'admin',
            username: requestedUsername,
            email: requestedUsername,
            role: 'admin',
            exp: Date.now() + SESSION_TOKEN_TTL_MS,
          },
          await getSigningSecret(env)
        );

        return jsonResponse({
          ok: true,
          token: nextToken,
          user: { uid: 'admin', username: requestedUsername, email: requestedUsername, role: 'admin' },
          ...(recoveryCodesOnce ? { recoveryCodes: recoveryCodesOnce } : {}),
        });
      }

      // Riders management (Admin creates riders with custom usernames & resets rider passwords)
      if (path === '/api/admin/riders' && method === 'GET') {
        const res = await env.DB.prepare(
          'SELECT id, uid, name, username, email, phone, active, created_at FROM riders ORDER BY created_at DESC LIMIT 100'
        ).all();
        return jsonResponse({ riders: (res.results ?? []).map(mapRiderRow) });
      }

      if (path === '/api/admin/riders' && method === 'POST') {
        const body = await readJsonBody<{ name?: string; username?: string; email?: string; password?: string; phone?: string }>(
          request,
          AUTH_JSON_MAX_BYTES
        );
        const name = body?.name?.trim() ?? '';
        const usernameClean = normalizeUsername(body?.username ?? body?.email);
        const password = typeof body?.password === 'string' ? body.password : '';
        const phone = body?.phone?.trim() ?? '';
        if (
          !name ||
          name.length > 100 ||
          !usernameClean ||
          !USERNAME_REGEX.test(usernameClean) ||
          password.length < 6 ||
          password.length > 128
        ) {
          return errorResponse(
            'Name, valid username (3-50 letters, numbers, or _ . -), and password (6-128 chars) are required.'
          );
        }

        if (await isUsernameTakenAnywhere(env, usernameClean)) {
          return errorResponse('This username is already in use by another account.', 409);
        }

        const randBytes = new Uint8Array(8);
        crypto.getRandomValues(randBytes);
        const uid = `rider_${bytesToHex(randBytes)}`;
        const passwordHash = await hashPassword(password);

        await env.DB.prepare(
          "INSERT INTO riders (id, uid, name, username, email, phone, password_hash, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))"
        )
          .bind(uid, uid, name, usernameClean, usernameClean, phone.slice(0, 32), passwordHash)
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

        if (body.password !== undefined && body.password !== '') {
          const newPass = typeof body.password === 'string' ? body.password : '';
          if (newPass.length < 6 || newPass.length > 128) {
            return errorResponse('Password must be between 6 and 128 characters.', 400);
          }
          const passwordHash = await hashPassword(newPass);
          sets.push('password_hash = ?');
          vals.push(passwordHash);
        }

        if (body.active !== undefined) {
          sets.push('active = ?');
          vals.push(body.active ? 1 : 0);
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

      // Customers directory
      if (path === '/api/admin/customers' && method === 'GET') {
        const limitVal = parseBoundedInt(url.searchParams.get('limit'), 60, 1, 200);
        const res = await env.DB.prepare(
          'SELECT id, name, phone, username, email, last_house_no, last_lat, last_lng, total_orders, total_spent, last_order_at, updated_at FROM customers ORDER BY updated_at DESC LIMIT ?'
        )
          .bind(limitVal)
          .all();
        return jsonResponse({ customers: (res.results ?? []).map(mapCustomerRow) });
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

        const byPhone = new Map<
          string,
          { name: string; phone: string; houseNo: string; lat: number | null; lng: number | null; count: number; spent: number }
        >();
        for (const o of ordersToSync) {
          if (o.status === 'cancelled') continue;
          const cleanPhone = o.customerId || sanitizePhone(o.customerPhone) || o.customerPhone.replace(/\W/g, '');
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
              phone: o.customerPhone,
              houseNo: o.houseNo,
              lat: o.lat ?? null,
              lng: o.lng ?? null,
              count: 1,
              spent: o.total,
            });
          }
        }

        for (const [phoneId, c] of byPhone.entries()) {
          if (schemaCaps.customersHasLegacyColonyCol) {
            await env.DB.prepare(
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
            )
              .bind(phoneId, c.name, c.phone, c.houseNo, c.lat, c.lng, c.count, c.spent)
              .run();
          } else {
            await env.DB.prepare(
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
            )
              .bind(phoneId, c.name, c.phone, c.houseNo, c.lat, c.lng, c.count, c.spent)
              .run();
          }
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

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO purchases (
              id, date_key, vegetable_name, product_id, kg_bought, rate_per_kg,
              total_amount, supplier_id, supplier_name, amount_paid_now, note, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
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
            String(p.note || '').trim().slice(0, 300)
          ),
          env.DB.prepare(
            `UPDATE suppliers
             SET total_bought = total_bought + ?,
                 total_paid = total_paid + ?,
                 balance = (total_bought + ?) - (total_paid + ?),
                 updated_at = datetime('now')
             WHERE id = ?`
          ).bind(totalAmount, paidNow, totalAmount, paidNow, p.supplierId),
        ]);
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
        const body = await readJsonBody<{ id?: string; payment?: Omit<SupplierPayment, 'id' | 'createdAt'> }>(
          request,
          ADMIN_JSON_MAX_BYTES
        );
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

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO supplier_payments (id, supplier_id, supplier_name, date_key, amount, note, created_at)
             VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`
          ).bind(
            id,
            pay.supplierId,
            String(pay.supplierName || '').slice(0, 120),
            pay.dateKey,
            amt,
            String(pay.note || '').trim().slice(0, 300)
          ),
          env.DB.prepare(
            `UPDATE suppliers
             SET total_paid = total_paid + ?,
                 balance = total_bought - (total_paid + ?),
                 updated_at = datetime('now')
             WHERE id = ?`
          ).bind(amt, amt, pay.supplierId),
        ]);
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
        const receiptImg = String(ex.receiptImage || '').trim();
        if (receiptImg.length > MAX_IMAGE_DATA_LEN) return errorResponse('Receipt image is too large');
        if (!isSafeImageUrl(receiptImg)) return errorResponse('Invalid receipt image URL');

        await env.DB.prepare(
          `INSERT INTO expenses (id, date_key, category, amount, note, receipt_image, created_at)
           VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`
        )
          .bind(id, ex.dateKey, category, amt, String(ex.note || '').trim().slice(0, 300), receiptImg)
          .run();
        return jsonResponse({ ok: true }, 201);
      }

      if (path.startsWith('/api/admin/expenses/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/api/admin/expenses/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Invalid expense ID');
        await env.DB.prepare('DELETE FROM expenses WHERE id = ?').bind(id).run();
        return jsonResponse({ ok: true });
      }

      // Customer Credit / Udhaar
      if (path === '/api/admin/credits' && method === 'GET') {
        const res = await env.DB.prepare(
          'SELECT * FROM customer_credit ORDER BY updated_at DESC LIMIT 100'
        ).all();
        return jsonResponse({ credits: (res.results ?? []).map(mapCreditRow) });
      }

      if (path.startsWith('/api/admin/credits/') && method === 'PUT') {
        const id = decodeURIComponent(path.slice('/api/admin/credits/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Invalid credit ID');
        const body = await readJsonBody<Omit<CustomerCredit, 'id' | 'updatedAt'>>(request, ADMIN_JSON_MAX_BYTES);
        if (!body || !body.customerName?.trim() || !body.customerPhone?.trim() || !isValidDateKey(String(body.dateKey || ''))) {
          return errorResponse('Customer name, phone, and valid date are required');
        }
        const due = Number.isFinite(Number(body.amountDue)) ? Number(body.amountDue) : 0;
        const paid = Number.isFinite(Number(body.amountPaid)) ? Number(body.amountPaid) : 0;
        const balance = Number.isFinite(Number(body.balance)) ? Number(body.balance) : due - paid;
        await env.DB.prepare(
          `INSERT INTO customer_credit (id, customer_name, customer_phone, amount_due, amount_paid, balance, note, date_key, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(id) DO UPDATE SET
             customer_name = excluded.customer_name,
             customer_phone = excluded.customer_phone,
             amount_due = excluded.amount_due,
             amount_paid = excluded.amount_paid,
             balance = excluded.balance,
             note = excluded.note,
             date_key = excluded.date_key,
             updated_at = datetime('now')`
        )
          .bind(
            id,
            body.customerName.trim().slice(0, 100),
            body.customerPhone.trim().slice(0, 32),
            due,
            paid,
            balance,
            String(body.note || '').trim().slice(0, 300),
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

      // Live Sales & Profit Analytics across active orders, archived_orders, purchases, expenses, and supplier udhaar
      if (path === '/api/admin/analytics' && method === 'GET') {
        const startDate = url.searchParams.get('start')?.trim() || '';
        const endDate = url.searchParams.get('end')?.trim() || '';
        if (!isValidDateKey(startDate) || !isValidDateKey(endDate) || startDate > endDate) {
          return errorResponse('Valid start and end dateKey parameters (YYYY-MM-DD) are required.', 400);
        }

        const [ordRows, archRows, purRows, expRows, payRows, udhaarRow] = await Promise.all([
          env.DB.prepare(
            `SELECT date_key, COUNT(*) AS orders_count, COALESCE(SUM(total), 0) AS total_sales
             FROM orders
             WHERE date_key >= ? AND date_key <= ? AND status != 'cancelled'
             GROUP BY date_key`
          )
            .bind(startDate, endDate)
            .all<{ date_key: string; orders_count: number; total_sales: number }>(),
          env.DB.prepare(
            `SELECT date_key, order_count, total_sales, compressed_payload
             FROM archived_orders
             WHERE date_key >= ? AND date_key <= ?`
          )
            .bind(startDate, endDate)
            .all<{ date_key: string; order_count: number; total_sales: number; compressed_payload: string }>(),
          env.DB.prepare(
            `SELECT date_key, COALESCE(SUM(total_amount), 0) AS total_mandi_purchases, COALESCE(SUM(amount_paid_now), 0) AS purchases_paid
             FROM purchases
             WHERE date_key >= ? AND date_key <= ?
             GROUP BY date_key`
          )
            .bind(startDate, endDate)
            .all<{ date_key: string; total_mandi_purchases: number; purchases_paid: number }>(),
          env.DB.prepare(
            `SELECT date_key, COALESCE(SUM(amount), 0) AS total_other_expenses
             FROM expenses
             WHERE date_key >= ? AND date_key <= ?
             GROUP BY date_key`
          )
            .bind(startDate, endDate)
            .all<{ date_key: string; total_other_expenses: number }>(),
          env.DB.prepare(
            `SELECT date_key, COALESCE(SUM(amount), 0) AS extra_paid
             FROM supplier_payments
             WHERE date_key >= ? AND date_key <= ?
             GROUP BY date_key`
          )
            .bind(startDate, endDate)
            .all<{ date_key: string; extra_paid: number }>(),
          env.DB.prepare(
            `SELECT COALESCE(SUM(CASE WHEN balance > 0 THEN balance ELSE 0 END), 0) AS pending_udhaar FROM suppliers`
          ).first<{ pending_udhaar: number }>(),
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

        for (const r of ordRows.results ?? []) {
          const day = ensureDay(String(r.date_key));
          day.ordersCount += Number(r.orders_count || 0);
          day.totalSales += Number(r.total_sales || 0);
        }

        for (const r of archRows.results ?? []) {
          const day = ensureDay(String(r.date_key));
          let activeCount = 0;
          let activeSales = 0;
          if (r.compressed_payload) {
            try {
              const parsed = JSON.parse(r.compressed_payload) as CompactArchivedOrder[];
              if (Array.isArray(parsed)) {
                for (const item of parsed) {
                  if (item.st !== 'cancelled') {
                    activeCount += 1;
                    activeSales += Number(item.t || 0);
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
        }

        for (const r of purRows.results ?? []) {
          const day = ensureDay(String(r.date_key));
          day.totalMandiPurchases += Number(r.total_mandi_purchases || 0);
          day.totalMandiPaid += Number(r.purchases_paid || 0);
        }

        for (const r of payRows.results ?? []) {
          const day = ensureDay(String(r.date_key));
          day.totalMandiPaid += Number(r.extra_paid || 0);
        }

        for (const r of expRows.results ?? []) {
          const day = ensureDay(String(r.date_key));
          day.totalOtherExpenses += Number(r.total_other_expenses || 0);
        }

        const days = Array.from(byDate.values())
          .map((d) => {
            const grossProfit = d.totalSales - d.totalMandiPurchases;
            const netProfit = grossProfit - d.totalOtherExpenses;
            return { ...d, grossProfit, netProfit };
          })
          .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

        return jsonResponse({
          days,
          pendingSupplierUdhaar: Math.round(Number(udhaarRow?.pending_udhaar ?? 0)),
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
            "SELECT COUNT(*) AS orders_count, COALESCE(SUM(total), 0) AS total_sales FROM orders WHERE date_key = ? AND status != 'cancelled'"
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
                if (item.st !== 'cancelled') {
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

      // Data Export & Danger Zone Reset (strictly allowlisted tables; never exposes password hashes or recovery codes)
      const TABLE_ALLOWLIST: Record<string, string> = {
        orders: 'orders',
        archivedOrders: 'archived_orders',
        customers: 'customers',
        suppliers: 'suppliers',
        purchases: 'purchases',
        supplierPayments: 'supplier_payments',
        expenses: 'expenses',
        customerCredit: 'customer_credit',
        dailySummaries: 'daily_summary',
        products: 'products',
        settings: 'business_settings',
        riders: 'riders',
      };

      if (path.startsWith('/api/admin/export/') && method === 'GET') {
        const key = decodeURIComponent(path.slice('/api/admin/export/'.length));
        const tableName = Object.hasOwn(TABLE_ALLOWLIST, key) ? TABLE_ALLOWLIST[key] : undefined;
        if (!tableName) return errorResponse('Invalid table name', 400);
        const maxDocs = parseBoundedInt(url.searchParams.get('limit'), 2000, 1, 5000);
        const selectSql =
          tableName === 'riders'
            ? 'SELECT id, uid, name, username, phone, active, created_at FROM riders LIMIT ?'
            : tableName === 'customers'
            ? 'SELECT id, name, phone, username, email, last_house_no, last_lat, last_lng, total_orders, total_spent, last_order_at, updated_at FROM customers LIMIT ?'
            : tableName === 'business_settings'
            ? 'SELECT id, business_name_en, business_name_ur, whatsapp_number, facebook_url, tiktok_url, delivery_fee, standard_delivery_fee, free_delivery_above, urgent_delivery_fee, online_payment_enabled, online_payment_mode, online_account_name, online_account_number, online_business_name, online_qr_code, online_till_id, updated_at FROM business_settings LIMIT ?'
            : `SELECT * FROM ${tableName} LIMIT ?`;
        const res = await env.DB.prepare(selectSql).bind(maxDocs).all();
        return jsonResponse({ rows: res.results ?? [] });
      }

      if (path.startsWith('/api/admin/reset/') && method === 'DELETE') {
        const key = decodeURIComponent(path.slice('/api/admin/reset/'.length));
        const tableName = Object.hasOwn(TABLE_ALLOWLIST, key) ? TABLE_ALLOWLIST[key] : undefined;
        if (!tableName) return errorResponse('Invalid table name', 400);
        const res = await env.DB.prepare(`DELETE FROM ${tableName}`).run();
        if (tableName === 'products') {
          await invalidateProductsCache(env.DB, url.origin);
        } else if (tableName === 'business_settings') {
          await invalidateSettingsCache(env.DB, url.origin);
        }
        return jsonResponse({ ok: true, deleted: res.meta?.changes ?? 0 });
      }

      return errorResponse('Admin endpoint not found', 404);
    }

    return errorResponse('API route not found', 404);
  } catch (err) {
    if (err instanceof RequestValidationError) {
      return errorResponse(err.message, err.status);
    }
    console.error('API Handler Error:', err);
    return errorResponse('Internal server error', 500);
  }
}
