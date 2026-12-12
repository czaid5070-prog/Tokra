// v3 - Tokra Phase 1 calculation & helper tests
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateMandiShoppingList,
  aggregateSummaryTotals,
  buildAnalyticsChartSeries,
  buildDailySummaryPayload,
  buildDateRangeKeys,
  buildGoogleMapsUrl,
  buildWhatsAppContactUrl,
  buildWhatsAppOrderUrl,
  buildWhatsAppPaymentReceiptUrl,
  calculateCartTotals,
  calculateLineTotal,
  calculateMandiDailyResult,
  calculateRemainingUdhaar,
  calculateTodayHisabKitab,
  generateUnguessableOrderId,
  getActiveOnlinePaymentConfig,
  getDeliverySlotDisplayLabel,
  getPaymentMethodDisplayLabel,
  getYesterdayDateKey,
  isOnlinePaymentMethod,
  joinHouseAndLandmark,
  resolveAnalyticsDateRange,
  resolveDeliverySlotSchedule,
  sanitizePhone,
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
  showOnHome: true,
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
  showOnHome: false,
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

  const urgentAbove = calculateCartTotals([{ product: sampleTomato, qty: 4 }], 50, 500, true, 100);
  assert.equal(urgentAbove.subtotal, 560);
  assert.equal(urgentAbove.deliveryFee, 0);
  assert.equal(urgentAbove.urgentFee, 100);
  assert.equal(urgentAbove.total, 660);
});

