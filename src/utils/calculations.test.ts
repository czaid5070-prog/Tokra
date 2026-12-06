// v2
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateMandiShoppingList,
  aggregateSummaryTotals,
  buildDailySummaryPayload,
  buildGoogleMapsUrl,
  buildWhatsAppContactUrl,
  buildWhatsAppOrderUrl,
  buildWhatsAppPaymentReceiptUrl,
  calculateCartTotals,
  calculateLineTotal,
  calculateMandiDailyResult,
  generateUnguessableOrderId,
  getActiveOnlinePaymentConfig,
  getPaymentMethodDisplayLabel,
  isOnlinePaymentMethod,
  joinHouseAndLandmark,
  sanitizePhone,
  slugifyColony,
  splitHouseAndLandmark,
  toCsvString,
} from './calculations';
import { DEFAULT_SETTINGS } from '../data/defaultSettings';
import type { Product } from '../types';

const sampleTomato: Product = {
  id: 'tomato',
  nameEn: 'Tomato',
  nameUr: 'ٹماٹر',
  category: 'everyday',
  pricePerUnit: 140,
  unit: 'kg',
  inStock: true,
  imageUrl: '/tomato.jpg',
  sortOrder: 1,
};

const sampleSpinach: Product = {
  id: 'spinach',
  nameEn: 'Spinach',
  nameUr: 'پالک',
  category: 'leafy',
  pricePerUnit: 60,
  unit: 'bunch',
  inStock: true,
  imageUrl: '/spinach.jpg',
  sortOrder: 2,
};

test('calculateLineTotal computes 250g, 500g, and 1kg prices accurately', () => {
  assert.equal(calculateLineTotal(140, 0.25), 35);
  assert.equal(calculateLineTotal(140, 0.5), 70);
  assert.equal(calculateLineTotal(140, 1), 140);
  assert.equal(calculateLineTotal(140, 1.5), 210);
});

test('calculateCartTotals applies delivery fee below threshold and waives above threshold, plus urgent fee', () => {
  const below = calculateCartTotals([{ product: sampleTomato, qty: 1 }], 50, 500);
  assert.equal(below.subtotal, 140);
  assert.equal(below.deliveryFee, 50);
  assert.equal(below.urgentFee, 0);
  assert.equal(below.total, 190);

  const above = calculateCartTotals([{ product: sampleTomato, qty: 4 }], 50, 500);
  assert.equal(above.subtotal, 560);
  assert.equal(above.deliveryFee, 0);
  assert.equal(above.urgentFee, 0);
  assert.equal(above.total, 560);

  const urgentAbove = calculateCartTotals([{ product: sampleTomato, qty: 4 }], 50, 500, true, 50);
  assert.equal(urgentAbove.subtotal, 560);
  assert.equal(urgentAbove.deliveryFee, 0);
  assert.equal(urgentAbove.urgentFee, 50);
  assert.equal(urgentAbove.total, 610);
});

test('aggregateMandiShoppingList sums required kg across multiple orders', () => {
  const list = aggregateMandiShoppingList([
    {
      status: 'new',
      items: [
        { productId: 'tomato', nameEn: 'Tomato', nameUr: 'ٹماٹر', unit: 'kg', qty: 0.5, pricePerUnit: 140, lineTotal: 70 },
        { productId: 'spinach', nameEn: 'Spinach', nameUr: 'پالک', unit: 'bunch', qty: 2, pricePerUnit: 60, lineTotal: 120 },
      ],
    },
    {
      status: 'preparing',
      items: [
        { productId: 'tomato', nameEn: 'Tomato', nameUr: 'ٹماٹر', unit: 'kg', qty: 1.5, pricePerUnit: 140, lineTotal: 210 },
      ],
    },
    {
      status: 'cancelled',
      items: [
        { productId: 'tomato', nameEn: 'Tomato', nameUr: 'ٹماٹر', unit: 'kg', qty: 5, pricePerUnit: 140, lineTotal: 700 },
      ],
    },
  ]);

  assert.equal(list.length, 2);
  const tomatoRow = list.find((r) => r.productId === 'tomato');
  assert.equal(tomatoRow?.totalQty, 2);
  assert.equal(tomatoRow?.orderCount, 2);
});

test('calculateMandiDailyResult and buildDailySummaryPayload compute gross and net profit', () => {
  const orders = [{ total: 1000, status: 'delivered' as const }, { total: 500, status: 'new' as const }, { total: 900, status: 'cancelled' as const }];
  const purchases = [{ totalAmount: 800, amountPaidNow: 500 }];
  const payments = [{ amount: 100 }];
  const expenses = [{ amount: 150 }];

  const mandi = calculateMandiDailyResult(orders, purchases, payments);
  assert.equal(mandi.totalSales, 1500);
  assert.equal(mandi.totalMandiCost, 800);
  assert.equal(mandi.grossProfit, 700);
  assert.equal(mandi.paidToMandi, 600);
  assert.equal(mandi.dueToMandi, 200);

  const summary = buildDailySummaryPayload('2026-12-04', orders, purchases, expenses, payments);
  assert.equal(summary.ordersCount, 2);
  assert.equal(summary.netProfit, 550);
});

