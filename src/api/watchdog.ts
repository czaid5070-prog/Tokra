// Strictly Read-Only Tokra Site Health, Performance, Uptime & Security Watchdog,
// UptimeRobot Read-Only Client, Brevo HTML Email & Discord Embed Notifier, and Lightweight Telemetry
import type { D1DatabaseLike, WorkerEnv } from '../apiHandler';
import type {
  SecurityAuditEventRecord,
  SecurityAuditEventType,
  SiteSecurityControls,
  UptimeRobotIncident,
  UptimeRobotMonitorSummary,
  UptimeRobotReportSection,
  WatchdogDispatchStatus,
  WatchdogErrorEventItem,
  WatchdogHealthVerdict,
  WatchdogOutOfStockItem,
  WatchdogReportPayload,
  WatchdogSevenDaySummaryRow,
  WatchdogSlowEndpoint,
  WatchdogStorageAndRecovery,
  WatchdogTopViewedItem,
} from '../types';
import { getTodayDateKey } from '../utils/calculations';
import { getExternalTimeoutSignal, sha256HexString } from './security';

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const EMERGENCY_ALERT_COOLDOWN_MS = 30 * 60 * 1000; // Max 1 emergency alert per 30 min per event type
const API_PERF_FLUSH_INTERVAL_MS = 15_000;
const UPTIMEROBOT_CACHE_TTL_MS = 45_000;
const PRODUCT_ID_SAFE_RE = /^[A-Za-z0-9_-]{1,64}$/;
const DISCORD_MAX_FIELD_VALUE = 1000; // Safely below Discord's 1024-char per-field limit
const DISCORD_MAX_EMBED_TOTAL = 5500; // Safely below Discord's 6000-char total embed limit
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

interface EndpointPerfEntry {
  sumMs: number;
  count: number;
  maxMs: number;
  scope: 'storefront' | 'admin';
}

interface ApiPerfBuffer {
  dateKey: string;
  apiTimeSumMs: number;
  apiSamples: number;
  storefrontApiTimeSumMs: number;
  storefrontApiSamples: number;
  adminApiTimeSumMs: number;
  adminApiSamples: number;
  apiMaxMs: number;
  rateLimitBlocks: number;
  endpoints: Map<string, EndpointPerfEntry>;
  lastFlushAtMs: number;
  flushing: boolean;
}

const apiPerfBufferByDb = new WeakMap<D1DatabaseLike, ApiPerfBuffer>();
let uptimeRobotCache: { apiKeyHash: string; expiresAtMs: number; section: UptimeRobotReportSection } | null = null;

// Isolate-level flood cap for 429 event row inserts (keeps D1 Free-tier writes safe under abuse floods)
const rateLimitLogWindow = { windowStartMs: 0, count: 0 };
const RATE_LIMIT_EVENT_MAX_PER_MIN = 20;

export function shiftPktDateKey(baseDateKey: string, deltaDays: number): string {
  const [y, m, d] = baseDateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function parseUtcDate(rawUtc: string): Date | null {
  const trimmed = String(rawUtc || '').trim();
  if (!trimmed) return null;
  const isoCandidate = trimmed.includes('T')
    ? trimmed.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(trimmed)
      ? trimmed
      : `${trimmed}Z`
    : `${trimmed.replace(' ', 'T')}Z`;
  const parsed = new Date(isoCandidate);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatUtcToPktTime(rawUtc: string, includeSeconds = true): string {
  const parsed = parseUtcDate(rawUtc);
  if (!parsed) return String(rawUtc || '').trim().slice(0, 19);
  const pkt = new Date(parsed.getTime() + PKT_OFFSET_MS);
  const h24 = pkt.getUTCHours();
  const mins = String(pkt.getUTCMinutes()).padStart(2, '0');
  const secs = String(pkt.getUTCSeconds()).padStart(2, '0');
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return includeSeconds
    ? `${String(h12).padStart(2, '0')}:${mins}:${secs} ${ampm} PKT`
    : `${String(h12).padStart(2, '0')}:${mins} ${ampm} PKT`;
}

/**
 * Formats an instant into executive PKT date-time string, e.g. "25 Dec 2026 · 08:00 PM PKT".
 */
export function formatNowPktDateTime(date: Date = new Date()): string {
  const pkt = new Date(date.getTime() + PKT_OFFSET_MS);
  const day = String(pkt.getUTCDate()).padStart(2, '0');
  const mon = MONTHS_SHORT[pkt.getUTCMonth()] || 'Jan';
  const year = pkt.getUTCFullYear();
  const h24 = pkt.getUTCHours();
  const mins = String(pkt.getUTCMinutes()).padStart(2, '0');
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = String(h24 % 12 || 12).padStart(2, '0');
  return `${day} ${mon} ${year} · ${h12}:${mins} ${ampm} PKT`;
}

export function formatDurationCompact(durationSec: number, isOngoing = false): string {
  const secs = Math.max(0, Math.round(Number(durationSec) || 0));
  if (secs === 0) return isOngoing ? 'Ongoing' : '< 1s';
  const hrs = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const remSec = secs % 60;
  if (hrs > 0) {
    return mins > 0 ? `${hrs}h ${String(mins).padStart(2, '0')}m` : `${hrs}h`;
  }
  if (mins > 0) {
    return remSec > 0 ? `${mins}m ${String(remSec).padStart(2, '0')}s` : `${mins}m`;
  }
  return `${remSec}s`;
}

/**
 * Scrubs any accidental secret-like patterns so raw passwords, JWTs, OTPs, recovery codes,
 * or API keys can NEVER be written to security_audit_events, emails, or Discord messages.
 */
export function sanitizeSecurityText(raw: unknown, maxLen = 280): string {
  let text = String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim();
  if (!text) return '';

  // Strip JWTs and Bearer tokens
  text = text.replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]');
  text = text.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]');
  // Strip Brevo / UptimeRobot / hex keys
  text = text.replace(/\bxkeysib-[A-Za-z0-9_-]+/gi, '[REDACTED_KEY]');
  text = text.replace(/\b(ur|m)\d{5,}-[A-Za-z0-9_-]{10,}\b/gi, '[REDACTED_KEY]');
  // Strip sensitive key=value or JSON "password":"..." fields
  text = text.replace(
    /("?(?:password|oldPassword|newPassword|currentPassword|otp|otp_hash|token|secret|setupSecret|recoverySecret|recoveryCode|api[-_]?key)"?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;}\]]+)/gi,
    '$1"[REDACTED]"'
  );
  // Strip standalone 6-digit OTP patterns when preceded by otp/code keywords
  text = text.replace(/\b(otp|verification\s+code|code)\s*[:=#]?\s*\d{6}\b/gi, '$1 [REDACTED_OTP]');

  return text.slice(0, maxLen);
}

export function maskEmailForDisplay(emailRaw: string): string {
  const email = String(emailRaw || '').trim().toLowerCase();
  const atIdx = email.indexOf('@');
  if (atIdx <= 0) return '';
  const local = email.slice(0, atIdx);
  const domain = email.slice(atIdx + 1);
  if (!domain) return '';
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  if (maxLen <= 16) return text.slice(0, maxLen);
  return `${text.slice(0, maxLen - 15)}\n...(truncated)`;
}

export function isValidDiscordWebhookUrl(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > 500) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    const validHost =
      host === 'discord.com' ||
      host === 'discordapp.com' ||
      host === 'canary.discord.com' ||
      host === 'ptb.discord.com';
    return validHost && parsed.pathname.startsWith('/api/webhooks/');
  } catch {
    return false;
  }
}

export function getWatchdogAlertRecipientEmail(env: WorkerEnv): string {
  const alertEmail = (env.ADMIN_ALERT_EMAIL ?? '').trim();
  if (alertEmail) return alertEmail;
  return (env.BREVO_FROM_EMAIL ?? '').trim();
}

// ---------- ROUTE CLASSIFICATION & NORMALIZATION ----------

/**
 * Excludes Watchdog and external-integration / heavy backup export routes from API latency
 * tracking so slow third-party calls never inflate storefront or admin speed averages.
 */
export function shouldExcludeFromApiLatency(rawPath: string): boolean {
  const path = String(rawPath || '').split('?')[0].trim();
  if (path === '/api/telemetry/beacon' || path === '/api/health') return true;
  if (path.startsWith('/api/admin/watchdog')) return true;
  if (path === '/api/admin/backup/send' || path === '/api/admin/backup/full') return true;
  return false;
}

export function isAdminApiPath(rawPath: string): boolean {
  const path = String(rawPath || '').split('?')[0].trim();
  return path === '/api/admin' || path.startsWith('/api/admin/');
}

const KNOWN_ID_RESOURCES = new Set([
  'products',
  'orders',
  'riders',
  'customers',
  'expenses',
  'refunds',
  'purchases',
  'credits',
  'owner-loans',
  'capital',
  'staff',
  'reviews',
  'bank-transfers',
  'channel-sales',
  'suppliers',
  'khata-parties',
  'parties',
  'cashbook',
  'settlements',
  'rider-settlements',
  'partners',
  'friday-hisab',
]);

const STATIC_SUBACTIONS = new Set([
  'image',
  'track',
  'archive',
  'complete-delivery',
  'failed-delivery',
  'repay',
  'vasooli',
  'settle',
  'pay',
  'config',
  'send',
  'full',
  'summary',
  'live',
  'attendance',
  'reset',
  'verify',
  'status',
  'cancel',
  'uncancel',
]);

function looksLikeDynamicSegment(seg: string): boolean {
  if (!seg) return false;
  if (/^\d+$/.test(seg)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) return true;
  if (/^[0-9a-f]{12,}$/i.test(seg)) return true;
  if (/^(ord|exp|ref|cc|pur|cap|ln|cust|rid|sec|rev|cb|bt|cs|sup|stf|set|tk)[_-][A-Za-z0-9_-]{3,}$/i.test(seg)) {
    return true;
  }
  if (/^TK-\d{4}-\d{4,}$/i.test(seg)) return true;
  // Long opaque token-like segment
  if (seg.length >= 20 && /[0-9]/.test(seg)) return true;
  return false;
}

/**
 * Normalizes an API request method + path into a clean cardinality-safe route template
 * with dynamic IDs, order numbers, and tokens stripped (e.g. "PATCH /api/admin/orders/:id").
 */
export function normalizeEndpointRoute(method: string, rawPath: string): string {
  const cleanMethod = String(method || 'GET').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 10) || 'GET';
  const cleanPath = String(rawPath || '/').split('?')[0].replace(/\/+/g, '/').replace(/\/$/, '') || '/';
  const segments = cleanPath.split('/').filter(Boolean);
  const out: string[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const prev = i > 0 ? segments[i - 1] : '';
    const isAfterKnownResource = KNOWN_ID_RESOURCES.has(prev) && !STATIC_SUBACTIONS.has(seg);

    if (isAfterKnownResource || looksLikeDynamicSegment(seg)) {
      out.push(':id');
    } else {
      out.push(seg.slice(0, 40));
    }
  }

  return `${cleanMethod} /${out.join('/')}`.slice(0, 100);
}

function cleanDisplayUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const pathPart = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/$/, '');
    return `${parsed.host}${pathPart}`.slice(0, 100);
  } catch {
    return trimmed.replace(/^https?:\/\//i, '').replace(/\/$/, '').slice(0, 100);
  }
}

// ---------- TELEMETRY BEACON & BUFFERED API LATENCY / 429 TRACKING ----------

