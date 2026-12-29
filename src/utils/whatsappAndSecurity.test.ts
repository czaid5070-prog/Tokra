import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWhatsAppCartOrderMessage,
  buildWhatsAppCartOrderUrl,
} from './calculations';
import {
  BASE_SECURITY_HEADERS,
  validateAdminPassword,
  validateUserPassword,
} from '../api/security';

test('buildWhatsAppCartOrderMessage formats itemized cart with delivery fee and GPS link', () => {
  const msg = buildWhatsAppCartOrderMessage({
    items: [
      {
        product: {
          id: 'p1',
          nameEn: 'Potato',
          pricePerUnit: 120,
          unit: 'kg',
        },
        qty: 1.5,
      },
      {
        product: {
          id: 'p2',
          nameEn: 'Fresh Spinach',
          pricePerUnit: 60,
          unit: 'bunch',
        },
        qty: 2,
      },
    ],
    settings: {
      businessNameEn: 'Tokra',
      whatsappNumber: '03001234567',
      standardDeliveryFee: 50,
      deliveryFee: 50,
      freeDeliveryAbove: 700,
      urgentDeliveryFee: 100,
    },
    deliverySlot: 'morning',
    customerName: 'Ayesha',
    customerPhone: '03009998877',
    houseNo: 'House 12',
    landmark: 'Near Main Chowk',
    lat: 30.2906,
    lng: 73.0658,
    note: 'Fresh green leaves please',
  });

  assert.match(msg, /\*Tokra — Order\*/);
  assert.match(msg, /Potato: 1\.5 kg = Rs 180/);
  assert.match(msg, /Fresh Spinach: 2 bunch = Rs 120/);
  assert.match(msg, /Subtotal: Rs 300/);
  assert.match(msg, /Delivery \(Standard\): Rs 50/);
  assert.match(msg, /\*Grand Total: Rs 350\*/);
  assert.match(msg, /Name: Ayesha/);
  assert.match(msg, /Phone: 03009998877/);
  assert.match(msg, /Address: House 12 \| Landmark: Near Main Chowk/);
  assert.match(msg, /Google Maps Pin: https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=30\.2906%2C73\.0658/);
  assert.match(msg, /Order Notes: Fresh green leaves please/);
});

test('buildWhatsAppCartOrderUrl falls back to direct chat when cart is empty and encodes message when non-empty', () => {
  const settings = {
    businessNameEn: 'Tokra',
    whatsappNumber: '03001234567',
    standardDeliveryFee: 50,
    deliveryFee: 50,
    freeDeliveryAbove: 700,
    urgentDeliveryFee: 100,
  };

  const emptyUrl = buildWhatsAppCartOrderUrl({ items: [], settings });
  assert.ok(emptyUrl);
  assert.ok(emptyUrl.startsWith('https://wa.me/923001234567'));

  const cartUrl = buildWhatsAppCartOrderUrl({
    items: [
      {
        product: { id: 'p1', nameEn: 'Mango', pricePerUnit: 400, unit: 'kg' },
        qty: 2,
      },
    ],
    settings,
  });
  assert.ok(cartUrl);
  assert.ok(cartUrl.startsWith('https://wa.me/923001234567?text='));
  const decoded = decodeURIComponent(cartUrl.split('?text=')[1]);
  assert.match(decoded, /Delivery \(Standard\): Free/);
  assert.match(decoded, /\*Grand Total: Rs 800\*/);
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