test('aggregateSummaryTotals sums weekly/monthly summary docs accurately', () => {
  const agg = aggregateSummaryTotals([
    { ordersCount: 10, totalSales: 5000, totalMandiPurchases: 3000, totalOtherExpenses: 500, grossProfit: 2000, netProfit: 1500 },
    { ordersCount: 12, totalSales: 6000, totalMandiPurchases: 3500, totalOtherExpenses: 400, grossProfit: 2500, netProfit: 2100 },
  ]);
  assert.equal(agg.ordersCount, 22);
  assert.equal(agg.totalSales, 11000);
  assert.equal(agg.netProfit, 3600);
});

test('slugifyColony, sanitizePhone, order ID, maps URL, WhatsApp URLs, and CSV work cleanly', () => {
  assert.equal(slugifyColony('Bahria Town Phase 4!'), 'bahria-town-phase-4');
  assert.equal(sanitizePhone('0300-1234567'), '923001234567');
  assert.equal(sanitizePhone('+92 321 7654321'), '923217654321');

  const oid = generateUnguessableOrderId();
  assert.ok(oid.length >= 24);
  assert.match(oid, /^[a-zA-Z0-9_-]+$/);

  const maps = buildGoogleMapsUrl(33.5495, 73.1243);
  assert.ok(maps.includes('33.5495'));

  const waWithPin = buildWhatsAppOrderUrl(
    '03001234567',
    {
      orderNumber: 'TS-1204-8821',
      colonyName: 'Bahria Town Phase 4',
      customerName: 'Ali',
      customerPhone: '03009998888',
      houseNo: 'House 12, Street 4',
      deliverySlot: 'morning',
      note: 'Fresh please',
      lat: 33.5495,
      lng: 73.1243,
      items: [{ productId: 'tomato', nameEn: 'Tomato', nameUr: 'ٹماٹر', unit: 'kg', qty: 1, pricePerUnit: 140, lineTotal: 140 }],
      total: 190,
      paymentMethod: 'cod',
    },
    'TazaSabzi'
  );
  assert.ok(waWithPin.startsWith('https://wa.me/923001234567?text='));
  assert.ok(decodeURIComponent(waWithPin).includes('Map Pin:'));

  const waOnlineNow = buildWhatsAppOrderUrl(
    '03001234567',
    {
      orderNumber: 'TS-1204-9900',
      colonyName: 'Model Town',
      customerName: 'Zara',
      customerPhone: '03211112222',
      houseNo: 'Flat 3B',
      deliverySlot: 'evening',
      note: '',
      lat: null,
      lng: null,
      items: [{ productId: 'tomato', nameEn: 'Tomato', nameUr: 'ٹماٹر', unit: 'kg', qty: 1, pricePerUnit: 140, lineTotal: 140 }],
      total: 190,
      paymentMethod: 'online_now',
    },
    'TazaSabzi'
  );
  const decodedOnlineNow = decodeURIComponent(waOnlineNow);
  assert.ok(!decodedOnlineNow.includes('Map Pin:'));
  assert.ok(decodedOnlineNow.includes('Online Payment (Pay Now)'));
  assert.ok(!decodedOnlineNow.includes('TxID'));

  assert.equal(buildWhatsAppContactUrl('', 'Model Town'), null);
  const contactUrl = buildWhatsAppContactUrl('03001234567', 'Model Town');
  assert.ok(contactUrl?.startsWith('https://wa.me/923001234567?text='));
  assert.ok(decodeURIComponent(contactUrl!).includes('Model Town'));
  assert.ok(decodeURIComponent(contactUrl!).includes('Assalam-o-Alaikum'));

  const csv = toCsvString(['Name', 'Note'], [['Ali', 'Line, 1']]);
  assert.equal(csv, 'Name,Note\nAli,"Line, 1"');
});