export async function recordTelemetryBeacon(
  env: WorkerEnv,
  request: Request,
  clientIp: string,
  payload: { loadTimeMs?: unknown; viewedProductIds?: unknown }
): Promise<void> {
  const dateKey = getTodayDateKey();
  const ua = (request.headers.get('user-agent') || 'unknown').slice(0, 180);
  // Daily rotating salted hash of IP + User-Agent — raw IP and User-Agent are NEVER stored
  const secretSeed = (env.SESSION_SECRET || 'tokra-daily-telemetry-salt').slice(0, 32);
  const visitorHash = (
    await sha256HexString(`tokra_vis_v1::${dateKey}::${secretSeed}::${clientIp}::${ua}`)
  ).slice(0, 32);

  let validLoadMs = 0;
  let loadSamplesDelta = 0;
  if (typeof payload.loadTimeMs === 'number' && Number.isFinite(payload.loadTimeMs)) {
    const rounded = Math.round(payload.loadTimeMs);
    if (rounded > 0 && rounded <= 60_000) {
      validLoadMs = rounded;
      loadSamplesDelta = 1;
    }
  }

  const uniqueViewedIds: string[] = [];
  if (Array.isArray(payload.viewedProductIds)) {
    const seen = new Set<string>();
    for (const rawId of payload.viewedProductIds) {
      if (typeof rawId !== 'string') continue;
      const cleanId = rawId.trim();
      if (!PRODUCT_ID_SAFE_RE.test(cleanId) || seen.has(cleanId)) continue;
      seen.add(cleanId);
      uniqueViewedIds.push(cleanId);
      if (uniqueViewedIds.length >= 25) break;
    }
  }

  try {
    const visRes = await env.DB.prepare(
      "INSERT OR IGNORE INTO daily_visitor_hashes (date_key, visitor_hash, created_at) VALUES (?, ?, datetime('now'))"
    )
      .bind(dateKey, visitorHash)
      .run();
    const isNewUnique = Number(visRes.meta?.changes ?? 0) > 0 ? 1 : 0;

    let nextTopItemsJson: string | null = null;
    if (uniqueViewedIds.length > 0) {
      const existingRow = await env.DB.prepare(
        'SELECT top_items_json FROM daily_site_metrics WHERE date_key = ? LIMIT 1'
      )
        .bind(dateKey)
        .first<{ top_items_json?: string }>();
      let countsMap: Record<string, number> = {};
      if (existingRow?.top_items_json) {
        try {
          const parsed = JSON.parse(existingRow.top_items_json) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            for (const [k, v] of Object.entries(parsed)) {
              if (PRODUCT_ID_SAFE_RE.test(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) {
                countsMap[k] = Math.floor(v);
              }
            }
          }
        } catch {
          countsMap = {};
        }
      }
      for (const pid of uniqueViewedIds) {
        countsMap[pid] = (countsMap[pid] ?? 0) + 1;
      }
      const entries = Object.entries(countsMap)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 80);
      nextTopItemsJson = JSON.stringify(Object.fromEntries(entries));
    }

    if (nextTopItemsJson !== null) {
      await env.DB.prepare(
        `INSERT INTO daily_site_metrics (
           date_key, unique_visitors, page_views, load_time_sum_ms, load_time_samples, top_items_json, updated_at
         ) VALUES (?, ?, 1, ?, ?, ?, datetime('now'))
         ON CONFLICT(date_key) DO UPDATE SET
           unique_visitors = daily_site_metrics.unique_visitors + excluded.unique_visitors,
           page_views = daily_site_metrics.page_views + 1,
           load_time_sum_ms = daily_site_metrics.load_time_sum_ms + excluded.load_time_sum_ms,
           load_time_samples = daily_site_metrics.load_time_samples + excluded.load_time_samples,
           top_items_json = excluded.top_items_json,
           updated_at = datetime('now')`
      )
        .bind(dateKey, isNewUnique, validLoadMs, loadSamplesDelta, nextTopItemsJson)
        .run();
    } else {
      await env.DB.prepare(
        `INSERT INTO daily_site_metrics (
           date_key, unique_visitors, page_views, load_time_sum_ms, load_time_samples, updated_at
         ) VALUES (?, ?, 1, ?, ?, datetime('now'))
         ON CONFLICT(date_key) DO UPDATE SET
           unique_visitors = daily_site_metrics.unique_visitors + excluded.unique_visitors,
           page_views = daily_site_metrics.page_views + 1,
           load_time_sum_ms = daily_site_metrics.load_time_sum_ms + excluded.load_time_sum_ms,
           load_time_samples = daily_site_metrics.load_time_samples + excluded.load_time_samples,
           updated_at = datetime('now')`
      )
        .bind(dateKey, isNewUnique, validLoadMs, loadSamplesDelta)
        .run();
    }
  } catch (err) {
    console.error('[Tokra Watchdog] Beacon write skipped:', err instanceof Error ? err.message : String(err));
  }
}

function parseEndpointPerfMap(rawJson: unknown): Record<string, EndpointPerfEntry> {
  const out: Record<string, EndpointPerfEntry> = {};
  if (!rawJson) return out;
  try {
    const parsed = JSON.parse(String(rawJson)) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return out;
    for (const [route, val] of Object.entries(parsed)) {
      if (!val || typeof val !== 'object') continue;
      const obj = val as Record<string, unknown>;
      const sumMs = Number(obj.sumMs ?? obj.s ?? 0);
      const count = Number(obj.count ?? obj.c ?? 0);
      const maxMs = Number(obj.maxMs ?? obj.m ?? 0);
      const scope = obj.scope === 'admin' || obj.sc === 'a' ? 'admin' : 'storefront';
      if (Number.isFinite(sumMs) && Number.isFinite(count) && count > 0) {
        out[route.slice(0, 100)] = {
          sumMs: Math.max(0, Math.round(sumMs)),
          count: Math.max(1, Math.floor(count)),
          maxMs: Number.isFinite(maxMs) ? Math.max(0, Math.round(maxMs)) : 0,
          scope,
        };
      }
    }
  } catch {
    // ignore malformed json
  }
  return out;
}

