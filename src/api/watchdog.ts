// Strictly Read-Only Tokra Daily 8 PM Watchdog, Detailed Business/Security Reporter,
// UptimeRobot Read-Only Client, Brevo Email & Discord Webhook Notifier, and Lightweight Telemetry
import type { D1DatabaseLike, WorkerEnv } from '../apiHandler';
import type {
  LiveWalletSnapshot,
  OrderItem,
  SecurityAuditEventRecord,
  SecurityAuditEventType,
  UptimeRobotIncident,
  UptimeRobotMonitorSummary,
  UptimeRobotReportSection,
  WatchdogDispatchStatus,
  WatchdogFailedOrderItem,
  WatchdogReportPayload,
  WatchdogRiderActivityRow,
  WatchdogSevenDaySummaryRow,
  WatchdogStockAlertItem,
  WatchdogTopSellingItem,
  WatchdogTopViewedItem,
} from '../types';
import { getTodayDateKey } from '../utils/calculations';
import { getExternalTimeoutSignal, sha256HexString } from './security';

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const EMERGENCY_ALERT_COOLDOWN_MS = 30 * 60 * 1000; // Max 1 emergency alert per 30 min per event type
const API_PERF_FLUSH_INTERVAL_MS = 15_000;
const UPTIMEROBOT_CACHE_TTL_MS = 45_000;
const PRODUCT_ID_SAFE_RE = /^[A-Za-z0-9_-]{1,64}$/;
const DISCORD_MAX_CONTENT_LEN = 1950; // Safely below Discord's strict 2000-character limit

interface ApiPerfBuffer {
  dateKey: string;
  apiTimeSumMs: number;
  apiSamples: number;
  rateLimitBlocks: number;
  lastFlushAtMs: number;
  flushing: boolean;
}

const apiPerfBufferByDb = new WeakMap<D1DatabaseLike, ApiPerfBuffer>();
let uptimeRobotCache: { apiKeyHash: string; expiresAtMs: number; section: UptimeRobotReportSection } | null = null;

