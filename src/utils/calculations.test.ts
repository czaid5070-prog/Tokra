// v3 - Tokra Phase 1 calculation & helper tests
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateMandiShoppingList,
  aggregateSummaryTotals,
  buildAnalyticsChartSeries,
  buildAnnouncementMarqueeText,
  buildDailySummaryPayload,
  buildDateRangeKeys,
  buildGoogleMapsUrl,
  buildPartnerRunningLedger,
  buildPartyChatLedger,
  buildWhatsAppContactUrl,
  buildWhatsAppOrderUrl,
  buildWhatsAppPaymentReceiptUrl,
  buildWhatsAppUdhaarReminderUrl,
  calculateCartTotals,
  calculateFreeDeliveryProgress,
  calculateFridayCashFlowTransfer,
  calculateFridaySplit,
  calculateLineTotal,
  calculateLiveWalletSnapshot,
  calculateMandiDailyResult,
  calculatePartnerCarryForwardSettlement,
  calculateRemainingUdhaar,
  calculateSalesProfitOverview,
  calculateStaffEarnedSummary,
  calculateTijoriSummary,
  calculateTodayHisabKitab,
  computeCapitalSummary,
  computeCategorySalesBreakdown,
  computeChannelComparison,
  computeItemWiseProfit,
  computeReviewSummary,
  formatProductName,
  generateOrderNumber,
  generateUnguessableOrderId,
  getActiveOnlinePaymentConfig,
  getDeliverySlotDisplayLabel,
  getNextDateKey,
  getPaymentMethodDisplayLabel,
  getYesterdayDateKey,
  groupCustomerUdhaarKhatas,
  isOnlinePaymentMethod,
  isPuranaUdhaar,
  isUrgentSlotAvailablePkt,
  isWithinArifwalaDeliveryZone,
  joinHouseAndLandmark,
  normalizeCustomerKhataKey,
  normalizePakistaniPhone,
  resolveAnalyticsDateRange,
  resolveDeliverySlotSchedule,
  resolveFridayWeekRange,
  sanitizePhone,
  shouldShowMarginPercent,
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

