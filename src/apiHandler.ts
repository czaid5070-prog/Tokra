import { DEFAULT_SETTINGS } from './data/defaultSettings';
import type {
  BusinessSettings,
  Colony,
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
import { sanitizePhone } from './utils/calculations';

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
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
}

export interface AuthTokenPayload {
  uid: string;
  email: string;
  role: 'admin' | 'rider';
  exp: number;
}

// Ephemeral fallback signing key only if no env vars AND no claimed admin exist yet
let ephemeralSecretHex: string | null = null;
let cachedEnvSecretHex: string | null = null;
let cachedDbSecretKey: { sourceHash: string; derivedHex: string } | null = null;
let settingsColumnsEnsured = false;
let customerColumnsEnsured = false;
let riderOrderIndexEnsured = false;

interface ProductsCacheEntry {
  etag: string;
  bodyJson: string;
  expiresAt: number;
}
const PRODUCTS_CACHE_TTL_MS = 60_000;
let productsMemoryCache: ProductsCacheEntry | null = null;

async function ensureBusinessSettingsColumns(db: D1DatabaseLike): Promise<void> {
  if (settingsColumnsEnsured) return;
  const alterStatements = [
    'ALTER TABLE business_settings ADD COLUMN urgent_delivery_fee REAL NOT NULL DEFAULT 50',
    'ALTER TABLE business_settings ADD COLUMN online_payment_enabled INTEGER NOT NULL DEFAULT 0',
    "ALTER TABLE business_settings ADD COLUMN online_payment_mode TEXT NOT NULL DEFAULT 'personal'",
    "ALTER TABLE business_settings ADD COLUMN online_account_name TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE business_settings ADD COLUMN online_account_number TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE business_settings ADD COLUMN online_business_name TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE business_settings ADD COLUMN online_qr_code TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE business_settings ADD COLUMN online_till_id TEXT NOT NULL DEFAULT ''",
  ];
  for (const sql of alterStatements) {
    try {
      await db.prepare(sql).run();
    } catch {
      // Column already exists on D1 table
    }
  }
  settingsColumnsEnsured = true;
}

async function ensureCustomerColumns(db: D1DatabaseLike): Promise<void> {
  if (customerColumnsEnsured) return;
  try {
    await db.prepare("ALTER TABLE customers ADD COLUMN last_order_at TEXT NOT NULL DEFAULT ''").run();
  } catch {
    // Column already exists on D1 table
  }
  customerColumnsEnsured = true;
}