export function shiftPktDateKey(baseDateKey: string, deltaDays: number): string {
  const [y, m, d] = baseDateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatUtcToPktTime(rawUtc: string): string {
  const trimmed = String(rawUtc || '').trim();
  if (!trimmed) return '';
  const isoCandidate = trimmed.includes('T')
    ? trimmed.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(trimmed)
      ? trimmed
      : `${trimmed}Z`
    : `${trimmed.replace(' ', 'T')}Z`;
  const parsed = new Date(isoCandidate);
  if (Number.isNaN(parsed.getTime())) return trimmed.slice(0, 19);
  const pkt = new Date(parsed.getTime() + PKT_OFFSET_MS);
  const h24 = pkt.getUTCHours();
  const mins = String(pkt.getUTCMinutes()).padStart(2, '0');
  const secs = String(pkt.getUTCSeconds()).padStart(2, '0');
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${String(h12).padStart(2, '0')}:${mins}:${secs} ${ampm} PKT`;
}

export function formatNowPktDateTime(date: Date = new Date()): string {
  const dateKey = getTodayDateKey(date);
  const timeStr = formatUtcToPktTime(date.toISOString());
  return `${dateKey} · ${timeStr}`;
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

function formatRsPlain(amount: number): string {
  const rounded = Math.round(Number(amount) || 0);
  const sign = rounded < 0 ? '-' : '';
  return `${sign}Rs ${Math.abs(rounded).toLocaleString('en-US')}`;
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
      'INSERT OR IGNORE INTO daily_visitor_hashes (date_key, visitor_hash, created_at) VALUES (?, ?, datetime(\'now\'))'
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

export async function flushApiPerfBuffer(db: D1DatabaseLike): Promise<void> {
  const buf = apiPerfBufferByDb.get(db);
  if (!buf || buf.flushing) return;
  if (buf.apiSamples === 0 && buf.rateLimitBlocks === 0) return;

  const dateKey = buf.dateKey;
  const sumMs = buf.apiTimeSumMs;
  const samples = buf.apiSamples;
  const blocks = buf.rateLimitBlocks;

  buf.apiTimeSumMs = 0;
  buf.apiSamples = 0;
  buf.rateLimitBlocks = 0;
  buf.lastFlushAtMs = Date.now();
  buf.flushing = true;

  try {
    await db
      .prepare(
        `INSERT INTO daily_site_metrics (
           date_key, api_time_sum_ms, api_samples, rate_limit_blocks, updated_at
         ) VALUES (?, ?, ?, ?, datetime('now'))
         ON CONFLICT(date_key) DO UPDATE SET
           api_time_sum_ms = daily_site_metrics.api_time_sum_ms + excluded.api_time_sum_ms,
           api_samples = daily_site_metrics.api_samples + excluded.api_samples,
           rate_limit_blocks = daily_site_metrics.rate_limit_blocks + excluded.rate_limit_blocks,
           updated_at = datetime('now')`
      )
      .bind(dateKey, sumMs, samples, blocks)
      .run();
  } catch {
    // Non-fatal telemetry flush
  } finally {
    buf.flushing = false;
  }
}

export function recordApiRequestMetrics(
  db: D1DatabaseLike,
  elapsedMs: number,
  statusCode: number,
  ctx?: { waitUntil(promise: Promise<unknown>): void }
): void {
  const today = getTodayDateKey();
  const now = Date.now();
  let buf = apiPerfBufferByDb.get(db);

  if (!buf) {
    buf = {
      dateKey: today,
      apiTimeSumMs: 0,
      apiSamples: 0,
      rateLimitBlocks: 0,
      lastFlushAtMs: 0,
      flushing: false,
    };
    apiPerfBufferByDb.set(db, buf);
  } else if (buf.dateKey !== today) {
    // Day rolled over in PKT — flush previous day asynchronously and reset for today
    const prevFlush = flushApiPerfBuffer(db);
    if (ctx?.waitUntil) ctx.waitUntil(prevFlush);
    buf.dateKey = today;
  }

  const clampedMs = Math.max(0, Math.min(30_000, Math.round(elapsedMs)));
  buf.apiTimeSumMs += clampedMs;
  buf.apiSamples += 1;
  if (statusCode === 429) {
    buf.rateLimitBlocks += 1;
  }

  if (now - buf.lastFlushAtMs >= API_PERF_FLUSH_INTERVAL_MS || buf.apiSamples >= 25) {
    const flushPromise = flushApiPerfBuffer(db);
    if (ctx?.waitUntil) {
      ctx.waitUntil(flushPromise);
    }
  }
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

async function sendDiscordWebhookMessage(
  env: WorkerEnv,
  content: string
): Promise<{ configured: boolean; sent: boolean; error?: string }> {
  const rawUrl = (env.DISCORD_WEBHOOK_URL ?? '').trim();
  if (!rawUrl) {
    return { configured: false, sent: false };
  }
  if (!isValidDiscordWebhookUrl(rawUrl)) {
    console.error('[Tokra Watchdog] Invalid DISCORD_WEBHOOK_URL configured (must be https://discord.com/api/webhooks/...).');
    return { configured: true, sent: false, error: 'Invalid Discord Webhook URL format' };
  }

  const safeContent =
    content.length > DISCORD_MAX_CONTENT_LEN
      ? `${content.slice(0, DISCORD_MAX_CONTENT_LEN - 16)}\n...(truncated)`
      : content;

  try {
    const res = await fetch(rawUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: safeContent }),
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

  const nowPkt = formatNowPktDateTime();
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
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:600px;margin:0 auto;color:#111827;">
      <div style="background:#DC2626;color:#FFFFFF;padding:16px 20px;border-radius:10px 10px 0 0;">
        <h2 style="margin:0;font-size:17px;">${escapeHtml(subject)}</h2>
        <p style="margin:4px 0 0;font-size:12px;opacity:0.9;">${escapeHtml(nowPkt)}</p>
      </div>
      <div style="border:1px solid #FCA5A5;border-top:none;padding:16px 20px;border-radius:0 0 10px 10px;background:#FEF2F2;">
        <p style="margin:6px 0;font-size:13px;"><strong>Event:</strong> ${
          isLockout ? 'Admin Brute-Force Lockout Triggered' : `${context.recentCount ?? 5} Server 500 Errors within 10 Minutes`
        }</p>
        ${isLockout ? `<p style="margin:6px 0;font-size:13px;"><strong>Username:</strong> ${escapeHtml(safeUser)}</p>` : ''}
        <p style="margin:6px 0;font-size:13px;"><strong>IP Address:</strong> ${escapeHtml(safeIp)}</p>
        <p style="margin:6px 0;font-size:13px;"><strong>Geo Location:</strong> ${escapeHtml(safeGeo)}</p>
        <p style="margin:6px 0;font-size:13px;"><strong>Details:</strong> ${escapeHtml(safeDetails)}</p>
        <p style="margin:12px 0 0;font-size:11px;color:#7F1D1D;">Throttled to max 1 alert per 30 minutes per event type.</p>
      </div>
    </div>
  `;

  const discordText = [
    `🚨 **${subject}**`,
    `• **Time:** ${nowPkt}`,
    isLockout ? `• **Username:** \`${safeUser}\`` : `• **500 Count (10m):** \`${context.recentCount ?? 5}\``,
    `• **IP / Geo:** \`${safeIp}\` (${safeGeo})`,
    `• **Details:** ${safeDetails}`,
  ].join('\n');

  await Promise.allSettled([
    sendBrevoWatchdogEmail(env, subject, htmlContent, textContent),
    sendDiscordWebhookMessage(env, discordText),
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

// ---------- UPTIMEROBOT READ-ONLY INTEGRATION ----------

export async function fetchUptimeRobotSection(
  env: WorkerEnv,
  todayKey: string,
  forceFresh = false
): Promise<UptimeRobotReportSection> {
  const apiKey = (env.UPTIMEROBOT_API_KEY ?? '').trim();
  if (!apiKey) {
    return {
      configured: false,
      available: false,
      overallStatus: 'unconfigured',
      uptime24hPercent: null,
      uptime7dPercent: null,
      avgPingMs: null,
      monitors: [],
      downtimeIncidentsToday: [],
    };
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
    form.set('custom_uptime_ratios', '1-7');
    form.set('response_times', '1');
    form.set('response_times_limit', '12');
    form.set('logs', '1');
    form.set('logs_limit', '5');

    const res = await fetch('https://api.uptimerobot.com/v2/getMonitors', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: getExternalTimeoutSignal(),
    });

    if (!res.ok) {
      return {
        configured: true,
        available: false,
        overallStatus: 'unavailable',
        uptime24hPercent: null,
        uptime7dPercent: null,
        avgPingMs: null,
        monitors: [],
        downtimeIncidentsToday: [],
        error: `UptimeRobot HTTP ${res.status}`,
      };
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
      return {
        configured: true,
        available: false,
        overallStatus: 'unavailable',
        uptime24hPercent: null,
        uptime7dPercent: null,
        avgPingMs: null,
        monitors: [],
        downtimeIncidentsToday: [],
        error: sanitizeSecurityText(data?.error?.message || 'UptimeRobot API returned fail status', 120),
      };
    }

    const monitors: UptimeRobotMonitorSummary[] = [];
    const downtimeIncidentsToday: UptimeRobotIncident[] = [];
    let sum24h = 0;
    let count24h = 0;
    let sum7d = 0;
    let count7d = 0;
    let sumPing = 0;
    let countPing = 0;
    let anyDown = false;
    let anySeemsDown = false;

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
      if (status === 'down') anyDown = true;
      if (status === 'seems_down') anySeemsDown = true;

      const ratioParts = String(m.custom_uptime_ratio ?? '')
        .split('-')
        .map((p) => Number(p.trim()));
      const uptime24h =
        ratioParts.length >= 1 && Number.isFinite(ratioParts[0]) ? Math.round(ratioParts[0] * 100) / 100 : null;
      const uptime7d =
        ratioParts.length >= 2 && Number.isFinite(ratioParts[1])
          ? Math.round(ratioParts[1] * 100) / 100
          : uptime24h;

      if (uptime24h !== null) {
        sum24h += uptime24h;
        count24h += 1;
      }
      if (uptime7d !== null) {
        sum7d += uptime7d;
        count7d += 1;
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

      const friendlyName = String(m.friendly_name || 'Tokra Monitor').slice(0, 80);
      monitors.push({
        id: String(m.id ?? ''),
        friendlyName,
        url: String(m.url || '').slice(0, 160),
        status,
        uptime24hPercent: uptime24h,
        uptime7dPercent: uptime7d,
        avgResponseTimeMs: avgResp,
      });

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
          const dt = new Date(epochMs);
          if (getTodayDateKey(dt) !== todayKey) continue;
          downtimeIncidentsToday.push({
            monitorName: friendlyName,
            startedAtPkt: formatUtcToPktTime(dt.toISOString()),
            durationSec: Math.max(0, Math.round(Number(lg.duration ?? 0))),
            reason: sanitizeSecurityText(lg.reason?.detail || String(lg.reason?.code || 'Downtime'), 120),
          });
        }
      }
    }

    const overallStatus: UptimeRobotReportSection['overallStatus'] =
      monitors.length === 0
        ? 'unavailable'
        : anyDown
        ? 'down'
        : anySeemsDown
        ? 'degraded'
        : 'up';

    const section: UptimeRobotReportSection = {
      configured: true,
      available: true,
      overallStatus,
      uptime24hPercent: count24h > 0 ? Math.round((sum24h / count24h) * 100) / 100 : null,
      uptime7dPercent: count7d > 0 ? Math.round((sum7d / count7d) * 100) / 100 : null,
      avgPingMs: countPing > 0 ? Math.round(sumPing / countPing) : null,
      monitors,
      downtimeIncidentsToday,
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
    return {
      configured: true,
      available: false,
      overallStatus: 'unavailable',
      uptime24hPercent: null,
      uptime7dPercent: null,
      avgPingMs: null,
      monitors: [],
      downtimeIncidentsToday: [],
      error: 'UptimeRobot request failed or timed out',
    };
  }
}

// ---------- STRICTLY READ-ONLY A-TO-Z REPORT COMPILER ----------

export async function compileWatchdogReport(
  env: WorkerEnv,
  computeLiveWallet: (db: D1DatabaseLike) => Promise<LiveWalletSnapshot>,
  opts: { forceFreshUptime?: boolean } = {}
): Promise<WatchdogReportPayload> {
  // Flush any buffered sub-15s API latency / rate-limit samples so numbers are 100% live
  await flushApiPerfBuffer(env.DB);

  const now = new Date();
  const todayKey = getTodayDateKey(now);
  const sevenDayStartKey = shiftPktDateKey(todayKey, -6);
  const recipientEmail = getWatchdogAlertRecipientEmail(env);

  const [
    liveWallet,
    uptimeRobot,
    todayOrdersRes,
    channelSalesTodayRes,
    refundsTodayRow,
    expensesTodayRow,
    purchasesTodayRow,
    creditGivenTodayRow,
    vasooliTodayRow,
    productsRes,
    newSignupsRow,
    repeatCustomersRes,
    ridersRes,
    unsettledRiderOrdersRes,
    metrics7dRes,
    securityTodayRes,
    passwordResetsTodayRow,
    orders7dAggRes,
    archived7dRes,
    channel7dAggRes,
    refunds7dAggRes,
    expenses7dAggRes,
    security7dAggRes,
  ] = await Promise.all([
    computeLiveWallet(env.DB),
    fetchUptimeRobotSection(env, todayKey, Boolean(opts.forceFreshUptime)),
    env.DB.prepare(
      `SELECT id, order_number, customer_id, customer_name, customer_phone, items_json, total,
              payment_method, payment_status, payment_collected_method, status, failed_reason,
              rider_id, rider_name, rider_settled_at, date_key
       FROM orders
       WHERE date_key = ?
       ORDER BY created_at DESC`
    )
      .bind(todayKey)
      .all<Record<string, unknown>>(),
    env.DB.prepare('SELECT channel, COALESCE(SUM(amount), 0) AS total_amt FROM channel_sales WHERE date_key = ? GROUP BY channel')
      .bind(todayKey)
      .all<{ channel: string; total_amt: number }>(),
    env.DB.prepare('SELECT COALESCE(SUM(amount), 0) AS total_amt FROM refunds WHERE date_key = ?')
      .bind(todayKey)
      .first<{ total_amt: number }>(),
    env.DB.prepare('SELECT COALESCE(SUM(amount), 0) AS total_amt FROM expenses WHERE date_key = ?')
      .bind(todayKey)
      .first<{ total_amt: number }>(),
    env.DB.prepare(
      'SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount), 0) AS total_amt, COALESCE(SUM(amount_paid_now), 0) AS paid_amt FROM purchases WHERE date_key = ?'
    )
      .bind(todayKey)
      .first<{ cnt: number; total_amt: number; paid_amt: number }>(),
    env.DB.prepare('SELECT COALESCE(SUM(amount_due), 0) AS total_due FROM customer_credit WHERE date_key = ?')
      .bind(todayKey)
      .first<{ total_due: number }>(),
    env.DB.prepare(
      "SELECT COALESCE(SUM(amount), 0) AS total_paid FROM customer_credit_payments WHERE date_key = ? AND payment_method != 'refund_credit'"
    )
      .bind(todayKey)
      .first<{ total_paid: number }>(),
    env.DB.prepare('SELECT id, name_en, unit, in_stock, stock_qty FROM products ORDER BY sort_order ASC, name_en ASC').all<{
      id: string;
      name_en: string;
      unit: string;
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
    env.DB.prepare('SELECT id, phone, total_orders FROM customers WHERE total_orders > 1 LIMIT 5000').all<{
      id: string;
      phone: string;
      total_orders: number;
    }>(),
    env.DB.prepare('SELECT uid, name, active FROM riders ORDER BY active DESC, name ASC').all<{
      uid: string;
      name: string;
      active: number;
    }>(),
    env.DB.prepare(
      `SELECT rider_id, rider_name, COALESCE(SUM(total), 0) AS unsettled_cash
       FROM orders
       WHERE status = 'delivered'
         AND rider_id != ''
         AND rider_settled_at IS NULL
         AND payment_status = 'paid'
         AND (
           payment_collected_method = 'cash'
           OR (payment_collected_method = '' AND payment_method = 'cod')
         )
       GROUP BY rider_id, rider_name`
    ).all<{ rider_id: string; rider_name: string; unsettled_cash: number }>(),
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
              COUNT(*) AS total_orders,
              SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered_orders,
              COALESCE(SUM(CASE WHEN status NOT IN ('cancelled', 'failed') THEN total ELSE 0 END), 0) AS online_sales
       FROM orders
       WHERE date_key >= ?
       GROUP BY date_key`
    )
      .bind(sevenDayStartKey)
      .all<{ date_key: string; total_orders: number; delivered_orders: number; online_sales: number }>(),
    env.DB.prepare(
      'SELECT date_key, order_count, total_sales, compressed_payload FROM archived_orders WHERE date_key >= ?'
    )
      .bind(sevenDayStartKey)
      .all<{ date_key: string; order_count: number; total_sales: number; compressed_payload: string }>(),
    env.DB.prepare(
      'SELECT date_key, COALESCE(SUM(amount), 0) AS total_amt FROM channel_sales WHERE date_key >= ? GROUP BY date_key'
    )
      .bind(sevenDayStartKey)
      .all<{ date_key: string; total_amt: number }>(),
    env.DB.prepare(
      'SELECT date_key, COALESCE(SUM(amount), 0) AS total_amt FROM refunds WHERE date_key >= ? GROUP BY date_key'
    )
      .bind(sevenDayStartKey)
      .all<{ date_key: string; total_amt: number }>(),
    env.DB.prepare(
      'SELECT date_key, COALESCE(SUM(amount), 0) AS total_amt FROM expenses WHERE date_key >= ? GROUP BY date_key'
    )
      .bind(sevenDayStartKey)
      .all<{ date_key: string; total_amt: number }>(),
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
  ]);

  // --- Section A: Orders & Sales + Item Sales + Returning/Guest + Rider today counters ---
  const todayOrderRows = todayOrdersRes.results ?? [];
  let totalOrders = 0;
  let deliveredCount = 0;
  let pendingCount = 0;
  let confirmedCount = 0;
  let cancelledCount = 0;
  let failedCount = 0;
  let onlineSalesTotal = 0;
  let validRevenueOrderCount = 0;
  const failedOrders: WatchdogFailedOrderItem[] = [];

  const repeatCustomerIds = new Set<string>();
  const repeatPhones = new Set<string>();
  for (const rc of repeatCustomersRes.results ?? []) {
    if (rc.id) repeatCustomerIds.add(String(rc.id));
    if (rc.phone) repeatPhones.add(String(rc.phone));
  }

  let returningAccountOrdersToday = 0;
  let repeatBuyerOrdersToday = 0;
  let guestOrdersToday = 0;

  const itemSalesMap = new Map<string, WatchdogTopSellingItem>();
  const riderMap = new Map<string, WatchdogRiderActivityRow>();
  for (const r of ridersRes.results ?? []) {
    riderMap.set(String(r.uid), {
      riderId: String(r.uid),
      riderName: String(r.name || 'Rider'),
      active: Number(r.active ?? 1) === 1,
      deliveriesCompletedToday: 0,
      failedDeliveriesToday: 0,
      cashCollectedToday: 0,
      unsettledCashPending: 0,
    });
  }

  for (const row of todayOrderRows) {
    totalOrders += 1;
    const st = String(row.status || 'pending');
    const ordTotal = Math.round(Number(row.total ?? 0));
    const cid = String(row.customer_id || '').trim();
    const cphone = String(row.customer_phone || '').trim();
    const rid = String(row.rider_id || '').trim();
    const rname = String(row.rider_name || 'Rider').trim() || 'Rider';

    if (cid) {
      returningAccountOrdersToday += 1;
    } else {
      guestOrdersToday += 1;
    }
    if ((cid && repeatCustomerIds.has(cid)) || (cphone && repeatPhones.has(cphone))) {
      repeatBuyerOrdersToday += 1;
    }

    if (st === 'delivered') deliveredCount += 1;
    else if (st === 'confirmed') confirmedCount += 1;
    else if (st === 'cancelled') cancelledCount += 1;
    else if (st === 'failed') {
      failedCount += 1;
      failedOrders.push({
        orderNumber: String(row.order_number || row.id || ''),
        customerName: String(row.customer_name || 'Customer'),
        riderName: rname,
        total: ordTotal,
        reason: String(row.failed_reason || 'No reason provided'),
      });
    } else {
      pendingCount += 1;
    }

    if (rid) {
      const rEntry = riderMap.get(rid) ?? {
        riderId: rid,
        riderName: rname,
        active: true,
        deliveriesCompletedToday: 0,
        failedDeliveriesToday: 0,
        cashCollectedToday: 0,
        unsettledCashPending: 0,
      };
      if (st === 'delivered') {
        rEntry.deliveriesCompletedToday += 1;
        const pcm = String(row.payment_collected_method || '');
        const pm = String(row.payment_method || '');
        const ps = String(row.payment_status || '');
        const isCashPaid =
          ps === 'paid' && (pcm === 'cash' || (!pcm && pm === 'cod'));
        if (isCashPaid) {
          rEntry.cashCollectedToday += ordTotal;
        }
      } else if (st === 'failed') {
        rEntry.failedDeliveriesToday += 1;
      }
      riderMap.set(rid, rEntry);
    }

    if (st !== 'cancelled' && st !== 'failed') {
      onlineSalesTotal += ordTotal;
      validRevenueOrderCount += 1;

      try {
        const parsedItems = JSON.parse(String(row.items_json || '[]')) as OrderItem[];
        if (Array.isArray(parsedItems)) {
          for (const it of parsedItems) {
            const key = String(it.productId || it.nameEn || '').trim();
            if (!key) continue;
            const prev = itemSalesMap.get(key) ?? {
              productId: String(it.productId || key),
              nameEn: String(it.nameEn || key),
              unit: String(it.unit || 'kg'),
              qtySold: 0,
              revenue: 0,
            };
            const qty = Number(it.qty ?? 0);
            const lineTotal = Math.round(
              Number(it.lineTotal ?? Number(it.pricePerUnit ?? 0) * qty)
            );
            prev.qtySold = Math.round((prev.qtySold + qty) * 1000) / 1000;
            prev.revenue += lineTotal;
            itemSalesMap.set(key, prev);
          }
        }
      } catch {
        // ignore malformed items_json
      }
    }
  }

  let offlineDukaanSales = 0;
  let mandiPhadiSales = 0;
  for (const cs of channelSalesTodayRes.results ?? []) {
    const amt = Math.round(Number(cs.total_amt ?? 0));
    if (cs.channel === 'mandi_phadi') mandiPhadiSales += amt;
    else offlineDukaanSales += amt;
  }
  const offlineMandiSalesTotal = offlineDukaanSales + mandiPhadiSales;
  const refundsTotal = Math.round(Number(refundsTodayRow?.total_amt ?? 0));
  const netRevenue = onlineSalesTotal + offlineMandiSalesTotal - refundsTotal;
  const averageOrderValue =
    validRevenueOrderCount > 0 ? Math.round(onlineSalesTotal / validRevenueOrderCount) : 0;

  // --- Section B: Khata & Cash Flow Today ---
  const totalExpensesToday = Math.round(Number(expensesTodayRow?.total_amt ?? 0));
  const stockPurchasesTotalToday = Math.round(Number(purchasesTodayRow?.total_amt ?? 0));
  const stockPurchasesPaidToday = Math.round(Number(purchasesTodayRow?.paid_amt ?? 0));
  const stockBillsCountToday = Number(purchasesTodayRow?.cnt ?? 0);
  const newUdhaarGivenToday = Math.round(Number(creditGivenTodayRow?.total_due ?? 0));
  const udhaarVasooliToday = Math.round(Number(vasooliTodayRow?.total_paid ?? 0));

  // --- Section C: Products & Inventory Alerts ---
  const topSellingToday = Array.from(itemSalesMap.values())
    .sort((a, b) => b.revenue - a.revenue || b.qtySold - a.qtySold)
    .slice(0, 5);

  const productsById = new Map<
    string,
    { id: string; nameEn: string; unit: string; inStock: boolean; stockQty: number | null }
  >();
  const stockAlerts: WatchdogStockAlertItem[] = [];
  for (const p of productsRes.results ?? []) {
    const inStock = Number(p.in_stock ?? 1) === 1;
    const stockQty =
      p.stock_qty === null || p.stock_qty === undefined ? null : Number(p.stock_qty);
    productsById.set(String(p.id), {
      id: String(p.id),
      nameEn: String(p.name_en || p.id),
      unit: String(p.unit || 'kg'),
      inStock,
      stockQty,
    });

    if (!inStock || (stockQty !== null && stockQty <= 0)) {
      stockAlerts.push({
        productId: String(p.id),
        nameEn: String(p.name_en || p.id),
        unit: String(p.unit || 'kg'),
        inStock: false,
        stockQty,
        alertKind: 'out_of_stock',
      });
    } else if (stockQty !== null && stockQty > 0 && stockQty <= 5) {
      stockAlerts.push({
        productId: String(p.id),
        nameEn: String(p.name_en || p.id),
        unit: String(p.unit || 'kg'),
        inStock: true,
        stockQty,
        alertKind: 'low_stock',
      });
    }
  }

  // Extract today's daily_site_metrics row
  const metricsByDate = new Map<string, Record<string, unknown>>();
  for (const m of metrics7dRes.results ?? []) {
    metricsByDate.set(String(m.date_key), m);
  }
  const todayMetrics = metricsByDate.get(todayKey);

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

  // --- Section E: Rider Activity + Unsettled Cash ---
  let totalUnsettledCashPending = 0;
  for (const u of unsettledRiderOrdersRes.results ?? []) {
    const rid = String(u.rider_id || '').trim();
    const amt = Math.round(Number(u.unsettled_cash ?? 0));
    totalUnsettledCashPending += amt;
    if (!rid) continue;
    const rEntry = riderMap.get(rid) ?? {
      riderId: rid,
      riderName: String(u.rider_name || 'Rider'),
      active: true,
      deliveriesCompletedToday: 0,
      failedDeliveriesToday: 0,
      cashCollectedToday: 0,
      unsettledCashPending: 0,
    };
    rEntry.unsettledCashPending = amt;
    riderMap.set(rid, rEntry);
  }
  const riderList = Array.from(riderMap.values()).sort(
    (a, b) =>
      b.deliveriesCompletedToday - a.deliveriesCompletedToday ||
      b.unsettledCashPending - a.unsettledCashPending ||
      a.riderName.localeCompare(b.riderName)
  );

  // --- Section F: Website Speed & Server Health ---
  const uniqueVisitorsToday = Number(todayMetrics?.unique_visitors ?? 0);
  const pageViewsToday = Number(todayMetrics?.page_views ?? 0);
  const pageLoadSamples = Number(todayMetrics?.load_time_samples ?? 0);
  const loadTimeSumMs = Number(todayMetrics?.load_time_sum_ms ?? 0);
  const avgPageLoadSec =
    pageLoadSamples > 0 ? Math.round((loadTimeSumMs / pageLoadSamples / 1000) * 100) / 100 : null;
  const apiSamples = Number(todayMetrics?.api_samples ?? 0);
  const apiTimeSumMs = Number(todayMetrics?.api_time_sum_ms ?? 0);
  const avgApiResponseMs = apiSamples > 0 ? Math.round(apiTimeSumMs / apiSamples) : null;
  const server500Count = Number(todayMetrics?.server_500_count ?? 0);
  const rateLimitBlocks = Number(todayMetrics?.rate_limit_blocks ?? 0);

  // --- Section G: Security & Admin Logins ---
  const adminLoginsToday: SecurityAuditEventRecord[] = [];
  const failedAdminLoginsToday: SecurityAuditEventRecord[] = [];
  const accountLockoutsToday: SecurityAuditEventRecord[] = [];
  const server500EventsToday: SecurityAuditEventRecord[] = [];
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
    } else if (et === 'server_500') {
      server500EventsToday.push(rec);
    }
  }
  const passwordResetRequestsCountToday = Math.max(
    resetEventsCount,
    Number(passwordResetsTodayRow?.cnt ?? 0)
  );

  // --- Last 7 Days Summary ---
  const activeOrders7d = new Map(
    (orders7dAggRes.results ?? []).map((r) => [String(r.date_key), r])
  );
  const archived7d = new Map(
    (archived7dRes.results ?? []).map((r) => [String(r.date_key), r])
  );
  const channel7d = new Map(
    (channel7dAggRes.results ?? []).map((r) => [String(r.date_key), Number(r.total_amt ?? 0)])
  );
  const refunds7d = new Map(
    (refunds7dAggRes.results ?? []).map((r) => [String(r.date_key), Number(r.total_amt ?? 0)])
  );
  const expenses7d = new Map(
    (expenses7dAggRes.results ?? []).map((r) => [String(r.date_key), Number(r.total_amt ?? 0)])
  );
  const sec7d = new Map(
    (security7dAggRes.results ?? []).map((r) => [String(r.date_key), r])
  );

  const last7Days: WatchdogSevenDaySummaryRow[] = [];
  for (let offset = 0; offset >= -6; offset--) {
    const dk = shiftPktDateKey(todayKey, offset);
    const act = activeOrders7d.get(dk);
    const arch = archived7d.get(dk);
    let archDelivered = 0;
    let archTotalOrders = Number(arch?.order_count ?? 0);
    if (arch?.compressed_payload) {
      try {
        const parsed = JSON.parse(arch.compressed_payload) as Array<{ st?: string }>;
        if (Array.isArray(parsed)) {
          archTotalOrders = parsed.length;
          archDelivered = parsed.filter((o) => o.st === 'delivered').length;
        }
      } catch {
        archDelivered = Number(arch?.order_count ?? 0);
      }
    }
    const dayTotalOrders = Number(act?.total_orders ?? 0) + archTotalOrders;
    const dayDelivered = Number(act?.delivered_orders ?? 0) + archDelivered;
    const dayOnlineSales = Math.round(
      Number(act?.online_sales ?? 0) + Number(arch?.total_sales ?? 0)
    );
    const dayChannelSales = Math.round(channel7d.get(dk) ?? 0);
    const dayRefunds = Math.round(refunds7d.get(dk) ?? 0);
    const dayExpenses = Math.round(expenses7d.get(dk) ?? 0);
    const m = metricsByDate.get(dk);
    const mLoadSamples = Number(m?.load_time_samples ?? 0);
    const mApiSamples = Number(m?.api_samples ?? 0);
    const sec = sec7d.get(dk);

    last7Days.push({
      dateKey: dk,
      totalOrders: dayTotalOrders,
      deliveredOrders: dayDelivered,
      netRevenue: dayOnlineSales + dayChannelSales - dayRefunds,
      expensesTotal: dayExpenses,
      uniqueVisitors: Number(m?.unique_visitors ?? 0),
      pageViews: Number(m?.page_views ?? 0),
      avgPageLoadSec:
        mLoadSamples > 0
          ? Math.round((Number(m?.load_time_sum_ms ?? 0) / mLoadSamples / 1000) * 100) / 100
          : null,
      avgApiResponseMs:
        mApiSamples > 0 ? Math.round(Number(m?.api_time_sum_ms ?? 0) / mApiSamples) : null,
      server500Count: Number(m?.server_500_count ?? 0),
      rateLimitBlocks: Number(m?.rate_limit_blocks ?? 0),
      failedAdminLogins: Number(sec?.failed_admin ?? 0),
      lockoutsCount: Number(sec?.lockouts ?? 0),
    });
  }

  const emailConfigured = Boolean(
    (env.BREVO_API_KEY ?? '').trim() &&
      (env.BREVO_FROM_EMAIL ?? '').trim() &&
      recipientEmail
  );
  const discordConfigured = Boolean((env.DISCORD_WEBHOOK_URL ?? '').trim());

  return {
    generatedAtIso: now.toISOString(),
    generatedAtPkt: formatNowPktDateTime(now),
    dateKey: todayKey,
    channels: {
      emailConfigured,
      emailRecipientMasked: maskEmailForDisplay(recipientEmail),
      discordConfigured,
      uptimeRobotConfigured: uptimeRobot.configured,
    },
    ordersAndSales: {
      totalOrders,
      deliveredCount,
      pendingConfirmedCount: pendingCount + confirmedCount,
      pendingCount,
      confirmedCount,
      cancelledCount,
      failedCount,
      failedOrders,
      onlineSalesTotal,
      offlineMandiSalesTotal,
      offlineDukaanSales,
      mandiPhadiSales,
      refundsTotal,
      netRevenue,
      averageOrderValue,
    },
    khataAndCashFlow: {
      cashInGallaToday: Math.round(liveWallet.todayGallaIn),
      bankOnlineInToday: Math.round(liveWallet.todayBankIn),
      totalExpensesToday,
      stockPurchasesTotalToday,
      stockPurchasesPaidToday,
      stockBillsCountToday,
      newUdhaarGivenToday,
      udhaarVasooliToday,
      liveCashInHand: Math.round(liveWallet.gallaCashInHand),
      liveBankBalance: Math.round(liveWallet.totalBankBalance),
    },
    productsAndInventory: {
      topSellingToday,
      topViewedToday,
      stockAlerts,
    },
    customersAndTraffic: {
      uniqueVisitorsToday,
      pageViewsToday,
      newSignupsToday: Number(newSignupsRow?.cnt ?? 0),
      returningAccountOrdersToday,
      repeatBuyerOrdersToday,
      guestOrdersToday,
    },
    riderActivity: {
      riders: riderList,
      totalDeliveriesCompletedToday: riderList.reduce((s, r) => s + r.deliveriesCompletedToday, 0),
      totalFailedDeliveriesToday: riderList.reduce((s, r) => s + r.failedDeliveriesToday, 0),
      totalCashCollectedToday: riderList.reduce((s, r) => s + r.cashCollectedToday, 0),
      totalUnsettledCashPending,
    },
    speedUptimeAndHealth: {
      avgPageLoadSec,
      pageLoadSamples,
      avgApiResponseMs,
      apiSamples,
      server500Count,
      rateLimitBlocks,
      uptimeRobot,
    },
    securityAndLogins: {
      adminLoginsToday,
      failedAdminLoginsToday,
      accountLockoutsToday,
      adminLockoutCountToday,
      customerLockoutCountToday,
      passwordResetRequestsCountToday,
      server500EventsToday,
    },
    last7Days,
  };
}

// ---------- A-TO-Z EMAIL (HTML + TEXT) & DISCORD DIGEST FORMATTERS ----------

export function formatWatchdogEmailReport(
  report: WatchdogReportPayload,
  trigger: 'scheduled_8pm' | 'manual_test'
): { subject: string; htmlContent: string; textContent: string } {
  const a = report.ordersAndSales;
  const b = report.khataAndCashFlow;
  const c = report.productsAndInventory;
  const d = report.customersAndTraffic;
  const e = report.riderActivity;
  const f = report.speedUptimeAndHealth;
  const g = report.securityAndLogins;

  const hasAlerts =
    f.server500Count > 0 ||
    g.adminLockoutCountToday > 0 ||
    g.failedAdminLoginsToday.length > 0 ||
    f.uptimeRobot.overallStatus === 'down';

  const subjectPrefix = trigger === 'manual_test' ? '[Tokra Report Now]' : '[Tokra 8 PM Daily Report]';
  const subject = `${subjectPrefix} ${report.dateKey} · Net ${formatRsPlain(a.netRevenue)} · ${a.totalOrders} Orders${
    hasAlerts ? ' · Security/Health Notice' : ''
  }`;

  const loadStr = f.avgPageLoadSec !== null ? `${f.avgPageLoadSec.toFixed(2)}s (${f.pageLoadSamples} sessions)` : 'No browser samples yet';
  const apiStr = f.avgApiResponseMs !== null ? `${f.avgApiResponseMs} ms (${f.apiSamples} calls)` : 'No API samples yet';
  const urStr = !f.uptimeRobot.configured
    ? 'Not configured (UPTIMEROBOT_API_KEY optional)'
    : !f.uptimeRobot.available
    ? `Unavailable (${f.uptimeRobot.error || 'timeout'})`
    : `${f.uptimeRobot.overallStatus.toUpperCase()} · 24h: ${f.uptimeRobot.uptime24hPercent ?? 'N/A'}% · 7d: ${
        f.uptimeRobot.uptime7dPercent ?? 'N/A'
      }% · Avg Ping: ${f.uptimeRobot.avgPingMs !== null ? `${f.uptimeRobot.avgPingMs} ms` : 'N/A'}`;

  // Plain-text A-to-Z Report
  const textLines: string[] = [
    `TOKRA DAILY 8:00 PM DETAILED REPORT (${report.dateKey})`,
    `Generated: ${report.generatedAtPkt}`,
    '============================================================',
    '',
    'A. ORDERS & SALES TODAY',
    `- Total Orders Placed: ${a.totalOrders} (Delivered: ${a.deliveredCount}, Pending/Confirmed: ${a.pendingConfirmedCount}, Cancelled: ${a.cancelledCount}, Failed: ${a.failedCount})`,
    ...(a.failedOrders.length > 0
      ? a.failedOrders.map(
          (fo) => `  * Failed #${fo.orderNumber} (${fo.customerName}, Rider: ${fo.riderName}): ${fo.reason}`
        )
      : []),
    `- Online Sales Total: ${formatRsPlain(a.onlineSalesTotal)} (Avg Order Value: ${formatRsPlain(a.averageOrderValue)})`,
    `- Offline / Mandi Sales Total: ${formatRsPlain(a.offlineMandiSalesTotal)} (Shop: ${formatRsPlain(a.offlineDukaanSales)}, Mandi: ${formatRsPlain(a.mandiPhadiSales)})`,
    `- Refunds Total: ${formatRsPlain(a.refundsTotal)}`,
    `- NET REVENUE TODAY: ${formatRsPlain(a.netRevenue)}`,
    '',
    'B. KHATA & CASH FLOW TODAY',
    `- Cash In (Galla Today): ${formatRsPlain(b.cashInGallaToday)}`,
    `- Bank / Online In Today: ${formatRsPlain(b.bankOnlineInToday)}`,
    `- Total Expenses Today: ${formatRsPlain(b.totalExpensesToday)}`,
    `- Stock Purchases / Bills Today: ${formatRsPlain(b.stockPurchasesTotalToday)} (${b.stockBillsCountToday} bills, Paid now: ${formatRsPlain(b.stockPurchasesPaidToday)})`,
    `- New Udhaar Given Today: ${formatRsPlain(b.newUdhaarGivenToday)}`,
    `- Udhaar Vasooli Today: ${formatRsPlain(b.udhaarVasooliToday)}`,
    `- LIVE WALLET SNAPSHOT: Galla Cash ${formatRsPlain(b.liveCashInHand)} | Bank Balance ${formatRsPlain(b.liveBankBalance)}`,
    '',
    'C. PRODUCTS & INVENTORY ALERTS',
    '- Top 5 Best-Selling Items Today:',
    ...(c.topSellingToday.length > 0
      ? c.topSellingToday.map(
          (it, idx) => `  ${idx + 1}. ${it.nameEn} — ${it.qtySold} ${it.unit} (${formatRsPlain(it.revenue)})`
        )
      : ['  None today']),
    '- Top 5 Most-Viewed Items Today:',
    ...(c.topViewedToday.length > 0
      ? c.topViewedToday.map((it, idx) => `  ${idx + 1}. ${it.nameEn} — ${it.views} views`)
      : ['  No product view beacons recorded today']),
    '- Low Stock / Out-of-Stock Alerts:',
    ...(c.stockAlerts.length > 0
      ? c.stockAlerts.map((al) =>
          al.alertKind === 'out_of_stock'
            ? `  * [OUT OF STOCK] ${al.nameEn}`
            : `  * [LOW STOCK: ${al.stockQty} ${al.unit}] ${al.nameEn}`
        )
      : ['  All tracked items have healthy stock']),
    '',
    'D. CUSTOMERS & WEBSITE TRAFFIC',
    `- Unique Visitors Today: ${d.uniqueVisitorsToday} | Total Page Views: ${d.pageViewsToday}`,
    `- New Customer Signups Today: ${d.newSignupsToday}`,
    `- Orders Breakdown: Returning/Account Orders: ${d.returningAccountOrdersToday} (Repeat Buyers: ${d.repeatBuyerOrdersToday}) | Guest Orders: ${d.guestOrdersToday}`,
    '',
    'E. RIDER ACTIVITY',
    `- Unsettled Rider Cash Pending Across All Riders: ${formatRsPlain(e.totalUnsettledCashPending)}`,
    ...(e.riders.length > 0
      ? e.riders.map(
          (r) =>
            `  * ${r.riderName}: Delivered ${r.deliveriesCompletedToday}, Failed ${r.failedDeliveriesToday}, Cash Collected Today ${formatRsPlain(
              r.cashCollectedToday
            )}, Unsettled Pending ${formatRsPlain(r.unsettledCashPending)}`
        )
      : ['  No riders configured']),
    '',
    'F. WEBSITE SPEED, UPTIMEROBOT & SERVER HEALTH',
    `- Avg Customer Page Load Time: ${loadStr}`,
    `- Avg API Response Time: ${apiStr}`,
    `- UptimeRobot: ${urStr}`,
    ...(f.uptimeRobot.downtimeIncidentsToday.length > 0
      ? f.uptimeRobot.downtimeIncidentsToday.map(
          (inc) =>
            `  * Downtime Incident: ${inc.monitorName} at ${inc.startedAtPkt} (${Math.round(inc.durationSec / 60)}m ${inc.durationSec % 60}s) — ${inc.reason}`
        )
      : []),
    `- Server 500 Errors Today: ${f.server500Count} | Rate-Limit Blocks (429): ${f.rateLimitBlocks}`,
    '',
    'G. SECURITY & ADMIN LOGINS TODAY',
    `- Admin Successful Logins (${g.adminLoginsToday.length}):`,
    ...(g.adminLoginsToday.length > 0
      ? g.adminLoginsToday.map((ev) => `  * ${ev.timePkt} — ${ev.username} — IP ${ev.ip} (${ev.geo})`)
      : ['  None today']),
    `- Failed Admin Login Attempts (${g.failedAdminLoginsToday.length}):`,
    ...(g.failedAdminLoginsToday.length > 0
      ? g.failedAdminLoginsToday.map(
          (ev) => `  * ${ev.timePkt} — user="${ev.username}" — IP ${ev.ip} (${ev.geo}) — ${ev.details}`
        )
      : ['  None today']),
    `- Account Lockouts Today: Admin=${g.adminLockoutCountToday}, Customer=${g.customerLockoutCountToday}`,
    `- Password Reset / OTP Requests Today: ${g.passwordResetRequestsCountToday}`,
  ];

  // Clean HTML Email
  const sectionStyle = 'margin:18px 0 0;border:1px solid #E5E7EB;border-radius:10px;overflow:hidden;';
  const sectionHdrStyle =
    'background:#F9FAFB;padding:10px 14px;border-bottom:1px solid #E5E7EB;font-size:13px;font-weight:800;color:#111827;text-transform:uppercase;letter-spacing:0.04em;';
  const cellLbl = 'padding:7px 14px;font-size:13px;color:#4B5563;border-bottom:1px solid #F3F4F6;';
  const cellVal = 'padding:7px 14px;font-size:13px;font-weight:700;color:#111827;text-align:right;border-bottom:1px solid #F3F4F6;';

  const htmlContent = `
  <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:680px;margin:0 auto;color:#111827;background:#FFFFFF;padding:12px;">
    <div style="background:#1B7F4B;color:#FFFFFF;padding:18px 20px;border-radius:12px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;opacity:0.9;">Tokra Daily 8:00 PM Watchdog &amp; Business Report</div>
      <h1 style="margin:4px 0 0;font-size:20px;">${escapeHtml(report.dateKey)} · Net Revenue ${escapeHtml(formatRsPlain(a.netRevenue))}</h1>
      <div style="margin-top:4px;font-size:12px;opacity:0.9;">Generated ${escapeHtml(report.generatedAtPkt)} (Read-Only Snapshot)</div>
    </div>

    <div style="${sectionStyle}">
      <div style="${sectionHdrStyle}">A. Orders &amp; Sales Today</div>
      <table style="width:100%;border-collapse:collapse;">
        <tr><td style="${cellLbl}">Total Orders Placed</td><td style="${cellVal}">${a.totalOrders} (Delivered: ${a.deliveredCount}, Pending/Confirmed: ${a.pendingConfirmedCount})</td></tr>
        <tr><td style="${cellLbl}">Cancelled / Failed Orders</td><td style="${cellVal}">Cancelled: ${a.cancelledCount} · Failed: ${a.failedCount}</td></tr>
        <tr><td style="${cellLbl}">Online Sales Total (AOV: ${escapeHtml(formatRsPlain(a.averageOrderValue))})</td><td style="${cellVal}">${escapeHtml(formatRsPlain(a.onlineSalesTotal))}</td></tr>
        <tr><td style="${cellLbl}">Offline Shop &amp; Mandi Sales</td><td style="${cellVal}">${escapeHtml(formatRsPlain(a.offlineMandiSalesTotal))}</td></tr>
        <tr><td style="${cellLbl}">Refunds Deducted</td><td style="${cellVal};color:#DC2626;">-${escapeHtml(formatRsPlain(a.refundsTotal))}</td></tr>
        <tr><td style="${cellLbl};font-weight:700;color:#111827;">Net Revenue Today</td><td style="${cellVal};color:#1B7F4B;font-size:15px;">${escapeHtml(formatRsPlain(a.netRevenue))}</td></tr>
      </table>
      ${
        a.failedOrders.length > 0
          ? `<div style="padding:10px 14px;background:#FEF2F2;font-size:12px;color:#991B1B;">
               <strong>Failed Delivery Reasons:</strong>
               <ul style="margin:4px 0 0;padding-left:18px;">
                 ${a.failedOrders
                   .map(
                     (fo) =>
                       `<li><strong>#${escapeHtml(fo.orderNumber)}</strong> (${escapeHtml(fo.customerName)} · Rider: ${escapeHtml(
                         fo.riderName
                       )}): ${escapeHtml(fo.reason)}</li>`
                   )
                   .join('')}
               </ul>
             </div>`
          : ''
      }
    </div>

    <div style="${sectionStyle}">
      <div style="${sectionHdrStyle}">B. Khata &amp; Cash Flow Today</div>
      <table style="width:100%;border-collapse:collapse;">
        <tr><td style="${cellLbl}">Cash In (Galla Today)</td><td style="${cellVal}">${escapeHtml(formatRsPlain(b.cashInGallaToday))}</td></tr>
        <tr><td style="${cellLbl}">Bank / Online In Today</td><td style="${cellVal}">${escapeHtml(formatRsPlain(b.bankOnlineInToday))}</td></tr>
        <tr><td style="${cellLbl}">Operating Expenses Today</td><td style="${cellVal};color:#DC2626;">${escapeHtml(formatRsPlain(b.totalExpensesToday))}</td></tr>
        <tr><td style="${cellLbl}">Stock Purchases / Bills (${b.stockBillsCountToday})</td><td style="${cellVal}">${escapeHtml(formatRsPlain(b.stockPurchasesTotalToday))} (Paid: ${escapeHtml(formatRsPlain(b.stockPurchasesPaidToday))})</td></tr>
        <tr><td style="${cellLbl}">New Udhaar Given / Udhaar Vasooli</td><td style="${cellVal}">Given: ${escapeHtml(formatRsPlain(b.newUdhaarGivenToday))} · Vasooli: ${escapeHtml(formatRsPlain(b.udhaarVasooliToday))}</td></tr>
        <tr><td style="${cellLbl};font-weight:700;color:#111827;">Live Wallet Balance Now</td><td style="${cellVal};color:#1B7F4B;">Galla: ${escapeHtml(formatRsPlain(b.liveCashInHand))} · Bank: ${escapeHtml(formatRsPlain(b.liveBankBalance))}</td></tr>
      </table>
    </div>

    <div style="${sectionStyle}">
      <div style="${sectionHdrStyle}">C. Products &amp; Inventory Alerts</div>
      <div style="padding:10px 14px;font-size:12px;line-height:1.5;">
        <div><strong>Top 5 Best-Selling Today:</strong> ${
          c.topSellingToday.length > 0
            ? c.topSellingToday
                .map((it) => `${escapeHtml(it.nameEn)} (${it.qtySold} ${escapeHtml(it.unit)} · ${escapeHtml(formatRsPlain(it.revenue))})`)
                .join(' · ')
            : 'None today'
        }</div>
        <div style="margin-top:6px;"><strong>Top 5 Most-Viewed Today:</strong> ${
          c.topViewedToday.length > 0
            ? c.topViewedToday.map((it) => `${escapeHtml(it.nameEn)} (${it.views})`).join(' · ')
            : 'No beacon views today'
        }</div>
        <div style="margin-top:6px;"><strong>Low / Out-of-Stock Alerts (${c.stockAlerts.length}):</strong> ${
          c.stockAlerts.length > 0
            ? c.stockAlerts
                .map((al) =>
                  al.alertKind === 'out_of_stock'
                    ? `<span style="color:#DC2626;font-weight:700;">[OUT] ${escapeHtml(al.nameEn)}</span>`
                    : `<span style="color:#B45309;font-weight:700;">[LOW ${al.stockQty} ${escapeHtml(al.unit)}] ${escapeHtml(al.nameEn)}</span>`
                )
                .join(', ')
            : '<span style="color:#1B7F4B;">All items stocked</span>'
        }</div>
      </div>
    </div>

    <div style="${sectionStyle}">
      <div style="${sectionHdrStyle}">D. Customers &amp; Website Traffic</div>
      <table style="width:100%;border-collapse:collapse;">
        <tr><td style="${cellLbl}">Unique Visitors / Total Page Views</td><td style="${cellVal}">${d.uniqueVisitorsToday} visitors · ${d.pageViewsToday} views</td></tr>
        <tr><td style="${cellLbl}">New Customer Signups Today</td><td style="${cellVal}">${d.newSignupsToday}</td></tr>
        <tr><td style="${cellLbl}">Returning/Account vs. Guest Orders</td><td style="${cellVal}">Account: ${d.returningAccountOrdersToday} (Repeat: ${d.repeatBuyerOrdersToday}) · Guest: ${d.guestOrdersToday}</td></tr>
      </table>
    </div>

    <div style="${sectionStyle}">
      <div style="${sectionHdrStyle}">E. Rider Activity</div>
      <table style="width:100%;border-collapse:collapse;">
        <tr><td style="${cellLbl};font-weight:700;">Total Unsettled Rider Cash Pending</td><td style="${cellVal};color:#B45309;">${escapeHtml(formatRsPlain(e.totalUnsettledCashPending))}</td></tr>
        ${e.riders
          .map(
            (r) =>
              `<tr><td style="${cellLbl}">${escapeHtml(r.riderName)}</td><td style="${cellVal}">Delivered: ${r.deliveriesCompletedToday} · Failed: ${
                r.failedDeliveriesToday
              } · Today Cash: ${escapeHtml(formatRsPlain(r.cashCollectedToday))} · Unsettled: ${escapeHtml(
                formatRsPlain(r.unsettledCashPending)
              )}</td></tr>`
          )
          .join('')}
      </table>
    </div>

    <div style="${sectionStyle}">
      <div style="${sectionHdrStyle}">F. Website Speed, UptimeRobot &amp; Server Health</div>
      <table style="width:100%;border-collapse:collapse;">
        <tr><td style="${cellLbl}">Avg Customer Page Load Time</td><td style="${cellVal}">${escapeHtml(loadStr)}</td></tr>
        <tr><td style="${cellLbl}">Avg API Response Time</td><td style="${cellVal}">${escapeHtml(apiStr)}</td></tr>
        <tr><td style="${cellLbl}">UptimeRobot External Monitor</td><td style="${cellVal}">${escapeHtml(urStr)}</td></tr>
        <tr><td style="${cellLbl}">Server 500 Errors / Rate-Limit Blocks</td><td style="${cellVal};color:${
    f.server500Count > 0 ? '#DC2626' : '#111827'
  };">500s: ${f.server500Count} · 429 Blocks: ${f.rateLimitBlocks}</td></tr>
      </table>
      ${
        f.uptimeRobot.downtimeIncidentsToday.length > 0
          ? `<div style="padding:8px 14px;background:#FEF2F2;font-size:12px;color:#991B1B;">
               <strong>Downtime Incidents Today:</strong>
               ${f.uptimeRobot.downtimeIncidentsToday
                 .map(
                   (inc) =>
                     `<div>• ${escapeHtml(inc.monitorName)} at ${escapeHtml(inc.startedAtPkt)} (${inc.durationSec}s) — ${escapeHtml(inc.reason)}</div>`
                 )
                 .join('')}
             </div>`
          : ''
      }
    </div>

    <div style="${sectionStyle}">
      <div style="${sectionHdrStyle}">G. Security &amp; Admin Logins Today</div>
      <div style="padding:10px 14px;font-size:12px;line-height:1.55;">
        <div><strong>Admin Logins Today (${g.adminLoginsToday.length}):</strong></div>
        ${
          g.adminLoginsToday.length > 0
            ? `<ul style="margin:4px 0 8px;padding-left:18px;">${g.adminLoginsToday
                .map(
                  (ev) =>
                    `<li>${escapeHtml(ev.timePkt)} — <code>${escapeHtml(ev.username)}</code> — IP <code>${escapeHtml(
                      ev.ip
                    )}</code> (${escapeHtml(ev.geo)})</li>`
                )
                .join('')}</ul>`
            : '<div style="color:#6B7280;margin-bottom:8px;">No admin logins recorded today.</div>'
        }
        <div><strong>Failed Admin Login Attempts (${g.failedAdminLoginsToday.length}):</strong></div>
        ${
          g.failedAdminLoginsToday.length > 0
            ? `<ul style="margin:4px 0 8px;padding-left:18px;color:#DC2626;">${g.failedAdminLoginsToday
                .map(
                  (ev) =>
                    `<li>${escapeHtml(ev.timePkt)} — tried <code>${escapeHtml(ev.username)}</code> — IP <code>${escapeHtml(
                      ev.ip
                    )}</code> (${escapeHtml(ev.geo)})</li>`
                )
                .join('')}</ul>`
            : '<div style="color:#1B7F4B;margin-bottom:8px;">0 failed admin login attempts today.</div>'
        }
        <div><strong>Account Lockouts:</strong> Admin: ${g.adminLockoutCountToday} · Customer: ${g.customerLockoutCountToday}</div>
        <div><strong>Password Reset / OTP Requests:</strong> ${g.passwordResetRequestsCountToday}</div>
      </div>
    </div>
  </div>`;

  return {
    subject,
    htmlContent,
    textContent: textLines.join('\n'),
  };
}

export function formatWatchdogDiscordDigest(
  report: WatchdogReportPayload,
  trigger: 'scheduled_8pm' | 'manual_test'
): string {
  const a = report.ordersAndSales;
  const b = report.khataAndCashFlow;
  const c = report.productsAndInventory;
  const d = report.customersAndTraffic;
  const e = report.riderActivity;
  const f = report.speedUptimeAndHealth;
  const g = report.securityAndLogins;

  const topSell =
    c.topSellingToday.length > 0
      ? c.topSellingToday
          .slice(0, 3)
          .map((i) => `${i.nameEn} (${i.qtySold}${i.unit})`)
          .join(', ')
      : 'None';
  const stockWarn =
    c.stockAlerts.length > 0
      ? c.stockAlerts
          .slice(0, 4)
          .map((s) => (s.alertKind === 'out_of_stock' ? `${s.nameEn}[OUT]` : `${s.nameEn}[${s.stockQty}]`))
          .join(', ')
      : 'All OK';
  const urShort = !f.uptimeRobot.configured
    ? 'Off'
    : !f.uptimeRobot.available
    ? 'N/A'
    : `${f.uptimeRobot.overallStatus.toUpperCase()} ${f.uptimeRobot.uptime24hPercent ?? '-'}% (${
        f.uptimeRobot.avgPingMs ?? '-'
      }ms)`;
  const loadShort = f.avgPageLoadSec !== null ? `${f.avgPageLoadSec.toFixed(2)}s` : 'N/A';
  const apiShort = f.avgApiResponseMs !== null ? `${f.avgApiResponseMs}ms` : 'N/A';

  const lines: string[] = [
    `📊 **Tokra ${trigger === 'manual_test' ? 'Live' : '8 PM'} Daily Report — ${report.dateKey}** (${report.generatedAtPkt})`,
    `**A. Orders & Sales:** ${a.totalOrders} orders (✅${a.deliveredCount} ⏳${a.pendingConfirmedCount} ❌${a.cancelledCount} ⚠️${a.failedCount}) | Online ${formatRsPlain(a.onlineSalesTotal)} + Shop/Mandi ${formatRsPlain(a.offlineMandiSalesTotal)} - Refunds ${formatRsPlain(a.refundsTotal)} = **Net ${formatRsPlain(a.netRevenue)}** (AOV ${formatRsPlain(a.averageOrderValue)})`,
    ...(a.failedOrders.length > 0
      ? [
          `   ↳ Failed: ${a.failedOrders
            .slice(0, 3)
            .map((fo) => `#${fo.orderNumber} (${fo.reason.slice(0, 40)})`)
            .join('; ')}`,
        ]
      : []),
    `**B. Khata & Wallet:** Galla In ${formatRsPlain(b.cashInGallaToday)} | Bank In ${formatRsPlain(b.bankOnlineInToday)} | Exp ${formatRsPlain(b.totalExpensesToday)} | Stock ${formatRsPlain(b.stockPurchasesTotalToday)} | Udhaar +${formatRsPlain(b.newUdhaarGivenToday)} / -${formatRsPlain(b.udhaarVasooliToday)} | **Live Galla ${formatRsPlain(b.liveCashInHand)} · Bank ${formatRsPlain(b.liveBankBalance)}**`,
    `**C. Items & Stock:** Top Sold: ${topSell} | Stock Alerts (${c.stockAlerts.length}): ${stockWarn}`,
    `**D. Traffic & Customers:** ${d.uniqueVisitorsToday} visitors (${d.pageViewsToday} views) | Signups: ${d.newSignupsToday} | Account Orders: ${d.returningAccountOrdersToday} (Repeat: ${d.repeatBuyerOrdersToday}) · Guest: ${d.guestOrdersToday}`,
    `**E. Riders:** Completed ${e.totalDeliveriesCompletedToday}, Failed ${e.totalFailedDeliveriesToday}, Cash Today ${formatRsPlain(e.totalCashCollectedToday)} | **Unsettled Pending: ${formatRsPlain(e.totalUnsettledCashPending)}**`,
    `**F. Speed & Uptime:** Load ${loadShort} | API ${apiShort} | UptimeRobot: ${urShort} | 500s: ${f.server500Count} | 429s: ${f.rateLimitBlocks}`,
    `**G. Security:** Admin Logins: ${g.adminLoginsToday.length} | Failed Admin: ${g.failedAdminLoginsToday.length} | Lockouts: ${g.adminLockoutCountToday} admin / ${g.customerLockoutCountToday} cust | OTP Resets: ${g.passwordResetRequestsCountToday}`,
  ];

  if (g.adminLoginsToday.length > 0) {
    lines.push(
      `   ↳ Admin Sign-ins: ${g.adminLoginsToday
        .slice(0, 3)
        .map((ev) => `${ev.timePkt} \`${ev.ip}\` (${ev.geo})`)
        .join(' · ')}`
    );
  }
  if (g.failedAdminLoginsToday.length > 0) {
    lines.push(
      `   ↳ ⚠️ Failed Admin: ${g.failedAdminLoginsToday
        .slice(0, 3)
        .map((ev) => `${ev.timePkt} \`${ev.username}\` \`${ev.ip}\` (${ev.geo})`)
        .join(' · ')}`
    );
  }

  const joined = lines.join('\n');
  return joined.length <= DISCORD_MAX_CONTENT_LEN
    ? joined
    : `${joined.slice(0, DISCORD_MAX_CONTENT_LEN - 16)}\n...(truncated)`;
}

export async function dispatchWatchdogReport(
  env: WorkerEnv,
  report: WatchdogReportPayload,
  trigger: 'scheduled_8pm' | 'manual_test'
): Promise<WatchdogDispatchStatus> {
  const emailFormatted = formatWatchdogEmailReport(report, trigger);
  const discordDigest = formatWatchdogDiscordDigest(report, trigger);

  const [emailRes, discordRes] = await Promise.all([
    sendBrevoWatchdogEmail(
      env,
      emailFormatted.subject,
      emailFormatted.htmlContent,
      emailFormatted.textContent
    ),
    sendDiscordWebhookMessage(env, discordDigest),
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