export async function flushApiPerfBuffer(db: D1DatabaseLike): Promise<void> {
  const buf = apiPerfBufferByDb.get(db);
  if (!buf || buf.flushing) return;
  if (buf.apiSamples === 0 && buf.rateLimitBlocks === 0 && buf.endpoints.size === 0) return;

  const dateKey = buf.dateKey;
  const sumMs = buf.apiTimeSumMs;
  const samples = buf.apiSamples;
  const sfSumMs = buf.storefrontApiTimeSumMs;
  const sfSamples = buf.storefrontApiSamples;
  const admSumMs = buf.adminApiTimeSumMs;
  const admSamples = buf.adminApiSamples;
  const maxMs = buf.apiMaxMs;
  const blocks = buf.rateLimitBlocks;
  const pendingEndpoints = new Map(buf.endpoints);

  buf.apiTimeSumMs = 0;
  buf.apiSamples = 0;
  buf.storefrontApiTimeSumMs = 0;
  buf.storefrontApiSamples = 0;
  buf.adminApiTimeSumMs = 0;
  buf.adminApiSamples = 0;
  buf.apiMaxMs = 0;
  buf.rateLimitBlocks = 0;
  buf.endpoints.clear();
  buf.lastFlushAtMs = Date.now();
  buf.flushing = true;

  try {
    let mergedEndpointsJson: string | null = null;
    if (pendingEndpoints.size > 0) {
      const existingRow = await db
        .prepare('SELECT endpoint_perf_json FROM daily_site_metrics WHERE date_key = ? LIMIT 1')
        .bind(dateKey)
        .first<{ endpoint_perf_json?: string }>();
      const merged = parseEndpointPerfMap(existingRow?.endpoint_perf_json);
      for (const [route, delta] of pendingEndpoints.entries()) {
        const prev = merged[route];
        if (prev) {
          prev.sumMs += delta.sumMs;
          prev.count += delta.count;
          prev.maxMs = Math.max(prev.maxMs, delta.maxMs);
          prev.scope = delta.scope;
        } else {
          merged[route] = { ...delta };
        }
      }
      // Keep top 40 endpoints (prioritizing slowest average and highest traffic) so D1 row stays tiny
      const compactEntries = Object.entries(merged)
        .sort((a, b) => b[1].sumMs / b[1].count - a[1].sumMs / a[1].count || b[1].count - a[1].count)
        .slice(0, 40)
        .map(([k, v]) => [k, { s: v.sumMs, c: v.count, m: v.maxMs, sc: v.scope === 'admin' ? 'a' : 'f' }]);
      mergedEndpointsJson = JSON.stringify(Object.fromEntries(compactEntries));
    }

    if (mergedEndpointsJson !== null) {
      await db
        .prepare(
          `INSERT INTO daily_site_metrics (
             date_key, api_time_sum_ms, api_samples,
             storefront_api_time_sum_ms, storefront_api_samples,
             admin_api_time_sum_ms, admin_api_samples,
             api_max_ms, endpoint_perf_json, rate_limit_blocks, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(date_key) DO UPDATE SET
             api_time_sum_ms = daily_site_metrics.api_time_sum_ms + excluded.api_time_sum_ms,
             api_samples = daily_site_metrics.api_samples + excluded.api_samples,
             storefront_api_time_sum_ms = daily_site_metrics.storefront_api_time_sum_ms + excluded.storefront_api_time_sum_ms,
             storefront_api_samples = daily_site_metrics.storefront_api_samples + excluded.storefront_api_samples,
             admin_api_time_sum_ms = daily_site_metrics.admin_api_time_sum_ms + excluded.admin_api_time_sum_ms,
             admin_api_samples = daily_site_metrics.admin_api_samples + excluded.admin_api_samples,
             api_max_ms = MAX(daily_site_metrics.api_max_ms, excluded.api_max_ms),
             endpoint_perf_json = excluded.endpoint_perf_json,
             rate_limit_blocks = daily_site_metrics.rate_limit_blocks + excluded.rate_limit_blocks,
             updated_at = datetime('now')`
        )
        .bind(
          dateKey,
          sumMs,
          samples,
          sfSumMs,
          sfSamples,
          admSumMs,
          admSamples,
          maxMs,
          mergedEndpointsJson,
          blocks
        )
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO daily_site_metrics (
             date_key, api_time_sum_ms, api_samples,
             storefront_api_time_sum_ms, storefront_api_samples,
             admin_api_time_sum_ms, admin_api_samples,
             api_max_ms, rate_limit_blocks, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(date_key) DO UPDATE SET
             api_time_sum_ms = daily_site_metrics.api_time_sum_ms + excluded.api_time_sum_ms,
             api_samples = daily_site_metrics.api_samples + excluded.api_samples,
             storefront_api_time_sum_ms = daily_site_metrics.storefront_api_time_sum_ms + excluded.storefront_api_time_sum_ms,
             storefront_api_samples = daily_site_metrics.storefront_api_samples + excluded.storefront_api_samples,
             admin_api_time_sum_ms = daily_site_metrics.admin_api_time_sum_ms + excluded.admin_api_time_sum_ms,
             admin_api_samples = daily_site_metrics.admin_api_samples + excluded.admin_api_samples,
             api_max_ms = MAX(daily_site_metrics.api_max_ms, excluded.api_max_ms),
             rate_limit_blocks = daily_site_metrics.rate_limit_blocks + excluded.rate_limit_blocks,
             updated_at = datetime('now')`
        )
        .bind(dateKey, sumMs, samples, sfSumMs, sfSamples, admSumMs, admSamples, maxMs, blocks)
        .run();
    }
  } catch {
    // Non-fatal telemetry flush
  } finally {
    buf.flushing = false;
  }
}

export function recordApiRequestMetrics(
  db: D1DatabaseLike,
  opts: {
    method: string;
    path: string;
    elapsedMs: number;
    statusCode: number;
  },
  ctx?: { waitUntil(promise: Promise<unknown>): void }
): void {
  const excludedFromLatency = shouldExcludeFromApiLatency(opts.path);
  const isRateLimited = opts.statusCode === 429;
  if (excludedFromLatency && !isRateLimited) return;

  const today = getTodayDateKey();
  const now = Date.now();
  let buf = apiPerfBufferByDb.get(db);

  if (!buf) {
    buf = {
      dateKey: today,
      apiTimeSumMs: 0,
      apiSamples: 0,
      storefrontApiTimeSumMs: 0,
      storefrontApiSamples: 0,
      adminApiTimeSumMs: 0,
      adminApiSamples: 0,
      apiMaxMs: 0,
      rateLimitBlocks: 0,
      endpoints: new Map(),
      lastFlushAtMs: 0,
      flushing: false,
    };
    apiPerfBufferByDb.set(db, buf);
  } else if (buf.dateKey !== today) {
    const prevFlush = flushApiPerfBuffer(db);
    if (ctx?.waitUntil) ctx.waitUntil(prevFlush);
    buf.dateKey = today;
  }

  if (!excludedFromLatency) {
    const clampedMs = Math.max(0, Math.min(30_000, Math.round(opts.elapsedMs)));
    const adminRoute = isAdminApiPath(opts.path);
    const scope: 'storefront' | 'admin' = adminRoute ? 'admin' : 'storefront';

    buf.apiTimeSumMs += clampedMs;
    buf.apiSamples += 1;
    if (adminRoute) {
      buf.adminApiTimeSumMs += clampedMs;
      buf.adminApiSamples += 1;
    } else {
      buf.storefrontApiTimeSumMs += clampedMs;
      buf.storefrontApiSamples += 1;
    }
    if (clampedMs > buf.apiMaxMs) {
      buf.apiMaxMs = clampedMs;
    }

    const normalizedRoute = normalizeEndpointRoute(opts.method, opts.path);
    const ep = buf.endpoints.get(normalizedRoute);
    if (ep) {
      ep.sumMs += clampedMs;
      ep.count += 1;
      if (clampedMs > ep.maxMs) ep.maxMs = clampedMs;
    } else if (buf.endpoints.size < 60) {
      buf.endpoints.set(normalizedRoute, { sumMs: clampedMs, count: 1, maxMs: clampedMs, scope });
    }
  }

  if (isRateLimited) {
    buf.rateLimitBlocks += 1;
  }

  if (now - buf.lastFlushAtMs >= API_PERF_FLUSH_INTERVAL_MS || buf.apiSamples >= 25) {
    const flushPromise = flushApiPerfBuffer(db);
    if (ctx?.waitUntil) {
      ctx.waitUntil(flushPromise);
    }
  }
}

export async function recordRateLimitBlockEvent(
  env: WorkerEnv,
  input: {
    method: string;
    path: string;
    ip: string;
    geo: string;
    message?: string;
  },
  ctx?: { waitUntil(promise: Promise<unknown>): void }
): Promise<void> {
  const now = Date.now();
  if (now - rateLimitLogWindow.windowStartMs >= 60_000) {
    rateLimitLogWindow.windowStartMs = now;
    rateLimitLogWindow.count = 0;
  }
  if (rateLimitLogWindow.count >= RATE_LIMIT_EVENT_MAX_PER_MIN) return;
  rateLimitLogWindow.count += 1;

  const normalizedRoute = normalizeEndpointRoute(input.method, input.path);
  const shortMsg = sanitizeSecurityText(input.message || 'Too many requests — rate limit triggered', 160);
  await recordSecurityAuditEvent(
    env,
    {
      eventType: 'rate_limit_block',
      ip: input.ip,
      geo: input.geo,
      details: `${normalizedRoute} — ${shortMsg}`,
    },
    ctx
  );
}

// ---------- SECURITY AUDIT EVENTS & INSTANT EMERGENCY ALERTS ----------

async function tryAcquireEmergencyAlertSlot(
  db: D1DatabaseLike,
  alertType: string,
  cooldownMs: number = EMERGENCY_ALERT_COOLDOWN_MS
): Promise<boolean> {
  const nowMs = Date.now();
  const cutoffMs = nowMs - cooldownMs;
  try {
    const res = await db
      .prepare(
        `INSERT INTO watchdog_alert_state (alert_type, last_sent_at_ms, updated_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(alert_type) DO UPDATE SET
           last_sent_at_ms = excluded.last_sent_at_ms,
           updated_at = datetime('now')
         WHERE watchdog_alert_state.last_sent_at_ms <= ?`
      )
      .bind(alertType, nowMs, cutoffMs)
      .run();
    return Number(res.meta?.changes ?? 0) > 0;
  } catch {
    return false;
  }
}

async function sendBrevoWatchdogEmail(
  env: WorkerEnv,
  subject: string,
  htmlContent: string,
  textContent: string
): Promise<{ sent: boolean; recipientMasked: string; error?: string }> {
  const brevoKey = (env.BREVO_API_KEY ?? '').trim();
  const fromEmail = (env.BREVO_FROM_EMAIL ?? '').trim();
  const fromName = (env.BREVO_FROM_NAME ?? '').trim() || 'Tokra Watchdog';
  const toEmail = getWatchdogAlertRecipientEmail(env);
  const recipientMasked = maskEmailForDisplay(toEmail);

  if (!brevoKey || !fromEmail || !toEmail) {
    return {
      sent: false,
      recipientMasked,
      error: 'Brevo email credentials or recipient email not configured.',
    };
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
        to: [{ email: toEmail }],
        subject,
        htmlContent,
        textContent,
      }),
      signal: getExternalTimeoutSignal(),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error(`[Tokra Watchdog] Brevo email HTTP ${res.status}: ${sanitizeSecurityText(errBody, 240)}`);
      return { sent: false, recipientMasked, error: `Brevo returned HTTP ${res.status}` };
    }
    return { sent: true, recipientMasked };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[Tokra Watchdog] Brevo email network error: ${sanitizeSecurityText(msg, 200)}`);
    return { sent: false, recipientMasked, error: 'Brevo network or timeout error' };
  }
}

export interface DiscordEmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface DiscordEmbedPayload {
  title: string;
  description?: string;
  color: number;
  fields: DiscordEmbedField[];
  footer?: { text: string };
  timestamp?: string;
}

async function sendDiscordWebhookPayload(
  env: WorkerEnv,
  payload: { content?: string; embeds?: DiscordEmbedPayload[] }
): Promise<{ configured: boolean; sent: boolean; error?: string }> {
  const rawUrl = (env.DISCORD_WEBHOOK_URL ?? '').trim();
  if (!rawUrl) {
    return { configured: false, sent: false };
  }
  if (!isValidDiscordWebhookUrl(rawUrl)) {
    console.error('[Tokra Watchdog] Invalid DISCORD_WEBHOOK_URL configured (must be https://discord.com/api/webhooks/...).');
    return { configured: true, sent: false, error: 'Invalid Discord Webhook URL format' };
  }

  try {
    const res = await fetch(rawUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: getExternalTimeoutSignal(),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error(`[Tokra Watchdog] Discord webhook HTTP ${res.status}: ${sanitizeSecurityText(errBody, 200)}`);
      return { configured: true, sent: false, error: `Discord returned HTTP ${res.status}` };
    }
    return { configured: true, sent: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[Tokra Watchdog] Discord webhook network error: ${sanitizeSecurityText(msg, 200)}`);
    return { configured: true, sent: false, error: 'Discord network or timeout error' };
  }
}

async function dispatchEmergencyAlert(
  env: WorkerEnv,
  alertKind: 'admin_lockout' | 'server_500_spike',
  context: { username: string; ip: string; geo: string; details: string; recentCount?: number }
): Promise<void> {
  const allowed = await tryAcquireEmergencyAlertSlot(env.DB, alertKind, EMERGENCY_ALERT_COOLDOWN_MS);
  if (!allowed) return;

  const now = new Date();
  const nowPkt = formatNowPktDateTime(now);
  const safeUser = sanitizeSecurityText(context.username, 60) || 'N/A';
  const safeIp = sanitizeSecurityText(context.ip, 64) || 'Unknown';
  const safeGeo = sanitizeSecurityText(context.geo, 80) || 'Unknown';
  const safeDetails = sanitizeSecurityText(context.details, 220) || 'N/A';

  const isLockout = alertKind === 'admin_lockout';
  const subject = isLockout
    ? `[TOKRA SECURITY ALERT] Admin Account Lockout (${safeIp})`
    : `[TOKRA SERVER ALERT] ${context.recentCount ?? 5}+ Server 500 Errors in 10 Minutes`;

  const textLines = [
    isLockout
      ? 'TOKRA EMERGENCY SECURITY ALERT — ADMIN ACCOUNT LOCKOUT'
      : 'TOKRA EMERGENCY SERVER HEALTH ALERT — HTTP 500 SPIKE',
    `Time (PKT): ${nowPkt}`,
    isLockout ? `Target Username: ${safeUser}` : `500 Errors in Last 10 Min: ${context.recentCount ?? 5}`,
    `Client IP: ${safeIp}`,
    `Location: ${safeGeo}`,
    `Details: ${safeDetails}`,
    '',
    'Alerts of this type are throttled to at most 1 every 30 minutes.',
  ];
  const textContent = textLines.join('\n');

  const htmlContent = `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:600px;margin:0 auto;color:#1E2420;background:#F8F6F0;padding:18px;border:1px solid #E4DFD3;border-radius:12px;">
      <div style="padding:4px 4px 14px;border-bottom:1px solid #E4DFD3;display:flex;align-items:center;gap:10px;">
        <img src="https://tokra.arifwala.workers.dev/tokra-icon.png" alt="Tokra" width="36" height="36" style="width:36px;height:36px;object-fit:contain;vertical-align:middle;" />
        <span style="font-size:16px;font-weight:800;color:#1E2420;vertical-align:middle;">Tokra &middot; <span style="color:#2E7D32;">Fresh &amp; Clean</span></span>
      </div>
      <div style="margin-top:14px;background:#A63A3A;color:#F8F6F0;padding:16px 20px;border-radius:10px 10px 0 0;">
        <h2 style="margin:0;font-size:17px;">${escapeHtml(subject)}</h2>
        <p style="margin:4px 0 0;font-size:12px;opacity:0.9;">${escapeHtml(nowPkt)}</p>
      </div>
      <div style="border:1px solid #E4DFD3;border-top:none;padding:16px 20px;border-radius:0 0 10px 10px;background:#F9EFEF;">
        <p style="margin:6px 0;font-size:13px;color:#1E2420;"><strong>Event:</strong> ${
          isLockout ? 'Admin Brute-Force Lockout Triggered' : `${context.recentCount ?? 5} Server 500 Errors within 10 Minutes`
        }</p>
        ${isLockout ? `<p style="margin:6px 0;font-size:13px;color:#1E2420;"><strong>Username:</strong> ${escapeHtml(safeUser)}</p>` : ''}
        <p style="margin:6px 0;font-size:13px;color:#1E2420;"><strong>IP Address:</strong> ${escapeHtml(safeIp)}</p>
        <p style="margin:6px 0;font-size:13px;color:#1E2420;"><strong>Geo Location:</strong> ${escapeHtml(safeGeo)}</p>
        <p style="margin:6px 0;font-size:13px;color:#1E2420;"><strong>Details:</strong> ${escapeHtml(safeDetails)}</p>
        <p style="margin:12px 0 0;font-size:11px;color:#A63A3A;">Throttled to max 1 alert per 30 minutes per event type.</p>
      </div>
    </div>
  `;

  const discordEmbed: DiscordEmbedPayload = {
    title: truncateText(subject, 250),
    description: `Time: **${nowPkt}**`,
    color: 0xdc2626,
    fields: [
      {
        name: isLockout ? 'Target Username' : '500 Errors (Last 10m)',
        value: isLockout ? `\`${safeUser}\`` : `\`${context.recentCount ?? 5}\``,
        inline: true,
      },
      {
        name: 'IP & Location',
        value: `\`${safeIp}\` (${safeGeo})`,
        inline: true,
      },
      {
        name: 'Details',
        value: truncateText(safeDetails, 500),
      },
    ],
    footer: { text: 'Tokra Emergency Watchdog · Throttled to 1 per 30 min' },
    timestamp: now.toISOString(),
  };

  await Promise.allSettled([
    sendBrevoWatchdogEmail(env, subject, htmlContent, textContent),
    sendDiscordWebhookPayload(env, { embeds: [discordEmbed] }),
  ]);
}

export async function recordSecurityAuditEvent(
  env: WorkerEnv,
  input: {
    eventType: SecurityAuditEventType;
    username?: string;
    ip?: string;
    geo?: string;
    details?: string;
  },
  ctx?: { waitUntil(promise: Promise<unknown>): void }
): Promise<void> {
  const dateKey = getTodayDateKey();
  const id = `sec_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
  const safeUsername = sanitizeSecurityText(input.username || '', 80);
  const safeIp = sanitizeSecurityText(input.ip || '', 64);
  const safeGeo = sanitizeSecurityText(input.geo || 'Unknown', 80);
  const safeDetails = sanitizeSecurityText(input.details || '', 280);

  const runWork = async () => {
    try {
      const stmts = [
        env.DB.prepare(
          `INSERT INTO security_audit_events (
             id, created_at, date_key, event_type, username, ip, geo, details
           ) VALUES (?, datetime('now'), ?, ?, ?, ?, ?, ?)`
        ).bind(id, dateKey, input.eventType, safeUsername, safeIp, safeGeo, safeDetails),
      ];

      if (input.eventType === 'server_500') {
        stmts.push(
          env.DB.prepare(
            `INSERT INTO daily_site_metrics (date_key, server_500_count, updated_at)
             VALUES (?, 1, datetime('now'))
             ON CONFLICT(date_key) DO UPDATE SET
               server_500_count = daily_site_metrics.server_500_count + 1,
               updated_at = datetime('now')`
          ).bind(dateKey)
        );
      }

      await env.DB.batch(stmts);

      if (input.eventType === 'admin_lockout') {
        await dispatchEmergencyAlert(env, 'admin_lockout', {
          username: safeUsername,
          ip: safeIp,
          geo: safeGeo,
          details: safeDetails || 'Admin login/recovery rate limit exceeded',
        });
      } else if (input.eventType === 'server_500') {
        const spikeRow = await env.DB.prepare(
          `SELECT COUNT(*) AS cnt FROM security_audit_events
           WHERE event_type = 'server_500' AND created_at >= datetime('now', '-10 minutes')`
        ).first<{ cnt?: number }>();
        const recentCount = Number(spikeRow?.cnt ?? 0);
        if (recentCount >= 5) {
          await dispatchEmergencyAlert(env, 'server_500_spike', {
            username: '',
            ip: safeIp,
            geo: safeGeo,
            details: safeDetails || 'Unhandled HTTP 500 spike',
            recentCount,
          });
        }
      }
    } catch (err) {
      console.error('[Tokra Watchdog] Security audit write failed:', err instanceof Error ? err.message : String(err));
    }
  };

  if (ctx?.waitUntil) {
    ctx.waitUntil(runWork());
  } else {
    await runWork();
  }
}

export async function pruneWatchdogTables(db: D1DatabaseLike): Promise<void> {
  const today = getTodayDateKey();
  const visitorCutoff = shiftPktDateKey(today, -2); // Prune daily_visitor_hashes > 2 days old
  const securityCutoff = shiftPktDateKey(today, -14); // Prune security_audit_events > 14 days old
  try {
    await db.prepare('DELETE FROM daily_visitor_hashes WHERE date_key < ?').bind(visitorCutoff).run();
  } catch (err) {
    console.error('[Tokra Watchdog] daily_visitor_hashes cleanup error:', err);
  }
  try {
    await db.prepare('DELETE FROM security_audit_events WHERE date_key < ?').bind(securityCutoff).run();
  } catch (err) {
    console.error('[Tokra Watchdog] security_audit_events cleanup error:', err);
  }
}

export async function clearWatchdogSecurityLogs(db: D1DatabaseLike): Promise<number> {
  const today = getTodayDateKey();
  await flushApiPerfBuffer(db);
  const delRes = await db
    .prepare(
      `DELETE FROM security_audit_events
       WHERE event_type IN ('admin_login_failed', 'admin_lockout', 'customer_lockout', 'rate_limit_block', 'server_500')`
    )
    .run();
  try {
    await db
      .prepare(
        `UPDATE daily_site_metrics
         SET server_500_count = 0, rate_limit_blocks = 0, updated_at = datetime('now')
         WHERE date_key = ?`
      )
      .bind(today)
      .run();
  } catch {
    // non-fatal
  }
  return Number(delRes.meta?.changes ?? 0);
}

// ---------- UPTIMEROBOT READ-ONLY INTEGRATION ----------

function formatUptimeRobotReason(reason?: { code?: string | number; detail?: string }): string {
  const code = String(reason?.code ?? '').trim();
  const detail = sanitizeSecurityText(reason?.detail ?? '', 100);
  const numericCode = Number(code);
  const isHttpStatus = code !== '' && Number.isInteger(numericCode) && numericCode >= 100 && numericCode <= 599;

  if (isHttpStatus) {
    if (detail && !detail.toLowerCase().includes(String(numericCode))) {
      return `HTTP ${numericCode} (${detail})`;
    }
    return detail ? (detail.toUpperCase().startsWith('HTTP') ? detail : `HTTP ${numericCode} — ${detail}`) : `HTTP ${numericCode}`;
  }
  if (detail && code && code !== '0' && !detail.includes(code)) {
    return `${detail} (Code ${code})`;
  }
  if (detail) return detail;
  if (code) return `Code ${code}`;
  return 'Downtime detected';
}

function emptyUptimeRobotSection(
  configured: boolean,
  overallStatus: UptimeRobotReportSection['overallStatus'],
  statusHeadline: string,
  error?: string
): UptimeRobotReportSection {
  return {
    configured,
    available: false,
    overallStatus,
    statusHeadline,
    monitorsTotal: 0,
    monitorsUp: 0,
    monitorsDown: 0,
    monitorsPaused: 0,
    uptime24hPercent: null,
    uptime7dPercent: null,
    uptime30dPercent: null,
    avgPingMs: null,
    monitors: [],
    downtimeIncidents24h: [],
    ...(error ? { error } : {}),
  };
}

export async function fetchUptimeRobotSection(
  env: WorkerEnv,
  todayKey: string,
  forceFresh = false
): Promise<UptimeRobotReportSection> {
  const apiKey = (env.UPTIMEROBOT_API_KEY ?? '').trim();
  if (!apiKey) {
    return emptyUptimeRobotSection(false, 'unconfigured', 'Not Configured');
  }

  const keyFingerprint = await sha256HexString(`ur::${apiKey}`);
  const nowMs = Date.now();
  if (
    !forceFresh &&
    uptimeRobotCache &&
    uptimeRobotCache.apiKeyHash === keyFingerprint &&
    uptimeRobotCache.expiresAtMs > nowMs
  ) {
    return uptimeRobotCache.section;
  }

  try {
    const form = new URLSearchParams();
    form.set('api_key', apiKey);
    form.set('format', 'json');
    form.set('custom_uptime_ratios', '1-7-30');
    form.set('response_times', '1');
    form.set('response_times_limit', '12');
    form.set('logs', '1');
    form.set('logs_limit', '10');

    const res = await fetch('https://api.uptimerobot.com/v2/getMonitors', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: getExternalTimeoutSignal(),
    });

    if (!res.ok) {
      return emptyUptimeRobotSection(
        true,
        'unavailable',
        'Temporarily Unavailable',
        `UptimeRobot HTTP ${res.status}`
      );
    }

    const data = (await res.json()) as {
      stat?: string;
      error?: { message?: string };
      monitors?: Array<{
        id?: number | string;
        friendly_name?: string;
        url?: string;
        status?: number;
        custom_uptime_ratio?: string;
        average_response_time?: string | number;
        response_times?: Array<{ datetime?: number; value?: number | string }>;
        logs?: Array<{
          type?: number;
          datetime?: number | string;
          duration?: number | string;
          reason?: { code?: string | number; detail?: string };
        }>;
      }>;
    };

    if (data?.stat !== 'ok' || !Array.isArray(data.monitors)) {
      return emptyUptimeRobotSection(
        true,
        'unavailable',
        'Temporarily Unavailable',
        sanitizeSecurityText(data?.error?.message || 'UptimeRobot API returned fail status', 120)
      );
    }

    const monitors: UptimeRobotMonitorSummary[] = [];
    const downtimeIncidents24h: UptimeRobotIncident[] = [];
    const cutoff24hMs = nowMs - 24 * 60 * 60 * 1000;

    let sum24h = 0;
    let count24h = 0;
    let sum7d = 0;
    let count7d = 0;
    let sum30d = 0;
    let count30d = 0;
    let sumPing = 0;
    let countPing = 0;
    let monitorsUp = 0;
    let monitorsDown = 0;
    let monitorsPaused = 0;

    for (const m of data.monitors) {
      const code = Number(m.status ?? -1);
      const status: UptimeRobotMonitorSummary['status'] =
        code === 2
          ? 'up'
          : code === 9
          ? 'down'
          : code === 8
          ? 'seems_down'
          : code === 0
          ? 'paused'
          : 'unknown';
      const statusLabel: UptimeRobotMonitorSummary['statusLabel'] =
        status === 'up'
          ? 'UP'
          : status === 'down' || status === 'seems_down'
          ? 'DOWN'
          : status === 'paused'
          ? 'PAUSED'
          : 'UNKNOWN';

      if (status === 'up') monitorsUp += 1;
      else if (status === 'down' || status === 'seems_down') monitorsDown += 1;
      else if (status === 'paused') monitorsPaused += 1;

      const ratioParts = String(m.custom_uptime_ratio ?? '')
        .split('-')
        .map((p) => Number(p.trim()));
      const uptime24h =
        ratioParts.length >= 1 && Number.isFinite(ratioParts[0]) ? Math.round(ratioParts[0] * 100) / 100 : null;
      const uptime7d =
        ratioParts.length >= 2 && Number.isFinite(ratioParts[1])
          ? Math.round(ratioParts[1] * 100) / 100
          : uptime24h;
      const uptime30d =
        ratioParts.length >= 3 && Number.isFinite(ratioParts[2])
          ? Math.round(ratioParts[2] * 100) / 100
          : uptime7d;

      if (uptime24h !== null) {
        sum24h += uptime24h;
        count24h += 1;
      }
      if (uptime7d !== null) {
        sum7d += uptime7d;
        count7d += 1;
      }
      if (uptime30d !== null) {
        sum30d += uptime30d;
        count30d += 1;
      }

      let latestResp: number | null = null;
      if (Array.isArray(m.response_times) && m.response_times.length > 0) {
        const sortedRt = [...m.response_times].sort((a, b) => Number(b.datetime ?? 0) - Number(a.datetime ?? 0));
        const firstVal = Number(sortedRt[0]?.value ?? 0);
        if (Number.isFinite(firstVal) && firstVal > 0) {
          latestResp = Math.round(firstVal);
        }
      }

      let avgResp: number | null = null;
      const directAvg = Number(m.average_response_time ?? 0);
      if (Number.isFinite(directAvg) && directAvg > 0) {
        avgResp = Math.round(directAvg);
      } else if (Array.isArray(m.response_times) && m.response_times.length > 0) {
        const vals = m.response_times
          .map((rt) => Number(rt.value ?? 0))
          .filter((v) => Number.isFinite(v) && v > 0);
        if (vals.length > 0) {
          avgResp = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
        }
      }
      if (avgResp !== null) {
        sumPing += avgResp;
        countPing += 1;
      }

      const monitorId = String(m.id ?? '');
      const friendlyName = String(m.friendly_name || 'Tokra Monitor').slice(0, 80);
      const fullUrl = String(m.url || '').slice(0, 160);
      monitors.push({
        id: monitorId,
        friendlyName,
        url: fullUrl,
        displayUrl: cleanDisplayUrl(fullUrl),
        status,
        statusLabel,
        uptime24hPercent: uptime24h,
        uptime7dPercent: uptime7d,
        uptime30dPercent: uptime30d,
        avgResponseTimeMs: avgResp,
        latestResponseTimeMs: latestResp,
      });

      const isCurrentlyDown = status === 'down' || status === 'seems_down';
      let addedIncidentForMonitor = false;
      let latestDownLog: { epochMs: number; durationSec: number; reason: string } | null = null;

      if (Array.isArray(m.logs)) {
        for (const lg of m.logs) {
          // In UptimeRobot v2, log type 1 = Down
          if (Number(lg.type) !== 1) continue;
          const rawTs = lg.datetime;
          const epochMs =
            typeof rawTs === 'number'
              ? rawTs < 1e12
                ? rawTs * 1000
                : rawTs
              : Number.isFinite(Number(rawTs)) && Number(rawTs) > 0
              ? Number(rawTs) < 1e12
                ? Number(rawTs) * 1000
                : Number(rawTs)
              : Date.parse(String(rawTs || ''));
          if (!Number.isFinite(epochMs)) continue;

          const durationSec = Math.max(0, Math.round(Number(lg.duration ?? 0)));
          const reason = formatUptimeRobotReason(lg.reason);
          if (!latestDownLog || epochMs > latestDownLog.epochMs) {
            latestDownLog = { epochMs, durationSec, reason };
          }

          const dt = new Date(epochMs);
          if (epochMs < cutoff24hMs && getTodayDateKey(dt) !== todayKey) continue;

          addedIncidentForMonitor = true;
          downtimeIncidents24h.push({
            monitorId,
            monitorName: friendlyName,
            startedAtIso: dt.toISOString(),
            startedAtPkt: formatNowPktDateTime(dt),
            durationSec,
            durationLabel: formatDurationCompact(durationSec, isCurrentlyDown),
            reason,
          });
        }
      }

      // If monitor is currently DOWN but its start log was >24h ago (ongoing outage), still surface it clearly
      if (isCurrentlyDown && !addedIncidentForMonitor) {
        if (latestDownLog) {
          const dt = new Date(latestDownLog.epochMs);
          const ongoingSec = Math.max(latestDownLog.durationSec, Math.round((nowMs - latestDownLog.epochMs) / 1000));
          downtimeIncidents24h.push({
            monitorId,
            monitorName: friendlyName,
            startedAtIso: dt.toISOString(),
            startedAtPkt: formatNowPktDateTime(dt),
            durationSec: ongoingSec,
            durationLabel: `${formatDurationCompact(ongoingSec, true)} (ongoing)`,
            reason: latestDownLog.reason,
          });
        } else {
          const nowDt = new Date(nowMs);
          downtimeIncidents24h.push({
            monitorId,
            monitorName: friendlyName,
            startedAtIso: nowDt.toISOString(),
            startedAtPkt: formatNowPktDateTime(nowDt),
            durationSec: 0,
            durationLabel: 'Ongoing',
            reason: 'Monitor currently reporting DOWN',
          });
        }
      }
    }

    downtimeIncidents24h.sort((a, b) => b.startedAtIso.localeCompare(a.startedAtIso));
    // Sort monitors so DOWN ones always surface first
    monitors.sort((a, b) => {
      const rank = (s: UptimeRobotMonitorSummary['statusLabel']) =>
        s === 'DOWN' ? 0 : s === 'PAUSED' ? 1 : s === 'UNKNOWN' ? 2 : 3;
      return rank(a.statusLabel) - rank(b.statusLabel) || a.friendlyName.localeCompare(b.friendlyName);
    });

    const monitorsTotal = monitors.length;
    const overallStatus: UptimeRobotReportSection['overallStatus'] =
      monitorsTotal === 0
        ? 'unavailable'
        : monitorsDown > 0
        ? 'down'
        : monitorsPaused === monitorsTotal
        ? 'paused'
        : monitorsPaused > 0 || downtimeIncidents24h.length > 0
        ? 'degraded'
        : 'up';

    let statusHeadline = 'No Monitors Found';
    if (monitorsTotal > 0) {
      if (monitorsDown > 0) {
        statusHeadline = `${monitorsDown} of ${monitorsTotal} ${monitorsTotal === 1 ? 'Monitor' : 'Monitors'} DOWN`;
      } else if (monitorsPaused === monitorsTotal) {
        statusHeadline = `All ${monitorsTotal} ${monitorsTotal === 1 ? 'Monitor' : 'Monitors'} Paused`;
      } else if (monitorsPaused > 0) {
        statusHeadline = `${monitorsUp} of ${monitorsTotal} Monitors UP (${monitorsPaused} Paused)`;
      } else {
        statusHeadline =
          monitorsTotal === 1 ? '1 Monitor UP' : `All ${monitorsTotal} Monitors UP`;
      }
    }

    const section: UptimeRobotReportSection = {
      configured: true,
      available: true,
      overallStatus,
      statusHeadline,
      monitorsTotal,
      monitorsUp,
      monitorsDown,
      monitorsPaused,
      uptime24hPercent: count24h > 0 ? Math.round((sum24h / count24h) * 100) / 100 : null,
      uptime7dPercent: count7d > 0 ? Math.round((sum7d / count7d) * 100) / 100 : null,
      uptime30dPercent: count30d > 0 ? Math.round((sum30d / count30d) * 100) / 100 : null,
      avgPingMs: countPing > 0 ? Math.round(sumPing / countPing) : null,
      monitors,
      downtimeIncidents24h,
    };

    uptimeRobotCache = {
      apiKeyHash: keyFingerprint,
      expiresAtMs: nowMs + UPTIMEROBOT_CACHE_TTL_MS,
      section,
    };
    return section;
  } catch (err) {
    console.error(
      '[Tokra Watchdog] UptimeRobot fetch error:',
      sanitizeSecurityText(err instanceof Error ? err.message : String(err), 160)
    );
    return emptyUptimeRobotSection(
      true,
      'unavailable',
      'Temporarily Unavailable',
      'UptimeRobot request failed or timed out'
    );
  }
}

// ---------- HEALTH VERDICT & ERROR EVENT PARSER ----------

function computeHealthVerdict(input: {
  uptimeRobot: UptimeRobotReportSection;
  server500Count: number;
  rateLimitBlocks: number;
  adminLockoutCountToday: number;
  customerLockoutCountToday: number;
  failedAdminLoginsCount: number;
  avgPageLoadSec: number | null;
  storefrontAvgApiMs: number | null;
}): WatchdogHealthVerdict {
  const criticalReasons: string[] = [];
  const warningReasons: string[] = [];

  if (input.uptimeRobot.monitorsDown > 0) {
    criticalReasons.push(input.uptimeRobot.statusHeadline);
  }
  if (input.server500Count > 0) {
    criticalReasons.push(
      `${input.server500Count} server 500 ${input.server500Count === 1 ? 'error' : 'errors'} today`
    );
  }
  if (input.adminLockoutCountToday > 0) {
    criticalReasons.push(
      `${input.adminLockoutCountToday} admin account ${input.adminLockoutCountToday === 1 ? 'lockout' : 'lockouts'} today`
    );
  }

  if (input.uptimeRobot.configured && !input.uptimeRobot.available) {
    warningReasons.push('UptimeRobot feed temporarily unavailable');
  } else if (input.uptimeRobot.monitorsDown === 0 && input.uptimeRobot.downtimeIncidents24h.length > 0) {
    warningReasons.push(
      `${input.uptimeRobot.downtimeIncidents24h.length} UptimeRobot downtime ${
        input.uptimeRobot.downtimeIncidents24h.length === 1 ? 'incident' : 'incidents'
      } in last 24h`
    );
  }
  if (input.uptimeRobot.monitorsPaused > 0) {
    warningReasons.push(`${input.uptimeRobot.monitorsPaused} monitor(s) paused`);
  }
  if (input.failedAdminLoginsCount >= 3) {
    warningReasons.push(`${input.failedAdminLoginsCount} failed admin login attempts today`);
  }
  if (input.customerLockoutCountToday > 0) {
    warningReasons.push(`${input.customerLockoutCountToday} customer lockout(s) today`);
  }
  if (input.rateLimitBlocks >= 10) {
    warningReasons.push(`${input.rateLimitBlocks} rate-limit (429) blocks today`);
  }
  if (input.avgPageLoadSec !== null && input.avgPageLoadSec >= 4) {
    warningReasons.push(`Slow page load average (${input.avgPageLoadSec.toFixed(2)}s)`);
  }
  if (input.storefrontAvgApiMs !== null && input.storefrontAvgApiMs >= 1000) {
    warningReasons.push(`Elevated storefront API latency (${input.storefrontAvgApiMs} ms)`);
  }

  if (criticalReasons.length > 0) {
    return {
      level: 'action_needed',
      label: 'Action Needed',
      reasons: [...criticalReasons, ...warningReasons].slice(0, 5),
    };
  }
  if (warningReasons.length > 0) {
    return {
      level: 'warning',
      label: 'Warning / Degraded',
      reasons: warningReasons.slice(0, 5),
    };
  }
  return {
    level: 'operational',
    label: 'All Systems Operational',
    reasons: ['No active monitor outages, 500 errors, or admin lockouts recorded today.'],
  };
}

function parseErrorEventRecord(rec: SecurityAuditEventRecord): WatchdogErrorEventItem {
  const httpStatus: 500 | 429 = rec.eventType === 'server_500' ? 500 : 429;
  const rawDetails = rec.details || '';
  const sepIdx = rawDetails.indexOf(' — ');
  let normalizedRoute = 'API';
  let message = rawDetails;

  if (sepIdx > 0) {
    const left = rawDetails.slice(0, sepIdx).trim();
    const right = rawDetails.slice(sepIdx + 3).trim();
    const match = left.match(/^([A-Z]+)\s+(\/\S*)$/);
    normalizedRoute = match ? normalizeEndpointRoute(match[1], match[2]) : left.slice(0, 90);
    message = right;
  } else {
    const match = rawDetails.match(/^([A-Z]+)\s+(\/\S*)/);
    if (match) {
      normalizedRoute = normalizeEndpointRoute(match[1], match[2]);
      message = rawDetails.slice(match[0].length).trim();
    }
  }

  return {
    id: rec.id,
    timePkt: rec.timePkt,
    httpStatus,
    normalizedRoute,
    message: sanitizeSecurityText(
      message || (httpStatus === 500 ? 'Unhandled server error' : 'Rate limit exceeded'),
      140
    ),
  };
}

// ---------- STRICTLY READ-ONLY SITE HEALTH & SECURITY COMPILER ----------

export async function compileWatchdogReport(
  env: WorkerEnv,
  opts: { forceFreshUptime?: boolean } = {}
): Promise<WatchdogReportPayload> {
  // Flush any buffered sub-15s API latency / rate-limit samples so numbers are 100% live
  await flushApiPerfBuffer(env.DB);

  const now = new Date();
  const todayKey = getTodayDateKey(now);
  const sevenDayStartKey = shiftPktDateKey(todayKey, -6);
  const recipientEmail = getWatchdogAlertRecipientEmail(env);

  // Strictly read-only, lightweight queries — zero Orders/Sales/Khata row dumps!
  const d1PingStart = Date.now();
  const [
    d1PingOk,
    uptimeRobot,
    productsRes,
    newSignupsRow,
    metrics7dRes,
    securityTodayRes,
    passwordResetsTodayRow,
    security7dAggRes,
    settingsCtrlRow,
    storageCountsRow,
    adminCredRow,
  ] = await Promise.all([
    env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>().then(() => true).catch(() => false),
    fetchUptimeRobotSection(env, todayKey, Boolean(opts.forceFreshUptime)),
    env.DB.prepare('SELECT id, name_en, in_stock, stock_qty FROM products ORDER BY sort_order ASC, name_en ASC').all<{
      id: string;
      name_en: string;
      in_stock: number;
      stock_qty: number | null;
    }>(),
    env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM customers
       WHERE COALESCE(password_hash, '') != ''
         AND substr(datetime(COALESCE(NULLIF(created_at, ''), updated_at), '+5 hours'), 1, 10) = ?`
    )
      .bind(todayKey)
      .first<{ cnt: number }>(),
    env.DB.prepare('SELECT * FROM daily_site_metrics WHERE date_key >= ? ORDER BY date_key DESC')
      .bind(sevenDayStartKey)
      .all<Record<string, unknown>>(),
    env.DB.prepare(
      'SELECT id, created_at, date_key, event_type, username, ip, geo, details FROM security_audit_events WHERE date_key = ? ORDER BY created_at DESC, rowid DESC LIMIT 250'
    )
      .bind(todayKey)
      .all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM password_resets WHERE substr(datetime(created_at, '+5 hours'), 1, 10) = ?"
    )
      .bind(todayKey)
      .first<{ cnt: number }>(),
    env.DB.prepare(
      `SELECT date_key,
              SUM(CASE WHEN event_type = 'admin_login_failed' THEN 1 ELSE 0 END) AS failed_admin,
              SUM(CASE WHEN event_type IN ('admin_lockout', 'customer_lockout') THEN 1 ELSE 0 END) AS lockouts
       FROM security_audit_events
       WHERE date_key >= ?
       GROUP BY date_key`
    )
      .bind(sevenDayStartKey)
      .all<{ date_key: string; failed_admin: number; lockouts: number }>(),
    env.DB.prepare(
      'SELECT backup_webhook_url, backup_last_sent_at, turnstile_enabled, rate_limit_enabled, maintenance_mode, maintenance_message, admin_recovery_codes_json FROM business_settings WHERE id = ? LIMIT 1'
    )
      .bind('business')
      .first<Record<string, unknown>>()
      .catch(() => null),
    env.DB.prepare(
      `SELECT
        (SELECT COUNT(*) FROM orders) AS orders_cnt,
        (SELECT COUNT(*) FROM archived_orders) AS arch_days_cnt,
        (SELECT COUNT(*) FROM cashbook_entries) AS khata_cnt,
        (SELECT COUNT(*) FROM friday_settlements) AS fri_cnt,
        (SELECT COUNT(*) FROM riders WHERE active = 1) AS active_riders_cnt`
    )
      .first<Record<string, unknown>>()
      .catch(() => null),
    env.DB.prepare('SELECT username, recovery_codes_json FROM admin_credentials LIMIT 1')
      .first<{ username?: string; recovery_codes_json?: string }>()
      .catch(() => null),
  ]);
  const d1PingMs = Math.max(1, Date.now() - d1PingStart);

  // Storefront product map for Top 5 Most-Viewed names + Out-of-Stock count/names
  const productsById = new Map<string, { id: string; nameEn: string; inStock: boolean; stockQty: number | null }>();
  const outOfStockItems: WatchdogOutOfStockItem[] = [];
  for (const p of productsRes.results ?? []) {
    const inStock = Number(p.in_stock ?? 1) === 1;
    const stockQty = p.stock_qty === null || p.stock_qty === undefined ? null : Number(p.stock_qty);
    const id = String(p.id);
    const nameEn = String(p.name_en || p.id);
    productsById.set(id, { id, nameEn, inStock, stockQty });
    if (!inStock || (stockQty !== null && stockQty <= 0)) {
      outOfStockItems.push({ productId: id, nameEn });
    }
  }

  // Daily telemetry metrics
  const metricsByDate = new Map<string, Record<string, unknown>>();
  for (const m of metrics7dRes.results ?? []) {
    metricsByDate.set(String(m.date_key), m);
  }
  const todayMetrics = metricsByDate.get(todayKey);

  const uniqueVisitorsToday = Number(todayMetrics?.unique_visitors ?? 0);
  const pageViewsToday = Number(todayMetrics?.page_views ?? 0);
  const pageLoadSamples = Number(todayMetrics?.load_time_samples ?? 0);
  const loadTimeSumMs = Number(todayMetrics?.load_time_sum_ms ?? 0);
  const avgPageLoadSec =
    pageLoadSamples > 0 ? Math.round((loadTimeSumMs / pageLoadSamples / 1000) * 100) / 100 : null;

  const storefrontApiSamples = Number(todayMetrics?.storefront_api_samples ?? 0);
  const storefrontApiTimeSumMs = Number(todayMetrics?.storefront_api_time_sum_ms ?? 0);
  const storefrontAvgApiMs =
    storefrontApiSamples > 0 ? Math.round(storefrontApiTimeSumMs / storefrontApiSamples) : null;

  const adminApiSamples = Number(todayMetrics?.admin_api_samples ?? 0);
  const adminApiTimeSumMs = Number(todayMetrics?.admin_api_time_sum_ms ?? 0);
  const adminAvgApiMs = adminApiSamples > 0 ? Math.round(adminApiTimeSumMs / adminApiSamples) : null;

  const totalApiSamples = Number(todayMetrics?.api_samples ?? 0);
  const apiTimeSumMs = Number(todayMetrics?.api_time_sum_ms ?? 0);
  const overallAvgApiMs = totalApiSamples > 0 ? Math.round(apiTimeSumMs / totalApiSamples) : null;

  const rawPeakApiMs = Number(todayMetrics?.api_max_ms ?? 0);
  const peakApiMs = totalApiSamples > 0 && rawPeakApiMs > 0 ? Math.round(rawPeakApiMs) : null;

  const endpointMap = parseEndpointPerfMap(todayMetrics?.endpoint_perf_json);
  const slowestEndpoints: WatchdogSlowEndpoint[] = Object.entries(endpointMap)
    .map(([route, stats]) => ({
      route,
      scope: stats.scope,
      avgMs: Math.round(stats.sumMs / stats.count),
      maxMs: stats.maxMs,
      calls: stats.count,
    }))
    .sort((a, b) => b.avgMs - a.avgMs || b.maxMs - a.maxMs || b.calls - a.calls)
    .slice(0, 3);

  const server500Count = Number(todayMetrics?.server_500_count ?? 0);
  const rateLimitBlocks = Number(todayMetrics?.rate_limit_blocks ?? 0);

  // Top 5 most-viewed products today
  const topViewedToday: WatchdogTopViewedItem[] = [];
  if (todayMetrics?.top_items_json) {
    try {
      const parsedViews = JSON.parse(String(todayMetrics.top_items_json)) as Record<string, unknown>;
      const entries = Object.entries(parsedViews)
        .filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v > 0)
        .map(([pid, v]) => ({ pid, views: Math.floor(Number(v)) }))
        .sort((a, b) => b.views - a.views)
        .slice(0, 5);
      for (const entry of entries) {
        const prod = productsById.get(entry.pid);
        topViewedToday.push({
          productId: entry.pid,
          nameEn: prod?.nameEn || entry.pid,
          views: entry.views,
          inStock: prod ? prod.inStock : true,
          stockQty: prod ? prod.stockQty : null,
        });
      }
    } catch {
      // ignore invalid JSON
    }
  }

  // Security & error audit events today
  const adminLoginsToday: SecurityAuditEventRecord[] = [];
  const failedAdminLoginsToday: SecurityAuditEventRecord[] = [];
  const accountLockoutsToday: SecurityAuditEventRecord[] = [];
  const recentErrorEvents: WatchdogErrorEventItem[] = [];
  let adminLockoutCountToday = 0;
  let customerLockoutCountToday = 0;
  let resetEventsCount = 0;

  for (const row of securityTodayRes.results ?? []) {
    const et = String(row.event_type || '') as SecurityAuditEventType;
    const createdAt = String(row.created_at || '');
    const rec: SecurityAuditEventRecord = {
      id: String(row.id || ''),
      createdAt,
      timePkt: formatUtcToPktTime(createdAt),
      dateKey: String(row.date_key || todayKey),
      eventType: et,
      username: sanitizeSecurityText(row.username, 80),
      ip: sanitizeSecurityText(row.ip, 64),
      geo: sanitizeSecurityText(row.geo, 80),
      details: sanitizeSecurityText(row.details, 260),
    };
    if (et === 'admin_login_success') adminLoginsToday.push(rec);
    else if (et === 'admin_login_failed') failedAdminLoginsToday.push(rec);
    else if (et === 'admin_lockout') {
      adminLockoutCountToday += 1;
      accountLockoutsToday.push(rec);
    } else if (et === 'customer_lockout') {
      customerLockoutCountToday += 1;
      accountLockoutsToday.push(rec);
    } else if (et === 'password_reset_requested') {
      resetEventsCount += 1;
    } else if ((et === 'server_500' || et === 'rate_limit_block') && recentErrorEvents.length < 5) {
      recentErrorEvents.push(parseErrorEventRecord(rec));
    }
  }

  const passwordResetRequestsCountToday = Math.max(
    resetEventsCount,
    Number(passwordResetsTodayRow?.cnt ?? 0)
  );

  // 7-day health history (strictly health/traffic/security — zero orders/revenue/khata)
  const sec7d = new Map((security7dAggRes.results ?? []).map((r) => [String(r.date_key), r]));
  const last7Days: WatchdogSevenDaySummaryRow[] = [];
  for (let offset = 0; offset >= -6; offset--) {
    const dk = shiftPktDateKey(todayKey, offset);
    const m = metricsByDate.get(dk);
    const mLoadSamples = Number(m?.load_time_samples ?? 0);
    const mSfApiSamples = Number(m?.storefront_api_samples ?? 0);
    const mAllApiSamples = Number(m?.api_samples ?? 0);
    const sec = sec7d.get(dk);

    const dayAvgApiMs =
      mSfApiSamples > 0
        ? Math.round(Number(m?.storefront_api_time_sum_ms ?? 0) / mSfApiSamples)
        : mAllApiSamples > 0
        ? Math.round(Number(m?.api_time_sum_ms ?? 0) / mAllApiSamples)
        : null;

    last7Days.push({
      dateKey: dk,
      uniqueVisitors: Number(m?.unique_visitors ?? 0),
      pageViews: Number(m?.page_views ?? 0),
      avgPageLoadSec:
        mLoadSamples > 0
          ? Math.round((Number(m?.load_time_sum_ms ?? 0) / mLoadSamples / 1000) * 100) / 100
          : null,
      avgApiResponseMs: dayAvgApiMs,
      server500Count: Number(m?.server_500_count ?? 0),
      rateLimitBlocks: Number(m?.rate_limit_blocks ?? 0),
      failedAdminLogins: Number(sec?.failed_admin ?? 0),
      lockoutsCount: Number(sec?.lockouts ?? 0),
    });
  }

  const verdict = computeHealthVerdict({
    uptimeRobot,
    server500Count,
    rateLimitBlocks,
    adminLockoutCountToday,
    customerLockoutCountToday,
    failedAdminLoginsCount: failedAdminLoginsToday.length,
    avgPageLoadSec,
    storefrontAvgApiMs,
  });

  const uptimeLabel = !uptimeRobot.configured
    ? 'Not Configured'
    : !uptimeRobot.available
    ? 'Unavailable'
    : uptimeRobot.monitorsDown > 0
    ? `${uptimeRobot.monitorsDown}/${uptimeRobot.monitorsTotal} DOWN`
    : uptimeRobot.uptime24hPercent !== null
    ? `${uptimeRobot.monitorsUp}/${uptimeRobot.monitorsTotal} UP (${uptimeRobot.uptime24hPercent}%)`
    : uptimeRobot.statusHeadline;

  const emailConfigured = Boolean(
    (env.BREVO_API_KEY ?? '').trim() &&
      (env.BREVO_FROM_EMAIL ?? '').trim() &&
      recipientEmail
  );
  const discordConfigured = Boolean((env.DISCORD_WEBHOOK_URL ?? '').trim());

  const countActiveRecoveryCodes = (rawJson: unknown): { active: number; total: number } | null => {
    if (typeof rawJson !== 'string' || !rawJson.trim()) return null;
    try {
      const parsed = JSON.parse(rawJson) as unknown[];
      if (!Array.isArray(parsed) || parsed.length === 0) return null;
      const active = parsed.filter((c) => {
        if (typeof c === 'string') return c.trim().length > 0;
        if (c && typeof c === 'object') {
          const entry = c as { hash?: unknown; used?: unknown };
          return typeof entry.hash === 'string' && entry.hash.trim().length > 0 && entry.used !== true;
        }
        return false;
      }).length;
      return { active, total: parsed.length };
    } catch {
      return null;
    }
  };
  const recoveryStats =
    countActiveRecoveryCodes(adminCredRow?.recovery_codes_json) ??
    countActiveRecoveryCodes(settingsCtrlRow?.admin_recovery_codes_json);
  const recoveryCodesRemaining = recoveryStats?.active ?? 0;
  const recoveryCodesTotal = recoveryStats?.total ?? 8;

  const securityControls: SiteSecurityControls = {
    turnstileEnabled: settingsCtrlRow?.turnstile_enabled == null ? true : Boolean(settingsCtrlRow.turnstile_enabled),
    rateLimitEnabled: settingsCtrlRow?.rate_limit_enabled == null ? true : Boolean(settingsCtrlRow.rate_limit_enabled),
    maintenanceMode: Boolean(settingsCtrlRow?.maintenance_mode),
    maintenanceMessage:
      String(settingsCtrlRow?.maintenance_message ?? '').trim() ||
      'Tokra is temporarily paused for maintenance. Please try again shortly.',
  };

  const storageAndRecovery: WatchdogStorageAndRecovery = {
    d1PingMs,
    d1Healthy: d1PingOk,
    activeOrdersCount: Number(storageCountsRow?.orders_cnt ?? 0),
    productsCount: productsRes.results?.length ?? 0,
    archivedDaysCount: Number(storageCountsRow?.arch_days_cnt ?? 0),
    khataEntriesCount: Number(storageCountsRow?.khata_cnt ?? 0),
    fridaySettlementsCount: Number(storageCountsRow?.fri_cnt ?? 0),
    backupWebhookConfigured: Boolean(String(settingsCtrlRow?.backup_webhook_url ?? '').trim()),
    backupLastSentAt: String(settingsCtrlRow?.backup_last_sent_at ?? ''),
    brevoConfigured: emailConfigured,
    turnstileConfigured: Boolean((env.TURNSTILE_SECRET_KEY ?? '').trim()),
    adminUsername: String(adminCredRow?.username || env.ADMIN_USERNAME || 'admintokra'),
    recoveryCodesRemaining,
    recoveryCodesTotal,
    activeRidersCount: Number(storageCountsRow?.active_riders_cnt ?? 0),
  };

  return {
    generatedAtIso: now.toISOString(),
    generatedAtPkt: formatNowPktDateTime(now),
    dateKey: todayKey,
    verdict,
    channels: {
      emailConfigured,
      emailRecipientMasked: maskEmailForDisplay(recipientEmail),
      discordConfigured,
      uptimeRobotConfigured: uptimeRobot.configured,
    },
    summary: {
      uptimeLabel,
      avgLoadLabel: avgPageLoadSec !== null ? `${avgPageLoadSec.toFixed(2)}s` : 'No samples',
      storefrontApiLabel: storefrontAvgApiMs !== null ? `${storefrontAvgApiMs} ms` : 'No samples',
      server500Count,
      failedAdminLoginsCount: failedAdminLoginsToday.length,
    },
    uptimeRobot,
    securityControls,
    storageAndRecovery,
    performance: {
      avgPageLoadSec,
      pageLoadSamples,
      storefrontAvgApiMs,
      storefrontApiSamples,
      adminAvgApiMs,
      adminApiSamples,
      overallAvgApiMs,
      totalApiSamples,
      peakApiMs,
      slowestEndpoints,
    },
    errorsAndRateLimits: {
      server500Count,
      rateLimitBlocks,
      recentEvents: recentErrorEvents,
    },
    security: {
      adminLoginsToday,
      failedAdminLoginsToday,
      accountLockoutsToday,
      adminLockoutCountToday,
      customerLockoutCountToday,
      passwordResetRequestsCountToday,
    },
    trafficAndStorefront: {
      uniqueVisitorsToday,
      pageViewsToday,
      newSignupsToday: Number(newSignupsRow?.cnt ?? 0),
      topViewedToday,
      outOfStockCount: outOfStockItems.length,
      outOfStockItems,
    },
    last7Days,
  };
}

