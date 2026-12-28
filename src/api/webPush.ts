// Cloudflare Workers Web Crypto API Web Push (RFC 8291 aes128gcm + VAPID ES256)
// Zero Node-only dependencies — runs natively on Cloudflare Workers and Node 20+.

export interface WebPushSubscriptionRecord {
  id: string;
  role: 'admin' | 'rider';
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WebPushPayload {
  title: string;
  body: string;
  url: '/admin' | '/rider' | string;
  tag?: string;
}

export interface VapidEnvLike {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

export interface PushDbLike {
  prepare(query: string): {
    bind(...values: unknown[]): {
      all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
      run(): Promise<unknown>;
    };
  };
}

const textEncoder = new TextEncoder();

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(str: string): Uint8Array {
  const cleaned = str.trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = '='.repeat((4 - (cleaned.length % 4)) % 4);
  const binary = atob(cleaned + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

// Strict SSRF guard for browser Web Push endpoints (must be public HTTPS push service URL)
export function isSafePushEndpoint(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes('.')) return false;
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host === '[::1]' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return false;
  }
  return true;
}

export function hasVapidConfig(env: VapidEnvLike): boolean {
  return Boolean(
    (env.VAPID_PUBLIC_KEY ?? '').trim().length >= 64 &&
      (env.VAPID_PRIVATE_KEY ?? '').trim().length >= 32
  );
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, data as BufferSource);
  return new Uint8Array(sig);
}

async function hkdfExtract(salt: Uint8Array, ikm: Uint8Array): Promise<Uint8Array> {
  return hmacSha256(salt, ikm);
}

async function hkdfExpand(prk: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  // For length <= 32 (SHA-256 block size), single iteration T(1) = HMAC(PRK, info || 0x01)
  const t1 = await hmacSha256(prk, concatBytes(info, new Uint8Array([1])));
  return t1.slice(0, length);
}

export async function buildVapidAuthorizationHeader(
  endpointUrl: string,
  subject: string,
  publicKeyB64: string,
  privateKeyB64: string
): Promise<string> {
  const audience = new URL(endpointUrl).origin;
  const pubBytes = base64UrlDecode(publicKeyB64);
  const privBytes = base64UrlDecode(privateKeyB64);

  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error('Invalid VAPID_PUBLIC_KEY (expected 65-byte uncompressed P-256 key).');
  }
  if (privBytes.length !== 32) {
    throw new Error('Invalid VAPID_PRIVATE_KEY (expected 32-byte P-256 private scalar).');
  }

  const x = base64UrlEncode(pubBytes.slice(1, 33));
  const y = base64UrlEncode(pubBytes.slice(33, 65));
  const d = base64UrlEncode(privBytes);

  const signingKey = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x,
      y,
      d,
      ext: false,
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const headerB64 = base64UrlEncode(textEncoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const exp = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
  const cleanSub = subject.trim() || 'mailto:admin@tokra.pk';
  const payloadB64 = base64UrlEncode(
    textEncoder.encode(JSON.stringify({ aud: audience, exp, sub: cleanSub }))
  );
  const unsignedToken = `${headerB64}.${payloadB64}`;

  const signatureBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signingKey,
    textEncoder.encode(unsignedToken) as BufferSource
  );
  const sigB64 = base64UrlEncode(new Uint8Array(signatureBuf));
  return `vapid t=${unsignedToken}.${sigB64}, k=${publicKeyB64.trim()}`;
}

export async function encryptPushPayloadAes128Gcm(
  plaintext: Uint8Array,
  userPublicKeyB64: string,
  userAuthB64: string
): Promise<Uint8Array> {
  const uaPublicBytes = base64UrlDecode(userPublicKeyB64);
  const authSecret = base64UrlDecode(userAuthB64);

  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error('Invalid subscriber p256dh public key.');
  }
  if (authSecret.length < 16) {
    throw new Error('Invalid subscriber auth secret.');
  }

  const uaPublicKey = await crypto.subtle.importKey(
    'raw',
    uaPublicBytes as BufferSource,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const asKeyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );

  const sharedSecretBuf = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: uaPublicKey },
    asKeyPair.privateKey,
    256
  );
  const ecdhSecret = new Uint8Array(sharedSecretBuf);
  const asPublicBytes = new Uint8Array(await crypto.subtle.exportKey('raw', asKeyPair.publicKey));

  const salt = crypto.getRandomValues(new Uint8Array(16));

  // RFC 8291 Section 3.3 / 3.4 key derivation
  const prkKey = await hkdfExtract(authSecret, ecdhSecret);
  const keyInfo = concatBytes(
    textEncoder.encode('WebPush: info\0'),
    uaPublicBytes,
    asPublicBytes
  );
  const ikm = await hkdfExpand(prkKey, keyInfo, 32);

  const prk = await hkdfExtract(salt, ikm);
  const cek = await hkdfExpand(prk, textEncoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdfExpand(prk, textEncoder.encode('Content-Encoding: nonce\0'), 12);

  const aesKey = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, ['encrypt']);
  const paddedPlaintext = concatBytes(plaintext, new Uint8Array([0x02]));
  const encryptedBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce as BufferSource, tagLength: 128 },
    aesKey,
    paddedPlaintext as BufferSource
  );
  const ciphertext = new Uint8Array(encryptedBuf);

  // RFC 8188 aes128gcm content coding header: salt(16) || rs(4) || idlen(1) || keyid(65)
  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096, false);
  const idLen = new Uint8Array([asPublicBytes.length]);

  return concatBytes(salt, recordSize, idLen, asPublicBytes, ciphertext);
}