async function ensureRiderOrderIndex(db: D1DatabaseLike): Promise<void> {
  if (riderOrderIndexEnsured) return;
  try {
    await db
      .prepare('CREATE INDEX IF NOT EXISTS idx_orders_rider_status_created ON orders(rider_id, status, created_at DESC)')
      .run();
  } catch {
    // Ignore if index already exists or cannot be created on partial table
  }
  riderOrderIndexEnsured = true;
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

async function invalidateProductsCache(origin: string): Promise<void> {
  productsMemoryCache = null;
  const edgeCache = getEdgeCache();
  if (edgeCache) {
    try {
      await edgeCache.delete(getProductsCacheKey(origin));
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

const PHONE_REGEX = /^03\d{9}$/;
const SESSION_TOKEN_TTL_MS = 75 * 60 * 1000; // 75m ceiling to cleanly support 60m idle timeout + sliding refresh
const orderSubmissionTracker = new Map<string, number[]>();

function checkOrderRateLimit(clientKey: string): boolean {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000; // 15 minutes
  const maxOrders = 5;
  let timestamps = orderSubmissionTracker.get(clientKey) || [];
  timestamps = timestamps.filter((t) => now - t < windowMs);
  if (timestamps.length >= maxOrders) {
    return false;
  }
  timestamps.push(now);
  orderSubmissionTracker.set(clientKey, timestamps);
  return true;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function getSigningSecret(env: WorkerEnv): Promise<string> {
  const configured = env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;

  // Derive consistent secret across all worker isolates when ADMIN_PASSWORD is set
  if (env.ADMIN_EMAIL?.trim() && env.ADMIN_PASSWORD) {
    if (!cachedEnvSecretHex) {
      cachedEnvSecretHex = await sha256Hex(
        `tazasabzi-env-session::${env.ADMIN_EMAIL.trim().toLowerCase()}::${env.ADMIN_PASSWORD}`
      );
    }
    return cachedEnvSecretHex;
  }

  // Derive persistent secret from claimed admin_credentials in D1 so tokens survive isolate restarts
  try {
    const adminRow = await env.DB.prepare(
      "SELECT password_hash FROM admin_credentials WHERE id = 'primary' LIMIT 1"
    ).first<{ password_hash: string }>();
    if (adminRow?.password_hash) {
      if (cachedDbSecretKey && cachedDbSecretKey.sourceHash === adminRow.password_hash) {
        return cachedDbSecretKey.derivedHex;
      }
      const derivedHex = await sha256Hex(`tazasabzi-d1-session::${adminRow.password_hash}`);
      cachedDbSecretKey = { sourceHash: adminRow.password_hash, derivedHex };
      return derivedHex;
    }
  } catch {
    // Fallback below if admin_credentials cannot be queried
  }

  if (!ephemeralSecretHex) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    ephemeralSecretHex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return ephemeralSecretHex;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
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
    if (decoded.role !== 'admin' && decoded.role !== 'rider') return null;
    return decoded;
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
  if (payload.role === 'rider') {
    const rider = await env.DB.prepare('SELECT uid, active FROM riders WHERE uid = ?')
      .bind(payload.uid)
      .first<{ uid: string; active: number }>();
    if (!rider || !rider.active) return null;
  }
  return payload;
}

function isSafeImageUrl(url: string): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/')
  );
}

async function readJsonBody<T = Record<string, unknown>>(request: Request): Promise<T | null> {
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object') return null;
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
    imageUrl: String(row.image_url ?? ''),
    sortOrder: Number(row.sort_order ?? 10),
    updatedAt: row.updated_at,
  };
}

function mapColonyRow(row: Record<string, unknown>): Colony {
  return {
    id: String(row.id),
    nameEn: String(row.name_en),
    nameUr: String(row.name_ur),
    slug: String(row.slug),
    city: String(row.city ?? 'Pakistan'),
    defaultLat: Number(row.default_lat ?? 0),
    defaultLng: Number(row.default_lng ?? 0),
    active: Boolean(row.active),
    createdAt: row.created_at,
  };
}

function mapOrderRow(row: Record<string, unknown>): Order {
  let items: OrderItem[] = [];
  try {
    items = JSON.parse(String(row.items_json ?? '[]')) as OrderItem[];
  } catch {
    items = [];
  }
  return {
    id: String(row.id),
    orderNumber: String(row.order_number),
    colonyId: String(row.colony_id),
    colonySlug: String(row.colony_slug),
    colonyName: String(row.colony_name),
    customerName: String(row.customer_name),
    customerPhone: String(row.customer_phone),
    houseNo: String(row.house_no),
    deliverySlot: String(row.delivery_slot) as DeliverySlot,
    note: String(row.note ?? ''),
    lat: row.lat == null ? null : Number(row.lat),
    lng: row.lng == null ? null : Number(row.lng),
    items,
    subtotal: Number(row.subtotal),
    deliveryFee: Number(row.delivery_fee),
    total: Number(row.total),
    paymentMethod: String(row.payment_method ?? 'cod') as PaymentMethod,
    paymentStatus: String(row.payment_status ?? 'pending') as PaymentStatus,
    transactionId: String(row.transaction_id ?? ''),
    senderNumber: String(row.sender_number ?? ''),
    isUrgent: Boolean(row.is_urgent),
    urgentFee: Number(row.urgent_fee ?? 0),
    status: String(row.status ?? 'new') as OrderStatus,
    riderId: String(row.rider_id ?? ''),
    riderName: String(row.rider_name ?? ''),
    dateKey: String(row.date_key),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRiderRow(row: Record<string, unknown>): Rider {
  return {
    id: String(row.id),
    uid: String(row.uid),
    name: String(row.name),
    email: String(row.email),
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
    lastHouseNo: String(row.last_house_no ?? ''),
    lastColonySlug: String(row.last_colony_slug ?? ''),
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
  const legacyEnabled = Boolean(row.jazzcash_enabled || row.easypaisa_enabled);
  const legacyTitle = String(row.jazzcash_title ?? '') || String(row.easypaisa_title ?? '');
  const legacyNumber = String(row.jazzcash_number ?? '') || String(row.easypaisa_number ?? '');
  const legacyQr = String(row.jazzcash_qr ?? '') || String(row.easypaisa_qr ?? '');

  const onlinePaymentEnabled =
    row.online_payment_enabled != null ? Boolean(row.online_payment_enabled) : legacyEnabled;
  const rawMode = String(row.online_payment_mode ?? '');
  const onlinePaymentMode: OnlinePaymentMode =
    rawMode === 'business'
      ? 'business'
      : rawMode === 'personal'
      ? 'personal'
      : legacyQr && !legacyNumber
      ? 'business'
      : 'personal';

  return {
    businessNameEn: String(row.business_name_en ?? DEFAULT_SETTINGS.businessNameEn),
    businessNameUr: String(row.business_name_ur ?? DEFAULT_SETTINGS.businessNameUr),
    whatsappNumber: String(row.whatsapp_number ?? ''),
    deliveryFee: Number(row.delivery_fee ?? DEFAULT_SETTINGS.deliveryFee),
    freeDeliveryAbove: Number(row.free_delivery_above ?? DEFAULT_SETTINGS.freeDeliveryAbove),
    urgentDeliveryFee:
      row.urgent_delivery_fee == null
        ? DEFAULT_SETTINGS.urgentDeliveryFee
        : Number(row.urgent_delivery_fee),
    onlinePaymentEnabled,
    onlinePaymentMode,
    onlineAccountName: String(row.online_account_name ?? '') || legacyTitle,
    onlineAccountNumber: String(row.online_account_number ?? '') || legacyNumber,
    onlineBusinessName: String(row.online_business_name ?? ''),
    onlineQrCode: String(row.online_qr_code ?? '') || legacyQr,
    onlineTillId: String(row.online_till_id ?? ''),
    jazzcashEnabled: Boolean(row.jazzcash_enabled),
    jazzcashTitle: String(row.jazzcash_title ?? ''),
    jazzcashNumber: String(row.jazzcash_number ?? ''),
    jazzcashQr: String(row.jazzcash_qr ?? ''),
    easypaisaEnabled: Boolean(row.easypaisa_enabled),
    easypaisaTitle: String(row.easypaisa_title ?? ''),
    easypaisaNumber: String(row.easypaisa_number ?? ''),
    easypaisaQr: String(row.easypaisa_qr ?? ''),
    updatedAt: row.updated_at,
  };
}

export async function handleApiRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  try {
    // ---------- AUTHENTICATION ----------

    if (path === '/api/auth/status' && method === 'GET') {
      const hasEnvAdmin = Boolean(env.ADMIN_EMAIL?.trim() && env.ADMIN_PASSWORD);
      if (hasEnvAdmin) {
        return jsonResponse({ adminConfigured: true, mode: 'env' });
      }
      const row = await env.DB.prepare('SELECT COUNT(*) as cnt FROM admin_credentials').first<{ cnt: number }>();
      const claimed = Number(row?.cnt ?? 0) > 0;
      return jsonResponse({ adminConfigured: claimed, mode: claimed ? 'claimed' : 'unclaimed' });
    }

    if (path === '/api/auth/setup-admin' && method === 'POST') {
      if (env.ADMIN_EMAIL?.trim() && env.ADMIN_PASSWORD) {
        return errorResponse('Admin credentials are already configured via environment variables.', 409);
      }
      const body = await readJsonBody<{ email?: string; password?: string }>(request);
      const email = body?.email?.trim().toLowerCase() ?? '';
      const password = body?.password ?? '';
      if (!email || !email.includes('@')) {
        return errorResponse('Valid admin email is required.');
      }
      if (password.length < 6) {
        return errorResponse('Password must be at least 6 characters.');
      }

      const passwordHash = await hashPassword(password);
      const res = await env.DB.prepare(
        "INSERT INTO admin_credentials (id, email, password_hash) SELECT 'primary', ?, ? WHERE NOT EXISTS (SELECT 1 FROM admin_credentials)"
      )
        .bind(email, passwordHash)
        .run();

      if ((res.meta?.changes ?? 0) === 0) {
        return errorResponse('Admin account is already claimed.', 409);
      }

      const token = await signAuthToken(
        { uid: 'admin', email, role: 'admin', exp: Date.now() + SESSION_TOKEN_TTL_MS },
        await getSigningSecret(env)
      );
      return jsonResponse({
        token,
        user: { uid: 'admin', email, role: 'admin' },
      });
    }

    if (path === '/api/auth/login' && method === 'POST') {
      const body = await readJsonBody<{ email?: string; password?: string }>(request);
      const email = body?.email?.trim() ?? '';
      const password = body?.password ?? '';
      if (!email || !password) {
        return errorResponse('Email and password are required.', 400);
      }

      const envAdminEmail = env.ADMIN_EMAIL?.trim();
      const envAdminPass = env.ADMIN_PASSWORD;

      // 1. Check Admin via env vars (takes precedence when configured)
      if (envAdminEmail && envAdminPass) {
        if (email.toLowerCase() === envAdminEmail.toLowerCase()) {
          const valid = await timingSafeCompareStrings(password, envAdminPass);
          if (!valid) return errorResponse('Invalid email or password.', 401);
          const token = await signAuthToken(
            { uid: 'admin', email: envAdminEmail, role: 'admin', exp: Date.now() + SESSION_TOKEN_TTL_MS },
            await getSigningSecret(env)
          );
          return jsonResponse({
            token,
            user: { uid: 'admin', email: envAdminEmail, role: 'admin' },
          });
        }
      } else {
        // Fallback: check claimed admin_credentials table
        const adminRow = await env.DB.prepare(
          'SELECT email, password_hash FROM admin_credentials WHERE LOWER(email) = LOWER(?)'
        )
          .bind(email)
          .first<{ email: string; password_hash: string }>();

        if (adminRow) {
          const valid = await verifyPassword(password, adminRow.password_hash);
          if (!valid) return errorResponse('Invalid email or password.', 401);
          const token = await signAuthToken(
            { uid: 'admin', email: adminRow.email, role: 'admin', exp: Date.now() + SESSION_TOKEN_TTL_MS },
            await getSigningSecret(env)
          );
          return jsonResponse({
            token,
            user: { uid: 'admin', email: adminRow.email, role: 'admin' },
          });
        }
      }

      // 2. Check Rider table
      const riderRow = await env.DB.prepare(
        'SELECT id, uid, name, email, phone, password_hash, active, created_at FROM riders WHERE LOWER(email) = LOWER(?)'
      )
        .bind(email)
        .first<{
          id: string;
          uid: string;
          name: string;
          email: string;
          phone: string;
          password_hash: string;
          active: number;
          created_at: string;
        }>();

      if (riderRow) {
        const valid = await verifyPassword(password, riderRow.password_hash);
        if (!valid) return errorResponse('Invalid email or password.', 401);
        if (!riderRow.active) {
          return errorResponse('Your rider account has been disabled by admin.', 403);
        }
        const token = await signAuthToken(
          { uid: riderRow.uid, email: riderRow.email, role: 'rider', exp: Date.now() + SESSION_TOKEN_TTL_MS },
          await getSigningSecret(env)
        );
        return jsonResponse({
          token,
          user: { uid: riderRow.uid, email: riderRow.email, role: 'rider' },
          riderProfile: mapRiderRow(riderRow as unknown as Record<string, unknown>),
        });
      }

      return errorResponse('Invalid email or password.', 401);
    }

    if ((path === '/api/auth/me' && method === 'GET') || (path === '/api/auth/refresh' && method === 'POST')) {
      const authUser = await authenticateRequest(request, env);
      if (!authUser) return errorResponse('Unauthorized', 401);
      const refreshedToken = await signAuthToken(
        { uid: authUser.uid, email: authUser.email, role: authUser.role, exp: Date.now() + SESSION_TOKEN_TTL_MS },
        await getSigningSecret(env)
      );
      if (authUser.role === 'rider') {
        const riderRow = await env.DB.prepare(
          'SELECT id, uid, name, email, phone, active, created_at FROM riders WHERE uid = ? AND active = 1'
        )
          .bind(authUser.uid)
          .first();
        if (!riderRow) return errorResponse('Unauthorized', 401);
        return jsonResponse({
          token: refreshedToken,
          user: { uid: authUser.uid, email: authUser.email, role: authUser.role },
          riderProfile: mapRiderRow(riderRow),
        });
      }
      return jsonResponse({
        token: refreshedToken,
        user: { uid: authUser.uid, email: authUser.email, role: authUser.role },
        riderProfile: null,
      });
    }

    if (path === '/api/auth/logout' && method === 'POST') {
      return jsonResponse({ ok: true });
    }

    // ---------- PUBLIC CATALOG & ORDERING ----------

    if (path === '/api/products' && method === 'GET') {
      const bypassCache = url.searchParams.get('fresh') === '1';
      const ifNoneMatch = request.headers.get('If-None-Match');
      const now = Date.now();
      const cacheKey = getProductsCacheKey(url.origin);
      const edgeCache = getEdgeCache();

      if (!bypassCache && productsMemoryCache && productsMemoryCache.expiresAt > now) {
        if (matchesIfNoneMatch(ifNoneMatch, productsMemoryCache.etag)) {
          return new Response(null, {
            status: 304,
            headers: {
              ETag: productsMemoryCache.etag,
              'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
            },
          });
        }
        return new Response(productsMemoryCache.bodyJson, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ETag: productsMemoryCache.etag,
            'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
          },
        });
      }

      if (!bypassCache && edgeCache) {
        try {
          const edgeHit = await edgeCache.match(cacheKey);
          if (edgeHit) {
            const bodyJson = await edgeHit.text();
            const edgeEtag = edgeHit.headers.get('ETag') || `"prod-${(await sha256Hex(bodyJson)).slice(0, 16)}"`;
            productsMemoryCache = { etag: edgeEtag, bodyJson, expiresAt: now + PRODUCTS_CACHE_TTL_MS };
            if (matchesIfNoneMatch(ifNoneMatch, edgeEtag)) {
              return new Response(null, {
                status: 304,
                headers: {
                  ETag: edgeEtag,
                  'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
                },
              });
            }
            return new Response(bodyJson, {
              status: 200,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                ETag: edgeEtag,
                'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
              },
            });
          }
        } catch {
          // Fall back to D1 query if edge cache read fails
        }
      }

      const res = await env.DB.prepare(
        'SELECT * FROM products ORDER BY sort_order ASC, name_en ASC LIMIT 200'
      ).all();
      const bodyJson = JSON.stringify({ products: (res.results ?? []).map(mapProductRow) });
      const etag = `"prod-${(await sha256Hex(bodyJson)).slice(0, 16)}"`;
      productsMemoryCache = { etag, bodyJson, expiresAt: now + PRODUCTS_CACHE_TTL_MS };

      const response = new Response(bodyJson, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ETag: etag,
          'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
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
            'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
          },
        });
      }

      return response;
    }

    if (path === '/api/colonies' && method === 'GET') {
      const res = await env.DB.prepare(
        'SELECT * FROM colonies ORDER BY name_en ASC LIMIT 100'
      ).all();
      return jsonResponse({ colonies: (res.results ?? []).map(mapColonyRow) });
    }

    if (path === '/api/settings' && method === 'GET') {
      const row = await env.DB.prepare('SELECT * FROM business_settings WHERE id = ?')
        .bind('business')
        .first();
      return jsonResponse({ settings: mapSettingsRow(row) });
    }

    if (path === '/api/orders' && method === 'POST') {
      const body = await readJsonBody<{ id?: string } & Omit<Order, 'id' | 'createdAt' | 'updatedAt'>>(request);
      if (!body || typeof body.id !== 'string' || body.id.length < 12) {
        return errorResponse('Valid unguessable order ID is required.');
      }
      if (
        !body.colonyId ||
        !body.colonySlug ||
        !body.customerName?.trim() ||
        !body.customerPhone?.trim() ||
        !body.houseNo?.trim() ||
        !Array.isArray(body.items) ||
        body.items.length === 0
      ) {
        return errorResponse('Missing required order fields.');
      }

      // Phone number validation: valid 11-digit Pakistani mobile starting with 03
      const phoneClean = String(body.customerPhone).replace(/\D/g, '');
      if (!PHONE_REGEX.test(phoneClean)) {
        return errorResponse('Please enter a valid 11-digit Pakistani mobile number starting with 03 (e.g. 03001234567).');
      }

      // Address sanity check
      if (body.houseNo.trim().length === 0) {
        return errorResponse('Flat / House address is required.');
      }

      // Rate limiting check
      const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '127.0.0.1';
      const rateKey = `${clientIp}::${phoneClean}`;
      if (!checkOrderRateLimit(rateKey)) {
        return errorResponse('Too many orders placed from this device/number. Please try again after 15 minutes.', 429);
      }

      const cleanItems: OrderItem[] = body.items
        .filter((i) => i && Number(i.qty) > 0 && Number(i.pricePerUnit) > 0)
        .map((i) => {
          const qty = Number(Number(i.qty).toFixed(3));
          const pricePerUnit = Number(i.pricePerUnit);
          return {
            productId: String(i.productId),
            nameEn: String(i.nameEn),
            nameUr: String(i.nameUr),
            unit: (i.unit === 'dozen' || i.unit === 'bunch' ? i.unit : 'kg') as ProductUnit,
            qty,
            pricePerUnit,
            lineTotal: Math.round(pricePerUnit * qty),
          };
        });

      if (cleanItems.length === 0) {
        return errorResponse('Order must contain at least one valid item with positive quantity and price.');
      }

      const settingsRow = await env.DB.prepare(
        'SELECT delivery_fee, free_delivery_above, urgent_delivery_fee FROM business_settings WHERE id = ?'
      )
        .bind('business')
        .first<{ delivery_fee: number; free_delivery_above: number; urgent_delivery_fee: number }>();

      const cfgFee = Number(settingsRow?.delivery_fee ?? DEFAULT_SETTINGS.deliveryFee);
      const cfgFreeAbove = Number(settingsRow?.free_delivery_above ?? DEFAULT_SETTINGS.freeDeliveryAbove);
      const cfgUrgentFee =
        settingsRow?.urgent_delivery_fee == null
          ? DEFAULT_SETTINGS.urgentDeliveryFee
          : Number(settingsRow.urgent_delivery_fee);
      const subtotal = cleanItems.reduce((s, item) => s + item.lineTotal, 0);
      const deliveryFee = cfgFreeAbove > 0 && subtotal >= cfgFreeAbove ? 0 : Math.max(0, cfgFee);
      const isUrgent = Boolean(body.isUrgent);
      const urgentFee = isUrgent ? Math.max(0, cfgUrgentFee) : 0;
      const total = subtotal + deliveryFee + urgentFee;

      const validPaymentMethods = new Set<PaymentMethod>([
        'cod',
        'online_now',
        'online_on_delivery',
        'jazzcash',
        'easypaisa',
      ]);
      const paymentMethod: PaymentMethod = validPaymentMethods.has(body.paymentMethod)
        ? body.paymentMethod
        : 'cod';
      const paymentStatus: PaymentStatus = paymentMethod === 'cod' ? 'pending' : 'pending_verification';
      const deliverySlot: DeliverySlot = body.deliverySlot === 'evening' ? 'evening' : 'morning';

      await ensureCustomerColumns(env.DB);
      const cleanCustomerId = sanitizePhone(body.customerPhone) || phoneClean;

      const orderInsertStmt = env.DB.prepare(
        `INSERT INTO orders (
          id, order_number, colony_id, colony_slug, colony_name,
          customer_name, customer_phone, house_no, delivery_slot, note,
          lat, lng, items_json, subtotal, delivery_fee, total,
          payment_method, payment_status, transaction_id, sender_number,
          is_urgent, urgent_fee,
          status, rider_id, rider_name, date_key, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', '', '', ?, datetime('now'), datetime('now'))`
      ).bind(
        body.id,
        String(body.orderNumber || ''),
        String(body.colonyId),
        String(body.colonySlug),
        String(body.colonyName),
        body.customerName.trim(),
        body.customerPhone.trim(),
        body.houseNo.trim(),
        deliverySlot,
        String(body.note ?? '').trim(),
        body.lat == null ? null : Number(body.lat),
        body.lng == null ? null : Number(body.lng),
        JSON.stringify(cleanItems),
        subtotal,
        deliveryFee,
        total,
        paymentMethod,
        paymentStatus,
        paymentMethod === 'cod' ? '' : String(body.transactionId ?? '').trim(),
        paymentMethod === 'cod' ? '' : String(body.senderNumber ?? '').trim(),
        isUrgent ? 1 : 0,
        urgentFee,
        String(body.dateKey)
      );

      if (cleanCustomerId.length >= 7) {
        const customerUpsertStmt = env.DB.prepare(
          `INSERT INTO customers (
            id, name, phone, last_house_no, last_colony_slug, last_lat, last_lng,
            total_orders, total_spent, last_order_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, datetime('now'), datetime('now'))
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            phone = excluded.phone,
            last_house_no = excluded.last_house_no,
            last_colony_slug = excluded.last_colony_slug,
            last_lat = COALESCE(excluded.last_lat, customers.last_lat),
            last_lng = COALESCE(excluded.last_lng, customers.last_lng),
            total_orders = customers.total_orders + 1,
            total_spent = customers.total_spent + excluded.total_spent,
            last_order_at = datetime('now'),
            updated_at = datetime('now')`
        ).bind(
          cleanCustomerId,
          body.customerName.trim(),
          body.customerPhone.trim(),
          body.houseNo.trim(),
          String(body.colonySlug),
          body.lat == null ? null : Number(body.lat),
          body.lng == null ? null : Number(body.lng),
          total
        );
        await env.DB.batch([orderInsertStmt, customerUpsertStmt]);
      } else {
        await orderInsertStmt.run();
      }

      return jsonResponse({ ok: true, id: body.id, total, deliveryFee, urgentFee, isUrgent }, 201);
    }

    if (path.startsWith('/api/orders/') && method === 'GET') {
      const orderId = decodeURIComponent(path.slice('/api/orders/'.length));
      if (!orderId || orderId.length < 12) {
        return errorResponse('Invalid order ID', 400);
      }
      const row = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
      if (!row) return errorResponse('Order not found', 404);
      return jsonResponse({ order: mapOrderRow(row) });
    }

    // ---------- RIDER PROTECTED ROUTES ----------

    if (path.startsWith('/api/rider/')) {
      const user = await authenticateRequest(request, env);
      if (!user || user.role !== 'rider') {
        return errorResponse('Rider authentication required', 403);
      }

      if (path === '/api/rider/orders' && method === 'GET') {
        await ensureRiderOrderIndex(env.DB);
        const res = await env.DB.prepare(
          `SELECT * FROM (
             SELECT * FROM orders
             WHERE rider_id = ? AND status IN ('new', 'preparing', 'out_for_delivery')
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
        const id = decodeURIComponent(path.slice('/api/admin/products/'.length));
        if (!id) return errorResponse('Product ID required');

        if (method === 'PUT') {
          const body = await readJsonBody<Omit<Product, 'id' | 'updatedAt'>>(request);
          if (!body || !body.nameEn?.trim() || !body.nameUr?.trim() || !(Number(body.pricePerUnit) > 0)) {
            return errorResponse('Valid product name and positive price required');
          }
          const img = String(body.imageUrl ?? '');
          if (!isSafeImageUrl(img)) {
            return errorResponse('Invalid image URL scheme');
          }
          await env.DB.prepare(
            `INSERT INTO products (id, name_en, name_ur, category, price_per_unit, unit, in_stock, image_url, sort_order, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(id) DO UPDATE SET
               name_en = excluded.name_en,
               name_ur = excluded.name_ur,
               category = excluded.category,
               price_per_unit = excluded.price_per_unit,
               unit = excluded.unit,
               in_stock = excluded.in_stock,
               image_url = excluded.image_url,
               sort_order = excluded.sort_order,
               updated_at = datetime('now')`
          )
            .bind(
              id,
              body.nameEn.trim(),
              body.nameUr.trim(),
              String(body.category || 'everyday'),
              Number(body.pricePerUnit),
              String(body.unit || 'kg'),
              body.inStock ? 1 : 0,
              img,
              Number(body.sortOrder ?? 10)
            )
            .run();
          await invalidateProductsCache(url.origin);
          return jsonResponse({ ok: true });
        }

        if (method === 'DELETE') {
          await env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id).run();
          await invalidateProductsCache(url.origin);
          return jsonResponse({ ok: true });
        }
      }

      // Colonies CRUD
      if (path.startsWith('/api/admin/colonies/')) {
        const id = decodeURIComponent(path.slice('/api/admin/colonies/'.length));
        if (!id) return errorResponse('Colony ID required');

        if (method === 'PUT') {
          const body = await readJsonBody<Omit<Colony, 'id' | 'createdAt'>>(request);
          if (!body || !body.nameEn?.trim() || !body.nameUr?.trim() || !body.slug?.trim()) {
            return errorResponse('Colony name and slug required');
          }
          await env.DB.prepare(
            `INSERT INTO colonies (id, name_en, name_ur, slug, city, default_lat, default_lng, active, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(id) DO UPDATE SET
               name_en = excluded.name_en,
               name_ur = excluded.name_ur,
               slug = excluded.slug,
               city = excluded.city,
               default_lat = excluded.default_lat,
               default_lng = excluded.default_lng,
               active = excluded.active`
          )
            .bind(
              id,
              body.nameEn.trim(),
              body.nameUr.trim(),
              body.slug.trim(),
              String(body.city || 'Pakistan').trim(),
              Number(body.defaultLat) || 0,
              Number(body.defaultLng) || 0,
              body.active === false ? 0 : 1
            )
            .run();
          return jsonResponse({ ok: true });
        }

        if (method === 'DELETE') {
          await env.DB.prepare('DELETE FROM colonies WHERE id = ?').bind(id).run();
          return jsonResponse({ ok: true });
        }
      }

      // Settings
      if (path === '/api/admin/settings' && method === 'PUT') {
        const body = await readJsonBody<Omit<BusinessSettings, 'updatedAt'>>(request);
        if (!body) return errorResponse('Invalid settings payload');
        const onlineQr = String(body.onlineQrCode ?? '');
        const jcQr = String(body.jazzcashQr ?? '');
        const epQr = String(body.easypaisaQr ?? '');
        if (!isSafeImageUrl(onlineQr) || !isSafeImageUrl(jcQr) || !isSafeImageUrl(epQr)) {
          return errorResponse('Invalid QR image URL');
        }
        if (onlineQr.length > 260_000 || jcQr.length > 260_000 || epQr.length > 260_000) {
          return errorResponse('QR image is too large. Please upload a smaller or compressed QR image.');
        }

        await ensureBusinessSettingsColumns(env.DB);

        const onlineMode: OnlinePaymentMode = body.onlinePaymentMode === 'business' ? 'business' : 'personal';
        const onlineEnabled = body.onlinePaymentEnabled ? 1 : 0;

        await env.DB.prepare(
          `INSERT INTO business_settings (
             id, business_name_en, business_name_ur, whatsapp_number, delivery_fee, free_delivery_above,
             urgent_delivery_fee,
             online_payment_enabled, online_payment_mode, online_account_name, online_account_number,
             online_business_name, online_qr_code, online_till_id,
             jazzcash_enabled, jazzcash_title, jazzcash_number, jazzcash_qr,
             easypaisa_enabled, easypaisa_title, easypaisa_number, easypaisa_qr, updated_at
           ) VALUES ('business', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(id) DO UPDATE SET
             business_name_en = excluded.business_name_en,
             business_name_ur = excluded.business_name_ur,
             whatsapp_number = excluded.whatsapp_number,
             delivery_fee = excluded.delivery_fee,
             free_delivery_above = excluded.free_delivery_above,
             urgent_delivery_fee = excluded.urgent_delivery_fee,
             online_payment_enabled = excluded.online_payment_enabled,
             online_payment_mode = excluded.online_payment_mode,
             online_account_name = excluded.online_account_name,
             online_account_number = excluded.online_account_number,
             online_business_name = excluded.online_business_name,
             online_qr_code = excluded.online_qr_code,
             online_till_id = excluded.online_till_id,
             jazzcash_enabled = excluded.jazzcash_enabled,
             jazzcash_title = excluded.jazzcash_title,
             jazzcash_number = excluded.jazzcash_number,
             jazzcash_qr = excluded.jazzcash_qr,
             easypaisa_enabled = excluded.easypaisa_enabled,
             easypaisa_title = excluded.easypaisa_title,
             easypaisa_number = excluded.easypaisa_number,
             easypaisa_qr = excluded.easypaisa_qr,
             updated_at = datetime('now')`
        )
          .bind(
            String(body.businessNameEn || 'TazaSabzi').trim(),
            String(body.businessNameUr || 'تازہ سبزی').trim(),
            String(body.whatsappNumber || '').trim(),
            Number.isFinite(Number(body.deliveryFee)) ? Math.max(0, Number(body.deliveryFee)) : DEFAULT_SETTINGS.deliveryFee,
            Number.isFinite(Number(body.freeDeliveryAbove))
              ? Math.max(0, Number(body.freeDeliveryAbove))
              : DEFAULT_SETTINGS.freeDeliveryAbove,
            Number.isFinite(Number(body.urgentDeliveryFee))
              ? Math.max(0, Number(body.urgentDeliveryFee))
              : DEFAULT_SETTINGS.urgentDeliveryFee,
            onlineEnabled,
            onlineMode,
            String(body.onlineAccountName || '').trim(),
            String(body.onlineAccountNumber || '').trim(),
            String(body.onlineBusinessName || '').trim(),
            onlineQr,
            String(body.onlineTillId || '').trim(),
            body.jazzcashEnabled ? 1 : 0,
            String(body.jazzcashTitle || '').trim(),
            String(body.jazzcashNumber || '').trim(),
            jcQr,
            body.easypaisaEnabled ? 1 : 0,
            String(body.easypaisaTitle || '').trim(),
            String(body.easypaisaNumber || '').trim(),
            epQr
          )
          .run();
        return jsonResponse({ ok: true });
      }

      // Orders management
      if (path === '/api/admin/orders' && method === 'GET') {
        const dateKey = url.searchParams.get('dateKey')?.trim() || '';
        const colonySlug = url.searchParams.get('colonySlug')?.trim() || '';
        const status = url.searchParams.get('status')?.trim() || '';
        const limitVal = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 25)));
        const offsetVal = Math.max(0, Number(url.searchParams.get('offset') || 0));

        const clauses: string[] = [];
        const bindings: unknown[] = [];
        if (dateKey) {
          clauses.push('date_key = ?');
          bindings.push(dateKey);
        }
        if (colonySlug && colonySlug !== 'all') {
          clauses.push('colony_slug = ?');
          bindings.push(colonySlug);
        }
        if (status && status !== 'all') {
          clauses.push('status = ?');
          bindings.push(status);
        }

        const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
        const sql = `SELECT * FROM orders ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`;
        const res = await env.DB.prepare(sql)
          .bind(...bindings, limitVal + 1, offsetVal)
          .all();

        const rows = res.results ?? [];
        const hasMore = rows.length > limitVal;
        const pageRows = hasMore ? rows.slice(0, limitVal) : rows;
        return jsonResponse({
          orders: pageRows.map(mapOrderRow),
          hasMore,
          nextOffset: offsetVal + pageRows.length,
        });
      }

      if (path.startsWith('/api/admin/orders/') && method === 'PATCH') {
        const orderId = decodeURIComponent(path.slice('/api/admin/orders/'.length));
        const body = await readJsonBody<{
          status?: OrderStatus;
          riderId?: string;
          riderName?: string;
          paymentStatus?: PaymentStatus;
        }>(request);
        if (!body) return errorResponse('Invalid update payload');

        const validStatuses = new Set<OrderStatus>(['new', 'preparing', 'out_for_delivery', 'delivered', 'cancelled']);
        const validPaymentStatuses = new Set<PaymentStatus>(['pending', 'pending_verification', 'paid']);

        const sets: string[] = ["updated_at = datetime('now')"];
        const vals: unknown[] = [];

        if (body.status !== undefined) {
          if (!validStatuses.has(body.status)) {
            return errorResponse('Invalid order status', 400);
          }
          sets.push('status = ?');
          vals.push(body.status);
        }
        if (body.riderId !== undefined) {
          sets.push('rider_id = ?');
          vals.push(String(body.riderId));
        }
        if (body.riderName !== undefined) {
          sets.push('rider_name = ?');
          vals.push(String(body.riderName));
        }
        if (body.paymentStatus !== undefined) {
          if (!validPaymentStatuses.has(body.paymentStatus)) {
            return errorResponse('Invalid payment status', 400);
          }
          sets.push('payment_status = ?');
          vals.push(body.paymentStatus);
        }

        let existingOrderForStats: { status: string; customer_phone: string; total: number } | null = null;
        if (body.status !== undefined) {
          existingOrderForStats = await env.DB.prepare(
            'SELECT status, customer_phone, total FROM orders WHERE id = ?'
          )
            .bind(orderId)
            .first<{ status: string; customer_phone: string; total: number }>();
        }

        vals.push(orderId);
        await env.DB.prepare(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();

        if (body.status !== undefined && existingOrderForStats && existingOrderForStats.status !== body.status) {
          const customerId =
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

      // Riders management
      if (path === '/api/admin/riders' && method === 'GET') {
        const res = await env.DB.prepare(
          'SELECT id, uid, name, email, phone, active, created_at FROM riders ORDER BY created_at DESC LIMIT 100'
        ).all();
        return jsonResponse({ riders: (res.results ?? []).map(mapRiderRow) });
      }

      if (path === '/api/admin/riders' && method === 'POST') {
        const body = await readJsonBody<{ name?: string; email?: string; password?: string; phone?: string }>(request);
        const name = body?.name?.trim() ?? '';
        const email = body?.email?.trim().toLowerCase() ?? '';
        const password = body?.password ?? '';
        const phone = body?.phone?.trim() ?? '';
        if (!name || !email || !email.includes('@') || password.length < 6) {
          return errorResponse('Name, valid email, and password (6+ chars) are required.');
        }

        const existing = await env.DB.prepare('SELECT id FROM riders WHERE LOWER(email) = LOWER(?)')
          .bind(email)
          .first();
        if (existing) {
          return errorResponse('A rider with this email already exists.', 409);
        }

        const randBytes = new Uint8Array(8);
        crypto.getRandomValues(randBytes);
        const uid = `rider_${bytesToHex(randBytes)}`;
        const passwordHash = await hashPassword(password);

        await env.DB.prepare(
          "INSERT INTO riders (id, uid, name, email, phone, password_hash, active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, datetime('now'))"
        )
          .bind(uid, uid, name, email, phone, passwordHash)
          .run();

        return jsonResponse({ ok: true, uid }, 201);
      }

      if (path.startsWith('/api/admin/riders/') && method === 'PATCH') {
        const uid = decodeURIComponent(path.slice('/api/admin/riders/'.length));
        const body = await readJsonBody<{ active?: boolean }>(request);
        await env.DB.prepare('UPDATE riders SET active = ? WHERE uid = ?')
          .bind(body?.active ? 1 : 0, uid)
          .run();
        return jsonResponse({ ok: true });
      }

      if (path.startsWith('/api/admin/riders/') && method === 'DELETE') {
        const uid = decodeURIComponent(path.slice('/api/admin/riders/'.length));
        await env.DB.prepare('DELETE FROM riders WHERE uid = ?').bind(uid).run();
        return jsonResponse({ ok: true });
      }

      // Customers directory
      if (path === '/api/admin/customers' && method === 'GET') {
        const limitVal = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 60)));
        const res = await env.DB.prepare(
          'SELECT * FROM customers ORDER BY updated_at DESC LIMIT ?'
        )
          .bind(limitVal)
          .all();
        return jsonResponse({ customers: (res.results ?? []).map(mapCustomerRow) });
      }

      if (path === '/api/admin/customers/sync' && method === 'POST') {
        await ensureCustomerColumns(env.DB);
        const body = await readJsonBody<{ orders?: Order[] }>(request);
        let ordersToSync: Order[] = Array.isArray(body?.orders) ? body.orders : [];
        if (ordersToSync.length === 0) {
          const ordRes = await env.DB.prepare(
            "SELECT * FROM orders WHERE status != 'cancelled' ORDER BY created_at DESC LIMIT 200"
          ).all();
          ordersToSync = (ordRes.results ?? []).map(mapOrderRow);
        }

        const byPhone = new Map<
          string,
          { name: string; phone: string; houseNo: string; slug: string; lat: number | null; lng: number | null; count: number; spent: number }
        >();
        for (const o of ordersToSync) {
          if (o.status === 'cancelled') continue;
          const cleanPhone = sanitizePhone(o.customerPhone) || o.customerPhone.replace(/\W/g, '');
          if (cleanPhone.length < 7) continue;
          const prev = byPhone.get(cleanPhone);
          if (prev) {
            prev.count += 1;
            prev.spent += o.total;
            prev.name = o.customerName;
            prev.houseNo = o.houseNo;
            prev.slug = o.colonySlug;
            if (o.lat != null && o.lng != null) {
              prev.lat = o.lat;
              prev.lng = o.lng;
            }
          } else {
            byPhone.set(cleanPhone, {
              name: o.customerName,
              phone: o.customerPhone,
              houseNo: o.houseNo,
              slug: o.colonySlug,
              lat: o.lat ?? null,
              lng: o.lng ?? null,
              count: 1,
              spent: o.total,
            });
          }
        }

        for (const [phoneId, c] of byPhone.entries()) {
          await env.DB.prepare(
            `INSERT INTO customers (id, name, phone, last_house_no, last_colony_slug, last_lat, last_lng, total_orders, total_spent, last_order_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               phone = excluded.phone,
               last_house_no = excluded.last_house_no,
               last_colony_slug = excluded.last_colony_slug,
               last_lat = COALESCE(excluded.last_lat, customers.last_lat),
               last_lng = COALESCE(excluded.last_lng, customers.last_lng),
               total_orders = excluded.total_orders,
               total_spent = excluded.total_spent,
               last_order_at = excluded.last_order_at,
               updated_at = datetime('now')`
          )
            .bind(phoneId, c.name, c.phone, c.houseNo, c.slug, c.lat, c.lng, c.count, c.spent)
            .run();
        }
        return jsonResponse({ ok: true, synced: byPhone.size });
      }

      // Suppliers & Mandi Accounts
      if (path === '/api/admin/suppliers' && method === 'GET') {
        const res = await env.DB.prepare('SELECT * FROM suppliers ORDER BY name ASC LIMIT 100').all();
        return jsonResponse({ suppliers: (res.results ?? []).map(mapSupplierRow) });
      }

      if (path.startsWith('/api/admin/suppliers/') && method === 'PUT') {
        const id = decodeURIComponent(path.slice('/api/admin/suppliers/'.length));
        const body = await readJsonBody<Omit<Supplier, 'id' | 'updatedAt'>>(request);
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
            body.name.trim(),
            String(body.phone || '').trim(),
            String(body.mandiLocation || 'Sabzi Mandi').trim(),
            Number(body.totalBought) || 0,
            Number(body.totalPaid) || 0,
            Number(body.balance) || 0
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
        const res = dateKey
          ? await env.DB.prepare('SELECT * FROM purchases WHERE date_key = ? ORDER BY created_at DESC LIMIT 200')
              .bind(dateKey)
              .all()
          : await env.DB.prepare('SELECT * FROM purchases ORDER BY created_at DESC LIMIT 100').all();
        return jsonResponse({ purchases: (res.results ?? []).map(mapPurchaseRow) });
      }

      if (path === '/api/admin/purchases' && method === 'POST') {
        const body = await readJsonBody<{ id?: string; purchase?: Omit<Purchase, 'id' | 'createdAt'> }>(request);
        const id = body?.id;
        const p = body?.purchase;
        if (!id || !p || !p.supplierId || !p.vegetableName?.trim()) {
          return errorResponse('Invalid purchase payload');
        }
        const totalAmount = Number(p.totalAmount) || 0;
        const paidNow = Number(p.amountPaidNow) || 0;

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO purchases (
              id, date_key, vegetable_name, product_id, kg_bought, rate_per_kg,
              total_amount, supplier_id, supplier_name, amount_paid_now, note, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          ).bind(
            id,
            p.dateKey,
            p.vegetableName.trim(),
            String(p.productId || ''),
            Number(p.kgBought) || 0,
            Number(p.ratePerKg) || 0,
            totalAmount,
            p.supplierId,
            p.supplierName,
            paidNow,
            String(p.note || '').trim()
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
        const res = dateKey
          ? await env.DB.prepare('SELECT * FROM supplier_payments WHERE date_key = ? ORDER BY created_at DESC LIMIT 100')
              .bind(dateKey)
              .all()
          : await env.DB.prepare('SELECT * FROM supplier_payments ORDER BY created_at DESC LIMIT 50').all();
        return jsonResponse({ payments: (res.results ?? []).map(mapSupplierPaymentRow) });
      }

      if (path === '/api/admin/supplier-payments' && method === 'POST') {
        const body = await readJsonBody<{ id?: string; payment?: Omit<SupplierPayment, 'id' | 'createdAt'> }>(request);
        const id = body?.id;
        const pay = body?.payment;
        if (!id || !pay || !pay.supplierId || !(Number(pay.amount) > 0)) {
          return errorResponse('Invalid supplier payment payload');
        }
        const amt = Number(pay.amount);

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO supplier_payments (id, supplier_id, supplier_name, date_key, amount, note, created_at)
             VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`
          ).bind(id, pay.supplierId, pay.supplierName, pay.dateKey, amt, String(pay.note || '').trim()),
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
        const res = dateKey
          ? await env.DB.prepare('SELECT * FROM expenses WHERE date_key = ? ORDER BY created_at DESC LIMIT 100')
              .bind(dateKey)
              .all()
          : await env.DB.prepare('SELECT * FROM expenses ORDER BY created_at DESC LIMIT 50').all();
        return jsonResponse({ expenses: (res.results ?? []).map(mapExpenseRow) });
      }

      if (path === '/api/admin/expenses' && method === 'POST') {
        const body = await readJsonBody<{ id?: string; expense?: Omit<Expense, 'id' | 'createdAt'> }>(request);
        const id = body?.id;
        const ex = body?.expense;
        if (!id || !ex || !(Number(ex.amount) > 0)) {
          return errorResponse('Invalid expense payload');
        }
        const receiptImg = String(ex.receiptImage || '');
        if (!isSafeImageUrl(receiptImg)) return errorResponse('Invalid receipt image URL');

        await env.DB.prepare(
          `INSERT INTO expenses (id, date_key, category, amount, note, receipt_image, created_at)
           VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`
        )
          .bind(id, ex.dateKey, ex.category, Number(ex.amount), String(ex.note || '').trim(), receiptImg)
          .run();
        return jsonResponse({ ok: true }, 201);
      }

      if (path.startsWith('/api/admin/expenses/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/api/admin/expenses/'.length));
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
        const id = decodeURIComponent(path.slice('/api/admin/credits/'.length));
        const body = await readJsonBody<Omit<CustomerCredit, 'id' | 'updatedAt'>>(request);
        if (!body || !body.customerName?.trim() || !body.customerPhone?.trim()) {
          return errorResponse('Customer name and phone required');
        }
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
            body.customerName.trim(),
            body.customerPhone.trim(),
            Number(body.amountDue) || 0,
            Number(body.amountPaid) || 0,
            Number(body.balance) || 0,
            String(body.note || '').trim(),
            body.dateKey
          )
          .run();
        return jsonResponse({ ok: true });
      }

      if (path.startsWith('/api/admin/credits/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/api/admin/credits/'.length));
        await env.DB.prepare('DELETE FROM customer_credit WHERE id = ?').bind(id).run();
        return jsonResponse({ ok: true });
      }

      // Daily Summaries (Mandi Accounting)
      if (path === '/api/admin/daily-summaries' && method === 'GET') {
        const maxDays = Math.min(90, Math.max(1, Number(url.searchParams.get('limit') || 31)));
        const res = await env.DB.prepare(
          'SELECT * FROM daily_summary ORDER BY date_key DESC LIMIT ?'
        )
          .bind(maxDays)
          .all();
        return jsonResponse({ summaries: (res.results ?? []).map(mapSummaryRow) });
      }

      const recomputeMatch = path.match(/^\/api\/admin\/daily-summaries\/([^/]+)\/recompute$/);
      if (recomputeMatch && method === 'POST') {
        const dateKey = decodeURIComponent(recomputeMatch[1]);
        const [ordAgg, purAgg, expAgg, payAgg] = await Promise.all([
          env.DB.prepare(
            "SELECT COUNT(*) AS orders_count, COALESCE(SUM(total), 0) AS total_sales FROM orders WHERE date_key = ? AND status != 'cancelled'"
          )
            .bind(dateKey)
            .first<{ orders_count: number; total_sales: number }>(),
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

        const ordersCount = Number(ordAgg?.orders_count ?? 0);
        const totalSales = Number(ordAgg?.total_sales ?? 0);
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

      // Data Export & Danger Zone Reset (strictly allowlisted tables)
      const TABLE_ALLOWLIST: Record<string, string> = {
        orders: 'orders',
        customers: 'customers',
        purchases: 'purchases',
        supplierPayments: 'supplier_payments',
        expenses: 'expenses',
        customerCredit: 'customer_credit',
        dailySummaries: 'daily_summary',
        products: 'products',
        colonies: 'colonies',
        settings: 'business_settings',
        riders: 'riders',
      };

      if (path.startsWith('/api/admin/export/') && method === 'GET') {
        const key = decodeURIComponent(path.slice('/api/admin/export/'.length));
        const tableName = TABLE_ALLOWLIST[key];
        if (!tableName) return errorResponse('Invalid table name', 400);
        const maxDocs = Math.min(5000, Math.max(1, Number(url.searchParams.get('limit') || 2000)));
        const selectSql =
          tableName === 'riders'
            ? `SELECT id, uid, name, email, phone, active, created_at FROM riders LIMIT ?`
            : `SELECT * FROM ${tableName} LIMIT ?`;
        const res = await env.DB.prepare(selectSql).bind(maxDocs).all();
        return jsonResponse({ rows: res.results ?? [] });
      }

      if (path.startsWith('/api/admin/reset/') && method === 'DELETE') {
        const key = decodeURIComponent(path.slice('/api/admin/reset/'.length));
        const tableName = TABLE_ALLOWLIST[key];
        if (!tableName) return errorResponse('Invalid table name', 400);
        const res = await env.DB.prepare(`DELETE FROM ${tableName}`).run();
        if (tableName === 'products') {
          await invalidateProductsCache(url.origin);
        }
        return jsonResponse({ ok: true, deleted: res.meta?.changes ?? 0 });
      }

      return errorResponse('Admin endpoint not found', 404);
    }

    return errorResponse('API route not found', 404);
  } catch (err) {
    console.error('API Handler Error:', err);
    return errorResponse(err instanceof Error ? err.message : 'Internal server error', 500);
  }
}
