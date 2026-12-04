import { handleApiRequest, type D1DatabaseLike, type WorkerEnv } from './apiHandler';

interface FetcherLike {
  fetch(request: Request): Promise<Response>;
}

interface CloudflareEnv extends WorkerEnv {
  DB: D1DatabaseLike;
  ASSETS: FetcherLike;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
}

export default {
  async fetch(request: Request, env: CloudflareEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not Found', { status: 404 });
  },
};
