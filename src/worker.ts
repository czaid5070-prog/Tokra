import {
  handleApiRequest,
  runDailyWatchdogReport,
  runScheduledDailyBackup,
  runScheduledMaintenance,
  type D1DatabaseLike,
  type WorkerEnv,
} from './apiHandler';
import { applySecurityHeaders } from './api/security';

interface FetcherLike {
  fetch(request: Request): Promise<Response>;
}

interface CloudflareEnv extends WorkerEnv {
  DB: D1DatabaseLike;
  ASSETS: FetcherLike;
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
}

const SOCIAL_CRAWLER_RE = /WhatsApp|facebookexternalhit|Facebot|Twitterbot|TelegramBot|Slackbot|LinkedInBot/i;

const STATIC_CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

const FALLBACK_ROBOTS_TXT = 'User-agent: *\nAllow: /\nDisallow: /admin\n';
const FALLBACK_LLMS_TXT = [
  '# Tokra — Fresh & Clean (Arifwala)',
  '',
  '> Tokra is a daily fresh vegetables and fruits doorstep delivery service in Arifwala, Punjab, Pakistan.',
  '',
  '## About Tokra',
  '- Fresh seasonal vegetables and fruits sourced daily from Sabzi Mandi and delivered across Arifwala.',
  '- Delivery Slots: Morning (10:00 AM – 1:00 PM), Evening (3:00 PM – 5:00 PM), and Urgent Express (9:00 AM – 5:00 PM, 45 – 60 minutes).',
  '- Payment Options: Cash on Delivery (COD) and Bank Transfer on Delivery.',
  '- Public Routes: / (Storefront), /reviews (Customer Reviews), /history (Order Tracking).',
  '',
].join('\n');

function getStaticContentType(pathname: string): string | null {
  const lower = pathname.toLowerCase();
  if (lower === '/manifest.json') {
    return 'application/manifest+json; charset=utf-8';
  }
  for (const [ext, contentType] of Object.entries(STATIC_CONTENT_TYPES)) {
    if (lower.endsWith(ext)) {
      return contentType;
    }
  }
  return null;
}

async function servePlainTextAsset(
  url: URL,
  method: 'GET' | 'HEAD',
  fallbackBody: string,
  assets?: FetcherLike
): Promise<Response> {
  let bodyText = fallbackBody;
  if (assets) {
    try {
      const assetRes = await assets.fetch(new Request(new URL(url.pathname, url.origin).toString(), { method: 'GET' }));
      const ct = (assetRes.headers.get('Content-Type') || '').toLowerCase();
      // Never allow SPA index.html fallback to leak as robots.txt or llms.txt
      if (assetRes.status === 200 && !ct.includes('text/html')) {
        const text = await assetRes.text();
        if (text.trim() && !text.trim().toLowerCase().startsWith('<!doctype html')) {
          bodyText = text;
        }
      }
    } catch {
      // Use embedded plain-text fallback
    }
  }

  return new Response(method === 'HEAD' ? null : bodyText, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}

export default {
  async fetch(
    request: Request,
    env: CloudflareEnv,
    ctx?: { waitUntil(promise: Promise<unknown>): void }
  ): Promise<Response> {
    const url = new URL(request.url);
    const method = request.method === 'HEAD' ? 'HEAD' : 'GET';

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const apiRes = await handleApiRequest(request, env, ctx);
      return applySecurityHeaders(apiRes);
    }

    // Serve /robots.txt and /llms.txt explicitly as text/plain (never falling back to index.html)
    if (url.pathname === '/robots.txt' && (request.method === 'GET' || request.method === 'HEAD')) {
      const txtRes = await servePlainTextAsset(url, method, FALLBACK_ROBOTS_TXT, env.ASSETS);
      return applySecurityHeaders(txtRes);
    }
    if (url.pathname === '/llms.txt' && (request.method === 'GET' || request.method === 'HEAD')) {
      const txtRes = await servePlainTextAsset(url, method, FALLBACK_LLMS_TXT, env.ASSETS);
      return applySecurityHeaders(txtRes);
    }

    if (env.ASSETS) {
      const userAgent = request.headers.get('user-agent') || '';
      const isSocialCrawler = SOCIAL_CRAWLER_RE.test(userAgent);
      const staticContentType = getStaticContentType(url.pathname);
      const hasFileExtension = /\.[a-z0-9]{2,12}$/i.test(url.pathname);
      const isHtmlRoute = url.pathname === '/' || url.pathname === '/index.html' || !hasFileExtension;

      // Serve static files (e.g. /og-tokra.jpg, /manifest.json, /sw.js) and HTML crawler requests directly without auth or redirect loops
      const targetUrl =
        url.pathname === '/index.html'
          ? new URL('/', url.origin)
          : new URL(url.pathname, url.origin);

      let assetRes = await env.ASSETS.fetch(
        staticContentType || isHtmlRoute
          ? new Request(targetUrl.toString(), { method })
          : request
      );

      // Prevent 3xx redirect loops (e.g. Cloudflare Assets canonical redirects) for crawlers or HTML routes
      if (assetRes.status >= 300 && assetRes.status < 400 && isHtmlRoute) {
        assetRes = await env.ASSETS.fetch(new Request(new URL('/', url.origin).toString(), { method }));
      }

      const headers = new Headers(assetRes.headers);
      if (staticContentType && assetRes.status === 200) {
        headers.set('Content-Type', staticContentType);
        if (url.pathname === '/sw.js') {
          headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
          headers.set('Service-Worker-Allowed', '/');
        } else if (url.pathname === '/manifest.json') {
          headers.set('Cache-Control', 'public, max-age=3600');
        } else if (url.pathname.startsWith('/fonts/') && url.pathname.endsWith('.woff2')) {
          headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (!headers.has('Cache-Control')) {
          headers.set('Cache-Control', 'public, max-age=86400');
        }
        headers.set('Access-Control-Allow-Origin', '*');
      } else if (isHtmlRoute && assetRes.status === 200) {
        if (!headers.get('Content-Type')?.includes('text/html')) {
          headers.set('Content-Type', 'text/html; charset=utf-8');
        }
        if (url.pathname === '/owner-vault-recovery') {
          headers.set('X-Robots-Tag', 'noindex, nofollow');
          headers.set('Cache-Control', 'no-store');
        } else {
          headers.set('Cache-Control', isSocialCrawler ? 'public, max-age=300' : 'public, max-age=0, must-revalidate');
        }
      }

      const outRes = new Response(method === 'HEAD' ? null : assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
      return applySecurityHeaders(outRes);
    }

    return applySecurityHeaders(new Response('Not Found', { status: 404 }));
  },

  async scheduled(
    event: { scheduledTime?: number; cron?: string },
    env: CloudflareEnv,
    ctx?: { waitUntil(promise: Promise<unknown>): void }
  ): Promise<void> {
    const cronExpr = (event?.cron || '').trim();
    const task =
      cronExpr === '0 15 * * *'
        ? runDailyWatchdogReport(env, 'scheduled_8pm')
        : cronExpr === '0 18 * * *'
        ? runScheduledDailyBackup(env)
        : runScheduledMaintenance(env);
    if (ctx?.waitUntil) {
      ctx.waitUntil(task);
    } else {
      await task;
    }
  },
};