test('Online payment helpers support Personal/Business configs, labels, and WhatsApp receipt links', () => {
  assert.equal(isOnlinePaymentMethod('cod'), false);
  assert.equal(isOnlinePaymentMethod('online_now'), true);
  assert.equal(isOnlinePaymentMethod('online_on_delivery'), true);
  assert.equal(isOnlinePaymentMethod('jazzcash'), true);

  assert.equal(getPaymentMethodDisplayLabel('online_now', 'en'), 'Online Payment (Pay Now)');
  assert.equal(getPaymentMethodDisplayLabel('online_on_delivery', 'en'), 'Online Payment on Order Received');
  assert.equal(getPaymentMethodDisplayLabel('cod', 'en'), 'Cash on Delivery (COD)');

  const personalCfg = getActiveOnlinePaymentConfig({
    ...DEFAULT_SETTINGS,
    onlinePaymentEnabled: true,
    onlinePaymentMode: 'personal',
    onlineAccountName: 'Usman Khan',
    onlineAccountNumber: '03001234567',
  });
  assert.equal(personalCfg.enabled, true);
  assert.equal(personalCfg.mode, 'personal');
  assert.equal(personalCfg.accountName, 'Usman Khan');
  assert.equal(personalCfg.accountNumber, '03001234567');

  const businessCfg = getActiveOnlinePaymentConfig({
    ...DEFAULT_SETTINGS,
    onlinePaymentEnabled: true,
    onlinePaymentMode: 'business',
    onlineBusinessName: 'TazaSabzi Mart',
    onlineQrCode: 'data:image/webp;base64,AAA',
    onlineTillId: 'TILL-9001',
  });
  assert.equal(businessCfg.enabled, true);
  assert.equal(businessCfg.mode, 'business');
  assert.equal(businessCfg.businessName, 'TazaSabzi Mart');
  assert.equal(businessCfg.tillId, 'TILL-9001');

  const receiptUrl = buildWhatsAppPaymentReceiptUrl(
    '03001234567',
    {
      orderNumber: 'TS-1205-4455',
      paymentMethod: 'online_on_delivery',
      total: 850,
      customerName: 'Bilal',
    },
    'TazaSabzi'
  );
  const decodedReceipt = decodeURIComponent(receiptUrl);
  assert.ok(receiptUrl.startsWith('https://wa.me/923001234567?text='));
  assert.ok(decodedReceipt.includes('Order ID: TS-1205-4455'));
  assert.ok(decodedReceipt.includes('Payment Type: Online Payment on Order Received'));
  assert.ok(decodedReceipt.includes('Total Amount: Rs 850'));
});

test('toCsvString neutralizes spreadsheet formula prefixes while keeping plain negative numbers', () => {
  const csv = toCsvString(
    ['Customer', 'Note', 'NetProfit'],
    [
      ['=CMD("calc")', '+1+1', -250],
      ['@SUM(A1:A2)', '-1+1', 500],
      ['\t=HYPERLINK("https://x")', 'Normal note', -12.5],
    ]
  );
  const lines = csv.split('\n');
  assert.equal(lines[1], '"\'=CMD(""calc"")",\'+1+1,-250');
  assert.equal(lines[2], '\'@SUM(A1:A2),\'-1+1,500');
  assert.ok(lines[3].startsWith('"\'\t=HYPERLINK'));
  assert.ok(lines[3].endsWith(',-12.5'));
});

test('joinHouseAndLandmark and splitHouseAndLandmark preserve address and landmark safely within 200 chars', () => {
  assert.equal(joinHouseAndLandmark('House 14, Street 5'), 'House 14, Street 5');
  assert.equal(
    joinHouseAndLandmark('House 14, Street 5', 'Near Jamia Masjid'),
    'House 14, Street 5 | Landmark: Near Jamia Masjid'
  );

  const parsedWithLandmark = splitHouseAndLandmark('House 14, Street 5 | Landmark: Near Jamia Masjid');
  assert.equal(parsedWithLandmark.houseAddress, 'House 14, Street 5');
  assert.equal(parsedWithLandmark.landmark, 'Near Jamia Masjid');

  const parsedWithoutLandmark = splitHouseAndLandmark('Flat 4B, Sector G');
  assert.equal(parsedWithoutLandmark.houseAddress, 'Flat 4B, Sector G');
  assert.equal(parsedWithoutLandmark.landmark, '');

  const veryLongHouse = 'A'.repeat(180);
  const veryLongLandmark = 'B'.repeat(80);
  const combinedLong = joinHouseAndLandmark(veryLongHouse, veryLongLandmark);
  assert.ok(combinedLong.length <= 200);
  const reparsed = splitHouseAndLandmark(combinedLong);
  assert.ok(reparsed.houseAddress.length > 0);
  assert.ok(reparsed.landmark.length > 0);
});

test('buildWhatsAppOrderUrl renders (GPS Pin Only) when houseNo is blank with active map pin', () => {
  const waPinOnly = buildWhatsAppOrderUrl(
    '03001234567',
    {
      orderNumber: 'TS-1206-1111',
      colonyName: 'Bahria Town',
      customerName: 'Bilal',
      customerPhone: '03009998877',
      houseNo: '',
      deliverySlot: 'morning',
      note: '',
      lat: 33.5495,
      lng: 73.1243,
      items: [{ productId: 'tomato', nameEn: 'Tomato', nameUr: 'ٹماٹر', unit: 'kg', qty: 1, pricePerUnit: 140, lineTotal: 140 }],
      total: 190,
      paymentMethod: 'cod',
    },
    'TazaSabzi'
  );
  const decoded = decodeURIComponent(waPinOnly);
  assert.ok(decoded.includes('House/Flat: (GPS Pin Only)'));
  assert.ok(decoded.includes('Map Pin:'));
});


