import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WHATSAPP_HELP_GREETING,
  buildWhatsAppContactUrl,
} from './calculations';
import {
  BASE_SECURITY_HEADERS,
  isRetryableTurnstileErrorCodes,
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

test('Permissions-Policy header blocks camera and microphone after Tokra AI removal', () => {
  assert.equal(
    BASE_SECURITY_HEADERS['Permissions-Policy'],
    'camera=(), microphone=(), geolocation=(self)'
  );
});