// ---------- BREVO EMAIL (HTML + PLAIN TEXT) & DISCORD EMBED FORMATTERS ----------

export function formatWatchdogEmailReport(
  report: WatchdogReportPayload,
  trigger: 'scheduled_8pm' | 'manual_test'
): { subject: string; htmlContent: string; textContent: string } {
  const { verdict, summary, uptimeRobot: ur, performance: perf, errorsAndRateLimits: errs, security: sec, trafficAndStorefront: traffic } = report;

  const subjectPrefix = trigger === 'manual_test' ? '[Tokra Health Snapshot]' : '[Tokra 8 PM Health & Security]';
  const subject = `${subjectPrefix} ${verdict.label} · ${report.dateKey}`;

  const bannerBg =
    verdict.level === 'action_needed'
      ? '#A63A3A'
      : verdict.level === 'warning'
      ? '#1E2420'
      : '#2E7D32';
  const bannerPillBg =
    verdict.level === 'action_needed'
      ? '#8B2F2F'
      : verdict.level === 'warning'
      ? '#343D37'
      : '#256628';

  const loadStr =
    perf.avgPageLoadSec !== null
      ? `${perf.avgPageLoadSec.toFixed(2)}s (${perf.pageLoadSamples} sessions)`
      : 'No browser samples yet';
  const sfApiStr =
    perf.storefrontAvgApiMs !== null
      ? `${perf.storefrontAvgApiMs} ms (${perf.storefrontApiSamples} calls)`
      : 'No storefront calls yet';
  const admApiStr =
    perf.adminAvgApiMs !== null
      ? `${perf.adminAvgApiMs} ms (${perf.adminApiSamples} calls)`
      : 'No admin calls yet';
  const peakApiStr = perf.peakApiMs !== null ? `${perf.peakApiMs} ms` : '—';

  // ---- Plain-Text Fallback (Clean, Zero Letter Prefixes, Zero Business/Accounting Data) ----
  const textLines: string[] = [
    `TOKRA SITE HEALTH & SECURITY REPORT — ${verdict.label.toUpperCase()}`,
    `Generated: ${report.generatedAtPkt}`,
    `Summary: Uptime ${summary.uptimeLabel} | Avg Load ${summary.avgLoadLabel} | Storefront API ${summary.storefrontApiLabel} | 500 Errors ${summary.server500Count} | Failed Admin Logins ${summary.failedAdminLoginsCount}`,
    ...(verdict.reasons.length > 0 ? [`Status Notes: ${verdict.reasons.join(' · ')}`] : []),
    '============================================================',
    '',
    'UPTIMEROBOT MONITORS & INCIDENTS',
    ...(!ur.configured
      ? ['- UptimeRobot is not configured (optional UPTIMEROBOT_API_KEY).']
      : !ur.available
      ? [`- Temporarily unavailable: ${ur.error || 'Request timed out'}`]
      : [
          `- Status: ${ur.statusHeadline}`,
          ...ur.monitors.map(
            (m) =>
              `  * [${m.statusLabel}] ${m.friendlyName} (${m.displayUrl || m.url}) — 24h: ${
                m.uptime24hPercent ?? 'N/A'
              }% | 7d: ${m.uptime7dPercent ?? 'N/A'}% | Ping: ${
                m.avgResponseTimeMs !== null ? `${m.avgResponseTimeMs} ms` : 'N/A'
              }${m.latestResponseTimeMs !== null ? ` (latest ${m.latestResponseTimeMs} ms)` : ''}`
          ),
          ...(ur.downtimeIncidents24h.length > 0
            ? [
                '- Downtime Incidents (Last 24h):',
                ...ur.downtimeIncidents24h.map(
                  (inc) => `  * ${inc.monitorName} — ${inc.startedAtPkt} · Duration: ${inc.durationLabel} · Reason: ${inc.reason}`
                ),
              ]
            : ['- No downtime incidents recorded in the last 24 hours.']),
        ]),
    '',
    'WEBSITE SPEED & API PERFORMANCE',
    `- Customer Page Load: ${loadStr}`,
    `- Storefront / Customer API: ${sfApiStr}`,
    `- Admin API: ${admApiStr}`,
    `- Peak / Slowest API Response Today: ${peakApiStr}`,
    '- Top 3 Slowest Endpoints Today:',
    ...(perf.slowestEndpoints.length > 0
      ? perf.slowestEndpoints.map(
          (ep, idx) =>
            `  ${idx + 1}. ${ep.route} [${ep.scope}] — avg ${ep.avgMs} ms (max ${ep.maxMs} ms, ${ep.calls} calls)`
        )
      : ['  No API endpoint timing samples recorded yet today.']),
    '',
    'ERRORS & RATE LIMITS',
    `- Server 500 Errors Today: ${errs.server500Count} | Rate-Limit Blocks (429): ${errs.rateLimitBlocks}`,
    ...(errs.recentEvents.length > 0
      ? errs.recentEvents.map(
          (ev) => `  * [HTTP ${ev.httpStatus}] ${ev.timePkt} · ${ev.normalizedRoute} — ${ev.message}`
        )
      : ['- No server errors or blocks recorded today.']),
    '',
    'SECURITY & ADMIN ACCESS',
    `- Successful Admin Logins: ${sec.adminLoginsToday.length} | Failed Admin Attempts: ${sec.failedAdminLoginsToday.length}`,
    `- Account Lockouts: Admin ${sec.adminLockoutCountToday}, Customer ${sec.customerLockoutCountToday} | Password Reset / OTP Requests: ${sec.passwordResetRequestsCountToday}`,
    ...(sec.adminLoginsToday.length > 0
      ? [
          '- Admin Sign-ins Today:',
          ...sec.adminLoginsToday.map((ev) => `  * ${ev.timePkt} — ${ev.username} — IP ${ev.ip} (${ev.geo})`),
        ]
      : ['- Admin Sign-ins Today: None']),
    ...(sec.failedAdminLoginsToday.length > 0
      ? [
          '- Failed Admin Login Attempts Today:',
          ...sec.failedAdminLoginsToday.map(
            (ev) => `  * ${ev.timePkt} — user="${ev.username}" — IP ${ev.ip} (${ev.geo})`
          ),
        ]
      : ['- Failed Admin Login Attempts Today: None']),
    ...(sec.accountLockoutsToday.length > 0
      ? [
          '- Lockouts Today:',
          ...sec.accountLockoutsToday.map(
            (ev) => `  * ${ev.timePkt} — [${ev.eventType}] user="${ev.username}" — IP ${ev.ip} (${ev.geo})`
          ),
        ]
      : []),
    '',
    'TRAFFIC & STOREFRONT INTEREST',
    `- Unique Visitors: ${traffic.uniqueVisitorsToday} | Page Views: ${traffic.pageViewsToday} | New Customer Signups: ${traffic.newSignupsToday}`,
    `- Top 5 Most-Viewed Items Today: ${
      traffic.topViewedToday.length > 0
        ? traffic.topViewedToday.map((it) => `${it.nameEn} (${it.views})`).join(', ')
        : 'No product view beacons recorded today'
    }`,
    `- Out-of-Stock Items (${traffic.outOfStockCount}): ${
      traffic.outOfStockItems.length > 0
        ? traffic.outOfStockItems.slice(0, 10).map((it) => it.nameEn).join(', ')
        : 'All storefront items available'
    }`,
  ];

  // ---- Modern, Crisp, Mobile-Friendly HTML Email ----
  const h2Style =
    'margin:24px 0 10px;padding-bottom:6px;border-bottom:1px solid #E4DFD3;font-size:13px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#1E2420;';
  const thStyle =
    'padding:7px 8px;text-align:left;font-size:11px;font-weight:700;color:#5B635D;text-transform:uppercase;border-bottom:1px solid #E4DFD3;';
  const tdStyle = 'padding:8px;font-size:12px;color:#1E2420;border-bottom:1px solid #E4DFD3;vertical-align:top;';
  const tdRightStyle = `${tdStyle}text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;`;

  const monitorBadge = (label: UptimeRobotMonitorSummary['statusLabel']) => {
    const style =
      label === 'UP'
        ? 'background:#EBF2EC;color:#2E7D32;'
        : label === 'DOWN'
        ? 'background:#F9EFEF;color:#A63A3A;'
        : 'background:#F1EDE4;color:#1E2420;';
    return `<span style="display:inline-block;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:800;letter-spacing:0.04em;${style}">${escapeHtml(
      label
    )}</span>`;
  };

  const htmlContent = `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:640px;margin:0 auto;background:#F8F6F0;color:#1E2420;padding:18px;border:1px solid #E4DFD3;">
    <!-- Official Tokra Brand Header -->
    <div style="text-align:center;padding:4px 0 14px;border-bottom:1px solid #E4DFD3;margin-bottom:14px;">
      <img src="https://tokra.arifwala.workers.dev/tokra-icon.png" alt="Tokra" width="44" height="44" style="display:block;margin:0 auto;width:44px;height:44px;object-fit:contain;" />
      <div style="margin-top:6px;font-size:15px;font-weight:800;color:#1E2420;">Tokra &middot; <span style="color:#2E7D32;">FRESH &amp; CLEAN</span></div>
    </div>
    <!-- Overall Status Header -->
    <div style="background:${bannerBg};color:#F8F6F0;padding:20px 22px;border-radius:12px;">
      <div style="display:inline-block;background:${bannerPillBg};padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">
        Tokra Site Health &amp; Security
      </div>
      <h1 style="margin:10px 0 4px;font-size:21px;line-height:1.25;font-weight:800;">${escapeHtml(verdict.label)}</h1>
      <div style="font-size:12px;opacity:0.92;">${escapeHtml(report.generatedAtPkt)} · Read-Only Automated Watchdog</div>
      ${
        verdict.level !== 'operational' && verdict.reasons.length > 0
          ? `<div style="margin-top:10px;padding-top:10px;border-top:1px solid rgba(248,246,240,0.25);font-size:12px;line-height:1.45;">
               ${verdict.reasons.map((r) => `• ${escapeHtml(r)}`).join('<br />')}
             </div>`
          : ''
      }
    </div>

    <!-- Compact Top KPI Strip -->
    <table style="width:100%;border-collapse:collapse;margin-top:14px;border-top:1px solid #E4DFD3;border-bottom:1px solid #E4DFD3;">
      <tr>
        <td style="padding:10px 6px;text-align:center;width:20%;">
          <div style="font-size:10px;font-weight:700;color:#5B635D;text-transform:uppercase;">Uptime</div>
          <div style="margin-top:3px;font-size:13px;font-weight:800;color:${ur.monitorsDown > 0 ? '#A63A3A' : '#1E2420'};">${escapeHtml(summary.uptimeLabel)}</div>
        </td>
        <td style="padding:10px 6px;text-align:center;width:20%;border-left:1px solid #E4DFD3;">
          <div style="font-size:10px;font-weight:700;color:#5B635D;text-transform:uppercase;">Avg Load</div>
          <div style="margin-top:3px;font-size:13px;font-weight:800;color:#1E2420;">${escapeHtml(summary.avgLoadLabel)}</div>
        </td>
        <td style="padding:10px 6px;text-align:center;width:20%;border-left:1px solid #E4DFD3;">
          <div style="font-size:10px;font-weight:700;color:#5B635D;text-transform:uppercase;">Storefront API</div>
          <div style="margin-top:3px;font-size:13px;font-weight:800;color:#1E2420;">${escapeHtml(summary.storefrontApiLabel)}</div>
        </td>
        <td style="padding:10px 6px;text-align:center;width:20%;border-left:1px solid #E4DFD3;">
          <div style="font-size:10px;font-weight:700;color:#5B635D;text-transform:uppercase;">500 Errors</div>
          <div style="margin-top:3px;font-size:13px;font-weight:800;color:${summary.server500Count > 0 ? '#A63A3A' : '#2E7D32'};">${summary.server500Count}</div>
        </td>
        <td style="padding:10px 6px;text-align:center;width:20%;border-left:1px solid #E4DFD3;">
          <div style="font-size:10px;font-weight:700;color:#5B635D;text-transform:uppercase;">Failed Logins</div>
          <div style="margin-top:3px;font-size:13px;font-weight:800;color:${summary.failedAdminLoginsCount > 0 ? '#A63A3A' : '#2E7D32'};">${summary.failedAdminLoginsCount}</div>
        </td>
      </tr>
    </table>

    <!-- UptimeRobot Monitors & Incidents -->
    <h2 style="${h2Style}">UptimeRobot Monitors &amp; Incidents</h2>
    ${
      !ur.configured
        ? `<p style="margin:0;font-size:12px;color:#5B635D;">UptimeRobot monitoring is not configured (optional <code>UPTIMEROBOT_API_KEY</code>).</p>`
        : !ur.available
        ? `<p style="margin:0;font-size:12px;color:#1E2420;">UptimeRobot feed temporarily unavailable (${escapeHtml(
            ur.error || 'request timed out'
          )}).</p>`
        : `
          <div style="margin-bottom:8px;font-size:13px;font-weight:800;color:${
            ur.monitorsDown > 0 ? '#A63A3A' : ur.monitorsPaused > 0 ? '#5B635D' : '#2E7D32'
          };">${escapeHtml(ur.statusHeadline)}</div>
          <table style="width:100%;border-collapse:collapse;">
            <thead>
              <tr>
                <th style="${thStyle}">Monitor</th>
                <th style="${thStyle}">Status</th>
                <th style="${thStyle}text-align:right;">24h / 7d</th>
                <th style="${thStyle}text-align:right;">Ping</th>
              </tr>
            </thead>
            <tbody>
              ${ur.monitors
                .map(
                  (m) => `
                  <tr>
                    <td style="${tdStyle}">
                      <div style="font-weight:700;color:#1E2420;">${escapeHtml(m.friendlyName)}</div>
                      <div style="font-size:11px;color:#5B635D;">${escapeHtml(m.displayUrl || m.url)}</div>
                    </td>
                    <td style="${tdStyle}">${monitorBadge(m.statusLabel)}</td>
                    <td style="${tdRightStyle}">${m.uptime24hPercent ?? '—'}% / ${m.uptime7dPercent ?? '—'}%</td>
                    <td style="${tdRightStyle}">${
                      m.avgResponseTimeMs !== null ? `${m.avgResponseTimeMs} ms` : '—'
                    }</td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
          ${
            ur.downtimeIncidents24h.length > 0
              ? `<div style="margin-top:10px;padding:10px 12px;background:#FEF2F2;border-left:3px solid #DC2626;border-radius:6px;font-size:12px;color:#7F1D1D;">
                   <div style="font-weight:800;margin-bottom:4px;">Downtime Incidents (Last 24h)</div>
                   ${ur.downtimeIncidents24h
                     .map(
                       (inc) =>
                         `<div style="margin-top:3px;"><strong>${escapeHtml(inc.monitorName)}</strong> · ${escapeHtml(
                           inc.startedAtPkt
                         )} · Duration: <strong>${escapeHtml(inc.durationLabel)}</strong> · ${escapeHtml(
                           inc.reason
                         )}</div>`
                     )
                     .join('')}
                 </div>`
              : `<p style="margin:8px 0 0;font-size:12px;color:#047857;">No downtime incidents recorded in the last 24 hours.</p>`
          }
        `
    }

    <!-- Website Speed & API Performance -->
    <h2 style="${h2Style}">Website Speed &amp; API Performance</h2>
    <table style="width:100%;border-collapse:collapse;">
      <tr><td style="${tdStyle};color:#4B5563;">Customer Page Load</td><td style="${tdRightStyle};font-weight:700;">${escapeHtml(loadStr)}</td></tr>
      <tr><td style="${tdStyle};color:#4B5563;">Storefront / Customer API</td><td style="${tdRightStyle};font-weight:700;">${escapeHtml(sfApiStr)}</td></tr>
      <tr><td style="${tdStyle};color:#4B5563;">Admin API</td><td style="${tdRightStyle};font-weight:700;">${escapeHtml(admApiStr)}</td></tr>
      <tr><td style="${tdStyle};color:#4B5563;">Peak / Slowest API Response Today</td><td style="${tdRightStyle};font-weight:700;">${escapeHtml(peakApiStr)}</td></tr>
    </table>
    ${
      perf.slowestEndpoints.length > 0
        ? `<div style="margin-top:10px;">
             <div style="font-size:11px;font-weight:700;color:#6B7280;text-transform:uppercase;margin-bottom:4px;">Top 3 Slowest Endpoints Today</div>
             <table style="width:100%;border-collapse:collapse;">
               <thead>
                 <tr>
                   <th style="${thStyle}">Route</th>
                   <th style="${thStyle}text-align:right;">Avg</th>
                   <th style="${thStyle}text-align:right;">Peak</th>
                   <th style="${thStyle}text-align:right;">Calls</th>
                 </tr>
               </thead>
               <tbody>
                 ${perf.slowestEndpoints
                   .map(
                     (ep) => `
                     <tr>
                       <td style="${tdStyle}"><code>${escapeHtml(ep.route)}</code> <span style="font-size:10px;color:#6B7280;">(${escapeHtml(ep.scope)})</span></td>
                       <td style="${tdRightStyle};font-weight:700;">${ep.avgMs} ms</td>
                       <td style="${tdRightStyle}">${ep.maxMs} ms</td>
                       <td style="${tdRightStyle}">${ep.calls}</td>
                     </tr>`
                   )
                   .join('')}
               </tbody>
             </table>
           </div>`
        : ''
    }

    <!-- Errors & Rate Limits -->
    <h2 style="${h2Style}">Errors &amp; Rate Limits</h2>
    <table style="width:100%;border-collapse:collapse;">
      <tr>
        <td style="${tdStyle};color:#4B5563;">Server 500 Errors Today</td>
        <td style="${tdRightStyle};font-weight:800;color:${errs.server500Count > 0 ? '#DC2626' : '#1B7F4B'};">${errs.server500Count}</td>
      </tr>
      <tr>
        <td style="${tdStyle};color:#4B5563;">Rate-Limit Blocks (429) Today</td>
        <td style="${tdRightStyle};font-weight:700;">${errs.rateLimitBlocks}</td>
      </tr>
    </table>
    ${
      errs.recentEvents.length > 0
        ? `<table style="width:100%;border-collapse:collapse;margin-top:8px;">
             <thead>
               <tr>
                 <th style="${thStyle}">Status</th>
                 <th style="${thStyle}">Route &amp; Message</th>
                 <th style="${thStyle}text-align:right;">PKT Time</th>
               </tr>
             </thead>
             <tbody>
               ${errs.recentEvents
                 .map(
                   (ev) => `
                   <tr>
                     <td style="${tdStyle}">
                       <span style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:10px;font-weight:800;${
                         ev.httpStatus === 500 ? 'background:#FEF2F2;color:#B91C1C;' : 'background:#FEF3C7;color:#92400E;'
                       }">${ev.httpStatus}</span>
                     </td>
                     <td style="${tdStyle}">
                       <div><code>${escapeHtml(ev.normalizedRoute)}</code></div>
                       <div style="font-size:11px;color:#4B5563;margin-top:2px;">${escapeHtml(ev.message)}</div>
                     </td>
                     <td style="${tdRightStyle};font-size:11px;color:#6B7280;">${escapeHtml(ev.timePkt)}</td>
                   </tr>`
                 )
                 .join('')}
             </tbody>
           </table>`
        : `<p style="margin:8px 0 0;font-size:12px;color:#047857;">No server errors or blocks recorded today.</p>`
    }

    <!-- Security & Admin Access -->
    <h2 style="${h2Style}">Security &amp; Admin Access</h2>
    <table style="width:100%;border-collapse:collapse;">
      <tr><td style="${tdStyle};color:#4B5563;">Successful Admin Logins</td><td style="${tdRightStyle};font-weight:700;">${sec.adminLoginsToday.length}</td></tr>
      <tr><td style="${tdStyle};color:#4B5563;">Failed Admin Attempts</td><td style="${tdRightStyle};font-weight:700;color:${sec.failedAdminLoginsToday.length > 0 ? '#D97706' : '#1B7F4B'};">${sec.failedAdminLoginsToday.length}</td></tr>
      <tr><td style="${tdStyle};color:#4B5563;">Account Lockouts (Admin / Customer)</td><td style="${tdRightStyle};font-weight:700;color:${sec.adminLockoutCountToday > 0 ? '#DC2626' : '#111827'};">${sec.adminLockoutCountToday} / ${sec.customerLockoutCountToday}</td></tr>
      <tr><td style="${tdStyle};color:#4B5563;">Password Reset / OTP Requests</td><td style="${tdRightStyle};font-weight:700;">${sec.passwordResetRequestsCountToday}</td></tr>
    </table>
    ${
      sec.adminLoginsToday.length > 0
        ? `<div style="margin-top:8px;font-size:12px;">
             <div style="font-weight:700;color:#374151;margin-bottom:4px;">Admin Sign-ins Today</div>
             ${sec.adminLoginsToday
               .map(
                 (ev) =>
                   `<div style="padding:3px 0;color:#1F2937;">• ${escapeHtml(ev.timePkt)} — <code>${escapeHtml(
                     ev.username
                   )}</code> · IP <code>${escapeHtml(ev.ip)}</code> (${escapeHtml(ev.geo)})</div>`
               )
               .join('')}
           </div>`
        : ''
    }
    ${
      sec.failedAdminLoginsToday.length > 0
        ? `<div style="margin-top:8px;padding:8px 10px;background:#FEF2F2;border-radius:6px;font-size:12px;color:#991B1B;">
             <div style="font-weight:700;margin-bottom:4px;">Failed Admin Login Attempts</div>
             ${sec.failedAdminLoginsToday
               .map(
                 (ev) =>
                   `<div style="padding:2px 0;">• ${escapeHtml(ev.timePkt)} — user <code>${escapeHtml(
                     ev.username
                   )}</code> · IP <code>${escapeHtml(ev.ip)}</code> (${escapeHtml(ev.geo)})</div>`
               )
               .join('')}
           </div>`
        : ''
    }

    <!-- Traffic & Storefront Interest -->
    <h2 style="${h2Style}">Traffic &amp; Storefront Interest</h2>
    <table style="width:100%;border-collapse:collapse;">
      <tr><td style="${tdStyle};color:#4B5563;">Unique Visitors / Page Views</td><td style="${tdRightStyle};font-weight:700;">${traffic.uniqueVisitorsToday} visitors · ${traffic.pageViewsToday} views</td></tr>
      <tr><td style="${tdStyle};color:#4B5563;">New Customer Signups Today</td><td style="${tdRightStyle};font-weight:700;">${traffic.newSignupsToday}</td></tr>
      <tr><td style="${tdStyle};color:#4B5563;">Top Viewed Items Today</td><td style="${tdRightStyle}">${
        traffic.topViewedToday.length > 0
          ? traffic.topViewedToday.map((it) => `${escapeHtml(it.nameEn)} (${it.views})`).join(', ')
          : 'None yet'
      }</td></tr>
      <tr><td style="${tdStyle};color:#4B5563;">Out-of-Stock Items (${traffic.outOfStockCount})</td><td style="${tdRightStyle};color:${
        traffic.outOfStockCount > 0 ? '#B45309' : '#047857'
      };">${
        traffic.outOfStockItems.length > 0
          ? traffic.outOfStockItems.slice(0, 8).map((it) => escapeHtml(it.nameEn)).join(', ')
          : 'All items available'
      }</td></tr>
    </table>

    <!-- 7-Day Health History -->
    <h2 style="${h2Style}">7-Day Health History</h2>
    <table style="width:100%;border-collapse:collapse;">
      <thead>
        <tr>
          <th style="${thStyle}">Date</th>
          <th style="${thStyle}text-align:right;">Visitors</th>
          <th style="${thStyle}text-align:right;">Load</th>
          <th style="${thStyle}text-align:right;">API</th>
          <th style="${thStyle}text-align:right;">500 / 429</th>
          <th style="${thStyle}text-align:right;">Failed / Lock</th>
        </tr>
      </thead>
      <tbody>
        ${report.last7Days
          .map(
            (row) => `
            <tr>
              <td style="${tdStyle};font-weight:${row.dateKey === report.dateKey ? '700' : '400'};">${escapeHtml(row.dateKey)}</td>
              <td style="${tdRightStyle}">${row.uniqueVisitors}</td>
              <td style="${tdRightStyle}">${row.avgPageLoadSec !== null ? `${row.avgPageLoadSec.toFixed(2)}s` : '—'}</td>
              <td style="${tdRightStyle}">${row.avgApiResponseMs !== null ? `${row.avgApiResponseMs}ms` : '—'}</td>
              <td style="${tdRightStyle}">${row.server500Count} / ${row.rateLimitBlocks}</td>
              <td style="${tdRightStyle}">${row.failedAdminLogins} / ${row.lockoutsCount}</td>
            </tr>`
          )
          .join('')}
      </tbody>
    </table>

    <div style="margin-top:20px;padding-top:12px;border-top:1px solid #F3F4F6;font-size:11px;color:#9CA3AF;text-align:center;">
      Tokra Fresh Automated Read-Only Watchdog · ${escapeHtml(report.generatedAtPkt)}
    </div>
  </div>`;

  return {
    subject,
    htmlContent,
    textContent: textLines.join('\n'),
  };
}

export function formatWatchdogDiscordEmbed(
  report: WatchdogReportPayload,
  trigger: 'scheduled_8pm' | 'manual_test'
): DiscordEmbedPayload {
  const { verdict, summary, uptimeRobot: ur, performance: perf, errorsAndRateLimits: errs, security: sec, trafficAndStorefront: traffic } = report;

  const color =
    verdict.level === 'action_needed'
      ? 0xdc2626
      : verdict.level === 'warning'
      ? 0xd97706
      : 0x1b7f4b;

  const statusEmoji =
    verdict.level === 'action_needed' ? '🔴' : verdict.level === 'warning' ? '🟠' : '🟢';

  // 1. UptimeRobot Monitors & Incidents
  const urLines: string[] = [];
  if (!ur.configured) {
    urLines.push('Not configured (`UPTIMEROBOT_API_KEY` optional)');
  } else if (!ur.available) {
    urLines.push(`⚠️ Temporarily unavailable (${ur.error || 'timeout'})`);
  } else {
    urLines.push(`**${ur.statusHeadline}**`);
    for (const m of ur.monitors.slice(0, 6)) {
      const icon = m.statusLabel === 'UP' ? '🟢' : m.statusLabel === 'DOWN' ? '🔴' : '🟡';
      const u24 = m.uptime24hPercent !== null ? `${m.uptime24hPercent}%` : '—';
      const u7d = m.uptime7dPercent !== null ? `${m.uptime7dPercent}%` : '—';
      const ping = m.avgResponseTimeMs !== null ? `${m.avgResponseTimeMs}ms` : '—';
      urLines.push(`${icon} **${m.friendlyName}** (\`${m.displayUrl || m.url}\`) — **${m.statusLabel}** · 24h ${u24} · 7d ${u7d} · ${ping}`);
    }
    if (ur.downtimeIncidents24h.length > 0) {
      urLines.push('**Downtime Incidents (24h):**');
      for (const inc of ur.downtimeIncidents24h.slice(0, 4)) {
        urLines.push(`• ${inc.monitorName}: ${inc.startedAtPkt} (${inc.durationLabel}) — ${inc.reason}`);
      }
    }
  }

  // 2. Speed & API Performance
  const speedLines: string[] = [
    `• Page Load: **${perf.avgPageLoadSec !== null ? `${perf.avgPageLoadSec.toFixed(2)}s` : 'No samples'}** (${perf.pageLoadSamples} sessions)`,
    `• Storefront API: **${perf.storefrontAvgApiMs !== null ? `${perf.storefrontAvgApiMs} ms` : 'No samples'}** (${perf.storefrontApiSamples} calls) | Admin API: **${perf.adminAvgApiMs !== null ? `${perf.adminAvgApiMs} ms` : 'No samples'}** (${perf.adminApiSamples} calls)`,
    `• Peak API: **${perf.peakApiMs !== null ? `${perf.peakApiMs} ms` : '—'}**`,
  ];
  if (perf.slowestEndpoints.length > 0) {
    speedLines.push(
      `• Slowest: ${perf.slowestEndpoints
        .map((ep) => `\`${ep.route}\` ${ep.avgMs}ms (${ep.calls}x)`)
        .join(' · ')}`
    );
  }

  // 3. Errors & Rate Limits
  const errLines: string[] = [
    `• Server 500s: **${errs.server500Count}** | Rate-Limit Blocks (429): **${errs.rateLimitBlocks}**`,
  ];
  if (errs.recentEvents.length > 0) {
    for (const ev of errs.recentEvents.slice(0, 4)) {
      errLines.push(`• \`${ev.httpStatus}\` ${ev.timePkt} \`${ev.normalizedRoute}\` — ${ev.message.slice(0, 70)}`);
    }
  } else {
    errLines.push('No server errors or blocks recorded today.');
  }

  // 4. Security & Admin Access
  const secLines: string[] = [
    `• Admin Logins: **${sec.adminLoginsToday.length}** | Failed Attempts: **${sec.failedAdminLoginsToday.length}** | Lockouts: **${sec.adminLockoutCountToday}** admin / **${sec.customerLockoutCountToday}** cust | OTP Resets: **${sec.passwordResetRequestsCountToday}**`,
  ];
  if (sec.adminLoginsToday.length > 0) {
    secLines.push(
      `• Sign-ins: ${sec.adminLoginsToday
        .slice(0, 3)
        .map((ev) => `${ev.timePkt} \`${ev.ip}\` (${ev.geo})`)
        .join(' · ')}`
    );
  }
  if (sec.failedAdminLoginsToday.length > 0) {
    secLines.push(
      `• Failed: ${sec.failedAdminLoginsToday
        .slice(0, 3)
        .map((ev) => `${ev.timePkt} \`${ev.username}\` \`${ev.ip}\` (${ev.geo})`)
        .join(' · ')}`
    );
  }

  // 5. Traffic Snapshot (1-line, zero sales/money)
  const topViewedShort =
    traffic.topViewedToday.length > 0
      ? ` · Top Viewed: ${traffic.topViewedToday
          .slice(0, 3)
          .map((i) => `${i.nameEn} (${i.views})`)
          .join(', ')}`
      : '';
  const oosShort = traffic.outOfStockCount > 0 ? ` · Out of Stock: ${traffic.outOfStockCount}` : '';
  const trafficLine = `${traffic.uniqueVisitorsToday} visitors · ${traffic.pageViewsToday} views · ${traffic.newSignupsToday} new signups${topViewedShort}${oosShort}`;

  const rawFields: DiscordEmbedField[] = [
    { name: 'UptimeRobot Monitors & Incidents', value: truncateText(urLines.join('\n'), DISCORD_MAX_FIELD_VALUE) },
    { name: 'Website Speed & API Performance', value: truncateText(speedLines.join('\n'), DISCORD_MAX_FIELD_VALUE) },
    { name: 'Errors & Rate Limits', value: truncateText(errLines.join('\n'), DISCORD_MAX_FIELD_VALUE) },
    { name: 'Security & Admin Access', value: truncateText(secLines.join('\n'), DISCORD_MAX_FIELD_VALUE) },
    { name: 'Traffic & Storefront Interest', value: truncateText(trafficLine, DISCORD_MAX_FIELD_VALUE) },
  ];

  const title = truncateText(
    `${statusEmoji} Tokra ${trigger === 'manual_test' ? 'Live' : '8 PM'} Site Health — ${verdict.label}`,
    250
  );
  const description = truncateText(
    `${report.generatedAtPkt}\n**Uptime:** ${summary.uptimeLabel} · **Load:** ${summary.avgLoadLabel} · **Storefront API:** ${summary.storefrontApiLabel} · **500s:** ${summary.server500Count} · **Failed Logins:** ${summary.failedAdminLoginsCount}`,
    1000
  );
  const footerText = `Tokra Read-Only Health & Security Watchdog · ${report.dateKey}`;

  // Enforce total Discord embed character ceiling strictly
  let totalChars = title.length + description.length + footerText.length;
  const fields: DiscordEmbedField[] = [];
  for (const f of rawFields) {
    const remaining = DISCORD_MAX_EMBED_TOTAL - totalChars - f.name.length;
    if (remaining <= 20) break;
    const val = f.value.length > remaining ? truncateText(f.value, remaining) : f.value;
    fields.push({ name: f.name, value: val });
    totalChars += f.name.length + val.length;
  }

  return {
    title,
    description,
    color,
    fields,
    footer: { text: footerText },
    timestamp: report.generatedAtIso,
  };
}

export async function dispatchWatchdogReport(
  env: WorkerEnv,
  report: WatchdogReportPayload,
  trigger: 'scheduled_8pm' | 'manual_test'
): Promise<WatchdogDispatchStatus> {
  const emailFormatted = formatWatchdogEmailReport(report, trigger);
  const discordEmbed = formatWatchdogDiscordEmbed(report, trigger);

  const [emailRes, discordRes] = await Promise.all([
    sendBrevoWatchdogEmail(
      env,
      emailFormatted.subject,
      emailFormatted.htmlContent,
      emailFormatted.textContent
    ),
    sendDiscordWebhookPayload(env, { embeds: [discordEmbed] }),
  ]);

  const emailConfigured = Boolean(
    (env.BREVO_API_KEY ?? '').trim() &&
      (env.BREVO_FROM_EMAIL ?? '').trim() &&
      getWatchdogAlertRecipientEmail(env)
  );

  return {
    emailConfigured,
    emailSent: emailRes.sent,
    emailRecipientMasked: emailRes.recipientMasked,
    ...(emailRes.error ? { emailError: emailRes.error } : {}),
    discordConfigured: discordRes.configured,
    discordSent: discordRes.sent,
    ...(discordRes.error ? { discordError: discordRes.error } : {}),
  };
}
