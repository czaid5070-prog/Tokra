import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WHATSAPP_HELP_GREETING,
  buildWhatsAppContactUrl,
} from './calculations';
import {
  BASE_SECURITY_HEADERS,
  CONTENT_SECURITY_POLICY,
  isRetryableTurnstileErrorCodes,
  isSafeImageUrl,
  validateAdminPassword,
  validateUserPassword,
} from '../api/security';
import {
  CUSTOMER_IDLE_TIMEOUT_MS,
  RIDER_IDLE_TIMEOUT_MS,
  STAFF_IDLE_TIMEOUT_MS,
  getIdleTimeoutMsForRole,
} from '../lib/apiService';

test('buildWhatsAppContactUrl produces support-only greeting URL without cart order dump', () => {
  const url = buildWhatsAppContactUrl('03001234567');
  assert.ok(url);
  assert.ok(url.startsWith('https://wa.me/923001234567?text='));
  const decoded = decodeURIComponent(url.split('?text=')[1]);
  assert.equal(decoded, DEFAULT_WHATSAPP_HELP_GREETING);

  const customUrl = buildWhatsAppContactUrl('+92 300 1234567', 'Need delivery help');
  assert.ok(customUrl);
  assert.equal(decodeURIComponent(customUrl.split('?text=')[1]), 'Need delivery help');

  assert.equal(buildWhatsAppContactUrl(''), null);
});

test('isRetryableTurnstileErrorCodes marks timeout-or-duplicate and transient errors retryable, config errors non-retryable', () => {
  assert.equal(isRetryableTurnstileErrorCodes(['timeout-or-duplicate']), true);
  assert.equal(isRetryableTurnstileErrorCodes(['invalid-input-response']), true);
  assert.equal(isRetryableTurnstileErrorCodes(['missing-input-response']), true);
  assert.equal(isRetryableTurnstileErrorCodes(['internal-error']), true);
  assert.equal(isRetryableTurnstileErrorCodes([]), true);
  assert.equal(isRetryableTurnstileErrorCodes(['invalid-input-secret']), false);
  assert.equal(isRetryableTurnstileErrorCodes(['missing-input-secret']), false);
  assert.equal(isRetryableTurnstileErrorCodes(['bad-request']), false);
});

test('Role idle timeouts keep Admin at 1h, Rider at 12h, and Customer at 24h', () => {
  assert.equal(getIdleTimeoutMsForRole('admin'), STAFF_IDLE_TIMEOUT_MS);
  assert.equal(getIdleTimeoutMsForRole('rider'), RIDER_IDLE_TIMEOUT_MS);
  assert.equal(getIdleTimeoutMsForRole('customer'), CUSTOMER_IDLE_TIMEOUT_MS);
  assert.equal(CUSTOMER_IDLE_TIMEOUT_MS, 24 * 60 * 60 * 1000);
});

test('Password policy enforces >=8 chars for users, >=12 for admin, and blocks common weak/username passwords', () => {
  assert.ok(validateUserPassword('short7', 'ali_k'));
  assert.ok(validateUserPassword('12345678', 'ali_k'));
  assert.ok(validateUserPassword('password', 'ali_k'));
  assert.ok(validateUserPassword('aaaaaaaa', 'ali_k'));
  assert.ok(validateUserPassword('arifwala', 'ali_k'));
  assert.ok(validateUserPassword('ali_khan', 'ali_khan'));
  assert.ok(validateUserPassword('ali_khan123', 'ali_khan'));
  assert.equal(validateUserPassword('FreshMandi#29', 'ali_khan'), null);

  assert.ok(validateAdminPassword('FreshMandi9', 'admintokra'));
  assert.ok(validateAdminPassword('aaaaaaaaaaaa', 'admintokra'));
  assert.ok(validateAdminPassword('admintokra123', 'admintokra'));
  assert.equal(validateAdminPassword('TokraVault#2026!', 'admintokra'), null);
});

test('Permissions-Policy and tightened CSP remove external Google Fonts and wildcard img-src https:', () => {
  assert.equal(
    BASE_SECURITY_HEADERS['Permissions-Policy'],
    'camera=(), microphone=(), geolocation=(self)'
  );
  assert.equal(CONTENT_SECURITY_POLICY.includes('fonts.googleapis.com'), false);
  assert.equal(CONTENT_SECURITY_POLICY.includes('fonts.gstatic.com'), false);
  assert.equal(CONTENT_SECURITY_POLICY.includes('https:;'), false);
  assert.ok(CONTENT_SECURITY_POLICY.includes('https://*.tile.openstreetmap.org'));
  assert.ok(CONTENT_SECURITY_POLICY.includes('https://challenges.cloudflare.com'));
});

test('isSafeImageUrl validates raster magic bytes and rejects spoofed base64 payloads', () => {
  // Valid raster headers
  const validPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const validJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/';
  const validWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
  const validGif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  assert.equal(isSafeImageUrl(validPng), true);
  assert.equal(isSafeImageUrl(validJpeg), true);
  assert.equal(isSafeImageUrl(validWebp), true);
  assert.equal(isSafeImageUrl(validGif), true);

  // Spoofed payloads (HTML/SVG/text disguised as PNG/JPEG/WEBP)
  const htmlAsPng = `data:image/png;base64,${btoa('<script>alert(1)</script>')}`;
  const svgAsWebp = `data:image/webp;base64,${btoa('<svg onload="alert(1)"></svg>')}`;
  const pngAsJpeg = validPng.replace('image/png', 'image/jpeg');
  const randomGarbage = 'data:image/webp;base64,AAAA';
  assert.equal(isSafeImageUrl(htmlAsPng), false);
  assert.equal(isSafeImageUrl(svgAsWebp), false);
  assert.equal(isSafeImageUrl(pngAsJpeg), false);
  assert.equal(isSafeImageUrl(randomGarbage), false);
});