test('aggregateMandiShoppingList sums required kg across pending and confirmed orders while excluding cancelled', () => {
  const list = aggregateMandiShoppingList([
    {
      status: 'pending',
      items: [
        { productId: 'tomato', nameEn: 'Tomato', nameUr: 'ٹماٹر', unit: 'kg', qty: 0.5, pricePerUnit: 140, lineTotal: 70 },
        { productId: 'spinach', nameEn: 'Spinach', nameUr: 'پالک', unit: 'bunch', qty: 2, pricePerUnit: 60, lineTotal: 120 },
      ],
    },
    {
      status: 'confirmed',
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
  const orders = [
    { total: 1000, status: 'delivered' as const },
    { total: 500, status: 'pending' as const },
    { total: 900, status: 'cancelled' as const },
  ];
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

test('sanitizePhone, order ID, date helpers, maps URL, WhatsApp URLs, and CSV work cleanly', () => {
  assert.equal(sanitizePhone('0300-1234567'), '923001234567');
  assert.equal(sanitizePhone('+92 321 7654321'), '923217654321');
  assert.equal(getYesterdayDateKey(new Date('2026-12-11T12:00:00Z')), '2026-12-10');
  assert.equal(getDeliverySlotDisplayLabel('urgent', 'en'), 'Urgent (45 – 60 mins)');
  assert.equal(getDeliverySlotDisplayLabel('morning', 'en'), 'Morning (9:00 AM – 1:00 PM)');
  assert.equal(getDeliverySlotDisplayLabel('evening', 'en'), 'Evening (3:00 PM – 6:00 PM)');

  const oid = generateUnguessableOrderId();
  assert.ok(oid.length >= 24);
  assert.match(oid, /^[a-zA-Z0-9_-]+$/);

  const maps = buildGoogleMapsUrl(33.5495, 73.1243);
  assert.ok(maps.includes('33.5495'));

  const waWithPin = buildWhatsAppOrderUrl(
    '03001234567',
    {
      orderNumber: 'TK-1204-8821',
      customerName: 'Ali',
      customerPhone: '03009998888',
      houseNo: 'House 12, Street 4',
      deliverySlot: 'morning',
      deliveryDate: '2026-12-11',
      note: 'Fresh please',
      lat: 33.5495,
      lng: 73.1243,
      items: [{ productId: 'tomato', nameEn: 'Tomato', nameUr: 'ٹماٹر', unit: 'kg', qty: 1, pricePerUnit: 140, lineTotal: 140 }],
      total: 190,
      paymentMethod: 'cod',
    },
    'Tokra'
  );
  assert.ok(waWithPin.startsWith('https://wa.me/923001234567?text='));
  assert.ok(decodeURIComponent(waWithPin).includes('Map Pin:'));

  const waOnline = buildWhatsAppOrderUrl(
    '03001234567',
    {
      orderNumber: 'TK-1204-9900',
      customerName: 'Zara',
      customerPhone: '03211112222',
      houseNo: 'Flat 3B',
      deliverySlot: 'urgent',
      deliveryDate: '2026-12-11',
      note: '',
      lat: null,
      lng: null,
      items: [{ productId: 'tomato', nameEn: 'Tomato', nameUr: 'ٹماٹر', unit: 'kg', qty: 1, pricePerUnit: 140, lineTotal: 140 }],
      total: 290,
      paymentMethod: 'online_on_delivery',
    },
    'Tokra'
  );
  const decodedOnline = decodeURIComponent(waOnline);
  assert.ok(!decodedOnline.includes('Map Pin:'));
  assert.ok(decodedOnline.includes('Online Payment on Delivery'));

  assert.equal(buildWhatsAppContactUrl(''), null);
  const contactUrl = buildWhatsAppContactUrl('03001234567');
  assert.ok(contactUrl?.startsWith('https://wa.me/923001234567?text='));
  assert.ok(decodeURIComponent(contactUrl!).includes('Assalam-o-Alaikum'));

  const csv = toCsvString(['Name', 'Note'], [['Ali', 'Line, 1']]);
  assert.equal(csv, 'Name,Note\nAli,"Line, 1"');
});

test('Online payment helpers support Personal/Business configs, 2 payment methods, and WhatsApp receipt links', () => {
  assert.equal(isOnlinePaymentMethod('cod'), false);
  assert.equal(isOnlinePaymentMethod('online_on_delivery'), true);

  assert.equal(getPaymentMethodDisplayLabel('online_on_delivery', 'en'), 'Online Payment on Delivery');
  assert.equal(getPaymentMethodDisplayLabel('cod', 'en'), 'Cash on Delivery');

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
    onlineBusinessName: 'Tokra Mart',
    onlineQrCode: 'data:image/webp;base64,AAA',
    onlineTillId: 'TILL-9001',
  });
  assert.equal(businessCfg.enabled, true);
  assert.equal(businessCfg.mode, 'business');
  assert.equal(businessCfg.businessName, 'Tokra Mart');
  assert.equal(businessCfg.tillId, 'TILL-9001');

  const receiptUrl = buildWhatsAppPaymentReceiptUrl(
    '03001234567',
    {
      orderNumber: 'TK-1205-4455',
      paymentMethod: 'online_on_delivery',
      total: 850,
      customerName: 'Bilal',
    },
    'Tokra'
  );
  const decodedReceipt = decodeURIComponent(receiptUrl);
  assert.ok(receiptUrl.startsWith('https://wa.me/923001234567?text='));
  assert.ok(decodedReceipt.includes('Order ID: TK-1205-4455'));
  assert.ok(decodedReceipt.includes('Payment Type: Online Payment on Delivery'));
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
      orderNumber: 'TK-1206-1111',
      customerName: 'Bilal',
      customerPhone: '03009998877',
      houseNo: '',
      deliverySlot: 'morning',
      deliveryDate: '2026-12-11',
      note: '',
      lat: 33.5495,
      lng: 73.1243,
      items: [{ productId: 'tomato', nameEn: 'Tomato', nameUr: 'ٹماٹر', unit: 'kg', qty: 1, pricePerUnit: 140, lineTotal: 140 }],
      total: 190,
      paymentMethod: 'cod',
    },
    'Tokra'
  );
  const decoded = decodeURIComponent(waPinOnly);
  assert.ok(decoded.includes('Address: (GPS Pin Only)'));
  assert.ok(decoded.includes('Map Pin:'));
});

test('resolveDeliverySlotSchedule rolls Morning past 13:00 PKT and Evening past 18:00 PKT to tomorrow while Urgent stays today', () => {
  // 10:30 AM PKT = 05:30 UTC -> neither Morning nor Evening rolls over
  const morningOk = new Date('2026-12-11T05:30:00Z');
  const m1 = resolveDeliverySlotSchedule('morning', morningOk);
  assert.equal(m1.deliveryDate, '2026-12-11');
  assert.equal(m1.isTomorrow, false);
  assert.equal(m1.badgeEn, null);

  const e1 = resolveDeliverySlotSchedule('evening', morningOk);
  assert.equal(e1.deliveryDate, '2026-12-11');
  assert.equal(e1.isTomorrow, false);

  // 2:15 PM PKT = 09:15 UTC -> Morning rolls to tomorrow; Evening stays today
  const afterLunch = new Date('2026-12-11T09:15:00Z');
  const m2 = resolveDeliverySlotSchedule('morning', afterLunch);
  assert.equal(m2.deliveryDate, '2026-12-12');
  assert.equal(m2.isTomorrow, true);
  assert.equal(m2.badgeEn, 'Kal subah (Tomorrow Morning)');

  const e2 = resolveDeliverySlotSchedule('evening', afterLunch);
  assert.equal(e2.deliveryDate, '2026-12-11');
  assert.equal(e2.isTomorrow, false);

  // 7:00 PM PKT = 14:00 UTC -> Both Morning and Evening roll to tomorrow; Urgent stays today
  const nightPkt = new Date('2026-12-11T14:00:00Z');
  const m3 = resolveDeliverySlotSchedule('morning', nightPkt);
  assert.equal(m3.deliveryDate, '2026-12-12');
  assert.equal(m3.isTomorrow, true);

  const e3 = resolveDeliverySlotSchedule('evening', nightPkt);
  assert.equal(e3.deliveryDate, '2026-12-12');
  assert.equal(e3.isTomorrow, true);
  assert.equal(e3.badgeEn, 'Kal shaam (Tomorrow Evening)');

  const u3 = resolveDeliverySlotSchedule('urgent', nightPkt);
  assert.equal(u3.deliveryDate, '2026-12-11');
  assert.equal(u3.isTomorrow, false);
  assert.equal(u3.badgeEn, null);
});

test('Phase 6 helpers: calculateRemainingUdhaar, resolveAnalyticsDateRange, buildDateRangeKeys, and buildAnalyticsChartSeries', () => {
  assert.equal(calculateRemainingUdhaar(5000, 3000), 2000);
  assert.equal(calculateRemainingUdhaar(5000, 6000), 0);
  assert.equal(calculateRemainingUdhaar(0, 0), 0);

  const fixedNow = new Date('2026-12-11T10:00:00Z');
  assert.deepEqual(resolveAnalyticsDateRange('today', undefined, undefined, fixedNow), {
    startDate: '2026-12-11',
    endDate: '2026-12-11',
  });
  assert.deepEqual(resolveAnalyticsDateRange('7d', undefined, undefined, fixedNow), {
    startDate: '2026-12-05',
    endDate: '2026-12-11',
  });
  assert.deepEqual(resolveAnalyticsDateRange('custom_month', '2026-02', undefined, fixedNow), {
    startDate: '2026-02-01',
    endDate: '2026-02-28',
  });
  assert.deepEqual(resolveAnalyticsDateRange('custom_date', undefined, '2026-11-15', fixedNow), {
    startDate: '2026-11-15',
    endDate: '2026-11-15',
  });

  assert.deepEqual(buildDateRangeKeys('2026-12-09', '2026-12-11'), [
    '2026-12-09',
    '2026-12-10',
    '2026-12-11',
  ]);

  const series = buildAnalyticsChartSeries('2026-12-09', '2026-12-11', [
    {
      id: '2026-12-10',
      dateKey: '2026-12-10',
      ordersCount: 4,
      totalSales: 4000,
      totalMandiPurchases: 2500,
      totalMandiPaid: 2000,
      totalOtherExpenses: 300,
      grossProfit: 1500,
      netProfit: 1200,
    },
  ]);
  assert.equal(series.length, 3);
  assert.equal(series[0].sales, 0);
  assert.equal(series[1].totalExpenses, 2800);
  assert.equal(series[1].netProfit, 1200);
  assert.equal(series[1].shortLabel, '10 Dec');
});

test('calculateTodayHisabKitab computes all 6 daily accounting metrics accurately', () => {
  const todayKey = '2026-12-11';
  const metrics = calculateTodayHisabKitab({
    todayKey,
    orders: [
      { dateKey: todayKey, status: 'delivered', paymentStatus: 'paid', total: 1200 },
      { dateKey: todayKey, status: 'pending', paymentStatus: 'paid', total: 400 },
      { dateKey: todayKey, status: 'pending', paymentStatus: 'pending', total: 500 },
      { dateKey: todayKey, status: 'cancelled', paymentStatus: 'paid', total: 900 },
      { dateKey: '2026-12-10', status: 'delivered', paymentStatus: 'paid', total: 2000 },
    ],
    customerCredits: [
      { dateKey: todayKey, amountDue: 600, amountPaid: 100, balance: 500 },
      { dateKey: '2026-12-10', amountDue: 800, amountPaid: 200, balance: 600 },
    ],
    purchases: [
      { dateKey: todayKey, totalAmount: 3000, amountPaidNow: 2000 },
      { dateKey: '2026-12-10', totalAmount: 4000, amountPaidNow: 4000 },
    ],
    suppliers: [
      { balance: 1500 },
      { balance: 0 },
      { balance: -50 },
    ],
    supplierPayments: [
      { dateKey: todayKey, amount: 500 },
      { dateKey: '2026-12-10', amount: 1000 },
    ],
    expenses: [
      { dateKey: todayKey, amount: 350 },
      { dateKey: todayKey, amount: 150 },
      { dateKey: '2026-12-10', amount: 700 },
    ],
  });

  assert.equal(metrics.cashSalesToday, 1600);
  assert.equal(metrics.customerUdhaarToday, 500);
  assert.equal(metrics.totalCustomerUdhaarDue, 1100);
  assert.equal(metrics.mandiBoughtToday, 3000);
  assert.equal(metrics.paidToSuppliersToday, 2500);
  assert.equal(metrics.supplierRemainingUdhaar, 1500);
  assert.equal(metrics.dailyExpensesToday, 500);
});