export async function sendWebPushNotification(
  sub: Pick<WebPushSubscriptionRecord, 'endpoint' | 'p256dh' | 'auth'>,
  payload: WebPushPayload,
  env: VapidEnvLike,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; status: number; expired: boolean; error?: string }> {
  if (!hasVapidConfig(env)) {
    return { ok: false, status: 0, expired: false, error: 'VAPID keys not configured' };
  }
  if (!isSafePushEndpoint(sub.endpoint)) {
    return { ok: false, status: 400, expired: true, error: 'Unsafe push endpoint rejected' };
  }

  try {
    const payloadBytes = textEncoder.encode(JSON.stringify(payload));
    const encryptedBody = await encryptPushPayloadAes128Gcm(payloadBytes, sub.p256dh, sub.auth);
    const authHeader = await buildVapidAuthorizationHeader(
      sub.endpoint,
      env.VAPID_SUBJECT || 'mailto:admin@tokra.pk',
      env.VAPID_PUBLIC_KEY!,
      env.VAPID_PRIVATE_KEY!
    );

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetchImpl(sub.endpoint, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: '86400',
          Urgency: 'high',
        },
        body: encryptedBody as BodyInit,
        signal: controller.signal,
      });

      const expired = res.status === 404 || res.status === 410;
      if (res.ok || res.status === 201) {
        return { ok: true, status: res.status, expired: false };
      }
      const errBody = await res.text().catch(() => '');
      return {
        ok: false,
        status: res.status,
        expired,
        error: errBody.slice(0, 180) || `HTTP ${res.status}`,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      expired: false,
      error: err instanceof Error ? err.message : 'Push dispatch failed',
    };
  }
}

export async function dispatchPushToTargets(
  db: PushDbLike,
  env: VapidEnvLike,
  target: { role: 'admin' | 'rider'; userId?: string },
  payload: WebPushPayload,
  fetchImpl: typeof fetch = fetch
): Promise<{ configured: boolean; attempted: number; sent: number; pruned: number }> {
  if (!hasVapidConfig(env)) {
    return { configured: false, attempted: 0, sent: 0, pruned: 0 };
  }

  let rows: Array<{ id: string; endpoint: string; p256dh: string; auth: string }> = [];
  try {
    if (target.role === 'rider' && target.userId) {
      const res = await db
        .prepare('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE role = ? AND user_id = ?')
        .bind('rider', target.userId)
        .all<{ id: string; endpoint: string; p256dh: string; auth: string }>();
      rows = res.results ?? [];
    } else {
      const res = await db
        .prepare('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE role = ?')
        .bind(target.role)
        .all<{ id: string; endpoint: string; p256dh: string; auth: string }>();
      rows = res.results ?? [];
    }
  } catch {
    return { configured: true, attempted: 0, sent: 0, pruned: 0 };
  }

  if (rows.length === 0) {
    return { configured: true, attempted: 0, sent: 0, pruned: 0 };
  }

  const results = await Promise.all(
    rows.map(async (row) => {
      const outcome = await sendWebPushNotification(
        { endpoint: String(row.endpoint), p256dh: String(row.p256dh), auth: String(row.auth) },
        payload,
        env,
        fetchImpl
      );
      return { id: String(row.id), endpoint: String(row.endpoint), outcome };
    })
  );

  let sent = 0;
  let pruned = 0;
  for (const r of results) {
    if (r.outcome.ok) sent += 1;
    if (r.outcome.expired) {
      pruned += 1;
      try {
        await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(r.endpoint).run();
      } catch {
        // non-fatal cleanup
      }
    }
  }

  return { configured: true, attempted: rows.length, sent, pruned };
}
