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
  SubAdmin,
  Supplier,
  SupplierPayment,
} from './types';
import { isOnlinePaymentMethod, sanitizePhone } from './utils/calculations';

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
}

export interface AuthTokenPayload {
  uid: string;
  username: string;
  email: string;
  role: 'admin' | 'sub_admin' | 'rider';
  exp: number;
}

// Ephemeral fallback signing key only if no env vars AND no claimed admin exist yet
let ephemeralSecretHex: string | null = null;
let cachedEnvSecretHex: string | null = null;
let cachedDbSecretKey: { sourceHash: string; derivedHex: string } | null = null;
let settingsColumnsEnsured = false;
let customerColumnsEnsured = false;
let riderOrderIndexEnsured = false;
const ensuredSubAdminsDbs = new WeakSet<D1DatabaseLike>();
const ensuredRidersDbs = new WeakSet<D1DatabaseLike>();
const ensuredAdminCredsDbs = new WeakSet<D1DatabaseLike>();

const USERNAME_REGEX = /^[a-z0-9_.-]{3,50}$/;

function normalizeUsername(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function getEnvAdminUsername(env: WorkerEnv): string {
  const raw = env.ADMIN_USERNAME?.trim() || env.ADMIN_EMAIL?.trim() || 'admintokra';
  return raw.toLowerCase();
}

async function ensureSubAdminsTable(db: D1DatabaseLike): Promise<void> {
  if (ensuredSubAdminsDbs.has(db)) return;
  try {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS sub_admins (
          id TEXT PRIMARY KEY,
          uid TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          username TEXT NOT NULL UNIQUE,
          phone TEXT NOT NULL DEFAULT '',
          password_hash TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`
      )
      .run();
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_sub_admins_username ON sub_admins(username)').run();
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_sub_admins_active ON sub_admins(active)').run();
  } catch {
    // Column or index already exists on D1
  }
  ensuredSubAdminsDbs.add(db);
}

async function ensureRidersColumns(db: D1DatabaseLike): Promise<void> {
  if (ensuredRidersDbs.has(db)) return;
  try {
    await db.prepare("ALTER TABLE riders ADD COLUMN username TEXT NOT NULL DEFAULT ''").run();
  } catch {
    // Column already exists on D1
  }
  try {
    await db
      .prepare(
        "UPDATE riders SET username = LOWER(CASE WHEN INSTR(email, '@') > 0 THEN SUBSTR(email, 1, INSTR(email, '@') - 1) ELSE email END) WHERE username = ''"
      )
      .run();
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_riders_username ON riders(username)').run();
  } catch {
    // Ignore if index already exists or table is empty
  }
  ensuredRidersDbs.add(db);
}

async function ensureAdminCredentialsColumns(db: D1DatabaseLike): Promise<void> {
  if (ensuredAdminCredsDbs.has(db)) return;
  try {
    await db.prepare("ALTER TABLE admin_credentials ADD COLUMN username TEXT NOT NULL DEFAULT ''").run();
  } catch {
    // Column already exists
  }
  try {
    await db.prepare("ALTER TABLE admin_credentials ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''").run();
  } catch {
    // Column already exists
  }
  try {
    await db
      .prepare(
        "UPDATE admin_credentials SET username = CASE WHEN email != '' AND INSTR(email, '@') = 0 THEN LOWER(email) ELSE 'admintokra' END WHERE username = ''"
      )
      .run();
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_admin_credentials_username ON admin_credentials(username)').run();
  } catch {
    // Ignore if index already exists
  }
  ensuredAdminCredsDbs.add(db);
}

interface ProductsCacheEntry {
  etag: string;
  bodyJson: string;
  expiresAt: number;
}
const PRODUCTS_CACHE_TTL_MS = 60_000;
let productsMemoryCache: ProductsCacheEntry | null = null;
let coloniesMemoryCache: ProductsCacheEntry | null = null;
let settingsMemoryCache: ProductsCacheEntry | null = null;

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

async function invalidateColoniesCache(origin: string): Promise<void> {
  coloniesMemoryCache = null;
  const edgeCache = getEdgeCache();
  if (edgeCache) {
    try {
      await edgeCache.delete(new Request(`${origin}/api/colonies`, { method: 'GET' }));
    } catch {
      // Ignore edge cache delete failures
    }
  }
}

async function invalidateSettingsCache(origin: string): Promise<void> {
  settingsMemoryCache = null;
  const edgeCache = getEdgeCache();
  if (edgeCache) {
    try {
      await edgeCache.delete(new Request(`${origin}/api/settings`, { method: 'GET' }));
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
const ORDER_ID_REGEX = /^ord_[A-Za-z0-9_-]{18,64}$/;
const ORDER_NUMBER_REGEX = /^[A-Za-z0-9-]{4,24}$/;
const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_PRODUCT_CATEGORIES = new Set<ProductCategory>(['everyday', 'leafy', 'root', 'herbs', 'seasonal', 'fruits']);
const VALID_PRODUCT_UNITS = new Set<ProductUnit>(['kg', 'dozen', 'bunch']);
const VALID_EXPENSE_CATEGORIES = new Set<ExpenseCategory>(['petrol', 'rider_salary', 'packing', 'mobile_load', 'other']);

const SESSION_TOKEN_TTL_MS = 75 * 60 * 1000; // 75m ceiling to cleanly support 60m idle timeout + sliding refresh
const PUBLIC_JSON_MAX_BYTES = 64 * 1024;
const AUTH_JSON_MAX_BYTES = 16 * 1024;
const ADMIN_JSON_MAX_BYTES = 1024 * 1024;
const MAX_IMAGE_DATA_LEN = 400_000;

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
    // Evict oldest insertion if still at capacity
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
  // Allow -36h to +36h around UTC now to support PKT (UTC+5) and global client clocks safely
  return Math.abs(submittedMs - nowMs) <= 36 * 60 * 60 * 1000;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function getSigningSecret(env: WorkerEnv): Promise<string> {
  const configured = env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;

  // Prefer persistent D1 admin_credentials secret when claimed/updated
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

  // Derive consistent secret across all worker isolates when ADMIN_PASSWORD is set
  if (env.ADMIN_PASSWORD) {
    if (!cachedEnvSecretHex) {
      cachedEnvSecretHex = await sha256Hex(
        `tazasabzi-env-session::${getEnvAdminUsername(env)}::${env.ADMIN_PASSWORD}`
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
    if (decoded.role !== 'admin' && decoded.role !== 'sub_admin' && decoded.role !== 'rider') return null;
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
  if (payload.role === 'rider') {
    await ensureRidersColumns(env.DB);
    const rider = await env.DB.prepare('SELECT uid, active FROM riders WHERE uid = ?')
      .bind(payload.uid)
      .first<{ uid: string; active: number }>();
    if (!rider || !rider.active) return null;
  }
  if (payload.role === 'sub_admin') {
    await ensureSubAdminsTable(env.DB);
    const subAdmin = await env.DB.prepare('SELECT uid, active FROM sub_admins WHERE uid = ?')
      .bind(payload.uid)
      .first<{ uid: string; active: number }>();
    if (!subAdmin || !subAdmin.active) return null;
  }
  return payload;
}

async function isUsernameTakenAnywhere(
  env: WorkerEnv,
  usernameClean: string,
  exclude?: { role: 'admin' } | { role: 'sub_admin' | 'rider'; uid: string }
): Promise<boolean> {
  await Promise.all([
    ensureAdminCredentialsColumns(env.DB),
    ensureSubAdminsTable(env.DB),
    ensureRidersColumns(env.DB),
  ]);

  if (exclude?.role !== 'admin') {
    const adminRow = await env.DB.prepare(
      "SELECT username, email FROM admin_credentials WHERE id = 'primary' LIMIT 1"
    ).first<{ username: string; email: string }>();
    if (adminRow) {
      const adminUname = normalizeUsername(adminRow.username || adminRow.email);
      if (adminUname && adminUname === usernameClean) return true;
    } else if (env.ADMIN_PASSWORD && getEnvAdminUsername(env) === usernameClean) {
      return true;
    }
  }

  const subAdminMatch =
    exclude?.role === 'sub_admin'
      ? await env.DB.prepare('SELECT uid FROM sub_admins WHERE LOWER(username) = LOWER(?) AND uid != ? LIMIT 1')
          .bind(usernameClean, exclude.uid)
          .first()
      : await env.DB.prepare('SELECT uid FROM sub_admins WHERE LOWER(username) = LOWER(?) LIMIT 1')
          .bind(usernameClean)
          .first();
  if (subAdminMatch) return true;

  const riderMatch =
    exclude?.role === 'rider'
      ? await env.DB.prepare('SELECT uid FROM riders WHERE LOWER(username) = LOWER(?) AND uid != ? LIMIT 1')
          .bind(usernameClean, exclude.uid)
          .first()
      : await env.DB.prepare('SELECT uid FROM riders WHERE LOWER(username) = LOWER(?) LIMIT 1')
          .bind(usernameClean)
          .first();
  if (riderMatch) return true;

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

function mapSubAdminRow(row: Record<string, unknown>): SubAdmin {
  return {
    id: String(row.id),
    uid: String(row.uid),
    name: String(row.name),
    username: String(row.username),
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
      await ensureAdminCredentialsColumns(env.DB);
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
      await ensureAdminCredentialsColumns(env.DB);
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
      const res = await env.DB.prepare(
        "INSERT INTO admin_credentials (id, username, email, password_hash, updated_at, created_at) SELECT 'primary', ?, ?, ?, datetime('now'), datetime('now') WHERE NOT EXISTS (SELECT 1 FROM admin_credentials)"
      )
        .bind(username, username, passwordHash)
        .run();

      if ((res.meta?.changes ?? 0) === 0) {
        return errorResponse('Admin account is already claimed.', 409);
      }

      const token = await signAuthToken(
        { uid: 'admin', username, email: username, role: 'admin', exp: Date.now() + SESSION_TOKEN_TTL_MS },
        await getSigningSecret(env)
      );
      return jsonResponse({
        token,
        user: { uid: 'admin', username, email: username, role: 'admin' },
      });
    }

    if (path === '/api/auth/login' && method === 'POST') {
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

      // Per-(IP + normalized username) rate limiting so failed attempts on one account never lock out others
      const accountKey = `login:${clientIp}::${username}`;
      if (!authAccountLimiter.isAllowed(accountKey)) {
        return errorResponse('Too many failed login attempts for this account. Please wait 15 minutes.', 429);
      }

      await Promise.all([
        ensureAdminCredentialsColumns(env.DB),
        ensureSubAdminsTable(env.DB),
        ensureRidersColumns(env.DB),
      ]);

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

      // 2. Check Sub-Admins table (strictly by normalized username)
      const subAdminRow = await env.DB.prepare(
        'SELECT id, uid, name, username, phone, password_hash, active, created_at FROM sub_admins WHERE LOWER(username) = LOWER(?)'
      )
        .bind(username)
        .first<{
          id: string;
          uid: string;
          name: string;
          username: string;
          phone: string;
          password_hash: string;
          active: number;
          created_at: string;
        }>();

      if (subAdminRow) {
        const valid = await verifyPassword(password, subAdminRow.password_hash);
        if (!valid) {
          authAccountLimiter.record(accountKey);
          return errorResponse('Invalid username or password.', 401);
        }
        if (!subAdminRow.active) {
          return errorResponse('Your sub-admin account has been disabled by admin.', 403);
        }
        authAccountLimiter.reset(accountKey);
        const subUsername = normalizeUsername(subAdminRow.username);
        const token = await signAuthToken(
          { uid: subAdminRow.uid, username: subUsername, email: subUsername, role: 'sub_admin', exp: Date.now() + SESSION_TOKEN_TTL_MS },
          await getSigningSecret(env)
        );
        return jsonResponse({
          token,
          user: { uid: subAdminRow.uid, username: subUsername, email: subUsername, role: 'sub_admin' },
          subAdminProfile: mapSubAdminRow(subAdminRow as unknown as Record<string, unknown>),
        });
      }

      // 3. Check Riders table (strictly by normalized username)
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

      authAccountLimiter.record(accountKey);
      return errorResponse('Invalid username or password.', 401);
    }

    if ((path === '/api/auth/me' && method === 'GET') || (path === '/api/auth/refresh' && method === 'POST')) {
      const authUser = await authenticateRequest(request, env);
      if (!authUser) return errorResponse('Unauthorized', 401);

      if (authUser.role === 'rider') {
        await ensureRidersColumns(env.DB);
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
        });
      }
      if (authUser.role === 'sub_admin') {
        await ensureSubAdminsTable(env.DB);
        const subAdminRow = await env.DB.prepare(
          'SELECT id, uid, name, username, phone, active, created_at FROM sub_admins WHERE uid = ? AND active = 1'
        )
          .bind(authUser.uid)
          .first();
        if (!subAdminRow) return errorResponse('Unauthorized', 401);
        const mappedSub = mapSubAdminRow(subAdminRow);
        const refreshedToken = await signAuthToken(
          {
            uid: authUser.uid,
            username: mappedSub.username,
            email: mappedSub.username,
            role: authUser.role,
            exp: Date.now() + SESSION_TOKEN_TTL_MS,
          },
          await getSigningSecret(env)
        );
        return jsonResponse({
          token: refreshedToken,
          user: { uid: authUser.uid, username: mappedSub.username, email: mappedSub.username, role: authUser.role },
          subAdminProfile: mappedSub,
          riderProfile: null,
        });
      }

      await ensureAdminCredentialsColumns(env.DB);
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
              ...SECURITY_RESPONSE_HEADERS,
            },
          });
        }
        return new Response(productsMemoryCache.bodyJson, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ETag: productsMemoryCache.etag,
            'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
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
            productsMemoryCache = { etag: edgeEtag, bodyJson, expiresAt: now + PRODUCTS_CACHE_TTL_MS };
            if (matchesIfNoneMatch(ifNoneMatch, edgeEtag)) {
              return new Response(null, {
                status: 304,
                headers: {
                  ETag: edgeEtag,
                  'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
                  ...SECURITY_RESPONSE_HEADERS,
                },
              });
            }
            return new Response(bodyJson, {
              status: 200,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                ETag: edgeEtag,
                'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
                ...SECURITY_RESPONSE_HEADERS,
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
            'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
            ...SECURITY_RESPONSE_HEADERS,
          },
        });
      }

      return response;
    }

    if (path === '/api/colonies' && method === 'GET') {
      const bypassCache = url.searchParams.get('fresh') === '1';
      const ifNoneMatch = request.headers.get('If-None-Match');
      const now = Date.now();
      const cacheKey = new Request(`${url.origin}/api/colonies`, { method: 'GET' });
      const edgeCache = getEdgeCache();

      if (!bypassCache && coloniesMemoryCache && coloniesMemoryCache.expiresAt > now) {
        if (matchesIfNoneMatch(ifNoneMatch, coloniesMemoryCache.etag)) {
          return new Response(null, {
            status: 304,
            headers: {
              ETag: coloniesMemoryCache.etag,
              'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
              ...SECURITY_RESPONSE_HEADERS,
            },
          });
        }
        return new Response(coloniesMemoryCache.bodyJson, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ETag: coloniesMemoryCache.etag,
            'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
            ...SECURITY_RESPONSE_HEADERS,
          },
        });
      }

      if (!bypassCache && edgeCache) {
        try {
          const edgeHit = await edgeCache.match(cacheKey);
          if (edgeHit) {
            const bodyJson = await edgeHit.text();
            const edgeEtag = edgeHit.headers.get('ETag') || `"col-${(await sha256Hex(bodyJson)).slice(0, 16)}"`;
            coloniesMemoryCache = { etag: edgeEtag, bodyJson, expiresAt: now + PRODUCTS_CACHE_TTL_MS };
            if (matchesIfNoneMatch(ifNoneMatch, edgeEtag)) {
              return new Response(null, {
                status: 304,
                headers: {
                  ETag: edgeEtag,
                  'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
                  ...SECURITY_RESPONSE_HEADERS,
                },
              });
            }
            return new Response(bodyJson, {
              status: 200,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                ETag: edgeEtag,
                'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
                ...SECURITY_RESPONSE_HEADERS,
              },
            });
          }
        } catch {
          // Fall back to D1
        }
      }

      const res = await env.DB.prepare(
        'SELECT * FROM colonies ORDER BY name_en ASC LIMIT 100'
      ).all();
      const bodyJson = JSON.stringify({ colonies: (res.results ?? []).map(mapColonyRow) });
      const etag = `"col-${(await sha256Hex(bodyJson)).slice(0, 16)}"`;
      coloniesMemoryCache = { etag, bodyJson, expiresAt: now + PRODUCTS_CACHE_TTL_MS };

      const response = new Response(bodyJson, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ETag: etag,
          'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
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
      return response;
    }

    if (path === '/api/settings' && method === 'GET') {
      const bypassCache = url.searchParams.get('fresh') === '1';
      const ifNoneMatch = request.headers.get('If-None-Match');
      const now = Date.now();
      const cacheKey = new Request(`${url.origin}/api/settings`, { method: 'GET' });
      const edgeCache = getEdgeCache();

      if (!bypassCache && settingsMemoryCache && settingsMemoryCache.expiresAt > now) {
        if (matchesIfNoneMatch(ifNoneMatch, settingsMemoryCache.etag)) {
          return new Response(null, {
            status: 304,
            headers: {
              ETag: settingsMemoryCache.etag,
              'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
              ...SECURITY_RESPONSE_HEADERS,
            },
          });
        }
        return new Response(settingsMemoryCache.bodyJson, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ETag: settingsMemoryCache.etag,
            'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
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
            settingsMemoryCache = { etag: edgeEtag, bodyJson, expiresAt: now + PRODUCTS_CACHE_TTL_MS };
            if (matchesIfNoneMatch(ifNoneMatch, edgeEtag)) {
              return new Response(null, {
                status: 304,
                headers: {
                  ETag: edgeEtag,
                  'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
                  ...SECURITY_RESPONSE_HEADERS,
                },
              });
            }
            return new Response(bodyJson, {
              status: 200,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                ETag: edgeEtag,
                'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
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
      settingsMemoryCache = { etag, bodyJson, expiresAt: now + PRODUCTS_CACHE_TTL_MS };

      const response = new Response(bodyJson, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ETag: etag,
          'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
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
      const colonyIdInput = typeof body.colonyId === 'string' ? body.colonyId.trim() : '';
      const colonySlugInput = typeof body.colonySlug === 'string' ? body.colonySlug.trim() : '';
      const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
      const customerPhoneRaw = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '';
      const houseNo = typeof body.houseNo === 'string' ? body.houseNo.trim() : '';
      const note = typeof body.note === 'string' ? body.note.trim() : '';
      const dateKey = typeof body.dateKey === 'string' ? body.dateKey.trim() : '';

      if (
        !colonyIdInput ||
        !colonySlugInput ||
        colonyIdInput.length > 80 ||
        colonySlugInput.length > 80 ||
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

      // Phone number validation: valid 11-digit Pakistani mobile starting with 03
      const phoneClean = customerPhoneRaw.replace(/\D/g, '');
      if (!PHONE_REGEX.test(phoneClean)) {
        return errorResponse('Please enter a valid 11-digit Pakistani mobile number starting with 03 (e.g. 03001234567).');
      }

      // Validate optional GPS coordinates (must be both null/undefined or valid finite coordinates)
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
        return errorResponse('Flat / House / Street No. is required when no delivery map pin is selected.');
      }

      // Multi-dimensional rate limiting BEFORE hitting D1 (blocks IP phone-rotation and phone flooding)
      if (!orderIpLimiter.allow(`ip:${clientIp}`) || !orderPhoneLimiter.allow(`phone:${phoneClean}`)) {
        return errorResponse('Too many orders placed from this device/number. Please try again after 15 minutes.', 429);
      }

      // Aggregate and validate requested items & quantities (0.05..200)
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

      // Authoritative D1 lookup for Colony, Products (prices + stock), and Business Settings
      const placeholders = productIds.map(() => '?').join(', ');
      const [colonyRow, productsRes, settingsRow] = await Promise.all([
        env.DB.prepare('SELECT id, name_en, slug, active FROM colonies WHERE id = ? AND slug = ? LIMIT 1')
          .bind(colonyIdInput, colonySlugInput)
          .first<{ id: string; name_en: string; slug: string; active: number }>(),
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
          `SELECT delivery_fee, free_delivery_above, urgent_delivery_fee,
                  online_payment_enabled, jazzcash_enabled, easypaisa_enabled
           FROM business_settings WHERE id = ?`
        )
          .bind('business')
          .first<{
            delivery_fee: number;
            free_delivery_above: number;
            urgent_delivery_fee: number;
            online_payment_enabled?: number;
            jazzcash_enabled?: number;
            easypaisa_enabled?: number;
          }>(),
      ]);

      if (!colonyRow || !colonyRow.active) {
        return errorResponse('Selected delivery colony is currently unavailable.', 400);
      }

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

      const cfgFee = Number(settingsRow?.delivery_fee ?? DEFAULT_SETTINGS.deliveryFee);
      const cfgFreeAbove = Number(settingsRow?.free_delivery_above ?? DEFAULT_SETTINGS.freeDeliveryAbove);
      const cfgUrgentFee =
        settingsRow?.urgent_delivery_fee == null
          ? DEFAULT_SETTINGS.urgentDeliveryFee
          : Number(settingsRow.urgent_delivery_fee);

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
      const onlinePaymentAllowed = settingsRow
        ? Boolean(
            settingsRow.online_payment_enabled ||
              settingsRow.jazzcash_enabled ||
              settingsRow.easypaisa_enabled
          )
        : Boolean(DEFAULT_SETTINGS.onlinePaymentEnabled);
      if (paymentMethod !== 'cod' && !onlinePaymentAllowed) {
        return errorResponse('Online payment is currently disabled. Please choose Cash on Delivery.', 400);
      }

      const itemsSig = cleanItems.map((i) => `${i.productId}:${i.qty}`).join(',');
      const dupFingerprint = `${phoneClean}|${colonyRow.slug}|${total}|${isUrgent ? 1 : 0}|${itemsSig}`;
      if (!checkDuplicateOrderFingerprint(dupFingerprint)) {
        return errorResponse('Duplicate order detected. Please wait a minute before placing the same order again.', 429);
      }

      const paymentStatus: PaymentStatus = paymentMethod === 'cod' ? 'pending' : 'pending_verification';
      const deliverySlot: DeliverySlot = body.deliverySlot === 'evening' ? 'evening' : 'morning';

      await ensureCustomerColumns(env.DB);
      const cleanCustomerId = sanitizePhone(customerPhoneRaw) || phoneClean;
      const safeTxId = paymentMethod === 'cod' ? '' : String(body.transactionId ?? '').trim().slice(0, 64);
      const safeSender = paymentMethod === 'cod' ? '' : String(body.senderNumber ?? '').trim().slice(0, 32);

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
        orderNumber,
        colonyRow.id,
        colonyRow.slug,
        String(colonyRow.name_en),
        customerName,
        phoneClean,
        houseNo,
        deliverySlot,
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
            customerName,
            phoneClean,
            houseNo,
            colonyRow.slug,
            latVal,
            lngVal,
            total
          );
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

      return jsonResponse({ ok: true, id: body.id, subtotal, total, deliveryFee, urgentFee, isUrgent }, 201);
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
      if (!row) return errorResponse('Order not found', 404);
      return jsonResponse({ order: mapPublicOrderRow(row) });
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

    // ---------- ADMIN & SUB-ADMIN PROTECTED ROUTES ----------

    if (path.startsWith('/api/admin/')) {
      const user = await authenticateRequest(request, env);
      if (!user || (user.role !== 'admin' && user.role !== 'sub_admin')) {
        return errorResponse('Admin authentication required', 403);
      }
      const isMainAdmin = user.role === 'admin';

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
          const img = String(body.imageUrl ?? '').trim();
          if (img.length > MAX_IMAGE_DATA_LEN) {
            return errorResponse('Product image is too large.');
          }
          if (!isSafeImageUrl(img)) {
            return errorResponse('Invalid image URL format');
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
              category,
              price,
              unit,
              body.inStock ? 1 : 0,
              img,
              sortOrder
            )
            .run();
          await invalidateProductsCache(url.origin);
          return jsonResponse({ ok: true });
        }

        if (method === 'DELETE') {
          if (!isMainAdmin) return errorResponse('Main Admin privileges required to delete products.', 403);
          await env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id).run();
          await invalidateProductsCache(url.origin);
          return jsonResponse({ ok: true });
        }
      }

      // Colonies CRUD (Main Admin only)
      if (path.startsWith('/api/admin/colonies/')) {
        if (!isMainAdmin) return errorResponse('Main Admin privileges required.', 403);
        const id = decodeURIComponent(path.slice('/api/admin/colonies/'.length)).trim();
        if (!id || id.length > 100) return errorResponse('Valid colony ID required');

        if (method === 'PUT') {
          const body = await readJsonBody<Omit<Colony, 'id' | 'createdAt'>>(request, ADMIN_JSON_MAX_BYTES);
          const slug = body?.slug?.trim() ?? '';
          if (
            !body ||
            !body.nameEn?.trim() ||
            !body.nameUr?.trim() ||
            !slug ||
            !/^[a-z0-9-]{1,80}$/.test(slug)
          ) {
            return errorResponse('Valid colony name and slug required');
          }
          const rawLat = Number(body.defaultLat);
          const rawLng = Number(body.defaultLng);
          const defaultLat = Number.isFinite(rawLat) && rawLat >= -90 && rawLat <= 90 ? rawLat : 0;
          const defaultLng = Number.isFinite(rawLng) && rawLng >= -180 && rawLng <= 180 ? rawLng : 0;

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
              body.nameEn.trim().slice(0, 120),
              body.nameUr.trim().slice(0, 120),
              slug,
              String(body.city || 'Pakistan').trim().slice(0, 80),
              defaultLat,
              defaultLng,
              body.active === false ? 0 : 1
            )
            .run();
          await invalidateColoniesCache(url.origin);
          return jsonResponse({ ok: true });
        }

        if (method === 'DELETE') {
          await env.DB.prepare('DELETE FROM colonies WHERE id = ?').bind(id).run();
          await invalidateColoniesCache(url.origin);
          return jsonResponse({ ok: true });
        }
      }

      // Settings (Main Admin only)
      if (path === '/api/admin/settings' && method === 'PUT') {
        if (!isMainAdmin) return errorResponse('Main Admin privileges required.', 403);
        const body = await readJsonBody<Omit<BusinessSettings, 'updatedAt'>>(request, ADMIN_JSON_MAX_BYTES);
        if (!body) return errorResponse('Invalid settings payload');
        const onlineQr = String(body.onlineQrCode ?? '').trim();
        const jcQr = String(body.jazzcashQr ?? '').trim();
        const epQr = String(body.easypaisaQr ?? '').trim();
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
            String(body.businessNameEn || 'TazaSabzi').trim().slice(0, 100),
            String(body.businessNameUr || 'تازہ سبزی').trim().slice(0, 100),
            String(body.whatsappNumber || '').trim().slice(0, 32),
            Number.isFinite(Number(body.deliveryFee)) ? Math.max(0, Number(body.deliveryFee)) : DEFAULT_SETTINGS.deliveryFee,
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
            String(body.onlineTillId || '').trim().slice(0, 50),
            body.jazzcashEnabled ? 1 : 0,
            String(body.jazzcashTitle || '').trim().slice(0, 100),
            String(body.jazzcashNumber || '').trim().slice(0, 40),
            jcQr,
            body.easypaisaEnabled ? 1 : 0,
            String(body.easypaisaTitle || '').trim().slice(0, 100),
            String(body.easypaisaNumber || '').trim().slice(0, 40),
            epQr
          )
          .run();
        await invalidateSettingsCache(url.origin);
        return jsonResponse({ ok: true });
      }

      // Orders management
      if (path === '/api/admin/orders' && method === 'GET') {
        const dateKey = url.searchParams.get('dateKey')?.trim() || '';
        const colonySlug = url.searchParams.get('colonySlug')?.trim() || '';
        const status = url.searchParams.get('status')?.trim() || '';
        const limitVal = parseBoundedInt(url.searchParams.get('limit'), 25, 1, 200);
        const offsetVal = parseBoundedInt(url.searchParams.get('offset'), 0, 0, 100_000);

        if (dateKey && !isValidDateKey(dateKey)) {
          return errorResponse('Invalid dateKey format (expected YYYY-MM-DD)', 400);
        }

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

      if (path === '/api/admin/orders/active-riders' && method === 'GET') {
        await ensureRidersColumns(env.DB);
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
          'SELECT status, customer_phone, total, payment_method FROM orders WHERE id = ?'
        )
          .bind(orderId)
          .first<{ status: string; customer_phone: string; total: number; payment_method: string }>();
        if (!existingOrderForStats) {
          return errorResponse('Order not found', 404);
        }

        // Sub-admin permission guard: cannot verify/confirm online payments
        if (!isMainAdmin && body.paymentStatus !== undefined) {
          if (isOnlinePaymentMethod(existingOrderForStats.payment_method)) {
            return errorResponse('Sub-admins are not authorized to verify or confirm online payments.', 403);
          }
        }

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
          if (!validPaymentStatuses.has(body.paymentStatus)) {
            return errorResponse('Invalid payment status', 400);
          }
          sets.push('payment_status = ?');
          vals.push(body.paymentStatus);
        }

        vals.push(orderId);
        await env.DB.prepare(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();

        if (body.status !== undefined && existingOrderForStats.status !== body.status) {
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

      // Main Admin Account management (Main Admin only)
      if (path === '/api/admin/account' && method === 'GET') {
        if (!isMainAdmin) return errorResponse('Main Admin privileges required.', 403);
        await ensureAdminCredentialsColumns(env.DB);
        const adminRow = await env.DB.prepare(
          "SELECT username, email, updated_at FROM admin_credentials WHERE id = 'primary' LIMIT 1"
        ).first<{ username?: string; email?: string; updated_at?: string }>();
        if (adminRow) {
          return jsonResponse({
            username: normalizeUsername(adminRow.username || adminRow.email) || 'admintokra',
            source: 'd1',
            updatedAt: adminRow.updated_at || null,
          });
        }
        return jsonResponse({
          username: getEnvAdminUsername(env),
          source: 'env',
          updatedAt: null,
        });
      }

      if (path === '/api/admin/account' && method === 'PUT') {
        if (!isMainAdmin) return errorResponse('Main Admin privileges required.', 403);
        await ensureAdminCredentialsColumns(env.DB);
        const body = await readJsonBody<{
          currentPassword?: string;
          newUsername?: string;
          newPassword?: string;
        }>(request, AUTH_JSON_MAX_BYTES);

        const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
        if (!currentPassword || currentPassword.length > 128) {
          return errorResponse('Current password is required to update Main Admin account.', 400);
        }

        const adminRow = await env.DB.prepare(
          "SELECT username, email, password_hash FROM admin_credentials WHERE id = 'primary' LIMIT 1"
        ).first<{ username: string; email: string; password_hash: string }>();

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
        if (requestedPassword && (requestedPassword.length < 6 || requestedPassword.length > 128)) {
          return errorResponse('New password must be between 6 and 128 characters.', 400);
        }

        if (requestedUsername === currentUsername && !requestedPassword) {
          return errorResponse('Please change the username or enter a new password to update.', 400);
        }

        if (requestedUsername !== currentUsername) {
          if (await isUsernameTakenAnywhere(env, requestedUsername, { role: 'admin' })) {
            return errorResponse('This username is already used by another account.', 409);
          }
        }

        const nextPasswordHash = requestedPassword
          ? await hashPassword(requestedPassword)
          : currentHash || (await hashPassword(currentPassword));

        await env.DB.prepare(
          `INSERT INTO admin_credentials (id, username, email, password_hash, updated_at, created_at)
           VALUES ('primary', ?, ?, ?, datetime('now'), datetime('now'))
           ON CONFLICT(id) DO UPDATE SET
             username = excluded.username,
             email = excluded.email,
             password_hash = excluded.password_hash,
             updated_at = datetime('now')`
        )
          .bind(requestedUsername, requestedUsername, nextPasswordHash)
          .run();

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
        });
      }

      // Riders management (Main Admin only)
      if (path === '/api/admin/riders' && method === 'GET') {
        if (!isMainAdmin) return errorResponse('Main Admin privileges required.', 403);
        await ensureRidersColumns(env.DB);
        const res = await env.DB.prepare(
          'SELECT id, uid, name, username, email, phone, active, created_at FROM riders ORDER BY created_at DESC LIMIT 100'
        ).all();
        return jsonResponse({ riders: (res.results ?? []).map(mapRiderRow) });
      }

      if (path === '/api/admin/riders' && method === 'POST') {
        if (!isMainAdmin) return errorResponse('Main Admin privileges required.', 403);
        await ensureRidersColumns(env.DB);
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
        if (!isMainAdmin) return errorResponse('Main Admin privileges required.', 403);
        await ensureRidersColumns(env.DB);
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
        if (!isMainAdmin) return errorResponse('Main Admin privileges required.', 403);
        const uid = decodeURIComponent(path.slice('/api/admin/riders/'.length)).trim();
        if (!uid || uid.length > 100) return errorResponse('Invalid rider ID');
        await env.DB.prepare('DELETE FROM riders WHERE uid = ?').bind(uid).run();
        return jsonResponse({ ok: true });
      }

      // Sub-Admins / Staff management (Main Admin only)
      if (path === '/api/admin/sub-admins' && method === 'GET') {
        if (!isMainAdmin) return errorResponse('Main Admin privileges required.', 403);
        await ensureSubAdminsTable(env.DB);
        const res = await env.DB.prepare(
          'SELECT id, uid, name, username, phone, active, created_at FROM sub_admins ORDER BY created_at DESC LIMIT 100'
        ).all();
        return jsonResponse({ subAdmins: (res.results ?? []).map(mapSubAdminRow) });
      }

      if (path === '/api/admin/sub-admins' && method === 'POST') {
        if (!isMainAdmin) return errorResponse('Main Admin privileges required.', 403);
        await ensureSubAdminsTable(env.DB);
        const body = await readJsonBody<{ name?: string; username?: string; password?: string; phone?: string }>(
          request,
          AUTH_JSON_MAX_BYTES
        );
        const name = body?.name?.trim() ?? '';
        const usernameClean = normalizeUsername(body?.username);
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
        const uid = `subadmin_${bytesToHex(randBytes)}`;
        const passwordHash = await hashPassword(password);

        await env.DB.prepare(
          "INSERT INTO sub_admins (id, uid, name, username, phone, password_hash, active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, datetime('now'))"
        )
          .bind(uid, uid, name, usernameClean, phone.slice(0, 32), passwordHash)
          .run();

        return jsonResponse({ ok: true, uid }, 201);
      }

      if (path.startsWith('/api/admin/sub-admins/') && method === 'PATCH') {
        if (!isMainAdmin) return errorResponse('Main Admin privileges required.', 403);
        await ensureSubAdminsTable(env.DB);
        const uid = decodeURIComponent(path.slice('/api/admin/sub-admins/'.length)).trim();
        if (!uid || uid.length > 100) return errorResponse('Invalid sub-admin ID');

        const existingSubAdmin = await env.DB.prepare(
          'SELECT uid, name, username, phone, active FROM sub_admins WHERE uid = ? LIMIT 1'
        )
          .bind(uid)
          .first<{ uid: string; name: string; username: string; phone: string; active: number }>();
        if (!existingSubAdmin) {
          return errorResponse('Sub-admin not found', 404);
        }

        const body = await readJsonBody<{
          active?: boolean;
          password?: string;
          name?: string;
          username?: string;
          phone?: string;
        }>(request, AUTH_JSON_MAX_BYTES);
        if (!body) return errorResponse('Invalid update payload', 400);

        const sets: string[] = [];
        const vals: unknown[] = [];

        if (body.name !== undefined) {
          const cleanName = body.name.trim();
          if (!cleanName || cleanName.length > 100) {
            return errorResponse('Name must be between 1 and 100 characters.', 400);
          }
          sets.push('name = ?');
          vals.push(cleanName);
        }

        if (body.username !== undefined) {
          const cleanUname = normalizeUsername(body.username);
          if (!cleanUname || !USERNAME_REGEX.test(cleanUname)) {
            return errorResponse('Valid username (3-50 letters, numbers, or _ . -) is required.', 400);
          }
          if (cleanUname !== normalizeUsername(existingSubAdmin.username)) {
            if (await isUsernameTakenAnywhere(env, cleanUname, { role: 'sub_admin', uid })) {
              return errorResponse('This username is already in use by another account.', 409);
            }
          }
          sets.push('username = ?');
          vals.push(cleanUname);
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
        await env.DB.prepare(`UPDATE sub_admins SET ${sets.join(', ')} WHERE uid = ?`).bind(...vals).run();
        return jsonResponse({ ok: true });
      }

      if (path.startsWith('/api/admin/sub-admins/') && method === 'DELETE') {
        if (!isMainAdmin) return errorResponse('Main Admin privileges required.', 403);
        await ensureSubAdminsTable(env.DB);
        const uid = decodeURIComponent(path.slice('/api/admin/sub-admins/'.length)).trim();
        if (!uid || uid.length > 100) return errorResponse('Invalid sub-admin ID');
        await env.DB.prepare('DELETE FROM sub_admins WHERE uid = ?').bind(uid).run();
        return jsonResponse({ ok: true });
      }

      // All subsequent financial, Mandi, supplier, expense, credit, customer, summary, export, and reset routes require Main Admin
      if (!isMainAdmin) {
        return errorResponse('Main Admin privileges required.', 403);
      }

      // Customers directory (Main Admin only)
      if (path === '/api/admin/customers' && method === 'GET') {
        const limitVal = parseBoundedInt(url.searchParams.get('limit'), 60, 1, 200);
        const res = await env.DB.prepare(
          'SELECT * FROM customers ORDER BY updated_at DESC LIMIT ?'
        )
          .bind(limitVal)
          .all();
        return jsonResponse({ customers: (res.results ?? []).map(mapCustomerRow) });
      }

      if (path === '/api/admin/customers/sync' && method === 'POST') {
        if (!isMainAdmin) return errorResponse('Main Admin privileges required.', 403);
        await ensureCustomerColumns(env.DB);
        const body = await readJsonBody<{ orders?: Order[] }>(request, ADMIN_JSON_MAX_BYTES);
        let ordersToSync: Order[] = Array.isArray(body?.orders) ? body.orders.slice(0, 500) : [];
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
          : await env.DB.prepare('SELECT * FROM purchases ORDER BY created_at DESC LIMIT 100').all();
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
        const kgBought = Number(p.kgBought);
        const ratePerKg = Number(p.ratePerKg);
        const totalAmount = Number(p.totalAmount);
        const paidNow = Number(p.amountPaidNow) || 0;
        if (
          !Number.isFinite(kgBought) ||
          kgBought <= 0 ||
          !Number.isFinite(ratePerKg) ||
          ratePerKg < 0 ||
          !Number.isFinite(totalAmount) ||
          totalAmount < 0 ||
          !Number.isFinite(paidNow) ||
          paidNow < 0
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
          ? await env.DB.prepare('SELECT * FROM supplier_payments WHERE date_key = ? ORDER BY created_at DESC LIMIT 100')
              .bind(dateKey)
              .all()
          : await env.DB.prepare('SELECT * FROM supplier_payments ORDER BY created_at DESC LIMIT 50').all();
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
          ? await env.DB.prepare('SELECT * FROM expenses WHERE date_key = ? ORDER BY created_at DESC LIMIT 100')
              .bind(dateKey)
              .all()
          : await env.DB.prepare('SELECT * FROM expenses ORDER BY created_at DESC LIMIT 50').all();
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

      // Daily Summaries (Mandi Accounting)
      if (path === '/api/admin/daily-summaries' && method === 'GET') {
        const maxDays = parseBoundedInt(url.searchParams.get('limit'), 31, 1, 90);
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

      // Data Export & Danger Zone Reset (strictly allowlisted tables using own-property lookup)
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
        subAdmins: 'sub_admins',
      };

      if (path.startsWith('/api/admin/export/') && method === 'GET') {
        const key = decodeURIComponent(path.slice('/api/admin/export/'.length));
        const tableName = Object.hasOwn(TABLE_ALLOWLIST, key) ? TABLE_ALLOWLIST[key] : undefined;
        if (!tableName) return errorResponse('Invalid table name', 400);
        const maxDocs = parseBoundedInt(url.searchParams.get('limit'), 2000, 1, 5000);
        const selectSql =
          tableName === 'riders'
            ? 'SELECT id, uid, name, username, phone, active, created_at FROM riders LIMIT ?'
            : tableName === 'sub_admins'
            ? 'SELECT id, uid, name, username, phone, active, created_at FROM sub_admins LIMIT ?'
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
          await invalidateProductsCache(url.origin);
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
