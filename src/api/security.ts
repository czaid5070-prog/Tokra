// Cohesive Security Helpers for Tokra Worker & API Handler
import type { D1DatabaseLike, WorkerEnv } from '../apiHandler';

export const MIN_ADMIN_PASSWORD_LENGTH = 12;
export const MIN_USER_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

const COMMON_WEAK_PASSWORDS = new Set([
  '123456',
  '1234567',
  '12345678',
  '123456789',
  '1234567890',
  '0123456789',
  '987654321',
  '87654321',
  'password',
  'password1',
  'password123',
  'passw0rd',
  'qwerty',
  'qwerty123',
  'qwertyuiop',
  '111111',
  '11111111',
  '000000',
  '00000000',
  '22222222',
  '99999999',
  'abc123',
  'abc12345',
  'abcd1234',
  'admin',
  'admin123',
  'admin1234',
  'admintokra',
  'tokra123',
  'tokra1234',
  'pakistan',
  'pakistan123',
  'arifwala',
  'arifwala123',
  'letmein',
  'letmein123',
  'welcome',
  'welcome1',
  'welcome123',
  'iloveyou',
  'monkey',
  'dragon',
  'football',
  'cricket',
  '12341234',
  '11223344',
  'a1b2c3d4',
]);

function isCommonWeakPassword(password: string, username?: string): string | null {
  const lower = password.trim().toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lower)) {
    return 'This password is too common. Please choose a stronger password.';
  }
  if (/^(.)\1+$/.test(lower)) {
    return 'Password cannot consist of a single repeated character.';
  }
  const cleanUser = (username || '').trim().toLowerCase();
  if (cleanUser.length >= 3 && (lower === cleanUser || lower === `${cleanUser}123` || lower === `${cleanUser}1234`)) {
    return 'Password cannot match your username.';
  }
  return null;
}

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://server.arcgisonline.com https://*.arcgisonline.com https://*.basemaps.cartocdn.com",
  "connect-src 'self' https://challenges.cloudflare.com https://script.google.com https://script.googleusercontent.com https://*.tile.openstreetmap.org https://server.arcgisonline.com https://*.arcgisonline.com",
  "frame-src 'self' https://challenges.cloudflare.com",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export const BASE_SECURITY_HEADERS: Record<string, string> = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
};

export function applySecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(BASE_SECURITY_HEADERS)) {
    if (!headers.has(key)) {
      headers.set(key, value);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function isLocalOrTestHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.test')
  );
}

export function isProductionRuntime(_request: Request, env: WorkerEnv): boolean {
  const envFlag = (env.ENVIRONMENT || env.NODE_ENV || '').trim().toLowerCase();
  if (envFlag === 'production' || envFlag === 'prod') return true;
  if (envFlag === 'test' || envFlag === 'development' || envFlag === 'dev') return false;
  return false;
}

/**
 * Resolves the client IP for rate limiting strictly from Cloudflare's trusted
 * cf-connecting-ip header (ignoring spoofable forwarding headers and cf-ray).
 */
export function resolveClientIp(request: Request, _env?: WorkerEnv): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  return '127.0.0.1';
}

/**
 * Validates product & receipt image URLs:
 * - Allows empty string
 * - Allows validated raster base64 data URLs (png/jpeg/jpg/webp/gif — never SVG)
 * - Allows own-domain relative paths (/...) while blocking protocol-relative (//...) and .svg
 * - Allows external HTTPS URLs ONLY (rejects plain http://, javascript:, .svg, etc.)
 */
