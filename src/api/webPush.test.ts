import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64UrlEncode,
  buildVapidAuthorizationHeader,
  dispatchPushToTargets,
  encryptPushPayloadAes128Gcm,
  isSafePushEndpoint,
} from './webPush';
import { getOrderDateKeyPkt } from '../utils/calculations';

async function generateTestP256Keys(): Promise<{ publicKeyB64: string; privateKeyB64: string }> {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const jwkPriv = await crypto.subtle.exportKey('jwk', kp.privateKey);
  assert.ok(jwkPriv.d, 'private JWK d must exist');
  return {
    publicKeyB64: base64UrlEncode(rawPub),
    privateKeyB64: jwkPriv.d,
  };
}

test('isSafePushEndpoint rejects non-HTTPS and private/loopback URLs', () => {
  assert.equal(isSafePushEndpoint('https://fcm.googleapis.com/fcm/send/abc123'), true);
  assert.equal(isSafePushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/xyz'), true);
  assert.equal(isSafePushEndpoint('http://fcm.googleapis.com/fcm/send/abc123'), false);
  assert.equal(isSafePushEndpoint('https://localhost/push'), false);
  assert.equal(isSafePushEndpoint('https://127.0.0.1/push'), false);
  assert.equal(isSafePushEndpoint('https://10.0.0.1/push'), false);
  assert.equal(isSafePushEndpoint('https://192.168.1.5/push'), false);
  assert.equal(isSafePushEndpoint('https://169.254.169.254/latest/meta-data'), false);
  assert.equal(isSafePushEndpoint('https://metadata.internal/push'), false);
  assert.equal(isSafePushEndpoint('not-a-url'), false);
});

test('buildVapidAuthorizationHeader produces verifiable ES256 VAPID header', async () => {
  const { publicKeyB64, privateKeyB64 } = await generateTestP256Keys();
  const header = await buildVapidAuthorizationHeader(
    'https://fcm.googleapis.com/fcm/send/device1',
    'mailto:admin@tokra.pk',
    publicKeyB64,
    privateKeyB64
  );
  assert.match(header, /^vapid t=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+, k=/);
  assert.ok(header.endsWith(`, k=${publicKeyB64}`));
});

test('encryptPushPayloadAes128Gcm creates RFC 8188 header + ciphertext', async () => {
  const subscriberKp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ]);
  const uaPubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', subscriberKp.publicKey));
  const authBytes = crypto.getRandomValues(new Uint8Array(16));
  const plaintext = new TextEncoder().encode(JSON.stringify({ title: 'New Order', body: 'Rs 1,250' }));

  const encrypted = await encryptPushPayloadAes128Gcm(
    plaintext,
    base64UrlEncode(uaPubRaw),
    base64UrlEncode(authBytes)
  );
  // Header is 16 (salt) + 4 (rs) + 1 (idlen) + 65 (keyid) = 86 bytes, plus ciphertext (> plaintext + 16 tag)
  assert.ok(encrypted.length > 86 + plaintext.length + 16);
  assert.equal(encrypted[20], 65); // idlen
  assert.equal(encrypted[21], 0x04); // uncompressed P-256 key marker
});

test('dispatchPushToTargets sends and automatically prunes 410 Gone endpoints', async () => {
  const { publicKeyB64, privateKeyB64 } = await generateTestP256Keys();
  const subKp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ]);
  const p256dh = base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', subKp.publicKey)));
  const auth = base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)));

  const deletedEndpoints: string[] = [];
  const rows = [
    { id: 's1', endpoint: 'https://fcm.googleapis.com/fcm/send/ok-dev', p256dh, auth },
    { id: 's2', endpoint: 'https://fcm.googleapis.com/fcm/send/gone-dev', p256dh, auth },
  ];

  const fakeDb = {
    prepare(sql: string) {
      return {
        bind(...vals: unknown[]) {
          return {
            async all<T>() {
              return { results: rows as unknown as T[] };
            },
            async run() {
              if (sql.toUpperCase().startsWith('DELETE')) {
                deletedEndpoints.push(String(vals[0]));
              }
              return { success: true };
            },
          };
        },
      };
    },
  };

  const mockFetch = (async (input: RequestInfo | URL) => {
    const urlStr = String(input);
    if (urlStr.includes('gone-dev')) {
      return new Response('Gone', { status: 410 });
    }
    return new Response('', { status: 201 });
  }) as typeof fetch;

  const res = await dispatchPushToTargets(
    fakeDb,
    {
      VAPID_PUBLIC_KEY: publicKeyB64,
      VAPID_PRIVATE_KEY: privateKeyB64,
      VAPID_SUBJECT: 'mailto:admin@tokra.pk',
    },
    { role: 'admin' },
    { title: 'New Order #TK-101', body: 'Rs 950', url: '/admin' },
    mockFetch
  );

  assert.equal(res.configured, true);
  assert.equal(res.attempted, 2);
  assert.equal(res.sent, 1);
  assert.equal(res.pruned, 1);
  assert.deepEqual(deletedEndpoints, ['https://fcm.googleapis.com/fcm/send/gone-dev']);
});

test('getOrderDateKeyPkt converts late-night UTC timestamps accurately to PKT date', () => {
  // 2026-04-12 20:30:00 UTC is 2026-04-13 01:30:00 PKT
  assert.equal(getOrderDateKeyPkt('2026-04-12 20:30:00', '2026-04-12'), '2026-04-13');
  assert.equal(getOrderDateKeyPkt('2026-04-12T10:00:00.000Z', '2026-04-11'), '2026-04-12');
  assert.equal(getOrderDateKeyPkt('', '2026-04-15'), '2026-04-15');
});
