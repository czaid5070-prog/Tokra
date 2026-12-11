import { handleApiRequest, type D1DatabaseLike, type WorkerEnv } from './apiHandler';

interface FetcherLike {
  fetch(request: Request): Promise<Response>;
}

interface CloudflareEnv extends WorkerEnv {
  DB: D1DatabaseLike;
  ASSETS: FetcherLike;
  ADMIN_USERNAME?: string;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
  ADMIN_RECOVERY_SECRET?: string;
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
};

function getStaticContentType(pathname: string): string | null {
  const lower = pathname.toLowerCase();
  for (const [ext, contentType] of Object.entries(STATIC_CONTENT_TYPES)) {
    if (lower.endsWith(ext)) {
      return contentType;
    }
  }
  return null;
}

export default {
  async fetch(request: Request, env: CloudflareEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env);
    }
    if (env.ASSETS) {
      const method = request.method === 'HEAD' ? 'HEAD' : 'GET';
      const userAgent = request.headers.get('user-agent') || '';
      const isSocialCrawler = SOCIAL_CRAWLER_RE.test(userAgent);
      const staticContentType = getStaticContentType(url.pathname);
      const hasFileExtension = /\.[a-z0-9]{2,12}$/i.test(url.pathname);
      const isHtmlRoute = url.pathname === '/' || url.pathname === '/index.html' || !hasFileExtension;

      // Serve static files (e.g. /og-tokra.jpg) and HTML crawler requests directly without auth or redirect loops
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
        if (!headers.has('Cache-Control')) {
          headers.set('Cache-Control', 'public, max-age=86400');
        }
        headers.set('Access-Control-Allow-Origin', '*');
      } else if (isHtmlRoute && assetRes.status === 200) {
        if (!headers.get('Content-Type')?.includes('text/html')) {
          headers.set('Content-Type', 'text/html; charset=utf-8');
        }
        headers.set('Cache-Control', isSocialCrawler ? 'public, max-age=300' : 'public, max-age=0, must-revalidate');
      }

      if (!headers.has('X-Content-Type-Options')) {
        headers.set('X-Content-Type-Options', 'nosniff');
      }
      if (!headers.has('Referrer-Policy')) {
        headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
      }

      return new Response(method === 'HEAD' ? null : assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    }
    return new Response('Not Found', { status: 404 });
  },
};