function hasValidRasterMagicBytes(mimeSubtype: string, base64Payload: string): boolean {
  const compact = base64Payload.replace(/\s+/g, '');
  if (compact.length < 4) return false;
  // Decode the first up to 18 bytes (24 base64 chars) to inspect magic headers without copying huge payloads
  const sliceLen = Math.min(compact.length, 24);
  const alignedLen = sliceLen - (sliceLen % 4);
  const headB64 = alignedLen >= 4 ? compact.slice(0, alignedLen) : compact;
  let binary: string;
  try {
    binary = atob(headB64);
  } catch {
    return false;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const subtype = mimeSubtype.toLowerCase();
  if (subtype === 'png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (subtype === 'jpeg' || subtype === 'jpg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (subtype === 'gif') {
    return (
      bytes.length >= 6 &&
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) &&
      bytes[5] === 0x61
    );
  }
  if (subtype === 'webp') {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

export function isSafeImageUrl(url: string): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (/image\/svg\+xml/i.test(trimmed)) {
    return false;
  }
  const dataMatch = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
  if (dataMatch) {
    return hasValidRasterMagicBytes(dataMatch[1], dataMatch[2]);
  }
  if (/^\/(?!\/)/.test(trimmed)) {
    return !/\.svg(\?|#|$)/i.test(trimmed);
  }
  if (trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      return (
        parsed.protocol === 'https:' &&
        Boolean(parsed.hostname) &&
        !/\.svg(\?|#|$)/i.test(parsed.pathname)
      );
    } catch {
      return false;
    }
  }
  return false;
}

export function validateAdminPassword(password: string, username?: string): string | null {
  if (password.length < MIN_ADMIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    return `Admin password must be between ${MIN_ADMIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`;
  }
  return isCommonWeakPassword(password, username);
}

export function validateUserPassword(password: string, username?: string): string | null {
  if (password.length < MIN_USER_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    return `Password must be between ${MIN_USER_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`;
  }
  return isCommonWeakPassword(password, username);
}

export async function sha256HexString(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const MAX_REVOKE_TTL_MS = 24 * 60 * 60 * 1000;

export async function revokeAuthToken(
  db: D1DatabaseLike,
  rawToken: string,
  expiresAtMs: number
): Promise<void> {
  const tokenHash = await sha256HexString(rawToken);
  const now = Date.now();
  const maxExp = now + MAX_REVOKE_TTL_MS;
  const exp =
    Number.isFinite(expiresAtMs) && expiresAtMs > now
      ? Math.min(Math.floor(expiresAtMs), maxExp)
      : maxExp;
  try {
    await db
      .prepare(
        `INSERT INTO revoked_tokens (token_hash, expires_at, revoked_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(token_hash) DO UPDATE SET expires_at = excluded.expires_at`
      )
      .bind(tokenHash, exp)
      .run();
    // Opportunistically clean up already-expired entries
    await db.prepare('DELETE FROM revoked_tokens WHERE expires_at < ?').bind(now).run();
  } catch {
    // Do not crash logout if table is unavailable during transient error
  }
}

export async function isAuthTokenRevoked(db: D1DatabaseLike, rawToken: string): Promise<boolean> {
  try {
    const tokenHash = await sha256HexString(rawToken);
    const row = await db
      .prepare('SELECT token_hash FROM revoked_tokens WHERE token_hash = ? LIMIT 1')
      .bind(tokenHash)
      .first<{ token_hash: string }>();
    return Boolean(row?.token_hash);
  } catch (err) {
    console.error('[Tokra Auth] Revocation lookup failed; failing closed:', err instanceof Error ? err.message : String(err));
    return true;
  }
}

export const EXTERNAL_FETCH_TIMEOUT_MS = 8_000;

/**
 * Returns an AbortSignal that aborts external HTTP requests after `timeoutMs` (default 8s)
 * so slow third-party services (Brevo, Turnstile, Discord, UptimeRobot, GAS) never hang Worker requests.
 */
export function getExternalTimeoutSignal(timeoutMs: number = EXTERNAL_FETCH_TIMEOUT_MS): AbortSignal {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(timeoutMs);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer === 'object' && timer !== null && 'unref' in timer && typeof timer.unref === 'function') {
    timer.unref();
  }
  return controller.signal;
}

/**
 * Extracts non-sensitive city/country geolocation metadata from Cloudflare's `request.cf` object
 * (or `cf-ipcountry` header fallback) for security audit logs.
 */
export function extractRequestGeo(request: Request): string {
  const cf = (request as Request & { cf?: { city?: unknown; country?: unknown } }).cf;
  const city = typeof cf?.city === 'string' ? cf.city.trim().slice(0, 48) : '';
  const country =
    (typeof cf?.country === 'string' ? cf.country.trim().slice(0, 32) : '') ||
    (request.headers.get('cf-ipcountry')?.trim().slice(0, 32) ?? '');
  if (city && country) return `${city}, ${country}`;
  if (country) return country;
  if (city) return city;
  return 'Unknown';
}

export interface TurnstileVerificationResult {
  ok: boolean;
  skipped?: boolean;
  error?: string;
  retryable?: boolean;
  errorCode?: string;
}

const RETRYABLE_TURNSTILE_ERROR_CODES = new Set([
  'timeout-or-duplicate',
  'invalid-input-response',
  'missing-input-response',
  'internal-error',
]);

/**
 * Classifies Cloudflare Turnstile `error-codes` into retryable client-token errors
 * (e.g. token expired after ~5m or transient network hiccup) vs non-retryable config errors.
 */
export function isRetryableTurnstileErrorCodes(errorCodes: unknown): boolean {
  if (!Array.isArray(errorCodes) || errorCodes.length === 0) return true;
  const normalized = errorCodes
    .map((c) => (typeof c === 'string' ? c.trim().toLowerCase() : ''))
    .filter(Boolean);
  if (normalized.length === 0) return true;
  return normalized.some((code) => RETRYABLE_TURNSTILE_ERROR_CODES.has(code));
}

/**
 * Optional Cloudflare Turnstile verification hook.
 * Enforced automatically whenever TURNSTILE_SECRET_KEY is configured in env;
 * safely skipped in local development and tests when unset.
 */
export async function verifyTurnstileIfConfigured(
  request: Request,
  bodyToken: unknown,
  clientIp: string,
  env: WorkerEnv
): Promise<TurnstileVerificationResult> {
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    return { ok: true, skipped: true };
  }

  const candidate =
    (typeof bodyToken === 'string' && bodyToken.trim()) ||
    request.headers.get('cf-turnstile-response')?.trim() ||
    '';

  if (!candidate) {
    return {
      ok: false,
      retryable: true,
      errorCode: 'missing-input-response',
      error: 'Security verification is still completing. Please wait a moment and try again.',
    };
  }

  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', candidate);
    if (clientIp && !clientIp.startsWith('unidentified:') && clientIp !== '127.0.0.1') {
      form.set('remoteip', clientIp);
    }

    const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: getExternalTimeoutSignal(),
    });

    if (!verifyRes.ok) {
      return {
        ok: false,
        retryable: true,
        errorCode: 'siteverify-http-error',
        error: 'Security verification timed out on a slow connection. Please try again.',
      };
    }

    const data = (await verifyRes.json()) as { success?: boolean; 'error-codes'?: unknown };
    if (!data?.success) {
      const codes = Array.isArray(data?.['error-codes'])
        ? data['error-codes'].map((c) => String(c || '').trim().toLowerCase()).filter(Boolean)
        : [];
      const firstCode = codes[0] || 'verification-failed';
      const retryable = isRetryableTurnstileErrorCodes(codes);
      return {
        ok: false,
        retryable,
        errorCode: firstCode,
        error: retryable
          ? 'Security verification expired. Please try again.'
          : 'Security verification failed. Please refresh and try again.',
      };
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      retryable: true,
      errorCode: 'network-error',
      error: 'Could not verify security challenge on a slow connection. Please try again.',
    };
  }
}