test('calculateCartTotals applies delivery fee below threshold and waives above threshold, plus non-stacking urgent fee', () => {
  const below = calculateCartTotals([{ product: sampleTomato, qty: 1 }], 50, 500);
  assert.equal(below.subtotal, 140);
  assert.equal(below.deliveryFee, 50);
  assert.equal(below.urgentFee, 0);
  assert.equal(below.total, 190);

  // Urgent delivery below free threshold must charge urgentFee directly without stacking standard deliveryFee
  const urgentBelow = calculateCartTotals([{ product: sampleTomato, qty: 1 }], 50, 500, true, 100);
  assert.equal(urgentBelow.subtotal, 140);
  assert.equal(urgentBelow.deliveryFee, 0);
  assert.equal(urgentBelow.urgentFee, 100);
  assert.equal(urgentBelow.total, 240);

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

test('normalizePakistaniPhone normalizes +92, 0092, 92, spaces and dashes to 03XXXXXXXXX and Arifwala geofence checks distance', () => {
  assert.equal(normalizePakistaniPhone('+92 300-1234567'), '03001234567');
  assert.equal(normalizePakistaniPhone('00923019876543'), '03019876543');
  assert.equal(normalizePakistaniPhone('923215556677'), '03215556677');
  assert.equal(normalizePakistaniPhone('3001234567'), '03001234567');
  assert.equal(normalizePakistaniPhone('0300 123 4567'), '03001234567');

  assert.equal(isWithinArifwalaDeliveryZone(30.2906, 73.0657).inside, true);
  assert.equal(isWithinArifwalaDeliveryZone(30.31, 73.09).inside, true);
  assert.equal(isWithinArifwalaDeliveryZone(31.5204, 74.3587).inside, false); // Lahore
  assert.equal(isWithinArifwalaDeliveryZone(33.5495, 73.1243).inside, false); // Rawalpindi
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
  assert.equal(getDeliverySlotDisplayLabel('urgent'), 'Urgent (9 AM – 5 PM · 45–60 mins)');
  assert.equal(getDeliverySlotDisplayLabel('morning'), 'Morning (10 AM – 1 PM)');
  assert.equal(getDeliverySlotDisplayLabel('evening'), 'Evening (3 PM – 5 PM)');

  // Urgent slot PKT hours: 9:00 AM (inclusive) to 5:00 PM (exclusive)
  assert.equal(isUrgentSlotAvailablePkt(new Date('2026-12-31T03:59:00Z')), false); // 08:59 AM PKT
  assert.equal(isUrgentSlotAvailablePkt(new Date('2026-12-31T04:00:00Z')), true); // 09:00 AM PKT
  assert.equal(isUrgentSlotAvailablePkt(new Date('2026-12-31T11:59:00Z')), true); // 04:59 PM PKT
  assert.equal(isUrgentSlotAvailablePkt(new Date('2026-12-31T12:00:00Z')), false); // 05:00 PM PKT
  // 2026-12-30 19:05 UTC = 2026-12-31 00:05 PKT -> must produce TK-1231-xxxx
  assert.match(generateOrderNumber(new Date('2026-12-30T19:05:00Z')), /^TK-1231-\d{4}$/);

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
  assert.ok(decodeURIComponent(contactUrl!).includes('Tokra'));

  const csv = toCsvString(['Name', 'Note'], [['Ali', 'Line, 1']]);
  assert.equal(csv, 'Name,Note\nAli,"Line, 1"');
});

test('Online payment helpers support Personal/Business configs, 2 payment methods, and WhatsApp receipt links', () => {
  assert.equal(isOnlinePaymentMethod('cod'), false);
  assert.equal(isOnlinePaymentMethod('online_on_delivery'), true);

  assert.equal(getPaymentMethodDisplayLabel('online_on_delivery'), 'Online Payment on Delivery');
  assert.equal(getPaymentMethodDisplayLabel('cod'), 'Cash on Delivery');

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

test('resolveDeliverySlotSchedule rolls Morning past 13:00 PKT and Evening past 17:00 PKT to tomorrow while Urgent stays today', () => {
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
  assert.equal(m2.badgeEn, 'Tomorrow Morning');

  const e2 = resolveDeliverySlotSchedule('evening', afterLunch);
  assert.equal(e2.deliveryDate, '2026-12-11');
  assert.equal(e2.isTomorrow, false);

  // 5:05 PM PKT = 12:05 UTC -> Both Morning and Evening roll to tomorrow; Urgent stays today
  const nightPkt = new Date('2026-12-11T12:05:00Z');
  const m3 = resolveDeliverySlotSchedule('morning', nightPkt);
  assert.equal(m3.deliveryDate, '2026-12-12');
  assert.equal(m3.isTomorrow, true);

  const e3 = resolveDeliverySlotSchedule('evening', nightPkt);
  assert.equal(e3.deliveryDate, '2026-12-12');
  assert.equal(e3.isTomorrow, true);
  assert.equal(e3.badgeEn, 'Tomorrow Evening');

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

test('computeReviewSummary computes rounded average rating and ignores invalid ratings', () => {
  assert.deepEqual(computeReviewSummary([]), { averageRating: 0, totalReviews: 0 });
  assert.deepEqual(
    computeReviewSummary([{ rating: 5 }, { rating: 5 }, { rating: 4 }]),
    { averageRating: 4.7, totalReviews: 3 }
  );
  assert.deepEqual(
    computeReviewSummary([{ rating: 5 }, { rating: 0 }, { rating: 6 }, { rating: 4 }]),
    { averageRating: 4.5, totalReviews: 2 }
  );
});

test('calculateSalesProfitOverview enforces strict zero-double-counting profit & physical galla math', () => {
  const overview = calculateSalesProfitOverview({
    onlineOrdersTotal: 15000, // Rs 10,000 paid + Rs 5,000 credit delivery
    onlineOrdersCount: 12,
    onlinePaidCash: 10000,
    onlineCreditTotal: 5000,
    dukaanNaqad: 8000,
    phadiNaqad: 6000,
    manualUdhaarSales: 2000, // excludes onlineCreditTotal (5000)
    customerUdhaarVasooli: 3000, // recovery from udhaar
    customerUdhaarRemaining: 4000,
    mandiPurchasesTotal: 18000,
    mandiCashPaid: 14000,
    supplierPaymentsPaid: 2000,
    supplierRemainingUdhaar: 4500,
    dailyExpensesTotal: 1500,
    fixedStaffSalariesPaid: 2500,
    ownerDrawingsPaid: 4000, // MUST NOT affect Net Business Profit, MUST deduct from Galla
    profitSharePayoutsPaid: 1200, // MUST NOT affect Net Business Profit, MUST deduct from Galla
    capitalReceivedInPeriod: 50000,
    loanRepaymentsInPeriod: 5000, // MUST NOT affect Net Business Profit, MUST deduct from Galla
    totalOwnCapitalAllTime: 30000,
    totalBorrowedLoansAllTime: 20000,
    totalLoansRepaidAllTime: 5000,
    remainingLoansPayableAllTime: 15000,
    profitShareMembers: [
      { id: 'p1', personName: 'Bilal Partner', role: 'partner', sharePercent: 40, paidInPeriod: 1200 },
      { id: 'p2', personName: 'Tariq Owner', role: 'owner', sharePercent: 60, paidInPeriod: 0 },
    ],
  });

  // Combined Sales = 15000 + 8000 + 6000 + 2000 = 31000 (online credit 5000 is NOT double counted)
  assert.equal(overview.totalCombinedSales, 31000);
  // Operating Expenses = 1500 (daily) + 2500 (fixed staff salary) = 4000 (owner drawings, profit share, loan repayments excluded)
  assert.equal(overview.totalOperatingExpenses, 4000);
  // Gross Profit = 31000 - 18000 = 13000
  assert.equal(overview.grossProfit, 13000);
  // Net Business Profit = 31000 - 18000 - 4000 = 9000
  assert.equal(overview.netBusinessProfit, 9000);

  // Physical Galla Check:
  // Cash In = 50000 (capital/loans) + 10000 (online paid) + 8000 (dukaan) + 6000 (phadi) + 3000 (vasooli) = 77000
  // Cash Out = 14000 (mandi paid) + 2000 (supplier pay) + 1500 (daily exp) + 2500 (staff salary) + 4000 (owner) + 1200 (profit share) + 5000 (loan repay) = 30200
  // Galla = 77000 - 30200 = 46800
  assert.equal(overview.gallaCashInHand, 46800);

  assert.equal(overview.totalCapitalAndLoansAllTime, 50000);
  assert.equal(overview.remainingLoansPayableAllTime, 15000);

  // Partner share splits on Net Profit = 9000
  assert.equal(overview.partnerShareSplits.length, 2);
  assert.deepEqual(overview.partnerShareSplits[0], {
    personId: 'p1',
    personName: 'Bilal Partner',
    role: 'partner',
    sharePercent: 40,
    entitledShare: 3600,
    paidInPeriod: 1200,
    remainingPayable: 2400,
  });
  assert.deepEqual(overview.partnerShareSplits[1], {
    personId: 'p2',
    personName: 'Tariq Owner',
    role: 'owner',
    sharePercent: 60,
    entitledShare: 5400,
    paidInPeriod: 0,
    remainingPayable: 5400,
  });
});

test('groupCustomerUdhaarKhatas groups entries by normalized phone/name and sorts open balances first', () => {
  assert.equal(normalizeCustomerKhataKey('0300-1234567', 'Ali'), 'phone:03001234567');
  assert.equal(normalizeCustomerKhataKey('', '  Usman Bhai  '), 'name:usman bhai');

  const groups = groupCustomerUdhaarKhatas(
    [
      {
        id: 'cc_ord_1',
        customerName: 'Haji Imran',
        customerPhone: '0300-5551122',
        channel: 'online',
        orderId: 'ord_1',
        amountDue: 1200,
        amountPaid: 500,
        balance: 700,
        note: 'Online Credit Order #TK-01',
        dateKey: '2026-12-10',
      },
      {
        id: 'cc_man_2',
        customerName: 'Haji Imran',
        customerPhone: '03005551122',
        channel: 'offline_dukaan',
        orderId: '',
        amountDue: 800,
        amountPaid: 0,
        balance: 800,
        note: 'Dukaan sabzi',
        dateKey: '2026-12-11',
      },
      {
        id: 'cc_settled',
        customerName: 'Settled Buyer',
        customerPhone: '03019998877',
        channel: 'mandi_phadi',
        orderId: '',
        amountDue: 1000,
        amountPaid: 1000,
        balance: 0,
        note: 'Crate',
        dateKey: '2026-12-12',
      },
    ],
    [
      {
        id: 'pay_1',
        creditId: 'cc_ord_1',
        customerKey: 'phone:03005551122',
        customerName: 'Haji Imran',
        customerPhone: '03005551122',
        amount: 500,
        dateKey: '2026-12-12',
        note: 'Cash vasooli',
      },
    ]
  );

  assert.equal(groups.length, 2);
  // Open balance customer appears before settled customer
  assert.equal(groups[0].customerName, 'Haji Imran');
  assert.equal(groups[0].totalUdhaar, 2000);
  assert.equal(groups[0].totalVasooli, 500);
  assert.equal(groups[0].remainingBalance, 1500);
  assert.equal(groups[0].history.length, 3);
  assert.equal(groups[0].history[0].kind, 'vasooli');
  assert.equal(groups[0].history[0].dateKey, '2026-12-12');
  assert.equal(groups[0].history.find((h) => h.id === 'cc_ord_1')?.orderId, 'ord_1');

  assert.equal(groups[1].customerName, 'Settled Buyer');
  assert.equal(groups[1].remainingBalance, 0);
});

test('calculateFridaySplit enforces exact 100% split, Peshgi deductions, and inactive partner reallocation to Owner', () => {
  assert.equal(getNextDateKey('2026-12-31'), '2027-01-01');

  // 1. Standard 40/20/20/10/10 split with odd net profit (zero rounding drift)
  const std = calculateFridaySplit({
    netProfit: 10003,
    partner1: { name: 'Ali', active: true, sharePercent: 20, peshgi: 500 },
    partner2: { name: 'Bilal', active: true, sharePercent: 20, peshgi: 300 },
    ownerPeshgi: 1000,
  });
  assert.equal(
    std.partner1Percent +
      std.partner2Percent +
      std.investmentFundPercent +
      std.allahFundPercent +
      std.ownerPercent,
    100
  );
  assert.equal(
    std.partner1Gross +
      std.partner2Gross +
      std.investmentFundShare +
      std.allahFundShare +
      std.ownerGross,
    10003
  );
  assert.equal(std.partner1NetPayable, std.partner1Gross - 500);
  assert.equal(std.partner2NetPayable, std.partner2Gross - 300);
  assert.equal(std.ownerNetAvailable, std.ownerGross - 1000);

  // 2. Partner 2 Inactive (Left) -> 20% automatically added to Me / Bhai (Owner becomes 60%)
  const oneInactive = calculateFridaySplit({
    netProfit: 10000,
    partner1: { name: 'Ali', active: true, sharePercent: 20, peshgi: 0 },
    partner2: { name: 'Bilal', active: false, sharePercent: 20, peshgi: 0 },
    ownerPeshgi: 500,
  });
  assert.equal(oneInactive.partner1Percent, 20);
  assert.equal(oneInactive.partner2Percent, 0);
  assert.equal(oneInactive.ownerPercent, 60);
  assert.equal(oneInactive.partner1Gross, 2000);
  assert.equal(oneInactive.partner2Gross, 0);
  assert.equal(oneInactive.investmentFundShare, 1000);
  assert.equal(oneInactive.allahFundShare, 1000);
  assert.equal(oneInactive.ownerGross, 6000);
  assert.equal(oneInactive.ownerNetAvailable, 5500);

  // 3. Negative profit -> 0 distributable
  const loss = calculateFridaySplit({
    netProfit: -2500,
    partner1: { name: 'Ali', active: true, sharePercent: 20, peshgi: 0 },
    partner2: { name: 'Bilal', active: true, sharePercent: 20, peshgi: 0 },
    ownerPeshgi: 0,
  });
  assert.equal(loss.distributableProfit, 0);
  assert.equal(loss.investmentFundShare, 0);
  assert.equal(loss.allahFundShare, 0);
  assert.equal(loss.ownerGross, 0);
});

test('calculateTijoriSummary and Galla cash handle Owner Investment Fund, Allah Fund, Qarz funding sources, Bank Transfers & Peshgi', () => {
  const tijori = calculateTijoriSummary({
    investmentEntries: [
      { entryType: 'own_investment', amount: 50000 },
      { entryType: 'friday_allocation', amount: 2000 },
      { entryType: 'profit_deposit', amount: 3000 },
      { entryType: 'withdrawal', amount: 4000 },
    ],
    allahEntries: [
      { entryType: 'friday_allocation', amount: 2000 },
      { entryType: 'sadqah_given', amount: 750 },
    ],
    capitalLoans: [
      {
        entryType: 'borrowed_loan',
        amount: 20000,
        repaidAmount: 5000,
      },
    ],
    capitalRepayments: [
      {
        amount: 5000,
        fundingSource: 'investment_fund',
      },
    ],
    settlements: [
      {
        ownerNetAvailable: 8000,
        ownerDepositedToFund: 0,
      },
    ],
  });

  // Investment Fund = 50000 + 2000 + 3000 - 4000 (withdrawal) - 5000 (qarz paid from investment fund) = 46000
  assert.equal(tijori.investmentFundBalance, 46000);
  assert.equal(tijori.allahFundBalance, 1250);
  // Owner Personal Profit Balance = 8000 (personal settlement) - 3000 (profit_deposit moved to Tijori) = 5000
  assert.equal(tijori.ownerPersonalProfitBalance, 5000);
  assert.equal(tijori.remainingLoansPayable, 15000);

  // Verify Bank Transfers + Mid-Week Peshgi deduct from Galla Cash in Hand without reducing Net Business Profit
  const overview = calculateSalesProfitOverview({
    onlineOrdersTotal: 0,
    onlineOrdersCount: 0,
    onlinePaidCash: 0,
    onlineCreditTotal: 0,
    dukaanNaqad: 10000,
    phadiNaqad: 5000,
    manualUdhaarSales: 0,
    customerUdhaarVasooli: 0,
    customerUdhaarRemaining: 0,
    mandiPurchasesTotal: 5000,
    mandiCashPaid: 5000,
    supplierPaymentsPaid: 0,
    supplierRemainingUdhaar: 0,
    dailyExpensesTotal: 1000,
    fixedStaffSalariesPaid: 1000,
    ownerDrawingsPaid: 0,
    profitSharePayoutsPaid: 0,
    capitalReceivedInPeriod: 0,
    loanRepaymentsInPeriod: 0,
    bankTransfersInPeriod: 3000,
    peshgiAdvancesInPeriod: 1500,
    investmentFundBalance: 46000,
    allahFundBalance: 1250,
    ownerPersonalProfitBalance: 5000,
    totalOwnCapitalAllTime: 50000,
    totalBorrowedLoansAllTime: 20000,
    totalLoansRepaidAllTime: 5000,
    remainingLoansPayableAllTime: 15000,
    profitShareMembers: [],
  });
  // Net Business Profit = 15000 - 5000 - 2000 = 8000 (NOT reduced by Bank Transfer or Peshgi!)
  assert.equal(overview.netBusinessProfit, 8000);
  // Galla Cash = 15000 - 5000 - 1000 - 1000 - 3000 (bank) - 1500 (peshgi) = 3500
  assert.equal(overview.gallaCashInHand, 3500);
  assert.equal(overview.fridaySplitPreview.ownerGross, 3200);
  assert.equal(overview.fridaySplitPreview.investmentFundShare, 800);
  assert.equal(overview.fridaySplitPreview.allahFundShare, 800);
});

test('Partner Peshgi deficit carry-forward (Oper Ke Paise), Owner Qarz Owner-only deduction, and Friday Bank-first transfer', () => {
  const split = calculateFridaySplit({
    netProfit: 3750,
    partner1: { name: 'Salman', active: true, sharePercent: 20, peshgi: 1000 },
    partner2: { name: 'Hafiz Akraam', active: true, sharePercent: 20, peshgi: 200 },
    ownerPeshgi: 100,
    ownerQarzRepayment: 400,
  });

  assert.equal(split.partner1Gross, 750);
  assert.equal(split.partner1NetPayable, 0);
  assert.equal(split.partner1CarryForward, 250);

  assert.equal(split.partner2Gross, 750);
  assert.equal(split.partner2NetPayable, 550);
  assert.equal(split.partner2CarryForward, 0);

  assert.equal(split.investmentFundShare, 375);
  assert.equal(split.allahFundShare, 375);
  assert.equal(split.ownerGross, 1500);
  assert.equal(split.ownerQarzRepayment, 400);
  assert.equal(split.ownerNetAvailable, 1000);

  const transfer = calculateFridayCashFlowTransfer({
    totalNewInvestmentAddition: 1375,
    cashFlowBankBalance: 900,
    gallaCashInHand: 2000,
  });
  assert.equal(transfer.transferredFromBank, 900);
  assert.equal(transfer.transferredFromGalla, 475);

  const wallet = calculateLiveWalletSnapshot({
    todayDateKey: '2026-12-13',
    investmentBucketBalance: 50000,
    allahFundBalance: 1500,
    lenaHaiCustomerUdhaar: 4500,
    denaHaiSupplierUdhaar: 6000,
    denaHaiOwnerQarz: 8000,
    cashOrdersCollected: 15000,
    cashChannelSales: 10000,
    cashVasooli: 0,
    cashMandiPaid: 6000,
    cashSupplierPayments: 0,
    cashExpenses: 2000,
    cashStaffSalaries: 0,
    cashPeshgi: 0,
    cashPartnerAndOwnerPayouts: 0,
    bankTransfersFromGalla: 2000,
    fridayTransferredFromGalla: 0,
    onlineBankOrdersCollected: 10000,
    bankChannelSales: 0,
    bankVasooli: 0,
    bankMandiPaid: 3000,
    bankSupplierPayments: 0,
    bankExpenses: 0,
    bankStaffSalaries: 0,
    bankPeshgi: 0,
    fridayTransferredFromBank: 0,
    todayBankIn: 4000,
    todayBankOut: 500,
    todayGallaIn: 7000,
    todayGallaOut: 2500,
  });
  assert.equal(wallet.gallaCashInHand, 15000);
  assert.equal(wallet.cashFlowBankBalance, 9000);
  assert.equal(wallet.investmentBucketBalance, 50000);
  assert.equal(wallet.totalBankBalance, 59000);
  assert.equal(wallet.lenaHaiCustomerUdhaar, 4500);
  assert.equal(wallet.denaHaiTotal, 14000);
  assert.equal(wallet.todayBankIn, 4000);
  assert.equal(wallet.todayGallaIn, 7000);

  const tijori = calculateTijoriSummary({
    investmentEntries: [
      { entryType: 'own_investment', amount: 10000 },
      { entryType: 'investment_purchase', amount: 3500 },
    ],
    allahEntries: [],
    capitalLoans: [],
    capitalRepayments: [],
    settlements: [],
  });
  assert.equal(tijori.totalCapitalPurchases, 3500);
  assert.equal(tijori.investmentFundBalance, 6500);
});

test('DigiKhata helpers: party chat running balance, 15+ day Purana Udhaar, WhatsApp reminder, Friday range, staff earned, item-wise & channel analytics', () => {
  // 1. Party chat ledger chronological running balance
  const custChat = buildPartyChatLedger(
    [
      { id: '2', dateKey: '2026-12-10', side: 'got', amount: 400, paymentMode: 'jazzcash', note: 'Vasooli' },
      { id: '1', dateKey: '2026-12-01', side: 'gave', amount: 1500, note: 'Sabzi Udhaar' },
      { id: '3', dateKey: '2026-12-12', side: 'gave', amount: 300, note: 'Aloo' },
    ],
    'customer'
  );
  assert.equal(custChat.length, 3);
  assert.equal(custChat[0].runningBalance, 1500);
  assert.equal(custChat[1].runningBalance, 1100);
  assert.equal(custChat[2].runningBalance, 1400);

  // 2. Purana Udhaar (15+ days) & WhatsApp reminder URL
  assert.equal(isPuranaUdhaar('2026-11-25', '2026-12-13'), true);
  assert.equal(isPuranaUdhaar('2026-12-05', '2026-12-13'), false);
  const waUrl = buildWhatsAppUdhaarReminderUrl({
    customerName: 'Haji Imran',
    phone: '03001234567',
    pendingAmount: 1400,
  });
  assert.ok(waUrl.startsWith('https://wa.me/923001234567?text='));
  assert.ok(decodeURIComponent(waUrl).includes('1,400'));

  // 3. Friday-to-Friday week window
  const friRange = resolveFridayWeekRange('2026-12-13'); // Sunday -> prev Friday 2026-12-11
  assert.equal(friRange.start, '2026-12-11');
  assert.equal(friRange.end, '2026-12-13');

  // 4. Staff earned salary with attendance & Peshgi
  const staffDaily = calculateStaffEarnedSummary({
    salaryRate: 1000,
    payCycle: 'daily',
    presentDays: 5,
    halfDays: 1,
    totalPeshgiTaken: 1500,
  });
  assert.equal(staffDaily.effectiveDays, 5.5);
  assert.equal(staffDaily.earnedSalary, 5500);
  assert.equal(staffDaily.netPayable, 4000);

  // 5. Item-wise profit breakdown & Channel comparison
  const itemRows = computeItemWiseProfit({
    orderItemLists: [
      [
        {
          productId: 'p_aloo',
          nameEn: 'Aloo (Potatoes)',
          nameUr: 'آلو',
          unit: 'kg',
          quantity: 10,
          pricePerUnit: 120,
          lineTotal: 1200,
        },
      ],
    ],
    purchases: [
      {
        vegetableName: 'Aloo (Potatoes)',
        productId: 'p_aloo',
        kgBought: 20,
        ratePerKg: 80,
        totalAmount: 1600,
      },
    ],
  });
  assert.equal(itemRows.length, 1);
  assert.equal(itemRows[0].revenue, 1200);
  assert.equal(itemRows[0].cost, 800);
  assert.equal(itemRows[0].netProfit, 400);
  assert.equal(itemRows[0].marginPercent, 33.3);

  const channels = computeChannelComparison({
    onlineSales: 6000,
    offlineShopSales: 3000,
    mandiStallSales: 1000,
    totalCogs: 5000,
    totalOperatingExpenses: 1000,
  });
  // Legacy mandiStallSales (1000) folds cleanly into Offline Counter (3000 + 1000 = 4000)
  assert.equal(channels.length, 2);
  assert.equal(channels[0].channel, 'online');
  assert.equal(channels[0].sharePercent, 60);
  assert.equal(channels[0].estimatedNetProfit, 2400);
  assert.equal(channels[1].channel, 'offline_shop');
  assert.equal(channels[1].sales, 4000);
  assert.equal(channels[1].sharePercent, 40);
  assert.equal(channels[1].estimatedNetProfit, 1600);
});

test('Tijori Capital Summary (with Asset Purchase), 100% Split with 10% Allah Share, Bank Sadqah, Partner Carry-Forward & Owner-Only Qarz', () => {
  // 1. Capital summary across Fresh Investment, Reinvested Profit, Asset Purchase, and Withdrawal
  const cap = computeCapitalSummary([
    { personId: 'owner', personName: 'Me (Owner)', role: 'owner', txType: 'in', amount: 50000 },
    { personId: 'owner', personName: 'Me (Owner)', role: 'owner', txType: 'reinvest', amount: 15000 },
    { personId: 'owner', personName: 'Me (Owner)', role: 'owner', txType: 'out', amount: 10000 },
    { personId: 'owner', personName: 'Me (Owner)', role: 'owner', txType: 'purchase', amount: 12000 },
    { personId: 'p1', personName: 'Usman', role: 'partner', txType: 'in', amount: 25000 },
  ]);
  assert.equal(cap.totalCapitalPurchases, 12000);
  // Contributed = 50,000 + 15,000 - 10,000 + 25,000 = 80,000; Net Invested Capital = 80,000 - 12,000 = 68,000
  assert.equal(cap.totalInvestedCapital, 68000);
  assert.equal(cap.byPerson.length, 2);
  assert.equal(cap.byPerson[0].personId, 'owner');
  assert.equal(cap.byPerson[0].netInvestedCapital, 55000);
  assert.equal(cap.byPerson[1].netInvestedCapital, 25000);

  // 1b. Bank Sadqah deducts strictly from Bank Balance without affecting Cash in Hand
  const walletWithBankSadqah = calculateLiveWalletSnapshot({
    todayDateKey: '2026-12-13',
    investmentBucketBalance: 0,
    allahFundBalance: 1500,
    lenaHaiCustomerUdhaar: 0,
    denaHaiSupplierUdhaar: 0,
    denaHaiOwnerQarz: 0,
    cashOrdersCollected: 5000,
    cashChannelSales: 0,
    cashVasooli: 0,
    cashMandiPaid: 0,
    cashSupplierPayments: 0,
    cashExpenses: 0,
    cashStaffSalaries: 0,
    cashPeshgi: 0,
    cashPartnerAndOwnerPayouts: 0,
    bankTransfersFromGalla: 0,
    fridayTransferredFromGalla: 0,
    sadqahGivenCash: 500,
    sadqahGivenBank: 1000,
    onlineBankOrdersCollected: 10000,
    bankChannelSales: 0,
    bankVasooli: 0,
    bankMandiPaid: 0,
    bankSupplierPayments: 0,
    bankExpenses: 0,
    bankStaffSalaries: 0,
    bankPeshgi: 0,
    fridayTransferredFromBank: 0,
    todayBankIn: 0,
    todayBankOut: 0,
    todayGallaIn: 0,
    todayGallaOut: 0,
  });
  assert.equal(walletWithBankSadqah.gallaCashInHand, 4500);
  assert.equal(walletWithBankSadqah.cashFlowBankBalance, 9000);

  // 2. Partner Over-Withdrawal Carry-Forward across 2 weeks with complete 100% split:
  // Week 1: Net Profit = Rs 30,000 -> 10% Reserve = 3,000, 10% Allah's Share = 3,000,
  // Partner (20%) = 6,000, Owner (60%) = 18,000 (Total = 100%!).
  // Partner withdrew Rs 10,000 mid-week -> Week 1 Payable = Rs 0, Negative Carry-Forward = -Rs 4,000!
  const week1 = calculatePartnerCarryForwardSettlement({
    weeklyNetProfit: 30000,
    reserveFundPercent: 10,
    allahFundPercent: 10,
    participants: [
      {
        personId: 'p1',
        personName: 'Usman',
        role: 'partner',
        sharePercent: 20,
        active: true,
        previousCarryForward: 0,
        withdrawalsThisWeek: 10000,
      },
      {
        personId: 'owner',
        personName: 'Me (Owner)',
        role: 'owner',
        sharePercent: 60,
        active: true,
        previousCarryForward: 0,
        withdrawalsThisWeek: 2000,
      },
    ],
    ownerQarzPaymentRequested: 5000,
    ownerQarzMaxRemaining: 12000,
  });

  assert.equal(week1.reserveFundAmount, 3000);
  assert.equal(week1.allahFundAmount, 3000);
  const p1Week1 = week1.participants.find((p) => p.personId === 'p1')!;
  const ownerWeek1 = week1.participants.find((p) => p.personId === 'owner')!;
  assert.equal(p1Week1.weeklyProfitShare, 6000);
  assert.equal(p1Week1.payableThisWeek, 0);
  assert.equal(p1Week1.negativeCarryForward, -4000);
  assert.equal(p1Week1.qarzDeducted, 0); // Qarz NEVER touches partners!

  // Owner: 18,000 - 2,000 withdrawal = 16,000 payable -> pays 5,000 Qarz -> 11,000 final take-home
  assert.equal(ownerWeek1.payableThisWeek, 16000);
  assert.equal(ownerWeek1.qarzDeducted, 5000);
  assert.equal(ownerWeek1.finalPayableAfterQarz, 11000);
  assert.equal(
    week1.reserveFundAmount + week1.allahFundAmount + p1Week1.weeklyProfitShare + ownerWeek1.weeklyProfitShare,
    30000
  );

  // Week 2: Net Profit = Rs 35,000 -> Partner (20%) = 7,000 + (-4,000 carry-forward) - 0 withdrawals = Rs 3,000 payable!
  const week2 = calculatePartnerCarryForwardSettlement({
    weeklyNetProfit: 35000,
    reserveFundPercent: 10,
    allahFundPercent: 10,
    participants: [
      {
        personId: 'p1',
        personName: 'Usman',
        role: 'partner',
        sharePercent: 20,
        active: true,
        previousCarryForward: p1Week1.negativeCarryForward,
        withdrawalsThisWeek: 0,
      },
      {
        personId: 'owner',
        personName: 'Me (Owner)',
        role: 'owner',
        sharePercent: 60,
        active: true,
        previousCarryForward: 0,
        withdrawalsThisWeek: 0,
      },
    ],
  });
  const p1Week2 = week2.participants.find((p) => p.personId === 'p1')!;
  assert.equal(p1Week2.weeklyProfitShare, 7000);
  assert.equal(p1Week2.netBalanceBeforePayout, 3000);
  assert.equal(p1Week2.payableThisWeek, 3000);
  assert.equal(p1Week2.negativeCarryForward, 0);

  // 3. Running Ledger builds chronological balance cleanly
  const ledger = buildPartnerRunningLedger([
    {
      id: 'l1',
      personId: 'p1',
      personName: 'Usman',
      role: 'partner',
      entryType: 'withdrawal',
      amount: 10000,
      paymentMethod: 'cash',
      settlementId: '',
      dateKey: '2026-12-09',
      note: 'Mid-week withdrawal',
    },
    {
      id: 'l2',
      personId: 'p1',
      personName: 'Usman',
      role: 'partner',
      entryType: 'profit_share',
      amount: 6000,
      paymentMethod: 'cash',
      settlementId: 'fs_1',
      dateKey: '2026-12-11',
      note: 'Week 1 Share',
    },
    {
      id: 'l3',
      personId: 'p1',
      personName: 'Usman',
      role: 'partner',
      entryType: 'profit_share',
      amount: 7000,
      paymentMethod: 'cash',
      settlementId: 'fs_2',
      dateKey: '2026-12-18',
      note: 'Week 2 Share',
    },
  ]);
  assert.equal(ledger.rows[0].runningBalance, -10000);
  assert.equal(ledger.rows[1].runningBalance, -4000);
  assert.equal(ledger.rows[2].runningBalance, 3000);
  assert.equal(ledger.balance, 3000);
});

test('shouldShowMarginPercent hides extreme negative margins on 1-day or low-revenue loss periods while preserving valid margins', () => {
  assert.equal(shouldShowMarginPercent(500, -2835, 1), false);
  assert.equal(shouldShowMarginPercent(1500, -800, 7), false);
  assert.equal(shouldShowMarginPercent(4000, -5000, 7), false);
  assert.equal(shouldShowMarginPercent(0, 0, 7), false);
  assert.equal(shouldShowMarginPercent(500, 120, 1), true);
  assert.equal(shouldShowMarginPercent(10000, -1000, 7), true);
});

test('computeCategorySalesBreakdown categorizes Everyday Vegetables, Fresh Fruits, and Leafy Greens accurately', () => {
  const rows = computeCategorySalesBreakdown({
    orderItemLists: [
      [
        { productId: 'p1', nameEn: 'Aloo (Potatoes)', unit: 'kg', lineTotal: 500 },
        { productId: 'p2', nameEn: 'Red Apples', unit: 'kg', lineTotal: 300 },
        { productId: 'p3', nameEn: 'Fresh Desi Palak', unit: 'bunch', lineTotal: 200 },
      ],
    ],
    products: [
      { id: 'p1', nameEn: 'Aloo (Potatoes)', category: 'vegetable', unit: 'kg' },
      { id: 'p2', nameEn: 'Red Apples', category: 'fruit', unit: 'kg' },
      { id: 'p3', nameEn: 'Fresh Desi Palak', category: 'vegetable', unit: 'bunch' },
    ],
  });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { category: 'vegetable', label: 'Everyday Vegetables', sales: 500, sharePercent: 50 });
  assert.deepEqual(rows[1], { category: 'fruit', label: 'Fresh Fruits', sales: 300, sharePercent: 30 });
  assert.deepEqual(rows[2], { category: 'leafy', label: 'Leafy Greens', sales: 200, sharePercent: 20 });

  const empty = computeCategorySalesBreakdown({ orderItemLists: [], products: [] });
  assert.equal(empty.every((r) => r.sales === 0 && r.sharePercent === 0), true);
});

test('Zero-Inventory Mandi Model: Weekly Net Profit deducts Mandi (Cash+Udhaar), OpEx, Salaries, and Refunds without double-counting non-operating flows', () => {
  const overview = calculateSalesProfitOverview({
    onlineOrdersTotal: 60000,
    onlineOrdersCount: 45,
    onlinePaidCash: 45000,
    onlineCreditTotal: 5000,
    dukaanNaqad: 25000,
    phadiNaqad: 0,
    manualUdhaarSales: 0,
    customerUdhaarVasooli: 3000,
    customerUdhaarRemaining: 2000,
    // Rs 50,000 Mandi bill (Rs 30,000 paid cash + Rs 20,000 udhaar) counted ONCE in mandiPurchasesTotal
    mandiPurchasesTotal: 50000,
    mandiCashPaid: 30000,
    // Paying Rs 12,000 of old supplier udhaar MUST NOT reduce Net Profit again!
    supplierPaymentsPaid: 12000,
    supplierRemainingUdhaar: 8000,
    // Operating Expenses + Salaried Staff Wages + Customer Refunds
    dailyExpensesTotal: 7500,
    fixedStaffSalariesPaid: 5000,
    refundsTotal: 1500,
    cashRefundsTotal: 1000,
    // Non-operating flows MUST NEVER alter Weekly Net Profit
    ownerDrawingsPaid: 4000,
    profitSharePayoutsPaid: 6000,
    capitalReceivedInPeriod: 20000,
    loanRepaymentsInPeriod: 3000,
    bankTransfersInPeriod: 10000,
    peshgiAdvancesInPeriod: 2500,
    investmentFundBalance: 10000,
    allahFundBalance: 2000,
    ownerPersonalProfitBalance: 5000,
    totalOwnCapitalAllTime: 20000,
    totalBorrowedLoansAllTime: 0,
    totalLoansRepaidAllTime: 0,
    remainingLoansPayableAllTime: 0,
    profitShareMembers: [],
  });

  // Total Weekly Sales = 60,000 + 25,000 = 85,000 (gross, unmutated by refunds)
  assert.equal(overview.totalCombinedSales, 85000);
  assert.equal(overview.refundsTotal, 1500);
  // Total Weekly Costs = 50,000 (Mandi Cash+Udhaar) + 7,500 (OpEx) + 5,000 (Staff Salaries) + 1,500 (Refunds) = 64,000
  // Weekly Net Profit = 85,000 - 64,000 = 21,000 (supplierPaymentsPaid, transfers, capital, advances excluded!)
  assert.equal(overview.netBusinessProfit, 21000);
  // 10% Reserve = 2,100; 10% Allah Share = 2,100; 80% Partners Pool = 16,800 (100% split)
  assert.equal(overview.fridaySplitPreview.investmentFundShare, 2100);
  assert.equal(overview.fridaySplitPreview.allahFundShare, 2100);
  assert.equal(
    overview.fridaySplitPreview.investmentFundShare +
      overview.fridaySplitPreview.allahFundShare +
      overview.fridaySplitPreview.partner1Gross +
      overview.fridaySplitPreview.partner2Gross +
      overview.fridaySplitPreview.ownerGross,
    21000
  );
  // Physical Galla still deducts cash refunds (1,000) & supplier udhaar payments (12,000)
  // cashIn = 20000 + 45000 + 25000 + 3000 = 93000
  // cashOut = 30000 + 12000 + 7500 + 5000 + 1000 + 10000 + 2500 + 4000 + 6000 + 3000 = 81000
  assert.equal(overview.gallaCashInHand, 12000);
});

test('Audit: fractional weights round cleanly to exact integer rupees without floating-point drift', () => {
  // Odd unit prices with 0.25, 0.5, 0.75, 1.25, 1.5 kg
  assert.equal(calculateLineTotal(133, 0.25), 33);
  assert.equal(calculateLineTotal(133, 0.5), 67);
  assert.equal(calculateLineTotal(133, 0.75), 100);
  assert.equal(calculateLineTotal(257, 1.25), 321);
  assert.equal(calculateLineTotal(257, 1.5), 386);

  const oddProd: Product = { ...sampleTomato, id: 'odd', pricePerUnit: 133 };
  const totals = calculateCartTotals(
    [
      { product: oddProd, qty: 0.75 }, // 100
      { product: sampleTomato, qty: 0.25 }, // 35
    ],
    50,
    500
  );
  assert.equal(totals.subtotal, 135);
  assert.equal(Number.isInteger(totals.subtotal), true);
  assert.equal(totals.total, 185);
});

test('Audit: formatProductName uniformly title-cases lowercase D1 names while preserving parentheticals', () => {
  assert.equal(formatProductName('pea'), 'Pea');
  assert.equal(formatProductName('grapes'), 'Grapes');
  assert.equal(formatProductName('fresh green chilli'), 'Fresh Green Chilli');
  assert.equal(formatProductName('red onion (1kg)'), 'Red Onion (1kg)');
  assert.equal(formatProductName('potato - new crop'), 'Potato - New Crop');
  assert.equal(formatProductName('   '), '');
});

test('Audit: buildAnnouncementMarqueeText dynamically reflects all 3 live Admin delivery fee rules', () => {
  const freeAll = buildAnnouncementMarqueeText({
    standardDeliveryFee: 0,
    freeDeliveryAbove: 0,
  });
  assert.ok(freeAll.includes('FREE DELIVERY ON ALL ORDERS'));
  assert.ok(freeAll.includes('100% FRESHNESS & QUALITY GUARANTEE'));

  const threshold = buildAnnouncementMarqueeText({
    standardDeliveryFee: 50,
    freeDeliveryAbove: 500,
  });
  assert.ok(threshold.includes('ORDERS BELOW RS. 500: RS. 50 DELIVERY'));
  assert.ok(threshold.includes('RS. 500 & ABOVE: FREE DELIVERY'));

  const flatFee = buildAnnouncementMarqueeText({
    standardDeliveryFee: 60,
    freeDeliveryAbove: 0,
  });
  assert.ok(flatFee.includes('STANDARD DELIVERY FEE: RS. 60'));
  assert.ok(!flatFee.includes('FREE DELIVERY ON ALL ORDERS'));
});

test('Audit: calculateFreeDeliveryProgress tracks exact remaining amount and unlocked state', () => {
  const disabledFree = calculateFreeDeliveryProgress(200, 0, 500);
  assert.equal(disabledFree.showBar, false);
  assert.equal(disabledFree.unlocked, true);

  const disabledNoThreshold = calculateFreeDeliveryProgress(200, 50, 0);
  assert.equal(disabledNoThreshold.showBar, false);
  assert.equal(disabledNoThreshold.unlocked, false);

  const partial = calculateFreeDeliveryProgress(350, 50, 500);
  assert.equal(partial.showBar, true);
  assert.equal(partial.unlocked, false);
  assert.equal(partial.remaining, 150);
  assert.equal(partial.progressPct, 70);

  const unlocked = calculateFreeDeliveryProgress(500, 50, 500);
  assert.equal(unlocked.showBar, true);
  assert.equal(unlocked.unlocked, true);
  assert.equal(unlocked.remaining, 0);
  assert.equal(unlocked.progressPct, 100);
});

test('Audit: calculateFridaySplit maintains zero-rupee remainder accuracy on odd profits and Rs 0 on break-even/loss', () => {
  for (const oddProfit of [1, 3, 7, 999, 1001, 10007, 33333]) {
    const res = calculateFridaySplit({
      netProfit: oddProfit,
      partner1: { name: 'Partner A', active: true, sharePercent: 20, peshgi: 0 },
      partner2: { name: 'Partner B', active: true, sharePercent: 20, peshgi: 0 },
      ownerPeshgi: 0,
    });
    const sum =
      res.partner1Gross +
      res.partner2Gross +
      res.investmentFundShare +
      res.allahFundShare +
      res.ownerGross;
    assert.equal(sum, oddProfit, `Sum must equal exact profit ${oddProfit}`);
  }

  for (const nonPositive of [0, -1, -5000]) {
    const res = calculateFridaySplit({
      netProfit: nonPositive,
      partner1: { name: 'Partner A', active: true, sharePercent: 20, peshgi: 0 },
      partner2: { name: 'Partner B', active: true, sharePercent: 20, peshgi: 0 },
      ownerPeshgi: 0,
    });
    assert.equal(res.distributableProfit, 0);
    assert.equal(res.partner1Gross, 0);
    assert.equal(res.partner2Gross, 0);
    assert.equal(res.investmentFundShare, 0);
    assert.equal(res.allahFundShare, 0);
    assert.equal(res.ownerGross, 0);
  }
});

