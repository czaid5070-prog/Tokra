// v2 - Tokra Phase 1 API Handler Test Suite (D1 caching, incremental polling, archival, unified auth & recovery)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import {
  allocateMonthlyOrderNumber,
  archiveOldOrders,
  handleApiRequest as rawHandleApiRequest,
  isValidGoogleAppsScriptWebhookUrl,
  runScheduledDailyBackup,
  runScheduledMaintenance,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type D1ResultLike,
  type WorkerEnv,
} from './apiHandler';
import { isSafeImageUrl, resolveClientIp } from './api/security';
import {
  calculateStaffEarnedSummary,
  computeItemWiseProfit,
  getTodayDateKey,
  getYesterdayDateKey,
  groupCustomerUdhaarKhatas,
} from './utils/calculations';

function getTodayMiddayPkt(): Date {
  return new Date(`${getTodayDateKey()}T07:00:00Z`); // 12:00 PM PKT on today's PKT date
}

function handleApiRequest(
  request: Request,
  env: WorkerEnv,
  ctx?: { waitUntil(promise: Promise<unknown>): void },
  options?: { now?: Date }
): Promise<Response> {
  return rawHandleApiRequest(request, env, ctx, options ?? { now: getTodayMiddayPkt() });
}

function createTestD1(sqliteDb: DatabaseSync): D1DatabaseLike {
  const createStmt = (sql: string, boundParams: unknown[] = []): D1PreparedStatementLike => ({
    bind(...values: unknown[]) {
      return createStmt(sql, values);
    },
    async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
      const stmt = sqliteDb.prepare(sql);
      const row = stmt.get(...(boundParams as SQLInputValue[])) as Record<string, unknown> | undefined;
      if (!row) return null;
      if (colName) return (row[colName] as T) ?? null;
      return { ...row } as T;
    },
    async run<T = Record<string, unknown>>(): Promise<D1ResultLike<T>> {
      const stmt = sqliteDb.prepare(sql);
      const info = stmt.run(...(boundParams as SQLInputValue[]));
      return {
        success: true,
        results: [],
        meta: { changes: Number(info.changes ?? 0) },
      };
    },
    async all<T = Record<string, unknown>>(): Promise<D1ResultLike<T>> {
      const stmt = sqliteDb.prepare(sql);
      const rows = stmt.all(...(boundParams as SQLInputValue[])) as Record<string, unknown>[];
      return {
        success: true,
        results: rows.map((r) => ({ ...r } as T)),
      };
    },
  });

  return {
    prepare(sql: string) {
      return createStmt(sql);
    },
    async batch<T = unknown>(statements: D1PreparedStatementLike[]): Promise<D1ResultLike<T>[]> {
      sqliteDb.exec('BEGIN');
      try {
        const results: D1ResultLike<T>[] = [];
        for (const s of statements) {
          results.push(await s.run<T>());
        }
        sqliteDb.exec('COMMIT');
        return results;
      } catch (err) {
        sqliteDb.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

function createTestContext(extraEnv: Partial<WorkerEnv> = {}) {
  const sqliteDb = new DatabaseSync(':memory:');
  const schemaSql = fs.readFileSync(path.resolve(process.cwd(), 'schema.sql'), 'utf-8');
  sqliteDb.exec(schemaSql);

  sqliteDb
    .prepare(
      `INSERT INTO business_settings (
         id, business_name_en, business_name_ur, whatsapp_number, facebook_url, tiktok_url,
         delivery_fee, standard_delivery_fee, free_delivery_above, urgent_delivery_fee, online_payment_enabled
       ) VALUES ('business', 'Tokra', 'ٹوکرہ', '03001234567', 'https://fb.com/tokra', '', 50, 50, 1200, 100, 0)`
    )
    .run();

  sqliteDb
    .prepare(
      `INSERT INTO products (id, name_en, name_ur, category, price_per_unit, unit, in_stock, show_on_home, image_url, sort_order)
       VALUES
         ('tomato', 'Tomato', 'ٹماٹر', 'everyday', 140, 'kg', 1, 1, '/tomato.jpg', 1),
         ('mango', 'Mango', 'آم', 'fruits', 300, 'kg', 0, 0, '/mango.jpg', 2)`
    )
    .run();

  const env: WorkerEnv = {
    DB: createTestD1(sqliteDb),
    ADMIN_USERNAME: 'admintokra',
    ADMIN_PASSWORD: 'StrongAdminPassword123!',
    SESSION_SECRET: 'test-session-secret-0123456789abcdef',
    ...extraEnv,
  };

  return { sqliteDb, env };
}

function makeOrderPayload(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ord_AbCdEfGhIjKlMnOpQrStUvWx',
    orderNumber: 'TK-1205-1001',
    customerName: 'Ali Raza',
    customerPhone: '03001234567',
    houseNo: 'House 12, Street 4, Arifwala',
    deliverySlot: 'urgent',
    deliveryDate: getTodayDateKey(),
    note: '',
    lat: 30.2906,
    lng: 73.0657,
    items: [
      {
        productId: 'tomato',
        nameEn: 'Tampered',
        nameUr: 'Tampered',
        unit: 'kg',
        qty: 2,
        pricePerUnit: 1,
        lineTotal: 2,
      },
    ],
    subtotal: 2,
    deliveryFee: 0,
    total: 2,
    paymentMethod: 'cod',
    paymentStatus: 'paid',
    transactionId: '',
    senderNumber: '',
    isUrgent: true,
    urgentFee: 0,
    status: 'delivered',
    riderId: 'hacker',
    riderName: 'Hacker',
    dateKey: getTodayDateKey(),
    ...overrides,
  };
}

async function loginAs(env: WorkerEnv, username: string, password: string, ip = '198.51.100.10') {
  const req = new Request('https://tokra.test/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip },
    body: JSON.stringify({ username, password }),
  });
  const res = await handleApiRequest(req, env);
  const data = (await res.json()) as {
    token?: string;
    user?: { uid: string; username: string; role: string };
    error?: string;
  };
  return { status: res.status, data };
}

test('Removed colony and sub-admin endpoints return 404', async () => {
  const { env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.5');
  const token = adminLogin.data.token!;

  const resColonies = await handleApiRequest(new Request('https://tokra.test/api/colonies'), env);
  assert.equal(resColonies.status, 404);

  const resAdminCol = await handleApiRequest(
    new Request('https://tokra.test/api/admin/colonies/col1', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}` },
    }),
    env
  );
  assert.equal(resAdminCol.status, 404);

  const resSubAdmins = await handleApiRequest(
    new Request('https://tokra.test/api/admin/sub-admins', {
      headers: { Authorization: `Bearer ${token}` },
    }),
    env
  );
  assert.equal(resSubAdmins.status, 404);
});

test('Public GET /api/products and /api/settings send Cache-Control + ETag and invalidate on admin update', async () => {
  const { env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.11');
  const token = adminLogin.data.token!;

  const prodRes1 = await handleApiRequest(new Request('https://tokra.test/api/products'), env);
  assert.equal(prodRes1.status, 200);
  assert.match(prodRes1.headers.get('Cache-Control') || '', /public, max-age=\d+, s-maxage=\d+/);
  const etag1 = prodRes1.headers.get('ETag');
  assert.ok(etag1);
  const prodBody1 = (await prodRes1.json()) as { products: Array<{ id: string; showOnHome: boolean }> };
  assert.equal(prodBody1.products.find((p) => p.id === 'tomato')?.showOnHome, true);
  assert.equal(prodBody1.products.find((p) => p.id === 'mango')?.showOnHome, false);

  // Conditional GET returns 304 Not Modified
  const prod304 = await handleApiRequest(
    new Request('https://tokra.test/api/products', { headers: { 'If-None-Match': etag1! } }),
    env
  );
  assert.equal(prod304.status, 304);

  // Admin updates product -> invalidates cache and changes ETag
  const updateProd = await handleApiRequest(
    new Request('https://tokra.test/api/admin/products/tomato', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        nameEn: 'Fresh Tomato',
        nameUr: 'تازہ ٹماٹر',
        category: 'everyday',
        pricePerUnit: 160,
        unit: 'kg',
        inStock: true,
        showOnHome: false,
        imageUrl: '/tomato.jpg',
        sortOrder: 1,
      }),
    }),
    env
  );
  assert.equal(updateProd.status, 200);

  const prodRes2 = await handleApiRequest(
    new Request('https://tokra.test/api/products', { headers: { 'If-None-Match': etag1! } }),
    env
  );
  assert.equal(prodRes2.status, 200);
  const prodBody2 = (await prodRes2.json()) as { products: Array<{ id: string; pricePerUnit: number; showOnHome: boolean }> };
  const updatedTomato = prodBody2.products.find((p) => p.id === 'tomato');
  assert.equal(updatedTomato?.pricePerUnit, 160);
  assert.equal(updatedTomato?.showOnHome, false);

  // Settings endpoint caching + new fields + invalidation
  const setRes1 = await handleApiRequest(new Request('https://tokra.test/api/settings'), env);
  assert.equal(setRes1.status, 200);
  assert.match(setRes1.headers.get('Cache-Control') || '', /public, max-age=\d+, s-maxage=\d+/);
  const setEtag1 = setRes1.headers.get('ETag');
  assert.ok(setEtag1);

  const updateSet = await handleApiRequest(
    new Request('https://tokra.test/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        businessNameEn: 'Tokra Arifwala',
        businessNameUr: 'ٹوکرہ',
        whatsappNumber: '03009998877',
        facebookUrl: 'https://facebook.com/tokraarifwala',
        tiktokUrl: 'https://tiktok.com/@tokra',
        standardDeliveryFee: 60,
        freeDeliveryAbove: 1500,
        urgentDeliveryFee: 120,
        onlinePaymentEnabled: true,
        onlinePaymentMode: 'business',
        onlineBusinessName: 'Tokra Mart',
        onlineTillId: 'TILL-7788',
        onlineQrCode: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
      }),
    }),
    env
  );
  assert.equal(updateSet.status, 200);

  const setRes2 = await handleApiRequest(
    new Request('https://tokra.test/api/settings', { headers: { 'If-None-Match': setEtag1! } }),
    env
  );
  assert.equal(setRes2.status, 200);
  const setBody2 = (await setRes2.json()) as { settings: Record<string, unknown> };
  assert.equal(setBody2.settings.standardDeliveryFee, 60);
  assert.equal(setBody2.settings.urgentDeliveryFee, 120);
  assert.equal(setBody2.settings.facebookUrl, 'https://facebook.com/tokraarifwala');
  assert.equal(setBody2.settings.tiktokUrl, 'https://tiktok.com/@tokra');
  assert.equal(setBody2.settings.onlineTillId, 'TILL-7788');
});

test('POST /api/orders computes pricing, sets pending status, supports 2 payment methods, and incremental ?since= works', async () => {
  const { sqliteDb, env } = createTestContext();
  const res = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.21' },
      body: JSON.stringify(makeOrderPayload()),
    }),
    env
  );

  assert.equal(res.status, 201);
  const json = (await res.json()) as { subtotal: number; deliveryFee: number; urgentFee: number; total: number; status: string };
  assert.equal(json.subtotal, 280);
  assert.equal(json.deliveryFee, 0);
  assert.equal(json.urgentFee, 100);
  assert.equal(json.total, 380);
  assert.equal(json.status, 'pending');

  const row = sqliteDb
    .prepare('SELECT subtotal, delivery_fee, urgent_fee, total, status, delivery_slot, payment_status, rider_id FROM orders WHERE id = ?')
    .get('ord_AbCdEfGhIjKlMnOpQrStUvWx') as Record<string, unknown>;
  assert.equal(row.status, 'pending');
  assert.equal(row.delivery_slot, 'urgent');
  assert.equal(row.payment_status, 'pending');
  assert.equal(row.rider_id, '');

  // Incremental polling ?since=<future_or_serverTime>
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.22');
  const adminToken = adminLogin.data.token!;

  const fullRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/orders?limit=20&offset=0', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(fullRes.status, 200);
  const fullData = (await fullRes.json()) as { orders: unknown[]; serverTime: string; incremental: boolean };
  assert.equal(fullData.orders.length, 1);
  assert.equal(fullData.incremental, false);

  // Set since slightly in the future -> 0 changed orders
  const futureIso = new Date(Date.now() + 60_000).toISOString();
  const emptyIncRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/orders?since=${encodeURIComponent(futureIso)}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(emptyIncRes.status, 200);
  const emptyInc = (await emptyIncRes.json()) as { orders: unknown[]; incremental: boolean };
  assert.equal(emptyInc.incremental, true);
  assert.equal(emptyInc.orders.length, 0);

  // Confirm order -> appears in incremental poll since pastIso
  const pastIso = new Date(Date.now() - 10_000).toISOString();
  const confirmRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/orders/ord_AbCdEfGhIjKlMnOpQrStUvWx', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'confirmed' }),
    }),
    env
  );
  assert.equal(confirmRes.status, 200);

  const incRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/orders?since=${encodeURIComponent(pastIso)}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(incRes.status, 200);
  const incData = (await incRes.json()) as { orders: Array<{ id: string; status: string }>; incremental: boolean };
  assert.equal(incData.incremental, true);
  assert.equal(incData.orders.length, 1);
  assert.equal(incData.orders[0].status, 'confirmed');
});

test('POST /api/orders rejects invalid payment methods, disabled online_on_delivery, out-of-stock, and old statuses', async () => {
  const { env } = createTestContext();

  const outOfStockRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.23' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_OutOfStock123456789012',
          items: [{ productId: 'mango', qty: 1, pricePerUnit: 300, lineTotal: 300 }],
        })
      ),
    }),
    env
  );
  assert.equal(outOfStockRes.status, 400);

  const invalidMethodRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.24' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_InvalidPay123456789012',
          paymentMethod: 'online_now',
        })
      ),
    }),
    env
  );
  assert.equal(invalidMethodRes.status, 400);

  const disabledOnlineRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.25' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_OnlineDisabled12345678',
          paymentMethod: 'online_on_delivery',
        })
      ),
    }),
    env
  );
  assert.equal(disabledOnlineRes.status, 400);
});

test('archiveOldOrders compresses orders older than 2 days while keeping Today/Yesterday active and customer counts intact', async () => {
  const { sqliteDb, env } = createTestContext();
  const today = getTodayDateKey();
  const yesterday = getYesterdayDateKey();
  const oldDay = '2026-12-01';

  // Seed customer + 3 orders (oldDay, yesterday, today)
  sqliteDb
    .prepare(
      `INSERT INTO customers (id, name, phone, last_house_no, total_orders, total_spent)
       VALUES ('03001112222', 'Amina Bibi', '03001112222', 'House 9', 3, 900)`
    )
    .run();

  const insertOrder = sqliteDb.prepare(
    `INSERT INTO orders (
       id, order_number, customer_id, customer_name, customer_phone, house_no,
       delivery_slot, delivery_date, items_json, subtotal, delivery_fee, total,
       payment_method, payment_status, status, date_key
     ) VALUES (?, ?, '03001112222', 'Amina Bibi', '03001112222', 'House 9',
       'morning', ?, '[]', 300, 0, 300, 'cod', 'paid', 'delivered', ?)`
  );
  insertOrder.run('ord_OldArchiveOrder1234567', 'TK-1201-0001', oldDay, oldDay);
  insertOrder.run('ord_YesterdayOrder12345678', 'TK-1210-0002', yesterday, yesterday);
  insertOrder.run('ord_TodayActiveOrder123456', 'TK-1211-0003', today, today);

  const result = await archiveOldOrders(env.DB);
  assert.equal(result.archivedOrdersCount, 1);
  assert.equal(result.archivedDays, 1);

  // Main orders table only holds Yesterday and Today
  const remainingRows = sqliteDb.prepare('SELECT id FROM orders ORDER BY date_key ASC').all() as Array<{ id: string }>;
  assert.equal(remainingRows.length, 2);
  assert.ok(remainingRows.every((r) => r.id !== 'ord_OldArchiveOrder1234567'));

  // archived_orders holds the compressed day record
  const archiveRow = sqliteDb
    .prepare('SELECT date_key, order_count, total_sales, compressed_payload FROM archived_orders WHERE date_key = ?')
    .get(oldDay) as { date_key: string; order_count: number; total_sales: number; compressed_payload: string };
  assert.equal(archiveRow.order_count, 1);
  assert.equal(archiveRow.total_sales, 300);
  assert.ok(archiveRow.compressed_payload.includes('ord_OldArchiveOrder1234567'));

  // archived_customer_orders holds the compressed customer history
  const custArchRow = sqliteDb
    .prepare('SELECT customer_key, order_count FROM archived_customer_orders WHERE customer_key = ?')
    .get('03001112222') as { customer_key: string; order_count: number };
  assert.equal(custArchRow.order_count, 1);

  // Customer profile & repeat-order count remain completely intact
  const custRow = sqliteDb
    .prepare('SELECT total_orders, total_spent FROM customers WHERE id = ?')
    .get('03001112222') as { total_orders: number; total_spent: number };
  assert.equal(custRow.total_orders, 3);
  assert.equal(custRow.total_spent, 900);

  // Public GET /api/orders/:id still finds archived order
  const archivedLookup = await handleApiRequest(
    new Request('https://tokra.test/api/orders/ord_OldArchiveOrder1234567', {
      headers: { 'cf-connecting-ip': '198.51.100.30' },
    }),
    env
  );
  assert.equal(archivedLookup.status, 200);
  const archivedJson = (await archivedLookup.json()) as { order: { id: string; total: number } };
  assert.equal(archivedJson.order.id, 'ord_OldArchiveOrder1234567');
  assert.equal(archivedJson.order.total, 300);
});

test('Unified /api/login auto-detects admin, rider, and customer; customer signup blocks reserved usernames; customer forgot password verifies username + email + phone', async () => {
  const { env } = createTestContext();

  // Admin login via unified /api/login
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.40');
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.user?.role, 'admin');
  const adminToken = adminLogin.data.token!;

  // Admin creates a rider
  const riderRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/riders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Bilal Rider', username: 'ridertokra', password: 'RiderPassword123!', phone: '03111234567' }),
    }),
    env
  );
  assert.equal(riderRes.status, 201);

  // Rider login via unified /api/login
  const riderLogin = await loginAs(env, 'RiderTokra', 'RiderPassword123!', '198.51.100.41');
  assert.equal(riderLogin.status, 200);
  assert.equal(riderLogin.data.user?.role, 'rider');

  // Customer registration blocks 'admintokra'
  const blockedAdminReg = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.42' },
      body: JSON.stringify({
        name: 'Fake Admin',
        username: 'admintokra',
        email: 'fake@example.com',
        phone: '03001119999',
        password: 'CustomerPassword1!',
      }),
    }),
    env
  );
  assert.equal(blockedAdminReg.status, 409);

  // Customer registration blocks existing rider username
  const blockedRiderReg = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.43' },
      body: JSON.stringify({
        name: 'Fake Rider',
        username: 'ridertokra',
        email: 'fakerider@example.com',
        phone: '03001118888',
        password: 'CustomerPassword1!',
      }),
    }),
    env
  );
  assert.equal(blockedRiderReg.status, 409);

  // Valid customer registration succeeds
  const regRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.44' },
      body: JSON.stringify({
        name: 'Sana Tariq',
        username: 'sana_tariq',
        email: 'sana@example.com',
        phone: '03007654321',
        password: 'InitialPassword1!',
      }),
    }),
    env
  );
  assert.equal(regRes.status, 201);

  // Unified /api/login detects customer automatically
  const custLogin1 = await loginAs(env, 'sana_tariq', 'InitialPassword1!', '198.51.100.45');
  assert.equal(custLogin1.status, 200);
  assert.equal(custLogin1.data.user?.role, 'customer');

  // Legacy unverified /api/auth/customer-reset-password is disabled (410 Gone)
  const legacyReset = await handleApiRequest(
    new Request('https://tokra.test/api/auth/customer-reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.46' },
      body: JSON.stringify({
        username: 'sana_tariq',
        email: 'sana@example.com',
        phone: '0300-7654321',
        newPassword: 'ResetPassword2!',
      }),
    }),
    env
  );
  assert.equal(legacyReset.status, 410);
});

test('Admin password change generates 8 one-time recovery codes; /api/auth/owner-vault-recovery fails closed (503) without env secret, rejects missing/wrong secret without consuming code, and succeeds with valid secret', async () => {
  // 0. Fail-closed check: missing (undefined) or blank env.ADMIN_RECOVERY_SECRET must return 503 with generic message (no env var name leaked)
  const { env: missingEnv } = createTestContext({ ADMIN_RECOVERY_SECRET: undefined });
  const missingEnvRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/owner-vault-recovery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.57' },
      body: JSON.stringify({
        username: 'admintokra',
        recoveryCode: 'TK-AAAA-BBBB',
        recoverySecret: 'anything',
        newPassword: 'RecoveredAdminPassword1!',
      }),
    }),
    missingEnv
  );
  assert.equal(missingEnvRes.status, 503);
  const missingEnvBody = (await missingEnvRes.json()) as { error?: string };
  assert.ok(missingEnvBody.error);
  assert.equal(missingEnvBody.error.includes('ADMIN_RECOVERY_SECRET'), false);

  const { env: unconfiguredEnv } = createTestContext({ ADMIN_RECOVERY_SECRET: '' });
  const failClosedRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/owner-vault-recovery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.58' },
      body: JSON.stringify({
        username: 'admintokra',
        recoveryCode: 'TK-AAAA-BBBB',
        recoverySecret: 'anything',
        newPassword: 'RecoveredAdminPassword1!',
      }),
    }),
    unconfiguredEnv
  );
  assert.equal(failClosedRes.status, 503);
  const failClosedBody = (await failClosedRes.json()) as { error?: string };
  assert.ok(failClosedBody.error);
  assert.equal(failClosedBody.error.includes('ADMIN_RECOVERY_SECRET'), false);

  // Wrong HTTP method on POST-only endpoints returns clean JSON 405 (never HTML fallback)
  const wrongMethodRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/owner-vault-recovery', {
      method: 'GET',
      headers: { Accept: 'text/html', 'cf-connecting-ip': '198.51.100.59' },
    }),
    unconfiguredEnv
  );
  assert.equal(wrongMethodRes.status, 405);
  assert.equal(wrongMethodRes.headers.get('Allow'), 'POST');
  const wrongMethodJson = (await wrongMethodRes.json()) as { error?: string };
  assert.ok(wrongMethodJson.error);

  const wrongOrdersMethodRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'GET',
      headers: { Accept: 'text/html' },
    }),
    unconfiguredEnv
  );
  assert.equal(wrongOrdersMethodRes.status, 405);
  assert.equal(wrongOrdersMethodRes.headers.get('Allow'), 'POST');

  // Unknown /api/* route returns clean JSON 404
  const unknownApiRes = await handleApiRequest(
    new Request('https://tokra.test/api/nonexistent-endpoint', {
      method: 'GET',
      headers: { Accept: 'text/html' },
    }),
    unconfiguredEnv
  );
  assert.equal(unknownApiRes.status, 404);
  const unknownApiJson = (await unknownApiRes.json()) as { error?: string };
  assert.ok(unknownApiJson.error);

  const { env } = createTestContext({ ADMIN_RECOVERY_SECRET: 'TOP-SECRET-CLOUDFLARE-KEY' });
  const initialLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.60');
  assert.equal(initialLogin.status, 200);
  const initialToken = initialLogin.data.token!;

  // Changing password generates 8 one-time recovery codes
  const updateRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/account', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${initialToken}` },
      body: JSON.stringify({
        currentPassword: 'StrongAdminPassword123!',
        newUsername: 'admintokra',
        newPassword: 'UpdatedAdminPassword99!',
      }),
    }),
    env
  );
  assert.equal(updateRes.status, 200);
  const updatedBody = (await updateRes.json()) as {
    ok: boolean;
    token: string;
    recoveryCodes?: string[];
  };
  assert.equal(updatedBody.ok, true);
  assert.equal(updatedBody.recoveryCodes?.length, 8);
  const firstCode = updatedBody.recoveryCodes![0];

  // Legacy public endpoint is permanently retired (410)
  const legacyRetiredRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/admin-reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.61' },
      body: JSON.stringify({
        username: 'admintokra',
        recoveryCode: firstCode,
        recoverySecret: 'TOP-SECRET-CLOUDFLARE-KEY',
        newPassword: 'RecoveredAdminPassword1!',
      }),
    }),
    env
  );
  assert.equal(legacyRetiredRes.status, 410);

  // Missing submitted secret is rejected (401 generic error) WITHOUT consuming the 1-time recovery code
  const missingSecretRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/owner-vault-recovery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.61' },
      body: JSON.stringify({
        username: 'admintokra',
        recoveryCode: firstCode,
        newPassword: 'RecoveredAdminPassword1!',
      }),
    }),
    env
  );
  assert.equal(missingSecretRes.status, 401);
  const missingSecretBody = (await missingSecretRes.json()) as { error?: string };
  assert.equal(missingSecretBody.error, 'Invalid recovery credentials.');

  // Wrong submitted secret is rejected (401 generic error) WITHOUT consuming the 1-time recovery code
  const wrongSecretRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/owner-vault-recovery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.65' },
      body: JSON.stringify({
        username: 'admintokra',
        recoveryCode: firstCode,
        recoverySecret: 'WRONG-SECRET-VALUE',
        newPassword: 'RecoveredAdminPassword1!',
      }),
    }),
    env
  );
  assert.equal(wrongSecretRes.status, 401);
  const wrongSecretBody = (await wrongSecretRes.json()) as { error?: string };
  assert.equal(wrongSecretBody.error, 'Invalid recovery credentials.');

  // Valid recovery code (still unconsumed!) + valid ADMIN_RECOVERY_SECRET succeeds and rotates 8 new codes
  const resetOk = await handleApiRequest(
    new Request('https://tokra.test/api/auth/owner-vault-recovery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.62' },
      body: JSON.stringify({
        username: 'admintokra',
        recoveryCode: firstCode,
        recoverySecret: 'TOP-SECRET-CLOUDFLARE-KEY',
        newPassword: 'RecoveredAdminPassword1!',
      }),
    }),
    env
  );
  assert.equal(resetOk.status, 200);
  const resetBody = (await resetOk.json()) as { ok: boolean; recoveryCodes: string[] };
  assert.equal(resetBody.ok, true);
  assert.equal(resetBody.recoveryCodes.length, 8);

  // Reusing the old recovery code fails immediately
  const reuseFail = await handleApiRequest(
    new Request('https://tokra.test/api/auth/owner-vault-recovery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.63' },
      body: JSON.stringify({
        username: 'admintokra',
        recoveryCode: firstCode,
        recoverySecret: 'TOP-SECRET-CLOUDFLARE-KEY',
        newPassword: 'AnotherPassword2!',
      }),
    }),
    env
  );
  assert.equal(reuseFail.status, 401);

  // New recovered admin password works
  const recoveredLogin = await loginAs(env, 'admintokra', 'RecoveredAdminPassword1!', '198.51.100.64');
  assert.equal(recoveredLogin.status, 200);
  assert.equal(recoveredLogin.data.user?.role, 'admin');
});

test('Input validation blocks prototype-property table lookup, SVG data URIs, bad dateKey, and oversized bodies', async () => {
  const { env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.70');
  const adminToken = adminLogin.data.token!;

  const protoExport = await handleApiRequest(
    new Request('https://tokra.test/api/admin/export/toString', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(protoExport.status, 400);

  const badDateOrders = await handleApiRequest(
    new Request("https://tokra.test/api/admin/orders?dateKey='OR'1'='1&limit=abc", {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(badDateOrders.status, 400);

  const svgProduct = await handleApiRequest(
    new Request('https://tokra.test/api/admin/products/tomato', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        nameEn: 'Tomato',
        nameUr: 'ٹماٹر',
        category: 'everyday',
        pricePerUnit: 140,
        unit: 'kg',
        inStock: true,
        showOnHome: true,
        imageUrl: 'data:image/svg+xml;base64,PHN2Zy8+',
        sortOrder: 1,
      }),
    }),
    env
  );
  assert.equal(svgProduct.status, 400);

  const hugeBody = JSON.stringify({ padding: 'x'.repeat(70_000) });
  const oversizedRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.71' },
      body: hugeBody,
    }),
    env
  );
  assert.equal(oversizedRes.status, 413);
});

test('Unhandled database errors return sanitized 500 response without leaking internal details', async () => {
  const failingEnv: WorkerEnv = {
    DB: {
      prepare() {
        throw new Error('SQLITE_CORRUPT: sensitive internal table path /var/lib/secret');
      },
      async batch() {
        throw new Error('SQLITE_CORRUPT');
      },
    },
  };

  const res = await handleApiRequest(new Request('https://tokra.test/api/products'), failingEnv);
  assert.equal(res.status, 500);
  const body = (await res.json()) as { error: string };
  assert.equal(body.error, 'Internal server error');
});

test('Customer registration requires email, username, phone, password and allows updating saved profile details', async () => {
  const { env } = createTestContext();

  // Register without email is rejected with 400
  const missingEmailRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.88' },
      body: JSON.stringify({
        name: 'Bilal',
        username: 'bilal_arifwala',
        phone: '03017778899',
        password: 'MyPassword123',
      }),
    }),
    env
  );
  assert.equal(missingEmailRes.status, 400);

  // Register with required email, username, phone, and password
  const regRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.88' },
      body: JSON.stringify({
        name: 'Bilal',
        username: 'bilal_arifwala',
        email: 'bilal.init@example.com',
        phone: '03017778899',
        password: 'MyPassword123',
        houseNo: 'Street 7, Block A, Arifwala',
        lat: 30.2912,
        lng: 73.0664,
      }),
    }),
    env
  );
  assert.equal(regRes.status, 201);
  const regBody = (await regRes.json()) as {
    token: string;
    user: { role: string; username: string };
    customerProfile: { name: string; phone: string; email: string; lastHouseNo: string; lastLat: number; lastLng: number };
  };
  assert.equal(regBody.user.role, 'customer');
  assert.equal(regBody.user.username, 'bilal_arifwala');
  assert.equal(regBody.customerProfile.name, 'Bilal');
  assert.equal(regBody.customerProfile.lastLat, 30.2912);

  // Update profile via PUT /api/customer/profile
  const updateRes = await handleApiRequest(
    new Request('https://tokra.test/api/customer/profile', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regBody.token}`,
      },
      body: JSON.stringify({
        name: 'Bilal Ahmed',
        phone: '03017778899',
        email: 'bilal@example.com',
        houseNo: 'House 22, Canal Road, Arifwala',
        lat: 30.2955,
        lng: 73.0701,
      }),
    }),
    env
  );
  assert.equal(updateRes.status, 200);
  const updBody = (await updateRes.json()) as {
    ok: boolean;
    customerProfile: { name: string; email: string; lastHouseNo: string; lastLat: number; lastLng: number };
  };
  assert.equal(updBody.ok, true);
  assert.equal(updBody.customerProfile.name, 'Bilal Ahmed');
  assert.equal(updBody.customerProfile.email, 'bilal@example.com');
  assert.equal(updBody.customerProfile.lastHouseNo, 'House 22, Canal Road, Arifwala');
  assert.equal(updBody.customerProfile.lastLat, 30.2955);

  // Unauthenticated profile update is rejected with 401 Unauthorized
  const unauthRes = await handleApiRequest(
    new Request('https://tokra.test/api/customer/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hacker' }),
    }),
    env
  );
  assert.equal(unauthRes.status, 401);
});

test('Phase 6: recovery code regeneration without password change, Mandi purchase + Pay Udhaar, live /api/admin/analytics, and suppliers export', async () => {
  const { env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.91');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  // 1. Regenerate 8 recovery codes without changing password
  const regenRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/account', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        currentPassword: 'StrongAdminPassword123!',
        regenerateRecoveryCodes: true,
      }),
    }),
    env
  );
  assert.equal(regenRes.status, 200);
  const regenBody = (await regenRes.json()) as { ok: boolean; recoveryCodes?: string[] };
  assert.equal(regenBody.ok, true);
  assert.equal(regenBody.recoveryCodes?.length, 8);

  // 2. Create supplier, add Mandi purchase with partial payment, pay partial udhaar
  const today = getTodayDateKey();
  const supRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/suppliers/sup_mandi_1', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Haji Ashraf Mandi',
        phone: '03001112233',
        mandiLocation: 'Sabzi Mandi Arifwala',
        totalBought: 0,
        totalPaid: 0,
        balance: 0,
      }),
    }),
    env
  );
  assert.equal(supRes.status, 200);

  const purRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'pur_test_1',
        purchase: {
          dateKey: today,
          vegetableName: 'Tomatoes & Potatoes',
          productId: '',
          kgBought: 1,
          ratePerKg: 5000,
          totalAmount: 5000,
          supplierId: 'sup_mandi_1',
          supplierName: 'Haji Ashraf Mandi',
          amountPaidNow: 3000,
          note: 'Tomatoes & Potatoes',
        },
      }),
    }),
    env
  );
  assert.equal(purRes.status, 201);

  const payRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/supplier-payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'spay_test_1',
        payment: {
          supplierId: 'sup_mandi_1',
          supplierName: 'Haji Ashraf Mandi',
          dateKey: today,
          amount: 1000,
          note: 'Cash installment',
        },
      }),
    }),
    env
  );
  assert.equal(payRes.status, 201);

  // Add a daily expense & order for today
  const expRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'exp_test_1',
        expense: {
          dateKey: today,
          category: 'petrol',
          amount: 400,
          note: 'Bike petrol',
        },
      }),
    }),
    env
  );
  assert.equal(expRes.status, 201);

  const ordRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.92' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_AnalyticsOrder12345678',
          customerPhone: '03009997766',
          dateKey: today,
        })
      ),
    }),
    env
  );
  assert.equal(ordRes.status, 201);

  // Pending order MUST NOT count in analytics sales until marked Delivered
  const preDeliverAnaRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/analytics?start=${today}&end=${today}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(preDeliverAnaRes.status, 200);
  const preDeliverBody = (await preDeliverAnaRes.json()) as {
    overview: { onlineOrdersTotal: number };
  };
  assert.equal(preDeliverBody.overview.onlineOrdersTotal, 0);

  // Mark order delivered so it counts in Weekly Sales
  const deliverOrdRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/orders/ord_AnalyticsOrder12345678', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'delivered', paymentStatus: 'paid' }),
    }),
    env
  );
  assert.equal(deliverOrdRes.status, 200);

  // 3. Live analytics endpoint aggregates delivered sales, mandi, operating expenses, and pending udhaar (5000 - 3000 - 1000 = 1000)
  const anaRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/analytics?start=${today}&end=${today}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(anaRes.status, 200);
  const anaBody = (await anaRes.json()) as {
    days: Array<{ totalSales: number; totalMandiPurchases: number; totalOtherExpenses: number; netProfit: number }>;
    pendingSupplierUdhaar: number;
  };
  assert.equal(anaBody.pendingSupplierUdhaar, 1000);
  assert.equal(anaBody.days.length, 1);
  assert.equal(anaBody.days[0].totalSales, 380);
  assert.equal(anaBody.days[0].totalMandiPurchases, 5000);
  assert.equal(anaBody.days[0].totalOtherExpenses, 400);
  assert.equal(anaBody.days[0].netProfit, 380 - 5000 - 400);

  // 4. Export suppliers allowlisted for Full JSON Backup
  const supExpRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/export/suppliers', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(supExpRes.status, 200);
  const supExpBody = (await supExpRes.json()) as { rows: Array<{ name: string; balance: number }> };
  assert.equal(supExpBody.rows.length, 1);
  assert.equal(supExpBody.rows[0].name, 'Haji Ashraf Mandi');
  assert.equal(supExpBody.rows[0].balance, 1000);
});

test('Worker serves / and /og-tokra.jpg directly with 200 OK and no redirect loop for WhatsApp and facebookexternalhit crawlers', async () => {
  const { default: worker } = await import('./worker');
  const { env } = createTestContext();
  const mockAssets = {
    async fetch(req: Request): Promise<Response> {
      const u = new URL(req.url);
      if (u.pathname === '/og-tokra.jpg') {
        return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        });
      }
      if (u.pathname === '/') {
        return new Response('<!doctype html><html><head><meta property="og:title" content="Tokra" /></head></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
      if (u.pathname === '/legacy-redirect') {
        return new Response(null, { status: 307, headers: { Location: '/' } });
      }
      return new Response('Not Found', { status: 404 });
    },
  };

  const workerEnv = { ...env, ASSETS: mockAssets };

  const waHtml = await worker.fetch(
    new Request('https://tokra.arifwala.workers.dev/', {
      headers: { 'User-Agent': 'WhatsApp/2.23.20.0 A' },
    }),
    workerEnv
  );
  assert.equal(waHtml.status, 200);
  assert.match(waHtml.headers.get('Content-Type') || '', /text\/html/);
  assert.ok((await waHtml.text()).includes('og:title'));

  const fbImg = await worker.fetch(
    new Request('https://tokra.arifwala.workers.dev/og-tokra.jpg', {
      headers: { 'User-Agent': 'facebookexternalhit/1.1' },
    }),
    workerEnv
  );
  assert.equal(fbImg.status, 200);
  assert.equal(fbImg.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(fbImg.headers.get('Access-Control-Allow-Origin'), '*');

  // Verify 3xx redirect from ASSETS on HTML route is resolved internally to 200 OK
  const noRedirect = await worker.fetch(
    new Request('https://tokra.arifwala.workers.dev/legacy-redirect', {
      headers: { 'User-Agent': 'WhatsApp/2.23.20.0 A' },
    }),
    workerEnv
  );
  assert.equal(noRedirect.status, 200);
  assert.match(noRedirect.headers.get('Content-Type') || '', /text\/html/);
});

test('Auto-backup webhook validates Google Apps Script HTTPS URLs, stays admin-only, and never leaks on public /api/settings', async () => {
  assert.equal(
    isValidGoogleAppsScriptWebhookUrl('https://script.google.com/macros/s/AKfycb12345/exec'),
    true
  );
  assert.equal(
    isValidGoogleAppsScriptWebhookUrl('https://script.googleusercontent.com/macros/echo?user_content_key=abc'),
    true
  );
  assert.equal(isValidGoogleAppsScriptWebhookUrl('http://script.google.com/macros/s/abc/exec'), false);
  assert.equal(isValidGoogleAppsScriptWebhookUrl('https://localhost:3000/backup'), false);
  assert.equal(isValidGoogleAppsScriptWebhookUrl('https://169.254.169.254/latest/meta-data'), false);
  assert.equal(isValidGoogleAppsScriptWebhookUrl('https://evil.example.com/hook'), false);
  assert.equal(isValidGoogleAppsScriptWebhookUrl('https://user:pass@script.google.com/macros/s/abc/exec'), false);

  const { env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.95');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  // Unauthenticated access rejected with 401 Unauthorized
  const unauthGet = await handleApiRequest(
    new Request('https://tokra.test/api/admin/backup/config'),
    env
  );
  assert.equal(unauthGet.status, 401);

  // Invalid URL rejected with 400
  const badUrlRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/backup/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ webhookUrl: 'https://evil.example.com/steal' }),
    }),
    env
  );
  assert.equal(badUrlRes.status, 400);

  // Valid Google Apps Script URL saved
  const validUrl = 'https://script.google.com/macros/s/AKfycbTestWebhook123/exec';
  const saveRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/backup/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ webhookUrl: validUrl }),
    }),
    env
  );
  assert.equal(saveRes.status, 200);

  const getCfgRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/backup/config', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(getCfgRes.status, 200);
  const cfgBody = (await getCfgRes.json()) as { webhookUrl: string };
  assert.equal(cfgBody.webhookUrl, validUrl);

  // Public /api/settings MUST NOT expose backupWebhookUrl
  const pubSettingsRes = await handleApiRequest(
    new Request('https://tokra.test/api/settings'),
    env
  );
  assert.equal(pubSettingsRes.status, 200);
  const pubBody = (await pubSettingsRes.json()) as { settings: Record<string, unknown> };
  assert.equal('backupWebhookUrl' in pubBody.settings, false);
});

test('GET /api/customer/orders strictly returns only last 2 days (Today and Yesterday)', async () => {
  const { sqliteDb, env } = createTestContext();
  const today = getTodayDateKey();
  const yesterday = getYesterdayDateKey();
  const oldDate = '2026-11-01';

  const regRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.96' },
      body: JSON.stringify({
        name: 'Tariq Mahmood',
        username: 'tariq_2day',
        email: 'tariq2day@example.com',
        phone: '03005554433',
        password: 'CustomerPassword123!',
      }),
    }),
    env
  );
  assert.equal(regRes.status, 201);
  const regJson = (await regRes.json()) as { token: string; user: { uid: string } };

  const insertOrder = sqliteDb.prepare(
    `INSERT INTO orders (
       id, order_number, customer_id, customer_name, customer_phone, house_no,
       delivery_slot, delivery_date, items_json, subtotal, delivery_fee, total,
       payment_method, payment_status, status, date_key
     ) VALUES (?, ?, ?, 'Tariq Mahmood', '03005554433', 'House 5',
       'morning', ?, '[]', 200, 50, 250, 'cod', 'pending', 'pending', ?)`
  );
  insertOrder.run('ord_OldCustomerOrder1234', 'TK-1101-0001', regJson.user.uid, oldDate, oldDate);
  insertOrder.run('ord_YestCustomerOrder123', 'TK-1210-0002', regJson.user.uid, yesterday, yesterday);
  insertOrder.run('ord_TodayCustomerOrder12', 'TK-1211-0003', regJson.user.uid, today, today);

  const custOrdersRes = await handleApiRequest(
    new Request('https://tokra.test/api/customer/orders', {
      headers: { Authorization: `Bearer ${regJson.token}` },
    }),
    env
  );
  assert.equal(custOrdersRes.status, 200);
  const custOrdersJson = (await custOrdersRes.json()) as { orders: Array<{ id: string; dateKey: string }> };
  assert.equal(custOrdersJson.orders.length, 2);
  assert.ok(custOrdersJson.orders.every((o) => o.dateKey >= yesterday));
  assert.ok(!custOrdersJson.orders.some((o) => o.id === 'ord_OldCustomerOrder1234'));
});

test('Customer Reviews: public GET without PII, verified-order customer POST, and admin reply/delete moderation', async () => {
  const { sqliteDb, env } = createTestContext();
  const today = getTodayDateKey();

  // 1. Public GET /api/reviews works without authentication when empty
  const emptyRes = await handleApiRequest(new Request('https://tokra.test/api/reviews'), env);
  assert.equal(emptyRes.status, 200);
  const emptyJson = (await emptyRes.json()) as {
    reviews: unknown[];
    averageRating: number;
    totalReviews: number;
  };
  assert.equal(emptyJson.totalReviews, 0);
  assert.equal(emptyJson.averageRating, 0);
  assert.deepEqual(emptyJson.reviews, []);

  // 2. Unauthenticated POST /api/reviews is rejected
  const guestPost = await handleApiRequest(
    new Request('https://tokra.test/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.101' },
      body: JSON.stringify({ rating: 5, comment: 'Great produce!' }),
    }),
    env
  );
  assert.equal(guestPost.status, 401);

  // 3. Register a customer who has NOT placed any order yet
  const regRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.102' },
      body: JSON.stringify({
        name: 'Sanaullah Khan',
        username: 'sana_reviewer',
        email: 'sanareviewer@example.com',
        phone: '03007778899',
        password: 'CustomerPassword123!',
      }),
    }),
    env
  );
  assert.equal(regRes.status, 201);
  const regJson = (await regRes.json()) as { token: string; user: { uid: string } };

  // Customer with 0 orders gets friendly 403 error
  const noOrderPost = await handleApiRequest(
    new Request('https://tokra.test/api/reviews', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.token}`,
        'cf-connecting-ip': '198.51.100.102',
      },
      body: JSON.stringify({ rating: 5, comment: 'Trying before ordering' }),
    }),
    env
  );
  assert.equal(noOrderPost.status, 403);
  const noOrderErr = (await noOrderPost.json()) as { error: string };
  assert.equal(noOrderErr.error, 'Verified reviews are available after an order has been delivered.');

  // 4. Insert a real non-cancelled order for this customer
  sqliteDb
    .prepare(
      `INSERT INTO orders (
         id, order_number, customer_id, customer_name, customer_phone, house_no,
         delivery_slot, delivery_date, items_json, subtotal, delivery_fee, total,
         payment_method, payment_status, status, date_key
       ) VALUES (?, ?, ?, 'Sanaullah Khan', '03007778899', 'House 22',
         'morning', ?, '[]', 450, 50, 500, 'cod', 'paid', 'delivered', ?)`
    )
    .run('ord_VerifiedBuyerOrder01', 'TK-1212-0099', regJson.user.uid, today, today);

  // Invalid rating rejected
  const badRating = await handleApiRequest(
    new Request('https://tokra.test/api/reviews', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.token}`,
        'cf-connecting-ip': '198.51.100.102',
      },
      body: JSON.stringify({ rating: 6, comment: 'Too many stars' }),
    }),
    env
  );
  assert.equal(badRating.status, 400);

  // Valid verified review succeeds (201)
  const createRes = await handleApiRequest(
    new Request('https://tokra.test/api/reviews', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.token}`,
        'cf-connecting-ip': '198.51.100.102',
      },
      body: JSON.stringify({
        rating: 5,
        comment: 'Fresh tomatoes and potatoes delivered right on time in Arifwala!',
      }),
    }),
    env
  );
  assert.equal(createRes.status, 201);
  const createJson = (await createRes.json()) as {
    review: { id: string; customerName: string; rating: number; comment: string; phone?: string };
  };
  assert.equal(createJson.review.customerName, 'Sanaullah Khan');
  assert.equal(createJson.review.rating, 5);
  assert.equal('phone' in createJson.review, false);
  const reviewId = createJson.review.id;

  // 5. Customer cannot call admin reply or delete endpoints (403)
  const customerAdminReply = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/reviews/${encodeURIComponent(reviewId)}/reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regJson.token}` },
      body: JSON.stringify({ reply: 'Unauthorized reply' }),
    }),
    env
  );
  assert.equal(customerAdminReply.status, 403);

  const customerAdminDel = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/reviews/${encodeURIComponent(reviewId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${regJson.token}` },
    }),
    env
  );
  assert.equal(customerAdminDel.status, 403);

  // 6. Admin posts official reply
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.103');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  const replyRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/reviews/${encodeURIComponent(reviewId)}/reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ reply: 'Shukriya Sanaullah! Always happy to bring fresh sabzi.' }),
    }),
    env
  );
  assert.equal(replyRes.status, 200);
  const replyJson = (await replyRes.json()) as {
    review: { adminReply: string; repliedAt: string; phone: string };
  };
  assert.equal(replyJson.review.adminReply, 'Shukriya Sanaullah! Always happy to bring fresh sabzi.');
  assert.ok(replyJson.review.repliedAt.length > 0);
  assert.equal(replyJson.review.phone, '03007778899');

  // 7. Public GET /api/reviews shows reply + summary, and NEVER leaks customer phone or customerId
  const pubRes = await handleApiRequest(new Request('https://tokra.test/api/reviews'), env);
  assert.equal(pubRes.status, 200);
  const pubJson = (await pubRes.json()) as {
    reviews: Array<Record<string, unknown>>;
    averageRating: number;
    totalReviews: number;
  };
  assert.equal(pubJson.totalReviews, 1);
  assert.equal(pubJson.averageRating, 5);
  assert.equal(pubJson.reviews[0].adminReply, 'Shukriya Sanaullah! Always happy to bring fresh sabzi.');
  assert.equal('phone' in pubJson.reviews[0], false);
  assert.equal('customerId' in pubJson.reviews[0], false);

  // 8. Admin deletes the review
  const delRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/reviews/${encodeURIComponent(reviewId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(delRes.status, 200);

  const afterDel = await handleApiRequest(new Request('https://tokra.test/api/reviews'), env);
  const afterDelJson = (await afterDel.json()) as { totalReviews: number };
  assert.equal(afterDelJson.totalReviews, 0);
});

test('3-Channel Khata, Rider Credit Delivery, Customer Vasooli, Capital/Loans, Staff/Partners & Zero-Double-Counting Analytics', async () => {
  const { env } = createTestContext();
  const today = getTodayDateKey();

  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.120');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  // 1. Public customer checkout MUST reject 'Credit / Udhaar' payment method with HTTP 400
  const rejectedCreditOrder = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.121' },
      body: JSON.stringify({
        id: 'ord_PublicCreditReject01',
        orderNumber: 'TK-CREJ-01',
        customerName: 'Public Customer',
        customerPhone: '03001112233',
        houseNo: 'Street 1',
        deliverySlot: 'morning',
        items: [{ productId: 'potato', nameEn: 'Potato', nameUr: 'آلو', qty: 1, unit: 'kg', pricePerUnit: 100, lineTotal: 100 }],
        subtotal: 100,
        deliveryFee: 50,
        total: 150,
        paymentMethod: 'Credit / Udhaar',
        dateKey: today,
      }),
    }),
    env
  );
  assert.equal(rejectedCreditOrder.status, 400);

  // 2. Create a rider and two online orders (one paid COD = Rs 1000, one delivered on Credit/Udhaar = Rs 1500)
  const createRiderRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/riders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Akram Rider',
        username: 'akram_credit_rider',
        password: 'RiderPassword123!',
        phone: '03004445566',
      }),
    }),
    env
  );
  assert.equal(createRiderRes.status, 201);
  const riderJson = (await createRiderRes.json()) as { uid: string };
  const riderLogin = await loginAs(env, 'akram_credit_rider', 'RiderPassword123!', '198.51.100.122');
  assert.equal(riderLogin.status, 200);
  const riderToken = riderLogin.data.token!;

  // Seed product price matching order items
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/products/tomato', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        nameEn: 'Tomato',
        nameUr: 'ٹماٹر',
        category: 'everyday',
        pricePerUnit: 500,
        unit: 'kg',
        inStock: true,
        showOnHome: true,
        imageUrl: '/tomato.jpg',
        sortOrder: 1,
      }),
    }),
    env
  );

  // Order 1: Paid COD order (Rs 1000 subtotal + Rs 50 delivery = Rs 1050)
  const ord1Res = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.123' },
      body: JSON.stringify({
        id: 'ord_CashDeliveryOrder01',
        orderNumber: 'TK-CASH-01',
        customerName: 'Cash Customer',
        customerPhone: '03002223344',
        houseNo: 'House 5',
        deliverySlot: 'morning',
        items: [{ productId: 'tomato', nameEn: 'Tomato', nameUr: 'ٹماٹر', qty: 2, unit: 'kg', pricePerUnit: 500, lineTotal: 1000 }],
        subtotal: 1000,
        deliveryFee: 50,
        total: 1050,
        paymentMethod: 'cod',
        dateKey: today,
      }),
    }),
    env
  );
  assert.equal(ord1Res.status, 201);

  // Order 2: Order that Rider will deliver on Credit / Udhaar (Rs 1500 subtotal + Rs 50 delivery = Rs 1550)
  const ord2Res = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.124' },
      body: JSON.stringify({
        id: 'ord_CreditDeliveryOrder02',
        orderNumber: 'TK-UDHR-02',
        customerName: 'Chaudhary Nawaz',
        customerPhone: '03009998877',
        houseNo: 'Block C, House 12',
        deliverySlot: 'morning',
        items: [{ productId: 'tomato', nameEn: 'Tomato', nameUr: 'ٹماٹر', qty: 3, unit: 'kg', pricePerUnit: 500, lineTotal: 1500 }],
        subtotal: 1500,
        deliveryFee: 50,
        total: 1550,
        paymentMethod: 'cod',
        dateKey: today,
      }),
    }),
    env
  );
  assert.equal(ord2Res.status, 201);

  // Assign both orders to rider
  for (const oid of ['ord_CashDeliveryOrder01', 'ord_CreditDeliveryOrder02']) {
    const assignRes = await handleApiRequest(
      new Request(`https://tokra.test/api/admin/orders/${oid}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'confirmed', riderId: riderJson.uid, riderName: 'Akram Rider' }),
      }),
      env
    );
    assert.equal(assignRes.status, 200);
  }

  // Rider marks Order 1 paid + delivered
  const pay1Res = await handleApiRequest(
    new Request('https://tokra.test/api/rider/orders/ord_CashDeliveryOrder01/payment-received', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${riderToken}` },
    }),
    env
  );
  assert.equal(pay1Res.status, 200);
  const deliv1Res = await handleApiRequest(
    new Request('https://tokra.test/api/rider/orders/ord_CashDeliveryOrder01/delivered', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${riderToken}` },
    }),
    env
  );
  assert.equal(deliv1Res.status, 200);

  // Rider marks Order 2 as Credit / Udhaar Delivery
  const creditDelivRes1 = await handleApiRequest(
    new Request('https://tokra.test/api/rider/orders/ord_CreditDeliveryOrder02/credit-delivered', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${riderToken}` },
    }),
    env
  );
  assert.equal(creditDelivRes1.status, 200);
  const creditDelivJson = (await creditDelivRes1.json()) as { ok: boolean; creditId: string };
  assert.equal(creditDelivJson.creditId, 'cc_ord_ord_CreditDeliveryOrder02');

  // Re-calling credit-delivered MUST be idempotent (does not duplicate customer_credit)
  const creditDelivRes2 = await handleApiRequest(
    new Request('https://tokra.test/api/rider/orders/ord_CreditDeliveryOrder02/credit-delivered', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${riderToken}` },
    }),
    env
  );
  assert.equal(creditDelivRes2.status, 200);

  // Verify order status & payment method + customer_credit entry
  const ord2Check = await handleApiRequest(
    new Request('https://tokra.test/api/orders/ord_CreditDeliveryOrder02'),
    env
  );
  const ord2Data = (await ord2Check.json()) as { order: { status: string; paymentStatus: string; paymentMethod: string } };
  assert.equal(ord2Data.order.status, 'delivered');
  assert.equal(ord2Data.order.paymentStatus, 'credit');
  assert.equal(ord2Data.order.paymentMethod, 'Credit / Udhaar');

  const creditsRes1 = await handleApiRequest(
    new Request('https://tokra.test/api/admin/credits', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  const creditsJson1 = (await creditsRes1.json()) as {
    credits: Array<{ id: string; customerName: string; channel: string; orderId: string; amountDue: number; balance: number }>;
  };
  assert.equal(creditsJson1.credits.length, 1);
  assert.equal(creditsJson1.credits[0].id, 'cc_ord_ord_CreditDeliveryOrder02');
  assert.equal(creditsJson1.credits[0].channel, 'online');
  assert.equal(creditsJson1.credits[0].orderId, 'ord_CreditDeliveryOrder02');
  assert.equal(creditsJson1.credits[0].amountDue, 1500);

  // 3. Add 3-channel Naqad sales: Offline Dukaan Rs 4000, Mandi Phadi Rs 3000
  const dukaanRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/channel-sales', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ channel: 'offline_dukaan', amount: 4000, dateKey: today, note: 'Evening counter' }),
    }),
    env
  );
  assert.equal(dukaanRes.status, 201);

  const phadiRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/channel-sales', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ channel: 'mandi_phadi', amount: 3000, dateKey: today, note: 'Morning phadi' }),
    }),
    env
  );
  assert.equal(phadiRes.status, 201);

  // 4. Add manual Dukaan Customer Udhaar for Chaudhary Nawaz (Rs 450) + receive Vasooli Rs 1000 (FIFO across credit entries)
  const manualCreditRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/credits/cc_manual_nawaz_1', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        customerName: 'Chaudhary Nawaz',
        customerPhone: '03009998877',
        channel: 'offline_dukaan',
        amountDue: 450,
        amountPaid: 0,
        balance: 450,
        note: 'Counter fruit basket',
        dateKey: today,
      }),
    }),
    env
  );
  assert.equal(manualCreditRes.status, 200);

  const vasooliRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/credits/vasooli', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        customerName: 'Chaudhary Nawaz',
        customerPhone: '03009998877',
        amount: 1000,
        dateKey: today,
        note: 'Partial cash received',
      }),
    }),
    env
  );
  assert.equal(vasooliRes.status, 201);

  const creditPaymentsRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/credit-payments', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  const creditPaymentsJson = (await creditPaymentsRes.json()) as { payments: Array<{ amount: number }> };
  assert.equal(creditPaymentsJson.payments.length, 1);
  assert.equal(creditPaymentsJson.payments[0].amount, 1000);

  // 5. Add Mandi Purchase (Total Rs 5000, Paid Now Rs 3500 -> Supplier Udhaar Rs 1500) + Supplier Payment Rs 500
  const supRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/suppliers/sup_haji_1', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Haji Sabzi Aarhti', phone: '03001231231', balance: 0 }),
    }),
    env
  );
  assert.equal(supRes.status, 200);

  const purchRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'pur_mandi_01',
        purchase: {
          supplierId: 'sup_haji_1',
          supplierName: 'Haji Sabzi Aarhti',
          dateKey: today,
          vegetableName: 'Tomato & Potato sacks',
          productId: '',
          kgBought: 1,
          ratePerKg: 5000,
          totalAmount: 5000,
          amountPaidNow: 3500,
          remainingAddedToUdhaar: 1500,
          note: 'Tomato & Potato sacks',
        },
      }),
    }),
    env
  );
  assert.equal(purchRes.status, 201);

  const supPayRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/supplier-payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'spay_01',
        payment: {
          supplierId: 'sup_haji_1',
          supplierName: 'Haji Sabzi Aarhti',
          amount: 500,
          dateKey: today,
          note: 'Evening cash paid',
        },
      }),
    }),
    env
  );
  assert.equal(supPayRes.status, 201);

  // 6. Add Daily Operating Expense (Phadi Kiraya Rs 600)
  const expRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'exp_phadi_01',
        expense: { category: 'phadi_kiraya', amount: 600, dateKey: today, note: 'Morning phadi rent' },
      }),
    }),
    env
  );
  assert.equal(expRes.status, 201);

  // 7. Add Capital & Borrowed Loan + Repay Loan
  const ownCapRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/capital', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personName: 'Owner Own Cash',
        entryType: 'own_capital',
        amount: 20000,
        dateKey: today,
        note: 'Opening galla',
      }),
    }),
    env
  );
  assert.equal(ownCapRes.status, 201);

  const loanRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/capital', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personName: 'Chacha Rafiq',
        phone: '03006667788',
        entryType: 'borrowed_loan',
        amount: 10000,
        dateKey: today,
        note: 'Short-term mandi loan',
      }),
    }),
    env
  );
  assert.equal(loanRes.status, 201);
  const loanJson = (await loanRes.json()) as { loan: { id: string } };

  const repayRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/capital/${encodeURIComponent(loanJson.loan.id)}/repay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ amount: 2000, dateKey: today, note: 'First installment' }),
    }),
    env
  );
  assert.equal(repayRes.status, 201);

  // 8. Add Staff, Partner (50% profit share), and Owner payouts
  const partnerRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/staff-partners', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personName: 'Hamza Partner',
        role: 'partner',
        payType: 'profit_share',
        sharePercentOrSalary: 50,
        phone: '03008889900',
      }),
    }),
    env
  );
  assert.equal(partnerRes.status, 201);
  const partnerJson = (await partnerRes.json()) as { member: { id: string } };

  // Fixed staff salary = Rs 1000 (Operating Expense + Galla Cash Out)
  const salaryPayoutRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/equity-payouts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personName: 'Bilal Helper',
        role: 'staff',
        payoutType: 'salary',
        amount: 1000,
        dateKey: today,
        note: 'Weekly wage',
      }),
    }),
    env
  );
  assert.equal(salaryPayoutRes.status, 201);

  // Profit share payout = Rs 800 (NOT Operating Expense, YES Galla Cash Out)
  const sharePayoutRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/equity-payouts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personId: partnerJson.member.id,
        personName: 'Hamza Partner',
        role: 'partner',
        payoutType: 'profit_share',
        amount: 800,
        dateKey: today,
        note: 'Profit advance',
      }),
    }),
    env
  );
  assert.equal(sharePayoutRes.status, 201);

  // Owner drawing = Rs 1200 (NOT Operating Expense, YES Galla Cash Out)
  const ownerPayoutRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/equity-payouts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personName: 'Owner',
        role: 'owner',
        payoutType: 'owner_drawing',
        amount: 1200,
        dateKey: today,
        note: 'Home groceries',
      }),
    }),
    env
  );
  assert.equal(ownerPayoutRes.status, 201);

  // 9. Verify GET /api/admin/analytics exact zero-double-counting numbers!
  const analyticsRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/analytics?start=${today}&end=${today}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(analyticsRes.status, 200);
  const analyticsJson = (await analyticsRes.json()) as {
    overview: {
      onlineOrdersCount: number;
      onlineOrdersTotal: number;
      onlinePaidCash: number;
      onlineCreditTotal: number;
      dukaanNaqad: number;
      phadiNaqad: number;
      manualUdhaarSales: number;
      totalCombinedSales: number;
      customerUdhaarVasooli: number;
      customerUdhaarRemaining: number;
      mandiPurchasesTotal: number;
      mandiCashPaid: number;
      supplierPaymentsPaid: number;
      supplierRemainingUdhaar: number;
      dailyExpensesTotal: number;
      fixedStaffSalariesPaid: number;
      totalOperatingExpenses: number;
      netBusinessProfit: number;
      ownerDrawingsPaid: number;
      profitSharePayoutsPaid: number;
      capitalReceivedInPeriod: number;
      loanRepaymentsInPeriod: number;
      gallaCashInHand: number;
      remainingLoansPayableAllTime: number;
      partnerShareSplits: Array<{ personName: string; sharePercent: number; entitledShare: number; paidInPeriod: number; remainingPayable: number }>;
    };
  };

  const ov = analyticsJson.overview;
  assert.equal(ov.onlineOrdersCount, 2);
  assert.equal(ov.onlineOrdersTotal, 2550); // Order 1 = 1000 + 50 delivery = 1050; Order 2 = 1500 (free delivery at >=1500)
  assert.equal(ov.onlinePaidCash, 1050);
  assert.equal(ov.onlineCreditTotal, 1500);
  assert.equal(ov.dukaanNaqad, 4000);
  assert.equal(ov.phadiNaqad, 3000);
  assert.equal(ov.manualUdhaarSales, 450); // ONLY manual udhaar (online credit 1500 is NOT double-counted!)
  assert.equal(ov.totalCombinedSales, 10000); // 2550 + 4000 + 3000 + 450

  assert.equal(ov.customerUdhaarVasooli, 1000);
  assert.equal(ov.customerUdhaarRemaining, 950); // (1500 + 450) - 1000

  assert.equal(ov.mandiPurchasesTotal, 5000);
  assert.equal(ov.mandiCashPaid, 3500);
  assert.equal(ov.supplierPaymentsPaid, 500);
  assert.equal(ov.supplierRemainingUdhaar, 1000); // 1500 - 500

  // Operating Expenses = 600 (daily) + 1000 (fixed staff salary) = 1600
  assert.equal(ov.dailyExpensesTotal, 600);
  assert.equal(ov.fixedStaffSalariesPaid, 1000);
  assert.equal(ov.totalOperatingExpenses, 1600);

  // Net Business Profit = 10000 - 5000 - 1600 = 3400
  assert.equal(ov.netBusinessProfit, 3400);

  // Physical Galla Check:
  // Cash In = 30000 (capital+loan) + 1050 (online paid) + 4000 (dukaan) + 3000 (phadi) + 1000 (vasooli) = 39050
  // Cash Out = 3500 (mandi paid) + 500 (supplier pay) + 600 (daily) + 1000 (salary) + 1200 (owner) + 800 (profit share) + 2000 (loan repay) = 9600
  // Galla = 39050 - 9600 = 29450
  assert.equal(ov.gallaCashInHand, 29450);
  assert.equal(ov.remainingLoansPayableAllTime, 8000); // 10000 - 2000

  // Partner 50% share of Net Business Profit (3400 -> 1700 entitled, 800 paid, 900 remaining)
  assert.equal(ov.partnerShareSplits.length, 1);
  assert.equal(ov.partnerShareSplits[0].personName, 'Hamza Partner');
  assert.equal(ov.partnerShareSplits[0].entitledShare, 1700);
  assert.equal(ov.partnerShareSplits[0].paidInPeriod, 800);
  assert.equal(ov.partnerShareSplits[0].remainingPayable, 900);
});

test('5-Tab Khata APIs: Bank Transfer, Owner Tijori & Allah Fund, Peshgi + Staff Salary zero double-counting, Partner Exit, and Friday Hisab 409 lock', async () => {
  const { env } = createTestContext();
  const today = getTodayDateKey();

  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.99');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` };

  // 1. Dukaan + Phadi Naqad Sales = 20,000; Daily Expense = 1,000; Bank Transfer = 4,000
  const s1 = await handleApiRequest(
    new Request('https://tokra.test/api/admin/channel-sales', {
      method: 'POST',
      headers,
      body: JSON.stringify({ channel: 'offline_dukaan', amount: 12000, dateKey: today, note: 'Dukaan' }),
    }),
    env
  );
  assert.equal(s1.status, 201);
  const s2 = await handleApiRequest(
    new Request('https://tokra.test/api/admin/channel-sales', {
      method: 'POST',
      headers,
      body: JSON.stringify({ channel: 'mandi_phadi', amount: 8000, dateKey: today, note: 'Phadi' }),
    }),
    env
  );
  assert.equal(s2.status, 201);

  const exp1 = await handleApiRequest(
    new Request('https://tokra.test/api/admin/expenses', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        id: 'exp_khata_1',
        expense: { dateKey: today, category: 'mazdoori', amount: 1000, note: 'Loader' },
      }),
    }),
    env
  );
  assert.equal(exp1.status, 201);

  const bt1 = await handleApiRequest(
    new Request('https://tokra.test/api/admin/bank-transfers', {
      method: 'POST',
      headers,
      body: JSON.stringify({ amount: 4000, dateKey: today, note: 'Meezan deposit' }),
    }),
    env
  );
  assert.equal(bt1.status, 201);

  // 2. Owner Tijori: Add Own Investment (50,000), Withdrawal without purpose fails (400), valid Withdrawal (5,000), Sadqah Given (300)
  const inv1 = await handleApiRequest(
    new Request('https://tokra.test/api/admin/investment-fund', {
      method: 'POST',
      headers,
      body: JSON.stringify({ entryType: 'own_investment', amount: 50000, dateKey: today, purpose: 'Initial fund' }),
    }),
    env
  );
  assert.equal(inv1.status, 201);

  const badWithdraw = await handleApiRequest(
    new Request('https://tokra.test/api/admin/investment-fund', {
      method: 'POST',
      headers,
      body: JSON.stringify({ entryType: 'withdrawal', amount: 5000, dateKey: today, purpose: '' }),
    }),
    env
  );
  assert.equal(badWithdraw.status, 400);

  const okWithdraw = await handleApiRequest(
    new Request('https://tokra.test/api/admin/investment-fund', {
      method: 'POST',
      headers,
      body: JSON.stringify({ entryType: 'withdrawal', amount: 5000, dateKey: today, purpose: 'Weighing scale' }),
    }),
    env
  );
  assert.equal(okWithdraw.status, 201);

  // 3. Staff Worker + Mid-Week Peshgi (1,000) + Pay Salary (3,000 gross -> 1,000 deducted, 2,000 net cash, zero Galla double-count!)
  const workerRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/staff-partners', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        personName: 'Bilal Worker',
        role: 'staff',
        payType: 'fixed_salary',
        payCycle: 'weekly',
        sharePercentOrSalary: 3000,
      }),
    }),
    env
  );
  assert.equal(workerRes.status, 201);
  const { member: worker } = (await workerRes.json()) as { member: { id: string } };

  const workerPeshgiRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/peshgi', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        personId: worker.id,
        personName: 'Bilal Worker',
        role: 'staff',
        amount: 1000,
        dateKey: today,
        note: 'Mid-week advance',
      }),
    }),
    env
  );
  assert.equal(workerPeshgiRes.status, 201);

  const paySalRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/staff-salary-pay', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        personId: worker.id,
        personName: 'Bilal Worker',
        grossSalary: 3000,
        dateKey: today,
        note: 'Weekly salary',
      }),
    }),
    env
  );
  assert.equal(paySalRes.status, 201);
  const paySalData = (await paySalRes.json()) as { peshgiDeducted: number; netCashPaid: number };
  assert.equal(paySalData.peshgiDeducted, 1000);
  assert.equal(paySalData.netCashPaid, 2000);

  // 4. Partner 1 active (20%) with Rs 600 Peshgi; Partner 2 marked Inactive (Left) -> Owner gets 60%!
  const p1Res = await handleApiRequest(
    new Request('https://tokra.test/api/admin/staff-partners', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        personName: 'Hamza Partner',
        role: 'partner',
        payType: 'profit_share',
        sharePercentOrSalary: 20,
        status: 'active',
        partnerSlot: 'partner_1',
      }),
    }),
    env
  );
  assert.equal(p1Res.status, 201);
  const { member: p1 } = (await p1Res.json()) as { member: { id: string } };

  const p2Res = await handleApiRequest(
    new Request('https://tokra.test/api/admin/staff-partners', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        personName: 'Former Partner',
        role: 'partner',
        payType: 'profit_share',
        sharePercentOrSalary: 20,
        status: 'inactive',
        partnerSlot: 'partner_2',
      }),
    }),
    env
  );
  assert.equal(p2Res.status, 201);

  const p1PeshgiRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/peshgi', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        personId: p1.id,
        personName: 'Hamza Partner',
        role: 'partner',
        amount: 600,
        dateKey: today,
        note: 'Partner advance',
      }),
    }),
    env
  );
  assert.equal(p1PeshgiRes.status, 201);

  // 5. Inspect GET /api/admin/friday-hisab before settling
  // Net Profit = 20000 - 1000 (expense) - 3000 (salary) = 16000
  // Split: Partner 1 (20% = 3200 - 600 peshgi = 2600), Partner 2 (0%), Inv Fund (10% = 1600), Allah Fund (10% = 1600), Owner (60% = 9600)
  const friBeforeRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/friday-hisab?endDate=${today}`, { headers }),
    env
  );
  assert.equal(friBeforeRes.status, 200);
  const friBefore = (await friBeforeRes.json()) as {
    hasUnsettledPeriod: boolean;
    split: {
      netProfit: number;
      partner1Percent: number;
      partner1NetPayable: number;
      partner2Percent: number;
      investmentFundShare: number;
      allahFundShare: number;
      ownerPercent: number;
      ownerNetAvailable: number;
    };
  };
  assert.equal(friBefore.hasUnsettledPeriod, true);
  assert.equal(friBefore.split.netProfit, 16000);
  assert.equal(friBefore.split.partner1Percent, 20);
  assert.equal(friBefore.split.partner1NetPayable, 2600);
  assert.equal(friBefore.split.partner2Percent, 0);
  assert.equal(friBefore.split.investmentFundShare, 1600);
  assert.equal(friBefore.split.allahFundShare, 1600);
  assert.equal(friBefore.split.ownerPercent, 60);
  assert.equal(friBefore.split.ownerNetAvailable, 9600);

  // 6. Settle Friday Hisab with Owner depositing share into Business Investment Fund
  const settleRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/friday-hisab/settle', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        periodEnd: today,
        ownerDisposition: 'investment_fund',
        note: 'Week 1 closed',
      }),
    }),
    env
  );
  assert.equal(settleRes.status, 201);

  // Attempting to settle the same period again MUST return 409 Conflict!
  const dupSettleRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/friday-hisab/settle', {
      method: 'POST',
      headers,
      body: JSON.stringify({ periodEnd: today, ownerDisposition: 'personal' }),
    }),
    env
  );
  assert.equal(dupSettleRes.status, 409);

  // 7. Verify Tijori & Analytics balances
  // Investment Fund = 50000 - 5000 + 1600 (10%) + 9600 (owner deposited 60%) = 56200
  // Allah Fund = 1600
  // Galla Cash = 20000 (naqad) - 1000 (expense) - 3000 (gross salary; worker peshgi NOT double-counted!) - 4000 (bank) - 600 (partner peshgi) - 2600 (partner 1 Friday net payout) = 8800
  const analyticsRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/analytics?start=${today}&end=${today}`, { headers }),
    env
  );
  assert.equal(analyticsRes.status, 200);
  const analyticsJson = (await analyticsRes.json()) as {
    overview: {
      netBusinessProfit: number;
      gallaCashInHand: number;
      investmentFundBalance: number;
      allahFundBalance: number;
      bankTransfersInPeriod: number;
      peshgiAdvancesInPeriod: number;
    };
  };
  assert.equal(analyticsJson.overview.netBusinessProfit, 16000);
  assert.equal(analyticsJson.overview.bankTransfersInPeriod, 4000);
  assert.equal(analyticsJson.overview.peshgiAdvancesInPeriod, 600); // Only partner peshgi; worker's 1000 settled into sal_ payout!
  assert.equal(analyticsJson.overview.gallaCashInHand, 8800);
  assert.equal(analyticsJson.overview.investmentFundBalance, 56200);
  assert.equal(analyticsJson.overview.allahFundBalance, 1600);
});

test('Security Audit: SQL injection payloads are neutralized across login, orders, reviews, analytics, and export/reset', async () => {
  const { sqliteDb, env } = createTestContext();
  const today = getTodayDateKey();

  // 1. SQLi in login username cannot bypass authentication
  const sqliLogin = await loginAs(env, "admintokra' OR '1'='1", 'wrongpass', '198.51.100.201');
  assert.equal(sqliLogin.status, 401);

  // 2. SQLi in public order lookup is rejected cleanly with 400
  const sqliLookup = await handleApiRequest(
    new Request("https://tokra.test/api/orders/'%20OR%201=1;--", {
      headers: { 'cf-connecting-ip': '198.51.100.202' },
    }),
    env
  );
  assert.equal(sqliLookup.status, 400);

  // 3. Malformed URL percent-encoding returns 400 (never 500)
  const badUri = await handleApiRequest(
    new Request('https://tokra.test/api/orders/%E0%A4%A', {
      headers: { 'cf-connecting-ip': '198.51.100.203' },
    }),
    env
  );
  assert.equal(badUri.status, 400);

  // 4. SQLi strings inside checkout fields are stored safely as literal text without executing SQL
  const sqliOrderId = 'ord_SqliTestOrder1234567890';
  const sqliOrder = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.204' },
      body: JSON.stringify(
        makeOrderPayload({
          id: sqliOrderId,
          customerName: "Robert'); DROP TABLE orders;--",
          houseNo: "House 1'; DELETE FROM products;--",
          note: "Bring fresh\u0000\u202E tomatoes'; UPDATE orders SET total=0;--",
          customerPhone: '03005556677',
          dateKey: today,
          deliveryDate: today,
        })
      ),
    }),
    env
  );
  assert.equal(sqliOrder.status, 201);

  // Verify orders & products tables are completely intact and control/bidi chars were stripped
  const savedOrder = sqliteDb
    .prepare('SELECT customer_name, house_no, note, total FROM orders WHERE id = ?')
    .get(sqliOrderId) as { customer_name: string; house_no: string; note: string; total: number };
  assert.equal(savedOrder.customer_name, "Robert'); DROP TABLE orders;--");
  assert.equal(savedOrder.total, 380);
  assert.equal(savedOrder.note.includes('\u0000'), false);
  assert.equal(savedOrder.note.includes('\u202E'), false);
  const productsCount = sqliteDb.prepare('SELECT COUNT(*) AS cnt FROM products').get() as { cnt: number };
  assert.equal(productsCount.cnt, 2);

  // 5. SQLi & prototype property keys on admin export/reset/analytics are rejected with 400
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.205');
  assert.equal(adminLogin.status, 200);
  const adminHeaders = { Authorization: `Bearer ${adminLogin.data.token!}` };

  for (const badKey of ['orders; DROP TABLE orders;--', 'toString', 'constructor', '__proto__', 'admin_credentials']) {
    const expRes = await handleApiRequest(
      new Request(`https://tokra.test/api/admin/export/${encodeURIComponent(badKey)}`, { headers: adminHeaders }),
      env
    );
    assert.equal(expRes.status, 400, `export/${badKey} must return 400`);

    const resetRes = await handleApiRequest(
      new Request(`https://tokra.test/api/admin/reset/${encodeURIComponent(badKey)}`, {
        method: 'DELETE',
        headers: adminHeaders,
      }),
      env
    );
    assert.equal(resetRes.status, 400, `reset/${badKey} must return 400`);
  }

  const sqliAnalytics = await handleApiRequest(
    new Request(
      `https://tokra.test/api/admin/analytics?start=${encodeURIComponent("2026-01-01' OR '1'='1")}&end=${today}`,
      { headers: adminHeaders }
    ),
    env
  );
  assert.equal(sqliAnalytics.status, 400);
});

test('Security Audit: Protected admin, rider, and customer routes enforce 401 Unauthorized (unauth) and 403 Forbidden (wrong role)', async () => {
  const { env } = createTestContext();
  const today = getTodayDateKey();

  // 1. All protected admin & rider endpoints reject missing/invalid tokens with 401 Unauthorized + WWW-Authenticate
  const protectedChecks: Array<{ path: string; method?: string }> = [
    { path: '/api/admin/orders' },
    { path: '/api/admin/settings', method: 'PUT' },
    { path: `/api/admin/analytics?start=${today}&end=${today}` },
    { path: '/api/admin/reviews' },
    { path: '/api/admin/bank-transfers' },
    { path: '/api/admin/tijori' },
    { path: '/api/admin/investment-fund', method: 'POST' },
    { path: '/api/admin/allah-fund/give', method: 'POST' },
    { path: '/api/admin/peshgi' },
    { path: '/api/admin/staff-salary-pay', method: 'POST' },
    { path: '/api/admin/friday-hisab' },
    { path: '/api/admin/friday-hisab/settle', method: 'POST' },
    { path: '/api/admin/export/orders' },
    { path: '/api/rider/orders' },
    { path: '/api/customer/orders' },
  ];

  for (const check of protectedChecks) {
    const unauthRes = await handleApiRequest(
      new Request(`https://tokra.test${check.path}`, { method: check.method || 'GET' }),
      env
    );
    assert.equal(unauthRes.status, 401, `Unauthenticated ${check.method || 'GET'} ${check.path} must return 401`);
    assert.match(unauthRes.headers.get('WWW-Authenticate') || '', /^Bearer/);

    const forgedRes = await handleApiRequest(
      new Request(`https://tokra.test${check.path}`, {
        method: check.method || 'GET',
        headers: { Authorization: 'Bearer forged.invalid.signature' },
      }),
      env
    );
    assert.equal(forgedRes.status, 401, `Forged token on ${check.path} must return 401`);
  }

  // 2. Authenticated customer and rider tokens receive 403 Forbidden on admin routes (and vice versa)
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.210');
  const adminToken = adminLogin.data.token!;

  const riderCreate = await handleApiRequest(
    new Request('https://tokra.test/api/admin/riders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Audit Rider',
        username: 'auditrider',
        password: 'RiderAuditPassword1!',
        phone: '03112223344',
      }),
    }),
    env
  );
  assert.equal(riderCreate.status, 201);
  const riderLogin = await loginAs(env, 'auditrider', 'RiderAuditPassword1!', '198.51.100.211');
  const riderToken = riderLogin.data.token!;

  const custReg = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.212' },
      body: JSON.stringify({
        name: 'Audit Customer',
        username: 'auditcust',
        email: 'auditcust@example.com',
        phone: '03007778899',
        password: 'CustomerAuditPassword1!',
      }),
    }),
    env
  );
  assert.equal(custReg.status, 201);
  const custToken = ((await custReg.json()) as { token: string }).token;

  const riderHitsAdmin = await handleApiRequest(
    new Request('https://tokra.test/api/admin/tijori', {
      headers: { Authorization: `Bearer ${riderToken}` },
    }),
    env
  );
  assert.equal(riderHitsAdmin.status, 403);

  const custHitsAdmin = await handleApiRequest(
    new Request('https://tokra.test/api/admin/orders', {
      headers: { Authorization: `Bearer ${custToken}` },
    }),
    env
  );
  assert.equal(custHitsAdmin.status, 403);

  const custHitsRider = await handleApiRequest(
    new Request('https://tokra.test/api/rider/orders', {
      headers: { Authorization: `Bearer ${custToken}` },
    }),
    env
  );
  assert.equal(custHitsRider.status, 403);

  const adminHitsReviewPost = await handleApiRequest(
    new Request('https://tokra.test/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ rating: 5, comment: 'Self review attempt' }),
    }),
    env
  );
  assert.equal(adminHitsReviewPost.status, 403);
});

test('Security Audit: Public checkout and review inputs enforce bounds, date validation, and control-character sanitization', async () => {
  const { sqliteDb, env } = createTestContext();
  const today = getTodayDateKey();

  // 1. Absurd future delivery date is rejected with 400
  const badDeliveryDate = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.220' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_BadDelivDate1234567890',
          customerPhone: '03008889900',
          dateKey: today,
          deliveryDate: '2099-12-31',
        })
      ),
    }),
    env
  );
  assert.equal(badDeliveryDate.status, 400);

  // 2. Register verified buyer, place 1 order, verify review rejects invalid ratings/lengths and strips control chars
  const regRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.221' },
      body: JSON.stringify({
        name: 'Sana\u0000\u202E Tariq',
        username: 'sanatariq',
        email: 'sana@example.com',
        phone: '03012223344',
        password: 'ValidPassword123!',
      }),
    }),
    env
  );
  assert.equal(regRes.status, 201);
  const regData = (await regRes.json()) as { token: string; customerProfile: { name: string } };
  assert.equal(regData.customerProfile.name, 'Sana Tariq');

  const validOrderRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regData.token}`,
        'cf-connecting-ip': '198.51.100.222',
      },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_SanaReviewOrd123456789',
          customerName: 'Sana Tariq',
          customerPhone: '03012223344',
          dateKey: today,
          deliveryDate: today,
        })
      ),
    }),
    env
  );
  assert.equal(validOrderRes.status, 201);
  sqliteDb.prepare("UPDATE orders SET status = 'delivered' WHERE id = ?").run('ord_SanaReviewOrd123456789');

  // Oversized review comment rejected with 400
  const longReview = await handleApiRequest(
    new Request('https://tokra.test/api/reviews', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regData.token}`,
        'cf-connecting-ip': '198.51.100.223',
      },
      body: JSON.stringify({ rating: 5, comment: 'A'.repeat(1005) }),
    }),
    env
  );
  assert.equal(longReview.status, 400);

  // Non-integer rating rejected with 400
  const floatRating = await handleApiRequest(
    new Request('https://tokra.test/api/reviews', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regData.token}`,
        'cf-connecting-ip': '198.51.100.224',
      },
      body: JSON.stringify({ rating: 4.5, comment: 'Great produce!' }),
    }),
    env
  );
  assert.equal(floatRating.status, 400);

  // Valid review with control & bidi chars is sanitized cleanly
  const cleanReview = await handleApiRequest(
    new Request('https://tokra.test/api/reviews', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regData.token}`,
        'cf-connecting-ip': '198.51.100.225',
      },
      body: JSON.stringify({ rating: 5, comment: 'Fresh\u0000\u0007\u202E vegetables!' }),
    }),
    env
  );
  assert.equal(cleanReview.status, 201);
  const reviewBody = (await cleanReview.json()) as { review: { comment: string } };
  assert.equal(reviewBody.review.comment, 'Fresh vegetables!');
});

test('Digital Khata: Two-Bucket Bank, Investment Se Khareed, Rider 3-Option Payment, Partner Carry-Forward & Editable Friday Take-Home', async () => {
  const { env } = createTestContext();
  const today = getTodayDateKey();
  const tomorrow = (() => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  })();

  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.230');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  const addInvRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/investment-fund', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        entryType: 'own_investment',
        amount: 50000,
        dateKey: today,
        purpose: 'Opening business investment',
      }),
    }),
    env
  );
  assert.equal(addInvRes.status, 201);

  const overSpendRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/investment-fund', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        entryType: 'investment_purchase',
        amount: 60000,
        dateKey: today,
        purpose: 'Oversized purchase',
      }),
    }),
    env
  );
  assert.equal(overSpendRes.status, 400);

  const invBuyRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/investment-fund', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        entryType: 'investment_purchase',
        amount: 10000,
        dateKey: today,
        purpose: 'Digital scale & shop counter',
      }),
    }),
    env
  );
  assert.equal(invBuyRes.status, 201);

  const createRiderRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/riders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Bilal Rider',
        username: 'bilal_3opt_rider',
        password: 'RiderPassword123!',
        phone: '03007771122',
      }),
    }),
    env
  );
  assert.equal(createRiderRes.status, 201);
  const riderUid = ((await createRiderRes.json()) as { uid: string }).uid;
  const riderLogin = await loginAs(env, 'bilal_3opt_rider', 'RiderPassword123!', '198.51.100.231');
  const riderToken = riderLogin.data.token!;

  await handleApiRequest(
    new Request('https://tokra.test/api/admin/products/apple_pack', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        nameEn: 'Apple Box',
        nameUr: 'سیب',
        category: 'fruits',
        pricePerUnit: 1000,
        unit: 'kg',
        inStock: true,
        showOnHome: true,
        imageUrl: '/apple.jpg',
        sortOrder: 1,
      }),
    }),
    env
  );

  await handleApiRequest(
    new Request('https://tokra.test/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        freeDeliveryAbove: 500,
        deliveryFee: 0,
      }),
    }),
    env
  );

  const orderSpecs = [
    { id: 'ord_RiderOptCash00000001', num: 'TK-3OPT-01', name: 'Cash Buyer', phone: '03001110001', qty: 2 },
    { id: 'ord_RiderOptBank00000002', num: 'TK-3OPT-02', name: 'Bank Buyer', phone: '03001110002', qty: 3 },
    { id: 'ord_RiderOptUdhr00000003', num: 'TK-3OPT-03', name: 'Udhaar Buyer', phone: '03001110003', qty: 1 },
  ];

  for (const spec of orderSpecs) {
    const oRes = await handleApiRequest(
      new Request('https://tokra.test/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.232' },
        body: JSON.stringify({
          id: spec.id,
          orderNumber: spec.num,
          customerName: spec.name,
          customerPhone: spec.phone,
          houseNo: 'Street 1',
          deliverySlot: 'morning',
          items: [
            {
              productId: 'apple_pack',
              nameEn: 'Apple Box',
              nameUr: 'سیب',
              qty: spec.qty,
              unit: 'kg',
              pricePerUnit: 1000,
              lineTotal: spec.qty * 1000,
            },
          ],
          subtotal: spec.qty * 1000,
          deliveryFee: 0,
          total: spec.qty * 1000,
          paymentMethod: 'cod',
          dateKey: today,
        }),
      }),
      env
    );
    assert.equal(oRes.status, 201);

    await handleApiRequest(
      new Request(`https://tokra.test/api/admin/orders/${spec.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'confirmed', riderId: riderUid, riderName: 'Bilal Rider' }),
      }),
      env
    );
  }

  const completeCash = await handleApiRequest(
    new Request('https://tokra.test/api/rider/orders/ord_RiderOptCash00000001/complete-delivery', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${riderToken}` },
      body: JSON.stringify({ method: 'cash' }),
    }),
    env
  );
  assert.equal(completeCash.status, 200);

  const completeBank = await handleApiRequest(
    new Request('https://tokra.test/api/rider/orders/ord_RiderOptBank00000002/complete-delivery', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${riderToken}` },
      body: JSON.stringify({ method: 'online_bank', note: 'Meezan IBFT' }),
    }),
    env
  );
  assert.equal(completeBank.status, 200);

  const completeUdhaar = await handleApiRequest(
    new Request('https://tokra.test/api/rider/orders/ord_RiderOptUdhr00000003/complete-delivery', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${riderToken}` },
      body: JSON.stringify({ method: 'udhaar' }),
    }),
    env
  );
  assert.equal(completeUdhaar.status, 200);

  const bankDepRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/bank-transfers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ amount: 500, dateKey: today, note: 'Nightly galla deposit' }),
    }),
    env
  );
  assert.equal(bankDepRes.status, 201);

  const peshgiRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/peshgi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personId: 'partner_1',
        personName: 'Salman',
        role: 'partner',
        partnerSlot: 'partner_1',
        amount: 1500,
        dateKey: today,
        paymentMethod: 'cash',
        note: 'Mid-week advance',
      }),
    }),
    env
  );
  assert.equal(peshgiRes.status, 201);

  // Before collecting COD from Rider, Rs 2,000 is held in Pending COD with Rider (not yet in Galla!)
  const walletBeforeCodRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/wallet?today=${today}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(walletBeforeCodRes.status, 200);
  const walletBeforeCod = ((await walletBeforeCodRes.json()) as { wallet: Record<string, number> }).wallet;
  assert.equal(walletBeforeCod.gallaCashInHand, -2000);

  // Admin collects Rs 2,000 COD cash from Rider -> moves Pending COD into Cash in Hand (Galla) without recounting sales!
  const collectCodRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/rider-settlements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ riderId: riderUid, receivedIn: 'cash', note: 'End-of-day COD handover' }),
    }),
    env
  );
  assert.equal(collectCodRes.status, 201);

  const walletRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/wallet?today=${today}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(walletRes.status, 200);
  const wallet = ((await walletRes.json()) as { wallet: Record<string, number> }).wallet;
  assert.equal(wallet.gallaCashInHand, 0);
  assert.equal(wallet.cashFlowBankBalance, 3500);
  assert.equal(wallet.investmentBucketBalance, 40000);
  assert.equal(wallet.totalBankBalance, 43500);
  assert.equal(wallet.lenaHaiCustomerUdhaar, 1000);
  assert.equal(wallet.todayBankIn, 53500);
  assert.equal(wallet.todayBankOut, 10000);
  assert.equal(wallet.todayGallaIn, 2000);
  assert.equal(wallet.todayGallaOut, 2000);

  const anaRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/analytics?start=${today}&end=${today}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(anaRes.status, 200);
  const ana = (await anaRes.json()) as {
    overview: { netBusinessProfit: number; onlinePaidCash: number; onlinePaidBank: number; totalBankBalance: number };
  };
  assert.equal(ana.overview.netBusinessProfit, 6000);
  assert.equal(ana.overview.onlinePaidCash, 2000);
  assert.equal(ana.overview.onlinePaidBank, 3000);
  assert.equal(ana.overview.totalBankBalance, 43500);

  const settleRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/friday-hisab/settle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        periodEnd: today,
        ownerTakeHome: 1000,
        note: 'Partial owner take-home test',
      }),
    }),
    env
  );
  assert.equal(settleRes.status, 201);
  const settleData = (await settleRes.json()) as {
    ownerTakeHome: number;
    ownerDepositedToFund: number;
    transferredFromBank: number;
    transferredFromGalla: number;
    partner1CarryForward: number;
    summary: {
      settlements: Array<{ partner1NetPayable: number }>;
    };
  };
  assert.equal(settleData.summary.settlements[0].partner1NetPayable, 0);
  assert.equal(settleData.partner1CarryForward, 300);
  assert.equal(settleData.ownerTakeHome, 1000);
  assert.equal(settleData.ownerDepositedToFund, 1400);
  assert.equal(settleData.transferredFromBank, 2000);
  assert.equal(settleData.transferredFromGalla, 0);

  const walletAfterRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/wallet?today=${today}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  const walletAfter = ((await walletAfterRes.json()) as { wallet: Record<string, number> }).wallet;
  assert.equal(walletAfter.investmentBucketBalance, 42000);
  assert.equal(walletAfter.cashFlowBankBalance, 1500);
  assert.equal(walletAfter.totalBankBalance, 43500);
  assert.equal(walletAfter.allahFundBalance, 600);

  const nextFridayRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/friday-hisab?end=${tomorrow}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  const nextFriday = (await nextFridayRes.json()) as {
    split: { partner1Peshgi: number; partner1CarryForward: number };
  };
  assert.equal(nextFriday.split.partner1Peshgi, 300);
  assert.equal(nextFriday.split.partner1CarryForward, 300);
});

test('DigiKhata Zero-Double-Entry Auto-Sync: Order -> Cashbook idempotency, JazzCash/Easypaisa wallet, Staff Attendance & Salary sync, and Item/Channel Analytics', async () => {
  const { env } = createTestContext();
  const today = getTodayDateKey();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.201');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  // 1. Place an online order & toggle Delivered+Paid -> Udhaar -> Paid (must NEVER duplicate Cashbook row)
  const orderId = 'ord_SyncCheck998877665544332';
  const createOrdRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.202' },
      body: JSON.stringify(
        makeOrderPayload({
          id: orderId,
          customerPhone: '03004445566',
          dateKey: today,
          total: 1200,
        })
      ),
    }),
    env
  );
  assert.equal(createOrdRes.status, 201);

  // Mark Delivered + Paid twice (must produce exactly 1 cashbook row with refId = order_<id>)
  for (let i = 0; i < 2; i++) {
    const patchRes = await handleApiRequest(
      new Request(`https://tokra.test/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'delivered', paymentStatus: 'paid' }),
      }),
      env
    );
    assert.equal(patchRes.status, 200);
  }

  let cbRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/cashbook?dateKey=${today}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(cbRes.status, 200);
  let cbData = (await cbRes.json()) as {
    entries: Array<{ refId: string; amount: number; direction: string; paymentMode: string }>;
    cashIn: number;
    cashOut: number;
    liveWallet: { jazzCashBalance: number; easypaisaBalance: number; digitalWalletBalance: number };
  };
  assert.equal(cbData.entries.filter((e) => e.refId === `order_${orderId}`).length, 1);

  // Switch order to Credit / Udhaar -> Cashbook row MUST be removed and Customer Credit created
  const toCreditRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/orders/${orderId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ paymentStatus: 'credit' }),
    }),
    env
  );
  assert.equal(toCreditRes.status, 200);

  cbRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/cashbook?dateKey=${today}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  cbData = (await cbRes.json()) as typeof cbData;
  assert.equal(cbData.entries.filter((e) => e.refId === `order_${orderId}`).length, 0);

  // 2. Add JazzCash channel sale & Easypaisa expense -> check digital wallet balances
  const jcSaleRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/channel-sales', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        channel: 'offline_dukaan',
        amount: 3500,
        paymentMethod: 'jazzcash',
        dateKey: today,
        note: 'Shop JazzCash',
      }),
    }),
    env
  );
  assert.equal(jcSaleRes.status, 201);

  const epExpRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'exp_ep_1',
        expense: {
          dateKey: today,
          category: 'petrol',
          amount: 500,
          paymentMethod: 'easypaisa',
          note: 'Rider petrol via EP',
        },
      }),
    }),
    env
  );
  assert.equal(epExpRes.status, 201);

  // 3. Staff Attendance + Peshgi + Pay Salary (auto-syncs Net Paid to Cashbook without double-counting Peshgi)
  const addStaffRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/staff-partners', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personName: 'Kamran Helper',
        role: 'staff',
        payType: 'fixed_salary',
        payCycle: 'daily',
        sharePercentOrSalary: 1000,
      }),
    }),
    env
  );
  assert.equal(addStaffRes.status, 201);
  const staffMember = ((await addStaffRes.json()) as { member: { id: string } }).member;

  const attRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/staff-attendance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personId: staffMember.id,
        personName: 'Kamran Helper',
        dateKey: today,
        status: 'present',
      }),
    }),
    env
  );
  assert.equal(attRes.status, 201);

  const peshgiRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/peshgi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personId: staffMember.id,
        personName: 'Kamran Helper',
        role: 'staff',
        amount: 400,
        paymentMethod: 'cash',
        dateKey: today,
        note: 'Mid-day Peshgi',
      }),
    }),
    env
  );
  assert.equal(peshgiRes.status, 201);

  const salRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/staff-salary-pay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personId: staffMember.id,
        personName: 'Kamran Helper',
        grossSalary: 1000,
        paymentMethod: 'jazzcash',
        dateKey: today,
        note: 'Daily salary',
      }),
    }),
    env
  );
  assert.equal(salRes.status, 201);
  const salBody = (await salRes.json()) as { peshgiDeducted: number; netCashPaid: number };
  assert.equal(salBody.peshgiDeducted, 400);
  assert.equal(salBody.netCashPaid, 600);

  // Verify Cashbook has peshgi (400 cash out) + salary net paid (600 folded to bank out) = exact 1000 total staff outflow!
  cbRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/cashbook?dateKey=${today}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  const cbWalletData = (await cbRes.json()) as {
    liveWallet: { totalBankBalance: number; gallaCashInHand: number };
  };
  // Legacy jazzcash/easypaisa normalize cleanly into the single Bank account:
  // Bank net = +3500 (sale) - 500 (expense) - 600 (salary net) = 2400
  assert.equal(cbWalletData.liveWallet.totalBankBalance, 2400);
  assert.equal(cbWalletData.liveWallet.gallaCashInHand, -400);

  // 4. Analytics returns channelComparison & itemWiseProfit
  const anaRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/analytics?start=${today}&end=${today}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(anaRes.status, 200);
  const anaBody = (await anaRes.json()) as {
    overview: {
      channelComparison: Array<{ channel: string; sales: number }>;
      itemWiseProfit: Array<{ name: string; revenue: number }>;
    };
  };
  assert.equal(anaBody.overview.channelComparison.length, 2);
  assert.ok(anaBody.overview.itemWiseProfit.length >= 1);
});

test('Tijori Workspace: Strict Bank-Only Capital (in/purchase/reinvest/out), 10% Allah Share + Sadqah (Cash & Bank), 2-Week Carry-Forward & Owner-Only Qarz', async () => {
  const { env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.211');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  const week1Date = '2026-12-11';
  const week2Date = '2026-12-18';

  // 1. Add active Partner (20% share)
  const addPartnerRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/staff-partners', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personName: 'Usman Partner',
        role: 'partner',
        payType: 'profit_share',
        sharePercentOrSalary: 20,
        status: 'active',
        partnerSlot: 'partner_1',
      }),
    }),
    env
  );
  assert.equal(addPartnerRes.status, 201);
  const partner = ((await addPartnerRes.json()) as { member: { id: string; personName: string } }).member;

  // 2. Capital Management is STRICTLY BANK-ONLY:
  //    Even if a caller passes paymentMethod: 'cash', the backend enforces 'bank' ->
  //    Fresh Investment (+50,000) updates Bank Balance = 50,000 & Total Invested Capital = 50,000 (Cash in Hand stays 0!)
  const capInRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/capital-transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personId: 'owner',
        personName: 'Me (Owner)',
        role: 'owner',
        txType: 'in',
        amount: 50000,
        paymentMethod: 'cash',
        dateKey: '2026-12-08',
        note: 'Starting Capital',
      }),
    }),
    env
  );
  assert.equal(capInRes.status, 201);
  const capInBody = (await capInRes.json()) as { transaction: { paymentMethod: string } };
  assert.equal(capInBody.transaction.paymentMethod, 'bank');

  // Attempting to withdraw MORE than invested capital (60,000 > 50,000) MUST fail with 400
  const capOutTooHigh = await handleApiRequest(
    new Request('https://tokra.test/api/admin/capital-transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personId: 'owner',
        personName: 'Me (Owner)',
        role: 'owner',
        txType: 'out',
        amount: 60000,
        paymentMethod: 'bank',
        dateKey: '2026-12-08',
      }),
    }),
    env
  );
  assert.equal(capOutTooHigh.status, 400);

  // Valid Capital Withdrawal (10,000 Bank) -> Capital = 40,000, Bank Balance = 40,000
  const capOutOk = await handleApiRequest(
    new Request('https://tokra.test/api/admin/capital-transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personId: 'owner',
        personName: 'Me (Owner)',
        role: 'owner',
        txType: 'out',
        amount: 10000,
        paymentMethod: 'bank',
        dateKey: '2026-12-09',
        note: 'Partial Capital Return',
      }),
    }),
    env
  );
  assert.equal(capOutOk.status, 201);

  // NEW: Buy / Spend from Investment (Rs 5,000 Weighing Scale, strictly Bank-only) ->
  //      Deducts ONLY from Invested Capital (40,000 -> 35,000) & Bank Balance (40,000 -> 35,000).
  //      NEVER touches Cash in Hand or Weekly Operating Profit!
  const capPurchaseRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/capital-transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personId: 'owner',
        personName: 'Me (Owner)',
        role: 'owner',
        txType: 'purchase',
        title: 'Digital Weighing Scale',
        amount: 5000,
        paymentMethod: 'bank',
        dateKey: '2026-12-09',
        note: 'Shop asset purchase',
      }),
    }),
    env
  );
  assert.equal(capPurchaseRes.status, 201);

  // 3. Add Owner Qarz (Personal Loan of Rs 15,000 placed in Personal Only so business cash stays exact)
  const addLoanRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/owner-loans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        lenderName: 'Uncle Tariq',
        totalAmount: 15000,
        depositMode: 'personal',
        dateKey: '2026-12-09',
        note: 'Personal borrowing',
      }),
    }),
    env
  );
  assert.equal(addLoanRes.status, 201);
  const ownerLoan = ((await addLoanRes.json()) as { loan: { id: string } }).loan;

  // 4. Week 1 Profit = Rs 30,000 (Offline cash sale Rs 30,000; Rs 5,000 capital purchase MUST NOT reduce operating profit!)
  //    Complete 100% Split: 10% Reserve (3,000) + 10% Allah's Share (3,000) + Partner 1 (20% = 6,000) + Partner 2 (20% = 6,000) + Owner (40% = 12,000) = 30,000
  const sale1Res = await handleApiRequest(
    new Request('https://tokra.test/api/admin/channel-sales', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        channel: 'offline_dukaan',
        amount: 30000,
        paymentMethod: 'cash',
        dateKey: week1Date,
        note: 'Week 1 Cash Sales',
      }),
    }),
    env
  );
  assert.equal(sale1Res.status, 201);

  // Partner withdraws Rs 10,000 mid-week (exceeding Rs 6,000 share by Rs 4,000!)
  const wdRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/partner-withdrawals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personId: partner.id,
        personName: partner.personName,
        role: 'partner',
        amount: 10000,
        paymentMethod: 'cash',
        dateKey: '2026-12-10',
        note: 'Mid-week personal withdrawal',
      }),
    }),
    env
  );
  assert.equal(wdRes.status, 201);

  // Check workspace BEFORE Week 1 settlement:
  // Cash in Hand = 30,000 (sale) - 10,000 (partner withdrawal) = 20,000
  // Bank Balance = 50,000 (in) - 10,000 (out) - 5,000 (purchase) = 35,000
  let wsRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/tijori-workspace?endDate=${week1Date}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(wsRes.status, 200);
  let ws = (await wsRes.json()) as {
    cashInHand: number;
    bankBalance: number;
    businessReserveFund: number;
    allahFundBalance: number;
    totalInvestedCapital: number;
    totalCapitalPurchases: number;
    fridayHisab: {
      split: {
        netProfit: number;
        investmentFundShare: number;
        allahFundShare: number;
      };
    };
    partnerAccounts: Array<{
      personId: string;
      role: string;
      previousCarryForward: number;
      weeklyProfitShare: number;
      withdrawalsThisWeek: number;
      netPayableThisWeek: number;
      nextCarryForwardIfUnpaid: number;
      currentRunningBalance: number;
    }>;
    ownerLoans: Array<{ id: string; repaidAmount: number; remainingBalance: number }>;
  };
  assert.equal(ws.cashInHand, 20000);
  assert.equal(ws.bankBalance, 35000);
  assert.equal(ws.totalInvestedCapital, 35000);
  assert.equal(ws.totalCapitalPurchases, 5000);
  assert.equal(ws.fridayHisab.split.netProfit, 30000);
  assert.equal(ws.fridayHisab.split.investmentFundShare, 3000);
  assert.equal(ws.fridayHisab.split.allahFundShare, 3000);
  const p1Before = ws.partnerAccounts.find((a) => a.personId === partner.id)!;
  assert.equal(p1Before.weeklyProfitShare, 6000);
  assert.equal(p1Before.withdrawalsThisWeek, 10000);
  assert.equal(p1Before.netPayableThisWeek, 0);
  assert.equal(p1Before.nextCarryForwardIfUnpaid, -4000);

  // Settle Week 1 Friday:
  // - Owner pays Rs 3,000 Qarz from Owner Profit Share (via Cash)
  // - Owner leaves remaining profit (12,000 - 3,000 = 9,000) in Running Account (carry_forward)
  const settle1Res = await handleApiRequest(
    new Request('https://tokra.test/api/admin/friday-hisab/settle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        periodEnd: week1Date,
        ownerQarzRepayment: 3000,
        ownerQarzLoanId: ownerLoan.id,
        ownerQarzPayMode: 'cash',
        payoutMethod: 'cash',
        partnerDispositions: {
          owner: 'carry_forward',
          [partner.id]: 'payout',
        },
        note: 'Week 1 Friday Settlement',
      }),
    }),
    env
  );
  assert.equal(settle1Res.status, 201);

  // Verify after Week 1 Settlement:
  // - 10% Reserve Fund = Rs 3,000 (transferred from Bank first since Bank has 35,000 >= 3,000, so Cash is untouched by reserve transfer!)
  // - 10% Allah's Share (Sadqah Fund) = Rs 3,000
  // - Partner 2 (Hafiz Akraam, 20%) paid Rs 6,000 Cash (UNTOUCHED by Owner Qarz!)
  // - Owner Qarz remaining = 15,000 - 3,000 = 12,000
  // - Cash in Hand = 20,000 - 3,000 (Qarz) - 6,000 (Partner 2 payout) - 0 (reserve funded from bank) = 11,000
  // - Bank Balance = 35,000 (reserve moved internally within bank buckets -> total bank stays 35,000)
  wsRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/tijori-workspace?endDate=${week1Date}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  ws = (await wsRes.json()) as typeof ws;
  assert.equal(ws.businessReserveFund, 3000);
  assert.equal(ws.allahFundBalance, 3000);
  assert.equal(ws.cashInHand, 11000);
  assert.equal(ws.bankBalance, 35000);
  assert.equal(ws.ownerLoans[0].repaidAmount, 3000);
  assert.equal(ws.ownerLoans[0].remainingBalance, 12000);
  const p1AfterW1 = ws.partnerAccounts.find((a) => a.personId === partner.id)!;
  assert.equal(p1AfterW1.currentRunningBalance, -4000);
  const p2AfterW1 = ws.partnerAccounts.find((a) => a.personId === 'partner_2')!;
  assert.equal(p2AfterW1.currentRunningBalance, 0);

  // 4b. Give / Distribute Sadqah from 10% Allah's Share Fund (Rs 1,000 Cash + Rs 500 Bank):
  //     Deducts from Allah's Share Fund (3,000 -> 1,500), Cash (11,000 -> 10,000), and Bank (35,000 -> 34,500)
  //     WITHOUT counting as an operating expense!
  const sadqahCashRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/allah-fund/give', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        amount: 1000,
        paymentMethod: 'cash',
        dateKey: '2026-12-12',
        note: 'Ration bag for family',
      }),
    }),
    env
  );
  assert.equal(sadqahCashRes.status, 201);

  const sadqahBankRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/allah-fund/give', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        amount: 500,
        paymentMethod: 'bank',
        dateKey: '2026-12-12',
        note: 'Charity transfer',
      }),
    }),
    env
  );
  assert.equal(sadqahBankRes.status, 201);

  // 5. Reinvest Profit into Capital: Owner reinvests Rs 5,000 from Profit Balance ->
  //    Total Invested Capital increases 35,000 -> 40,000, while Cash & Bank MUST NOT CHANGE (ZERO double-counting!)
  const reinvestRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/capital-transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personId: 'owner',
        personName: 'Me (Owner)',
        role: 'owner',
        txType: 'reinvest',
        amount: 5000,
        paymentMethod: 'bank',
        dateKey: '2026-12-12',
        note: 'Reinvest Week 1 Profit',
      }),
    }),
    env
  );
  assert.equal(reinvestRes.status, 201);

  // 6. Week 2 Profit = Rs 35,000 (Sadqah given on 2026-12-12 MUST NOT reduce Week 2 profit!) ->
  //    Partner (20%) = Rs 7,000 + (-Rs 4,000 carry-forward) = Rs 3,000 net payable!
  const sale2Res = await handleApiRequest(
    new Request('https://tokra.test/api/admin/channel-sales', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        channel: 'offline_dukaan',
        amount: 35000,
        paymentMethod: 'cash',
        dateKey: week2Date,
        note: 'Week 2 Cash Sales',
      }),
    }),
    env
  );
  assert.equal(sale2Res.status, 201);

  wsRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/tijori-workspace?endDate=${week2Date}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  ws = (await wsRes.json()) as typeof ws;
  // Capital grew to 40,000; Allah Fund = 1,500;
  // Cash = 10,000 (after Rs 1,000 cash Sadqah) + 35,000 (Week 2 sales) = 45,000;
  // Bank = 34,500 (after Rs 500 bank Sadqah — zero double-count from reinvest!)
  // Week 2 Net Profit = EXACTLY 35,000 (Sadqah did not reduce operating profit!)
  assert.equal(ws.totalInvestedCapital, 40000);
  assert.equal(ws.allahFundBalance, 1500);
  assert.equal(ws.cashInHand, 45000);
  assert.equal(ws.bankBalance, 34500);
  assert.equal(ws.fridayHisab.split.netProfit, 35000);
  assert.equal(ws.fridayHisab.split.allahFundShare, 3500);

  const p1Week2 = ws.partnerAccounts.find((a) => a.personId === partner.id)!;
  assert.equal(p1Week2.previousCarryForward, -4000);
  assert.equal(p1Week2.weeklyProfitShare, 7000);
  assert.equal(p1Week2.netPayableThisWeek, 3000);
});

test('Worker enforces central security headers on every response and serves /robots.txt & /llms.txt as text/plain', async () => {
  const { default: worker } = await import('./worker');
  const { env } = createTestContext();
  const mockAssets = {
    async fetch(req: Request): Promise<Response> {
      const u = new URL(req.url);
      if (u.pathname === '/') {
        return new Response('<!doctype html><html><body>Tokra</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
      return new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    },
  };
  const workerEnv = { ...env, ASSETS: mockAssets };

  const htmlRes = await worker.fetch(new Request('https://tokra.arifwala.workers.dev/'), workerEnv);
  assert.equal(htmlRes.status, 200);
  assert.ok((htmlRes.headers.get('Strict-Transport-Security') || '').includes('max-age='));
  assert.equal(htmlRes.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(htmlRes.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(htmlRes.headers.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
  assert.ok((htmlRes.headers.get('Permissions-Policy') || '').includes('camera=()'));
  assert.ok((htmlRes.headers.get('Content-Security-Policy') || '').includes("frame-ancestors 'none'"));

  const apiRes = await worker.fetch(new Request('https://tokra.arifwala.workers.dev/api/products'), workerEnv);
  assert.equal(apiRes.status, 200);
  assert.equal(apiRes.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(apiRes.headers.get('X-Content-Type-Options'), 'nosniff');

  const robotsRes = await worker.fetch(new Request('https://tokra.arifwala.workers.dev/robots.txt'), workerEnv);
  assert.equal(robotsRes.status, 200);
  assert.match(robotsRes.headers.get('Content-Type') || '', /^text\/plain/i);
  const robotsText = await robotsRes.text();
  assert.ok(robotsText.includes('User-agent: *'));
  assert.ok(robotsText.includes('Disallow: /admin'));

  const llmsRes = await worker.fetch(new Request('https://tokra.arifwala.workers.dev/llms.txt'), workerEnv);
  assert.equal(llmsRes.status, 200);
  assert.match(llmsRes.headers.get('Content-Type') || '', /^text\/plain/i);
  const llmsText = await llmsRes.text();
  assert.ok(llmsText.includes('Tokra'));
  assert.ok(llmsText.includes('Arifwala'));
});

test('Security Hardening: auth status omits admin username, production locks SESSION_SECRET & setup-admin, 12-char admin passwords, real logout revocation & token_version invalidation', async () => {
  const { env: baseEnv } = createTestContext();
  const statusRes = await handleApiRequest(new Request('https://tokra.test/api/auth/status'), baseEnv);
  assert.equal(statusRes.status, 200);
  const statusJson = (await statusRes.json()) as Record<string, unknown>;
  assert.equal('defaultUsername' in statusJson, false);

  const { env: noSecretProdEnv } = createTestContext({
    ENVIRONMENT: 'production',
    SESSION_SECRET: '',
  });
  const prodNoSecretLogin = await loginAs(
    noSecretProdEnv,
    'admintokra',
    'StrongAdminPassword123!',
    '198.51.100.200'
  );
  assert.equal(prodNoSecretLogin.status, 503);

  const { env: freshProdEnv } = createTestContext({
    ENVIRONMENT: 'production',
    ADMIN_PASSWORD: '',
    SETUP_SECRET: '',
    SESSION_SECRET: 'prod-session-secret-0123456789abcdef',
  });
  const blockedSetupRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/setup-admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.201' },
      body: JSON.stringify({ username: 'owneradmin', password: 'VeryStrongPassword123!' }),
    }),
    freshProdEnv
  );
  assert.equal(blockedSetupRes.status, 403);

  const prodWithSetupSecret: WorkerEnv = { ...freshProdEnv, SETUP_SECRET: 'OWNER-SETUP-KEY-999' };
  const wrongSecretRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/setup-admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.202' },
      body: JSON.stringify({
        username: 'owneradmin',
        password: 'VeryStrongPassword123!',
        setupSecret: 'WRONG-SECRET',
      }),
    }),
    prodWithSetupSecret
  );
  assert.equal(wrongSecretRes.status, 403);

  const shortPwdSetupRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/setup-admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.203' },
      body: JSON.stringify({
        username: 'owneradmin',
        password: 'Short123',
        setupSecret: 'OWNER-SETUP-KEY-999',
      }),
    }),
    prodWithSetupSecret
  );
  assert.equal(shortPwdSetupRes.status, 400);

  const okSetupRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/setup-admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.204' },
      body: JSON.stringify({
        username: 'owneradmin',
        password: 'VeryStrongPassword123!',
        setupSecret: 'OWNER-SETUP-KEY-999',
      }),
    }),
    prodWithSetupSecret
  );
  assert.equal(okSetupRes.status, 200);
  const setupData = (await okSetupRes.json()) as { token: string };

  const logoutRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${setupData.token}` },
    }),
    prodWithSetupSecret
  );
  assert.equal(logoutRes.status, 200);

  const afterLogoutMe = await handleApiRequest(
    new Request('https://tokra.test/api/auth/me', {
      headers: { Authorization: `Bearer ${setupData.token}` },
    }),
    prodWithSetupSecret
  );
  assert.equal(afterLogoutMe.status, 401);

  const loginA = await loginAs(prodWithSetupSecret, 'owneradmin', 'VeryStrongPassword123!', '198.51.100.205');
  const loginB = await loginAs(prodWithSetupSecret, 'owneradmin', 'VeryStrongPassword123!', '198.51.100.206');
  assert.equal(loginA.status, 200);
  assert.equal(loginB.status, 200);
  const tokenA = loginA.data.token!;
  const tokenB = loginB.data.token!;

  const weakChangeRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/account', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        currentPassword: 'VeryStrongPassword123!',
        newPassword: 'shortpass',
      }),
    }),
    prodWithSetupSecret
  );
  assert.equal(weakChangeRes.status, 400);

  const strongChangeRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/account', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        currentPassword: 'VeryStrongPassword123!',
        newPassword: 'BrandNewStrongPassword99!',
      }),
    }),
    prodWithSetupSecret
  );
  assert.equal(strongChangeRes.status, 200);
  const changeJson = (await strongChangeRes.json()) as { token: string };

  const staleSessionRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/audit-log', {
      headers: { Authorization: `Bearer ${tokenB}` },
    }),
    prodWithSetupSecret
  );
  assert.equal(staleSessionRes.status, 401);

  const freshSessionRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/audit-log', {
      headers: { Authorization: `Bearer ${changeJson.token}` },
    }),
    prodWithSetupSecret
  );
  assert.equal(freshSessionRes.status, 200);
});

test('HTTPS-only product images, optional Turnstile hook, product stock_qty lifecycle, refunds & admin audit log', async () => {
  const { env } = createTestContext();
  const today = getTodayDateKey();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.210');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;
  const adminHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` };

  const httpImgRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/products/tomato', {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({
        nameEn: 'Tomato',
        nameUr: 'Tomato',
        category: 'everyday',
        pricePerUnit: 140,
        unit: 'kg',
        inStock: true,
        showOnHome: true,
        imageUrl: 'http://insecure.example.com/tomato.jpg',
        sortOrder: 1,
        stockQty: 2,
      }),
    }),
    env
  );
  assert.equal(httpImgRes.status, 400);

  const httpsImgRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/products/tomato', {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({
        nameEn: 'Tomato',
        nameUr: '',
        category: 'everyday',
        pricePerUnit: 140,
        unit: 'kg',
        inStock: true,
        showOnHome: true,
        imageUrl: 'https://cdn.example.com/tomato.webp',
        sortOrder: 1,
        stockQty: 2,
      }),
    }),
    env
  );
  assert.equal(httpsImgRes.status, 200);

  const turnstileEnv: WorkerEnv = { ...env, TURNSTILE_SECRET_KEY: 'test-turnstile-secret' };
  const blockedTurnstileOrder = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.211' },
      body: JSON.stringify(makeOrderPayload({ id: 'ord_TurnstileBlocked0001', customerPhone: '03097776651' })),
    }),
    turnstileEnv
  );
  assert.equal(blockedTurnstileOrder.status, 400);

  const oversellRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.212' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_OversellReject00001',
          customerPhone: '03097776652',
          items: [
            {
              productId: 'tomato',
              nameEn: 'Tomato',
              nameUr: 'Tomato',
              unit: 'kg',
              qty: 3,
              pricePerUnit: 140,
              lineTotal: 420,
            },
          ],
        })
      ),
    }),
    env
  );
  assert.equal(oversellRes.status, 400);

  const exactStockOrderRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.213' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_ExactStockOrder0001',
          orderNumber: 'TK-STK-001',
          customerPhone: '03097776653',
          items: [
            {
              productId: 'tomato',
              nameEn: 'Tomato',
              nameUr: 'Tomato',
              unit: 'kg',
              qty: 2,
              pricePerUnit: 140,
              lineTotal: 280,
            },
          ],
        })
      ),
    }),
    env
  );
  assert.equal(exactStockOrderRes.status, 201);

  const prodAfterOrder = await handleApiRequest(new Request('https://tokra.test/api/products'), env);
  const prodJson1 = (await prodAfterOrder.json()) as {
    products: Array<{ id: string; stockQty?: number | null; inStock: boolean }>;
  };
  const tomato1 = prodJson1.products.find((p) => p.id === 'tomato')!;
  assert.equal(tomato1.stockQty, 0);
  assert.equal(tomato1.inStock, false);

  const cancelRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/orders/ord_ExactStockOrder0001', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'cancelled' }),
    }),
    env
  );
  assert.equal(cancelRes.status, 200);

  const prodAfterCancel = await handleApiRequest(new Request('https://tokra.test/api/products'), env);
  const prodJson2 = (await prodAfterCancel.json()) as {
    products: Array<{ id: string; stockQty?: number | null; inStock: boolean }>;
  };
  const tomato2 = prodJson2.products.find((p) => p.id === 'tomato')!;
  assert.equal(tomato2.stockQty, 2);
  assert.equal(tomato2.inStock, true);

  await handleApiRequest(
    new Request('https://tokra.test/api/admin/channel-sales', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ channel: 'offline_dukaan', amount: 5000, paymentMethod: 'cash', dateKey: today }),
    }),
    env
  );
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/credits/cc_refund_cust_1', {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({
        customerName: 'Nadeem Buyer',
        customerPhone: '03005551234',
        channel: 'offline_dukaan',
        amountDue: 1000,
        amountPaid: 0,
        balance: 1000,
        note: 'Counter udhaar',
        dateKey: today,
      }),
    }),
    env
  );

  const cashRefundRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/refunds', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        customerName: 'Ali Raza',
        customerPhone: '03001234567',
        amount: 300,
        refundMode: 'cash',
        reason: 'Damaged tomatoes',
        dateKey: today,
      }),
    }),
    env
  );
  assert.equal(cashRefundRes.status, 201);
  const cashRefundJson = (await cashRefundRes.json()) as { refund: { id: string } };

  const creditRefundRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/refunds', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        customerName: 'Nadeem Buyer',
        customerPhone: '03005551234',
        amount: 400,
        refundMode: 'customer_credit',
        reason: 'Returned onions',
        dateKey: today,
      }),
    }),
    env
  );
  assert.equal(creditRefundRes.status, 201);

  const creditsAfterRefund = await handleApiRequest(
    new Request('https://tokra.test/api/admin/credits', { headers: adminHeaders }),
    env
  );
  const creditsJson = (await creditsAfterRefund.json()) as {
    credits: Array<{ id: string; balance: number }>;
  };
  assert.equal(creditsJson.credits.find((c) => c.id === 'cc_refund_cust_1')?.balance, 600);

  const refundsListRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/refunds', { headers: adminHeaders }),
    env
  );
  assert.equal(refundsListRes.status, 200);
  const refundsListJson = (await refundsListRes.json()) as { refunds: Array<{ id: string }> };
  assert.equal(refundsListJson.refunds.length, 2);

  const delRefundRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/refunds/${encodeURIComponent(cashRefundJson.refund.id)}`, {
      method: 'DELETE',
      headers: adminHeaders,
    }),
    env
  );
  assert.equal(delRefundRes.status, 200);

  const unauthAudit = await handleApiRequest(new Request('https://tokra.test/api/admin/audit-log'), env);
  assert.equal(unauthAudit.status, 401);

  const auditRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/audit-log?limit=50', { headers: adminHeaders }),
    env
  );
  assert.equal(auditRes.status, 200);
  const auditJson = (await auditRes.json()) as {
    logs: Array<{ action: string; entityType: string; actorRole: string }>;
  };
  assert.ok(auditJson.logs.length >= 4);
  assert.ok(auditJson.logs.some((e) => e.entityType === 'product'));
  assert.ok(auditJson.logs.some((e) => e.entityType === 'order'));
  assert.ok(auditJson.logs.some((e) => e.entityType === 'refund' && e.action === 'refund_create'));
  assert.ok(auditJson.logs.some((e) => e.entityType === 'refund' && e.action === 'refund_delete'));
});

test('Forgot Password Smart Routing: forgot-change-password, phone->Brevo OTP reset (username+password), and change-password', async () => {
  const { env } = createTestContext({
    BREVO_API_KEY: 'test-brevo-key',
    BREVO_FROM_EMAIL: 'noreply@tokra.pk',
    BREVO_FROM_NAME: 'Tokra Fresh',
  });

  // 1. Register a customer
  const regRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.150' },
      body: JSON.stringify({
        name: 'Ayesha Khan',
        username: 'ayesha_k',
        email: 'ayesha@example.com',
        phone: '03001112233',
        password: 'OldPassword1!',
      }),
    }),
    env
  );
  assert.equal(regRes.status, 201);
  const regJson = (await regRes.json()) as { token: string };

  // 2. Non-enumeration: submitting the admin username on public forgot-change-password
  //    must NEVER disclose routeToAdmin or look up admin_credentials
  const emptyPwOracleRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/forgot-change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.151' },
      body: JSON.stringify({ username: 'admintokra' }),
    }),
    env
  );
  assert.equal(emptyPwOracleRes.status, 400);
  const emptyPwOracleJson = (await emptyPwOracleRes.json()) as { routeToAdmin?: boolean };
  assert.notEqual(emptyPwOracleJson.routeToAdmin, true);

  const adminRouteRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/forgot-change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.151' },
      body: JSON.stringify({
        username: 'admintokra',
        oldPassword: 'OldPassword1!',
        newPassword: 'NewPassword2!',
      }),
    }),
    env
  );
  assert.equal(adminRouteRes.status, 401);
  const adminRouteJson = (await adminRouteRes.json()) as { error?: string; routeToAdmin?: boolean };
  assert.notEqual(adminRouteJson.routeToAdmin, true);
  assert.equal(adminRouteJson.error, 'Invalid username or old password.');

  const unknownUserRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/forgot-change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.152' },
      body: JSON.stringify({
        username: 'nonexistent_user_xyz',
        oldPassword: 'OldPassword1!',
        newPassword: 'NewPassword2!',
      }),
    }),
    env
  );
  assert.equal(unknownUserRes.status, 401);
  const unknownJson = (await unknownUserRes.json()) as { routeToAdmin?: boolean };
  assert.notEqual(unknownJson.routeToAdmin, true);

  // 3. Customer changes password using old password
  const changeOkRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/forgot-change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.153' },
      body: JSON.stringify({
        username: 'ayesha_k',
        oldPassword: 'OldPassword1!',
        newPassword: 'ChangedPassword2!',
      }),
    }),
    env
  );
  assert.equal(changeOkRes.status, 200);

  // 4. Old token is invalidated (token_version incremented); new login works
  const meWithOldToken = await handleApiRequest(
    new Request('https://tokra.test/api/auth/me', {
      headers: { Authorization: `Bearer ${regJson.token}` },
    }),
    env
  );
  assert.equal(meWithOldToken.status, 401);

  const loginAfterChange = await loginAs(env, 'ayesha_k', 'ChangedPassword2!', '198.51.100.154');
  assert.equal(loginAfterChange.status, 200);

  // 5. Authenticated /api/customer/change-password
  const custChangeRes = await handleApiRequest(
    new Request('https://tokra.test/api/customer/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginAfterChange.data.token}`,
        'cf-connecting-ip': '198.51.100.155',
      },
      body: JSON.stringify({
        currentPassword: 'ChangedPassword2!',
        newPassword: 'ProfileChanged3!',
      }),
    }),
    env
  );
  assert.equal(custChangeRes.status, 200);

  // 6. Legacy single-factor recovery rejected (400); explicit email+phone recovery -> Brevo OTP -> reset both username and password
  let capturedOtp = '';
  let capturedToEmail = '';
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const targetUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (targetUrl === 'https://api.brevo.com/v3/smtp/email' && init?.body) {
      const payload = JSON.parse(String(init.body)) as { to: Array<{ email: string }>; htmlContent: string };
      capturedToEmail = payload.to?.[0]?.email || '';
      const match = payload.htmlContent.match(/\b(\d{6})\b/);
      if (match) capturedOtp = match[1];
      return new Response(JSON.stringify({ messageId: 'msg_test_123' }), { status: 201 });
    }
    return origFetch(input, init);
  }) as typeof fetch;

  try {
    const legacyRes = await handleApiRequest(
      new Request('https://tokra.test/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.156' },
        body: JSON.stringify({ phone: '0300-1112233' }),
      }),
      env
    );
    assert.equal(legacyRes.status, 400);

    const forgotRes = await handleApiRequest(
      new Request('https://tokra.test/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.156' },
        body: JSON.stringify({ mode: 'email_phone', email: 'ayesha@example.com', phone: '0300-1112233' }),
      }),
      env
    );
    assert.equal(forgotRes.status, 200);
    assert.equal(capturedToEmail, 'ayesha@example.com');
    assert.match(capturedOtp, /^\d{6}$/);

    const resetRes = await handleApiRequest(
      new Request('https://tokra.test/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.157' },
        body: JSON.stringify({
          mode: 'email_phone',
          email: 'ayesha@example.com',
          phone: '03001112233',
          otp: capturedOtp,
          newUsername: 'ayesha_new',
          newPassword: 'OtpResetPassword4!',
        }),
      }),
      env
    );
    assert.equal(resetRes.status, 200);

    // Old username no longer logs in; new username + new password succeeds
    const oldUserLogin = await loginAs(env, 'ayesha_k', 'OtpResetPassword4!', '198.51.100.158');
    assert.equal(oldUserLogin.status, 401);
    const newUserLogin = await loginAs(env, 'ayesha_new', 'OtpResetPassword4!', '198.51.100.159');
    assert.equal(newUserLogin.status, 200);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Monthly Sequential Order Numbers (TK-MMDD-XXXX) increment across days and reset on new month', async () => {
  const { env } = createTestContext();
  // Ensure schema tables exist
  await handleApiRequest(new Request('https://tokra.test/api/products'), env);

  const dec23 = new Date('2026-12-23T10:00:00+05:00');
  const dec24 = new Date('2026-12-24T10:00:00+05:00');
  const jan01 = new Date('2027-01-01T10:00:00+05:00');

  const n1 = await allocateMonthlyOrderNumber(env.DB, dec23);
  const n2 = await allocateMonthlyOrderNumber(env.DB, dec23);
  const n3 = await allocateMonthlyOrderNumber(env.DB, dec24);
  const n4 = await allocateMonthlyOrderNumber(env.DB, jan01);

  assert.equal(n1, 'TK-1223-0001');
  assert.equal(n2, 'TK-1223-0002');
  assert.equal(n3, 'TK-1224-0003');
  assert.equal(n4, 'TK-0101-0001');
});

test('Phase 2 fixes: staff 0-day salary = 0, item profit flags estimated cost, SVG blocked, resolveClientIp trusts only cf-connecting-ip', () => {
  // 1. Staff 0 present days -> 0 salary
  const zeroSalary = calculateStaffEarnedSummary({
    payCycle: 'monthly',
    salaryRate: 30000,
    presentDays: 0,
    halfDays: 0,
    totalPeshgiTaken: 0,
    salaryAlreadyPaid: 0,
  });
  assert.equal(zeroSalary.earnedSalary, 0);

  // 2. Item profit uses OrderItem.costPrice snapshot and flags missing cost as estimated
  const profitRows = computeItemWiseProfit({
    orderItemLists: [
      [
        {
          productId: 'prod_snap',
          nameEn: 'Snap Tomato',
          unit: 'kg',
          quantity: 2,
          pricePerUnit: 100,
          costPrice: 60,
          lineTotal: 200,
        },
        {
          productId: 'prod_est',
          nameEn: 'Est Onion',
          unit: 'kg',
          quantity: 1,
          pricePerUnit: 100,
          lineTotal: 100,
        },
      ],
    ],
    purchases: [],
  });
  const snapRow = profitRows.find((r) => r.name === 'Snap Tomato');
  const estRow = profitRows.find((r) => r.name === 'Est Onion');
  assert.equal(snapRow?.costSource, 'order_snapshot');
  assert.equal(snapRow?.isEstimatedCost, false);
  assert.equal(snapRow?.netProfit, 80);
  assert.equal(estRow?.costSource, 'estimated');
  assert.equal(estRow?.isEstimatedCost, true);

  // 3. isSafeImageUrl blocks SVG data URLs and .svg links
  assert.equal(isSafeImageUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeImageUrl('https://cdn.example.com/icon.svg'), false);
  assert.equal(isSafeImageUrl('data:image/png;base64,iVBORw0KGgo='), true);

  // 4. resolveClientIp ignores spoofed headers
  const spoofedReq = new Request('https://tokra.test/api/login', {
    headers: {
      'x-forwarded-for': '1.2.3.4',
      'true-client-ip': '5.6.7.8',
      'x-real-ip': '9.10.11.12',
    },
  });
  assert.equal(resolveClientIp(spoofedReq), '127.0.0.1');

  // 5. Separate walk-in ledgers with the same name never merge when using unique walkin_ IDs
  const walkInGroups = groupCustomerUdhaarKhatas([
    {
      id: 'cc_w1',
      customerName: 'Walk-in Customer',
      customerPhone: 'walkin_abc123',
      amountDue: 500,
      amountPaid: 0,
      balance: 500,
      note: 'First walk-in',
      dateKey: '2026-12-23',
    },
    {
      id: 'cc_w2',
      customerName: 'Walk-in Customer',
      customerPhone: 'walkin_def456',
      amountDue: 300,
      amountPaid: 0,
      balance: 300,
      note: 'Second walk-in',
      dateKey: '2026-12-23',
    },
  ]);
  assert.equal(walkInGroups.length, 2);
});

test('GET /api/products strips inline base64 images to /api/products/:id/image and PUT preserves stored image', async () => {
  const { env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.180');
  assert.equal(adminLogin.status, 200);
  const adminHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminLogin.data.token}`,
  };

  // 1x1 transparent PNG
  const tinyPngDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  const putRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/products/prod_b64_img', {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({
        nameEn: 'Fresh Spinach',
        nameUr: 'پالک',
        category: 'everyday',
        pricePerUnit: 80,
        unit: 'kg',
        inStock: true,
        imageUrl: tinyPngDataUrl,
        sortOrder: 1,
      }),
    }),
    env
  );
  assert.equal(putRes.status, 200);

  // Public list JSON returns proxy URL instead of raw base64 blob
  const listRes = await handleApiRequest(new Request('https://tokra.test/api/products?fresh=1'), env);
  assert.equal(listRes.status, 200);
  const listJson = (await listRes.json()) as { products: Array<{ id: string; imageUrl: string }> };
  const spinach = listJson.products.find((p) => p.id === 'prod_b64_img');
  assert.ok(spinach);
  assert.match(spinach.imageUrl, /^\/api\/products\/prod_b64_img\/image\?v=[a-f0-9]{12}$/);

  // Binary image endpoint serves decoded PNG with cache headers
  const imgRes = await handleApiRequest(new Request(`https://tokra.test${spinach.imageUrl}`), env);
  assert.equal(imgRes.status, 200);
  assert.equal(imgRes.headers.get('Content-Type'), 'image/png');
  assert.ok((imgRes.headers.get('Cache-Control') || '').includes('max-age=86400'));
  const bytes = new Uint8Array(await imgRes.arrayBuffer());
  assert.equal(bytes[0], 0x89); // PNG magic byte

  // Updating product price while passing back the proxy image URL preserves stored base64 data
  const updateRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/products/prod_b64_img', {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({
        nameEn: 'Fresh Spinach',
        nameUr: 'پالک',
        category: 'everyday',
        pricePerUnit: 90,
        unit: 'kg',
        inStock: true,
        imageUrl: spinach.imageUrl,
        sortOrder: 1,
      }),
    }),
    env
  );
  assert.equal(updateRes.status, 200);

  const imgAfterUpdate = await handleApiRequest(new Request(`https://tokra.test${spinach.imageUrl}`), env);
  assert.equal(imgAfterUpdate.status, 200);
});

test('3-Option Recovery Flow: custom admin routing, exact username+phone & email+phone matching, phone normalization, and Brevo diagnostics', async () => {
  const { sqliteDb, env } = createTestContext();
  env.BREVO_API_KEY = '  xkeysib-secret-test-key-999  ';
  env.BREVO_FROM_EMAIL = '  noreply@tokra.pk  ';
  env.BREVO_FROM_NAME = '  Tokra Fresh  ';

  // 1. Register a customer with formatted +92 phone (must normalize to 03XXXXXXXXX)
  const regRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.70' },
      body: JSON.stringify({
        name: 'Fatima Khan',
        username: 'fatima_k',
        phone: '+92 301-8887766',
        email: 'Fatima.Khan@example.com',
        password: 'OldPassword!123',
      }),
    }),
    env
  );
  assert.equal(regRes.status, 201);
  const storedCust = sqliteDb
    .prepare('SELECT phone, email, username FROM customers WHERE username = ?')
    .get('fatima_k') as { phone: string; email: string; username: string };
  assert.equal(storedCust.phone, '03018887766');
  assert.equal(storedCust.email, 'fatima.khan@example.com');

  // 2. Option 1: Custom admin username does NOT enumerate or leak routeToAdmin
  sqliteDb
    .prepare(
      `INSERT OR REPLACE INTO admin_credentials (id, username, email, password_hash, recovery_codes_json, token_version, updated_at, created_at)
       VALUES ('primary', 'zaid_boss_admin', 'zaid_boss_admin', 'hash', '[]', 1, datetime('now'), datetime('now'))`
    )
    .run();
  const adminRouteRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/forgot-change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.71' },
      body: JSON.stringify({
        username: 'ZAID_BOSS_ADMIN',
        oldPassword: 'OldPassword!1',
        newPassword: 'NewPassword!2',
      }),
    }),
    env
  );
  assert.equal(adminRouteRes.status, 401);
  const adminRouteBody = (await adminRouteRes.json()) as { error?: string; routeToAdmin?: boolean };
  assert.notEqual(adminRouteBody.routeToAdmin, true);
  assert.equal(adminRouteBody.error, 'Invalid username or old password.');

  // Intercept globalThis.fetch and console.error for Brevo verification
  const origFetch = globalThis.fetch;
  const origConsoleError = console.error;
  const brevoCalls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
  const errorLogs: string[] = [];
  let nextBrevoStatus = 201;
  let nextBrevoBody = JSON.stringify({ messageId: '<msg-1@brevo>' });

  console.error = (...args: unknown[]) => {
    errorLogs.push(args.map((a) => String(a)).join(' '));
  };
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const hdrs: Record<string, string> = {};
    if (init?.headers) {
      new Headers(init.headers).forEach((v, k) => {
        hdrs[k.toLowerCase()] = v;
      });
    }
    const bodyObj = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    brevoCalls.push({ url, headers: hdrs, body: bodyObj });
    return new Response(nextBrevoBody, { status: nextBrevoStatus });
  }) as typeof fetch;

  try {
    // 3. Option 2 (username + phone): mismatch must NOT send Brevo email & still return generic 200
    const mismatchOpt2 = await handleApiRequest(
      new Request('https://tokra.test/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.72' },
        body: JSON.stringify({
          mode: 'username_phone',
          username: 'fatima_k',
          phone: '03000000001',
        }),
      }),
      env
    );
    assert.equal(mismatchOpt2.status, 200);
    assert.equal(brevoCalls.length, 0);

    // 4. Option 2 exact match with 0092 normalized phone sends Brevo OTP with trimmed headers/sender
    const matchOpt2 = await handleApiRequest(
      new Request('https://tokra.test/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.73' },
        body: JSON.stringify({
          mode: 'username_phone',
          username: 'FATIMA_K',
          phone: '00923018887766',
        }),
      }),
      env
    );
    assert.equal(matchOpt2.status, 200);
    assert.equal(brevoCalls.length, 1);
    assert.equal(brevoCalls[0].url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(brevoCalls[0].headers['api-key'], 'xkeysib-secret-test-key-999');
    assert.equal(brevoCalls[0].headers['content-type'], 'application/json');
    assert.deepEqual(brevoCalls[0].body.sender, { name: 'Tokra Fresh', email: 'noreply@tokra.pk' });
    assert.deepEqual(brevoCalls[0].body.to, [{ email: 'fatima.khan@example.com' }]);
    assert.equal(typeof brevoCalls[0].body.subject, 'string');
    assert.equal(typeof brevoCalls[0].body.htmlContent, 'string');
    assert.equal(typeof brevoCalls[0].body.textContent, 'string');

    const otp2Match = String(brevoCalls[0].body.textContent).match(/\b(\d{6})\b/);
    assert.ok(otp2Match);
    const otp2 = otp2Match[1];

    const resetOpt2 = await handleApiRequest(
      new Request('https://tokra.test/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.73' },
        body: JSON.stringify({
          mode: 'username_phone',
          username: 'fatima_k',
          phone: '+92 301 8887766',
          otp: otp2,
          newPassword: 'ResetPassword!456',
        }),
      }),
      env
    );
    assert.equal(resetOpt2.status, 200);

    const loginAfterOpt2 = await loginAs(env, 'fatima_k', 'ResetPassword!456', '198.51.100.73');
    assert.equal(loginAfterOpt2.status, 200);

    // 5. Option 3 (email + phone): mismatch must NOT send Brevo email
    const mismatchOpt3 = await handleApiRequest(
      new Request('https://tokra.test/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.74' },
        body: JSON.stringify({
          mode: 'email_phone',
          email: 'wrong@example.com',
          phone: '03018887766',
        }),
      }),
      env
    );
    assert.equal(mismatchOpt3.status, 200);
    assert.equal(brevoCalls.length, 1);

    // 6. Option 3 exact match sends Brevo OTP and allows resetting BOTH username and password
    const matchOpt3 = await handleApiRequest(
      new Request('https://tokra.test/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.75' },
        body: JSON.stringify({
          mode: 'email_phone',
          email: 'FATIMA.KHAN@EXAMPLE.COM',
          phone: '923018887766',
        }),
      }),
      env
    );
    assert.equal(matchOpt3.status, 200);
    assert.equal(brevoCalls.length, 2);

    const otp3Match = String(brevoCalls[1].body.textContent).match(/\b(\d{6})\b/);
    assert.ok(otp3Match);
    const otp3 = otp3Match[1];

    const resetOpt3 = await handleApiRequest(
      new Request('https://tokra.test/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.75' },
        body: JSON.stringify({
          mode: 'email_phone',
          email: 'fatima.khan@example.com',
          phone: '+923018887766',
          otp: otp3,
          newUsername: 'fatima_new',
          newPassword: 'FinalPassword!789',
        }),
      }),
      env
    );
    assert.equal(resetOpt3.status, 200);

    const loginNewUser = await loginAs(env, 'fatima_new', 'FinalPassword!789', '198.51.100.75');
    assert.equal(loginNewUser.status, 200);

    // 7. Brevo non-2xx logs status + error body cleanly WITHOUT leaking API key or OTP
    errorLogs.length = 0;
    nextBrevoStatus = 401;
    nextBrevoBody = JSON.stringify({ code: 'unauthorized', message: 'Key not found' });
    const failBrevoRes = await handleApiRequest(
      new Request('https://tokra.test/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.76' },
        body: JSON.stringify({
          mode: 'username_phone',
          username: 'fatima_new',
          phone: '03018887766',
        }),
      }),
      env
    );
    assert.equal(failBrevoRes.status, 200);
    const failOtp = String(brevoCalls[2].body.textContent).match(/\b(\d{6})\b/)?.[1] || '';
    const joinedLogs = errorLogs.join('\n');
    assert.ok(joinedLogs.includes('401'), 'Expected Brevo HTTP status 401 in console.error diagnostic');
    assert.ok(joinedLogs.includes('unauthorized'), 'Expected Brevo response body in console.error diagnostic');
    assert.equal(joinedLogs.includes('xkeysib-secret-test-key-999'), false, 'Must never log Brevo API key');
    if (failOtp) {
      assert.equal(joinedLogs.includes(failOtp), false, 'Must never log raw OTP value');
    }
  } finally {
    globalThis.fetch = origFetch;
    console.error = origConsoleError;
  }
});

test('Phase 3 Checkout & Guest Tracking: Arifwala geofence, minimum order amount, POST /api/orders/track (active+archived), and archived customer history', async () => {
  const { sqliteDb, env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.80');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  // 1. Out-of-area GPS coordinates (Lahore) must be rejected with 400
  const outsideRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.81' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_OutsideArifwala00001',
          lat: 31.5204,
          lng: 74.3587,
        })
      ),
    }),
    env
  );
  assert.equal(outsideRes.status, 400);
  const outsideErr = (await outsideRes.json()) as { error?: string };
  assert.match(outsideErr.error || '', /Arifwala/i);

  // 2. Minimum order amount configured by Admin blocks sub-minimum orders
  const setMinRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        businessNameEn: 'Tokra',
        whatsappNumber: '923001234567',
        deliveryFee: 50,
        standardDeliveryFee: 50,
        freeDeliveryAbove: 1500,
        minimumOrderAmount: 300,
        urgentDeliveryFee: 100,
      }),
    }),
    env
  );
  assert.equal(setMinRes.status, 200);

  const subMinRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.82' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_SubMinimumOrder00001',
          customerPhone: '+92 302-4445566',
        })
      ),
    }),
    env
  );
  assert.equal(subMinRes.status, 400);
  const subMinErr = (await subMinRes.json()) as { error?: string };
  assert.match(subMinErr.error || '', /Minimum order amount/i);

  // 3. Order >= Rs 300 succeeds and is trackable via POST /api/orders/track using +92 phone format
  const validRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.83' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_TrackableOrder000001',
          customerPhone: '+92 302-4445566',
          items: [
            {
              productId: 'tomato',
              nameEn: 'Tomato',
              nameUr: 'Tomato',
              unit: 'kg',
              qty: 3,
              pricePerUnit: 140,
              lineTotal: 420,
            },
          ],
        })
      ),
    }),
    env
  );
  assert.equal(validRes.status, 201);
  const validJson = (await validRes.json()) as { orderNumber: string; total: number; deliveryFee: number; urgentFee: number };
  assert.equal(validJson.deliveryFee, 0);
  assert.equal(validJson.urgentFee, 100);
  assert.equal(validJson.total, 520);

  const trackActive = await handleApiRequest(
    new Request('https://tokra.test/api/orders/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.84' },
      body: JSON.stringify({ orderNumber: validJson.orderNumber, phone: '0302-4445566' }),
    }),
    env
  );
  assert.equal(trackActive.status, 200);
  const trackActiveBody = (await trackActive.json()) as {
    order: { id: string; houseNo: string; lat: number | null; lng: number | null };
    isArchived: boolean;
  };
  assert.equal(trackActiveBody.order.id, 'ord_TrackableOrder000001');
  assert.equal(trackActiveBody.order.houseNo, '');
  assert.equal(trackActiveBody.order.lat, null);
  assert.equal(trackActiveBody.order.lng, null);
  assert.equal(trackActiveBody.isArchived, false);

  // Wrong phone must NOT return the order
  const trackWrongPhone = await handleApiRequest(
    new Request('https://tokra.test/api/orders/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.84' },
      body: JSON.stringify({ orderNumber: validJson.orderNumber, phone: '03009999999' }),
    }),
    env
  );
  assert.equal(trackWrongPhone.status, 404);

  // 4. Archived order is trackable via POST /api/orders/track AND returned on ?includeArchived=1 for its owner only
  const regCust = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.85' },
      body: JSON.stringify({
        name: 'Bilal Guest',
        username: 'bilal_arch',
        phone: '03051112233',
        email: 'bilal.arch@example.com',
        password: 'StrongPassword!123',
      }),
    }),
    env
  );
  assert.equal(regCust.status, 201);
  const custJson = (await regCust.json()) as { token: string; user: { uid: string } };

  const archivedPayload = JSON.stringify([
    {
      id: 'ord_ArchivedOld0000001',
      n: 'TK-1101-0009',
      cid: custJson.user.uid,
      cn: 'Bilal Guest',
      cp: '03051112233',
      h: 'House 8, Arifwala',
      sl: 'morning',
      dd: '2026-11-01',
      it: [{ productId: 'tomato', nameEn: 'Tomato', nameUr: 'Tomato', unit: 'kg', qty: 2, pricePerUnit: 140, lineTotal: 280 }],
      sub: 280,
      df: 50,
      uf: 0,
      t: 330,
      pm: 'cod',
      pcm: 'cash',
      ps: 'paid',
      u: 0,
      st: 'delivered',
      dk: '2026-11-01',
      ca: '2026-11-01T08:00:00.000Z',
    },
  ]);
  sqliteDb
    .prepare(
      `INSERT INTO archived_orders (date_key, compressed_payload, order_count, total_sales, archived_at)
       VALUES (?, ?, 1, 330, ?)`
    )
    .run('2026-11-01', archivedPayload, '2026-11-05T00:00:00.000Z');
  sqliteDb
    .prepare(
      `INSERT INTO archived_customer_orders (id, customer_key, date_key, compressed_payload, order_count, total_spent, archived_at)
       VALUES (?, ?, ?, ?, 1, 330, ?)`
    )
    .run(`${custJson.user.uid}::2026-11-01`, custJson.user.uid, '2026-11-01', archivedPayload, '2026-11-05T00:00:00.000Z');

  const trackArchived = await handleApiRequest(
    new Request('https://tokra.test/api/orders/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.85' },
      body: JSON.stringify({ orderNumber: 'TK-1101-0009', phone: '+923051112233' }),
    }),
    env
  );
  assert.equal(trackArchived.status, 200);
  const trackArchivedBody = (await trackArchived.json()) as {
    order: { id: string; houseNo: string };
    isArchived: boolean;
  };
  assert.equal(trackArchivedBody.order.id, 'ord_ArchivedOld0000001');
  assert.equal(trackArchivedBody.order.houseNo, '');
  assert.equal(trackArchivedBody.isArchived, true);

  const histRes = await handleApiRequest(
    new Request('https://tokra.test/api/customer/orders?includeArchived=1', {
      headers: { Authorization: `Bearer ${custJson.token}` },
    }),
    env
  );
  assert.equal(histRes.status, 200);
  const histBody = (await histRes.json()) as { orders: Array<{ id: string }> };
  assert.ok(histBody.orders.some((o) => o.id === 'ord_ArchivedOld0000001'));
});

test('Phase 3 Rider Panel & Admin Expenses: 12h rider token, failed delivery, Txn ID verification, cash settlement, and PUT /api/admin/expenses/:id', async () => {
  const { sqliteDb, env } = createTestContext();
  const today = getTodayDateKey();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.90');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  // 1. Create a rider and verify 12-hour session token TTL
  const createRiderRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/riders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Usman Rider',
        username: 'usman_rider',
        phone: '03061234567',
        password: 'RiderPassword!123',
      }),
    }),
    env
  );
  assert.equal(createRiderRes.status, 201);
  const riderCreated = (await createRiderRes.json()) as { uid: string };
  const riderUid = riderCreated.uid;

  const riderLogin = await loginAs(env, 'usman_rider', 'RiderPassword!123', '198.51.100.91');
  assert.equal(riderLogin.status, 200);
  const riderToken = riderLogin.data.token!;
  const payloadB64 = riderToken.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
  const tokenClaims = JSON.parse(Buffer.from(payloadB64, 'base64').toString('utf8')) as {
    exp: number;
  };
  assert.ok(tokenClaims.exp - Date.now() >= 11 * 60 * 60 * 1000, 'Rider token TTL must be 12 hours');

  // 2. Place 3 orders and assign all to rider
  const makeAndAssign = async (
    id: string,
    paymentMethod: 'cod' | 'online_on_delivery',
    ip: string,
    customerPhone: string
  ) => {
    const oRes = await handleApiRequest(
      new Request('https://tokra.test/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip },
        body: JSON.stringify(
          makeOrderPayload({ id, paymentMethod, customerPhone, dateKey: today, deliveryDate: today })
        ),
      }),
      env
    );
    assert.equal(oRes.status, 201);
    const assignRes = await handleApiRequest(
      new Request(`https://tokra.test/api/admin/orders/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'confirmed', riderId: riderUid, riderName: 'Usman Rider' }),
      }),
      env
    );
    assert.equal(assignRes.status, 200);
  };

  sqliteDb.prepare("UPDATE business_settings SET online_payment_enabled = 1 WHERE id = 'business'").run();

  await makeAndAssign('ord_RiderCashOrder00001', 'cod', '198.51.100.93', '03071111111');
  await makeAndAssign('ord_RiderOnlineOrd00002', 'online_on_delivery', '198.51.100.94', '03072222222');
  await makeAndAssign('ord_RiderFailedOrd00003', 'cod', '198.51.100.95', '03073333333');

  // 3. Complete COD order -> increases rider unsettled cash in hand
  const compCash = await handleApiRequest(
    new Request('https://tokra.test/api/rider/orders/ord_RiderCashOrder00001/complete-delivery', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${riderToken}` },
      body: JSON.stringify({ method: 'cash' }),
    }),
    env
  );
  assert.equal(compCash.status, 200);

  // 4. Complete Online order with verified transactionId
  const compOnline = await handleApiRequest(
    new Request('https://tokra.test/api/rider/orders/ord_RiderOnlineOrd00002/complete-delivery', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${riderToken}` },
      body: JSON.stringify({ method: 'online_bank', transactionId: 'JC-99887766' }),
    }),
    env
  );
  assert.equal(compOnline.status, 200);
  const onlineRow = sqliteDb
    .prepare('SELECT transaction_id, payment_status FROM orders WHERE id = ?')
    .get('ord_RiderOnlineOrd00002') as { transaction_id: string; payment_status: string };
  assert.equal(onlineRow.transaction_id, 'JC-99887766');
  assert.equal(onlineRow.payment_status, 'paid');

  // 5. Mark 3rd order as Failed Delivery with reason
  const failRes = await handleApiRequest(
    new Request('https://tokra.test/api/rider/orders/ord_RiderFailedOrd00003/failed-delivery', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${riderToken}` },
      body: JSON.stringify({ reason: 'Customer phone unreachable after 3 calls' }),
    }),
    env
  );
  assert.equal(failRes.status, 200);
  const failedRow = sqliteDb
    .prepare('SELECT status, failed_reason FROM orders WHERE id = ?')
    .get('ord_RiderFailedOrd00003') as { status: string; failed_reason: string };
  assert.equal(failedRow.status, 'failed');
  assert.equal(failedRow.failed_reason, 'Customer phone unreachable after 3 calls');

  // 6. Rider settlements shows Rs 380 unsettled cash in hand; Admin settles it -> drops to 0
  const riderSettleRes = await handleApiRequest(
    new Request('https://tokra.test/api/rider/settlements', {
      headers: { Authorization: `Bearer ${riderToken}` },
    }),
    env
  );
  assert.equal(riderSettleRes.status, 200);
  const riderSettleData = (await riderSettleRes.json()) as {
    unsettledCashTotal: number;
    unsettledOrders: Array<{ id: string }>;
  };
  assert.equal(riderSettleData.unsettledCashTotal, 380);
  assert.equal(riderSettleData.unsettledOrders.length, 1);

  const settlePost = await handleApiRequest(
    new Request('https://tokra.test/api/admin/rider-settlements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ riderId: riderUid, note: 'Evening cash handover' }),
    }),
    env
  );
  assert.equal(settlePost.status, 201);

  const riderSettleAfter = await handleApiRequest(
    new Request('https://tokra.test/api/rider/settlements', {
      headers: { Authorization: `Bearer ${riderToken}` },
    }),
    env
  );
  const riderSettleAfterData = (await riderSettleAfter.json()) as {
    unsettledCashTotal: number;
    settlements: Array<{ amount: number }>;
  };
  assert.equal(riderSettleAfterData.unsettledCashTotal, 0);
  assert.equal(riderSettleAfterData.settlements.length, 1);
  assert.equal(riderSettleAfterData.settlements[0].amount, 380);

  // 7. Admin PUT /api/admin/expenses/:id updates both expenses and synced cashbook_entries
  const addExp = await handleApiRequest(
    new Request('https://tokra.test/api/admin/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'exp_edit_test_1',
        expense: {
          dateKey: today,
          category: 'petrol',
          amount: 500,
          paymentMethod: 'cash',
          note: 'Initial fuel',
        },
      }),
    }),
    env
  );
  assert.equal(addExp.status, 201);

  const editExp = await handleApiRequest(
    new Request('https://tokra.test/api/admin/expenses/exp_edit_test_1', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        expense: {
          dateKey: today,
          category: 'packing',
          amount: 750,
          paymentMethod: 'bank',
          note: 'Updated poly bags',
        },
      }),
    }),
    env
  );
  assert.equal(editExp.status, 200);

  const expRow = sqliteDb
    .prepare('SELECT category, amount, payment_method, note FROM expenses WHERE id = ?')
    .get('exp_edit_test_1') as { category: string; amount: number; payment_method: string; note: string };
  assert.equal(expRow.category, 'packing');
  assert.equal(expRow.amount, 750);
  assert.equal(expRow.payment_method, 'bank');
  assert.equal(expRow.note, 'Updated poly bags');

  const cbRow = sqliteDb
    .prepare('SELECT category, amount, payment_mode, note FROM cashbook_entries WHERE ref_id = ?')
    .get('expense_exp_edit_test_1') as { category: string; amount: number; payment_mode: string; note: string };
  assert.equal(cbRow.category, 'packing');
  assert.equal(cbRow.amount, 750);
  assert.equal(cbRow.payment_mode, 'bank');
  assert.equal(cbRow.note, 'Updated poly bags');
});












test('Pre-Launch Hardening: Turnstile on login, email uniqueness on profile, and all unused OTPs invalidated on reset', async () => {
  const { sqliteDb, env } = createTestContext({
    TURNSTILE_SECRET_KEY: 'test-turnstile-secret',
    BREVO_API_KEY: 'test-brevo-key',
    BREVO_FROM_EMAIL: 'noreply@tokra.pk',
    BREVO_FROM_NAME: 'Tokra Fresh',
  });

  const origFetch = globalThis.fetch;
  const capturedOtps: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
      const bodyStr = String(init?.body || '');
      const ok = bodyStr.includes('valid-ts-token');
      return new Response(JSON.stringify({ success: ok }), { status: 200 });
    }
    if (url === 'https://api.brevo.com/v3/smtp/email' && init?.body) {
      const payload = JSON.parse(String(init.body)) as { textContent?: string };
      const match = String(payload.textContent || '').match(/\b(\d{6})\b/);
      if (match) capturedOtps.push(match[1]);
      return new Response(JSON.stringify({ messageId: 'msg-ok' }), { status: 201 });
    }
    return origFetch(input, init);
  }) as typeof fetch;

  try {
    // 1. Login without Turnstile token must fail (400) when TURNSTILE_SECRET_KEY is configured
    const noTsLogin = await handleApiRequest(
      new Request('https://tokra.test/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.201' },
        body: JSON.stringify({ username: 'admintokra', password: 'StrongAdminPassword123!' }),
      }),
      env
    );
    assert.equal(noTsLogin.status, 400);

    // 2. Login with valid Turnstile token succeeds (200)
    const okTsLogin = await handleApiRequest(
      new Request('https://tokra.test/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.201' },
        body: JSON.stringify({
          username: 'admintokra',
          password: 'StrongAdminPassword123!',
          turnstileToken: 'valid-ts-token',
        }),
      }),
      env
    );
    assert.equal(okTsLogin.status, 200);

    // 3. Register two customers & verify PUT /api/customer/profile enforces email uniqueness (409)
    const reg1 = await handleApiRequest(
      new Request('https://tokra.test/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.202' },
        body: JSON.stringify({
          name: 'User One',
          username: 'user_one_h',
          phone: '03071111111',
          email: 'one@example.com',
          password: 'PasswordOne!1',
          turnstileToken: 'valid-ts-token',
        }),
      }),
      env
    );
    assert.equal(reg1.status, 201);
    const u1 = (await reg1.json()) as { token: string; user: { uid: string } };

    const reg2 = await handleApiRequest(
      new Request('https://tokra.test/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.203' },
        body: JSON.stringify({
          name: 'User Two',
          username: 'user_two_h',
          phone: '03072222222',
          email: 'two@example.com',
          password: 'PasswordTwo!2',
          turnstileToken: 'valid-ts-token',
        }),
      }),
      env
    );
    assert.equal(reg2.status, 201);

    const dupEmailProfile = await handleApiRequest(
      new Request('https://tokra.test/api/customer/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${u1.token}`,
          'cf-connecting-ip': '198.51.100.202',
        },
        body: JSON.stringify({ email: 'TWO@EXAMPLE.COM' }),
      }),
      env
    );
    assert.equal(dupEmailProfile.status, 409);

    // 4. Issue 2 OTPs for user_one_h, reset with OTP #2 -> ALL unused OTPs for user_one_h must be marked used_at
    for (let i = 0; i < 2; i++) {
      const fRes = await handleApiRequest(
        new Request('https://tokra.test/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.204' },
          body: JSON.stringify({
            mode: 'username_phone',
            username: 'user_one_h',
            phone: '03071111111',
            turnstileToken: 'valid-ts-token',
          }),
        }),
        env
      );
      assert.equal(fRes.status, 200);
    }
    assert.equal(capturedOtps.length, 2);

    const resetRes = await handleApiRequest(
      new Request('https://tokra.test/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.204' },
        body: JSON.stringify({
          mode: 'username_phone',
          username: 'user_one_h',
          phone: '03071111111',
          otp: capturedOtps[1],
          newPassword: 'ResetStrong!99',
        }),
      }),
      env
    );
    assert.equal(resetRes.status, 200);

    const remainingUnused = sqliteDb
      .prepare('SELECT COUNT(*) AS cnt FROM password_resets WHERE user_id = ? AND used_at IS NULL')
      .get(u1.user.uid) as { cnt: number };
    assert.equal(remainingUnused.cnt, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Pre-Launch Hardening: archiveOldOrders skips pending/unsettled COD, populates rollups, runScheduledMaintenance prunes OTPs, and full backup + GAS 302 redirect work', async () => {
  const { sqliteDb, env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.210');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  const regCust = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.211' },
      body: JSON.stringify({
        name: 'Archive Customer',
        username: 'arch_cust',
        phone: '03081112233',
        email: 'arch.cust@example.com',
        password: 'ArchPassword!1',
      }),
    }),
    env
  );
  assert.equal(regCust.status, 201);
  const cust = (await regCust.json()) as { token: string; user: { uid: string } };

  const oldDate = '2026-10-01';
  const itemsJson = JSON.stringify([
    { productId: 'tomato', nameEn: 'Tomato', nameUr: 'Tomato', unit: 'kg', qty: 2, pricePerUnit: 140, lineTotal: 280, costPrice: 100 },
  ]);

  // 1. Old PENDING order -> MUST NOT be archived
  sqliteDb
    .prepare(
      `INSERT INTO orders (id, order_number, customer_id, customer_name, customer_phone, house_no, delivery_slot, delivery_date, items_json, subtotal, delivery_fee, urgent_fee, total, payment_method, payment_status, status, date_key, created_at, updated_at)
       VALUES ('ord_OldPending0001', 'TK-1001-0001', ?, 'Archive Customer', '03081112233', 'H1', 'morning', ?, ?, 280, 50, 0, 330, 'cod', 'unpaid', 'pending', ?, '2026-10-01 09:00:00', '2026-10-01 09:00:00')`
    )
    .run(cust.user.uid, oldDate, itemsJson, oldDate);

  // 2. Old DELIVERED rider COD order with rider_settled_at IS NULL -> MUST NOT be archived
  sqliteDb
    .prepare(
      `INSERT INTO orders (id, order_number, customer_id, customer_name, customer_phone, house_no, delivery_slot, delivery_date, items_json, subtotal, delivery_fee, urgent_fee, total, payment_method, payment_collected_method, payment_status, status, rider_id, rider_name, rider_settled_at, date_key, created_at, updated_at)
       VALUES ('ord_OldUnsettled01', 'TK-1001-0002', ?, 'Archive Customer', '03081112233', 'H1', 'morning', ?, ?, 280, 50, 0, 330, 'cod', 'cash', 'paid', 'delivered', 'rider_1', 'Rider 1', NULL, ?, '2026-10-01 09:05:00', '2026-10-01 09:05:00')`
    )
    .run(cust.user.uid, oldDate, itemsJson, oldDate);

  // 3. Old DELIVERED & SETTLED order -> MUST be archived with cash_in = 330 and indexed in archived_customer_orders
  sqliteDb
    .prepare(
      `INSERT INTO orders (id, order_number, customer_id, customer_name, customer_phone, house_no, delivery_slot, delivery_date, items_json, subtotal, delivery_fee, urgent_fee, total, payment_method, payment_collected_method, payment_status, status, rider_id, rider_name, rider_settled_at, date_key, created_at, updated_at)
       VALUES ('ord_OldSettled0001', 'TK-1001-0003', ?, 'Archive Customer', '03081112233', 'H1', 'morning', ?, ?, 280, 50, 0, 330, 'cod', 'cash', 'paid', 'delivered', 'rider_1', 'Rider 1', '2026-10-01 18:00:00', ?, '2026-10-01 09:10:00', '2026-10-01 09:10:00')`
    )
    .run(cust.user.uid, oldDate, itemsJson, oldDate);

  // Insert an expired password_reset row (>2 days old) to verify runScheduledMaintenance prunes it
  sqliteDb
    .prepare(
      `INSERT INTO password_resets (id, user_id, email, otp_hash, expires_at, attempts, created_at)
       VALUES ('pr_expired_old', ?, 'arch.cust@example.com', 'deadbeef', datetime('now', '-3 days'), 0, datetime('now', '-3 days'))`
    )
    .run(cust.user.uid);

  await runScheduledMaintenance(env);

  // Pending & unsettled COD remain in active orders; settled order is archived!
  const remainingIds = (
    sqliteDb.prepare('SELECT id FROM orders ORDER BY id ASC').all() as Array<{ id: string }>
  ).map((r) => r.id);
  assert.deepEqual(remainingIds, ['ord_OldPending0001', 'ord_OldUnsettled01']);

  const archRow = sqliteDb
    .prepare('SELECT order_count, total_sales, cash_in, bank_in FROM archived_orders WHERE date_key = ?')
    .get(oldDate) as { order_count: number; total_sales: number; cash_in: number; bank_in: number };
  assert.equal(archRow.order_count, 1);
  assert.equal(archRow.total_sales, 330);
  assert.equal(archRow.cash_in, 330);
  assert.equal(archRow.bank_in, 0);

  // Expired OTP pruned by runScheduledMaintenance
  const expiredOtpCnt = sqliteDb
    .prepare("SELECT COUNT(*) AS cnt FROM password_resets WHERE id = 'pr_expired_old'")
    .get() as { cnt: number };
  assert.equal(expiredOtpCnt.cnt, 0);

  // Customer has 2 delivered orders (1 active unsettled + 1 archived >2d old):
  // Review #1 covers the active delivered order, Review #2 covers the archived delivered order, Review #3 hits 409!
  const rev1 = await handleApiRequest(
    new Request('https://tokra.test/api/reviews', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cust.token}`,
        'cf-connecting-ip': '198.51.100.212',
      },
      body: JSON.stringify({ rating: 5, comment: 'Fresh active tomatoes!' }),
    }),
    env
  );
  assert.equal(rev1.status, 201);

  const rev2 = await handleApiRequest(
    new Request('https://tokra.test/api/reviews', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cust.token}`,
        'cf-connecting-ip': '198.51.100.212',
      },
      body: JSON.stringify({ rating: 5, comment: 'Fresh archived tomatoes!' }),
    }),
    env
  );
  assert.equal(rev2.status, 201);

  const revDup = await handleApiRequest(
    new Request('https://tokra.test/api/reviews', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cust.token}`,
        'cf-connecting-ip': '198.51.100.212',
      },
      body: JSON.stringify({ rating: 4, comment: 'Third review with no unreviewed delivered order' }),
    }),
    env
  );
  assert.equal(revDup.status, 409);

  // Full backup endpoint includes riders, riderCashSettlements, archivedCustomerOrders, auditLog
  const fullBackupRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/backup/full', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(fullBackupRes.status, 200);
  const fullBackup = (await fullBackupRes.json()) as { data: Record<string, unknown[]> };
  assert.ok(Array.isArray(fullBackup.data.riders));
  assert.ok(Array.isArray(fullBackup.data.riderCashSettlements));
  assert.ok(Array.isArray(fullBackup.data.archivedCustomerOrders));
  assert.ok(Array.isArray(fullBackup.data.auditLog));
  assert.ok(Array.isArray(fullBackup.data.cashbookEntries));

  // Analytics includes archived order items in itemWiseProfit and subtracts refunds AFTER offline sales
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/channel-sales', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ channel: 'offline_dukaan', amount: 1000, paymentMethod: 'cash', dateKey: oldDate, note: 'Shop sale' }),
    }),
    env
  );
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/refunds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ customerName: 'Refund Cust', amount: 500, refundMode: 'cash', dateKey: oldDate, reason: 'Damaged crate' }),
    }),
    env
  );
  const analyticsRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/analytics?start=${oldDate}&end=${oldDate}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(analyticsRes.status, 200);
  const analyticsBody = (await analyticsRes.json()) as {
    days: Array<{ dateKey: string; totalSales: number; totalRefunds?: number; netProfit: number }>;
    overview: { refundsTotal?: number; itemWiseProfit: Array<{ name: string; quantitySold: number }> };
  };
  const oldAnalyticsDay = analyticsBody.days.find((d) => d.dateKey === oldDate)!;
  // Delivered active order (330) + delivered archived order (330) + offline shop sale (1000) = 1660 gross sales (pending 330 order excluded!)
  // Refund (500) is tracked in totalRefunds (Total Weekly Costs) -> Net Profit = 1660 - 500 = 1160
  assert.equal(oldAnalyticsDay.totalSales, 1660);
  assert.equal(oldAnalyticsDay.totalRefunds, 500);
  assert.equal(oldAnalyticsDay.netProfit, 1160);
  assert.equal(analyticsBody.overview.refundsTotal, 500);
  assert.ok(
    analyticsBody.overview.itemWiseProfit.some((it) => it.name === 'Tomato' && it.quantitySold >= 4),
    'Expected delivered archived/active Tomato qty to be included'
  );

  // GAS 302 redirect handling on backup webhook
  const webhookUrl = 'https://script.google.com/macros/s/AKfycbTestDeployId123/exec';
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/backup/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ webhookUrl }),
    }),
    env
  );
  const origFetch = globalThis.fetch;
  const webhookVisited: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    webhookVisited.push(url);
    if (url.startsWith('https://script.google.com/')) {
      return new Response('', {
        status: 302,
        headers: { Location: 'https://script.googleusercontent.com/macros/echo?user_content_key=abc' },
      });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;
  try {
    const sendBackupRes = await handleApiRequest(
      new Request('https://tokra.test/api/admin/backup/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({}),
      }),
      env
    );
    assert.equal(sendBackupRes.status, 200);
    assert.equal(webhookVisited.length, 2);
    assert.ok(webhookVisited[1].startsWith('https://script.googleusercontent.com/'));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Pre-Launch Hardening: Live wallet refunds + sync_wallet=0, non-investor withdrawal block, settled rider lock & udhaar cleanup', async () => {
  const { sqliteDb, env } = createTestContext();
  const today = getTodayDateKey();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.220');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  // 1. Non-investor capital withdrawal must be blocked (400)
  const nonInvWithdraw = await handleApiRequest(
    new Request('https://tokra.test/api/admin/capital-transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personId: 'stranger_person_1',
        personName: 'Stranger',
        role: 'partner',
        txType: 'out',
        amount: 500,
        paymentMethod: 'bank',
        dateKey: today,
      }),
    }),
    env
  );
  assert.equal(nonInvWithdraw.status, 400);

  // 2. Offline cash sale Rs 2,000 + cash refund Rs 400 -> Live Galla must equal 1,600
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/channel-sales', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ channel: 'offline_dukaan', amount: 2000, paymentMethod: 'cash', dateKey: today }),
    }),
    env
  );
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/refunds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ customerName: 'Refund Buyer', amount: 400, refundMode: 'cash', dateKey: today }),
    }),
    env
  );

  // Add a supplier payment with logToCashbook: false -> MUST NOT alter Live Galla Cash!
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ id: 'sup_sync_test', supplier: { name: 'Mandi Arhti', phone: '03091112233', balance: 1000 } }),
    }),
    env
  );
  const supPayNoSync = await handleApiRequest(
    new Request('https://tokra.test/api/admin/supplier-payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'sp_nosync_1',
        payment: { supplierId: 'sup_sync_test', supplierName: 'Mandi Arhti', amount: 500, paymentMethod: 'cash', dateKey: today },
        logToCashbook: false,
      }),
    }),
    env
  );
  assert.equal(supPayNoSync.status, 201);

  const wsRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/tijori-workspace', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(wsRes.status, 200);
  const ws = (await wsRes.json()) as { cashInHand: number };
  assert.equal(ws.cashInHand, 1600);

  // 3. Rider settles cash -> cannot mutate settled order via complete-delivery (409); flipping udhaar -> cash deletes cc_ord_
  const riderRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/riders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Settle Rider', username: 'settle_rider', phone: '03094445566', password: 'RiderPass!123' }),
    }),
    env
  );
  assert.equal(riderRes.status, 201);
  const riderUid = ((await riderRes.json()) as { uid: string }).uid;
  const riderLogin = await loginAs(env, 'settle_rider', 'RiderPass!123', '198.51.100.221');
  const riderToken = riderLogin.data.token!;

  const ordRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.222' },
      body: JSON.stringify(makeOrderPayload({ id: 'ord_RiderFlipTest0000001', customerPhone: '03095556677' })),
    }),
    env
  );
  assert.equal(ordRes.status, 201);
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/orders/ord_RiderFlipTest0000001', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ riderId: riderUid, riderName: 'Settle Rider', status: 'confirmed' }),
    }),
    env
  );

  // Mark udhaar first -> creates cc_ord_ord_RiderFlipTest0000001
  const udhaarRes = await handleApiRequest(
    new Request('https://tokra.test/api/rider/orders/ord_RiderFlipTest0000001/complete-delivery', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${riderToken}` },
      body: JSON.stringify({ method: 'udhaar' }),
    }),
    env
  );
  assert.equal(udhaarRes.status, 200);
  const ccBefore = sqliteDb.prepare("SELECT id FROM customer_credit WHERE id = 'cc_ord_ord_RiderFlipTest0000001'").get();
  assert.ok(ccBefore, 'Expected cc_ord_ row after udhaar delivery');

  // Flip to cash -> deletes cc_ord_ row cleanly
  const cashFlipRes = await handleApiRequest(
    new Request('https://tokra.test/api/rider/orders/ord_RiderFlipTest0000001/complete-delivery', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${riderToken}` },
      body: JSON.stringify({ method: 'cash' }),
    }),
    env
  );
  assert.equal(cashFlipRes.status, 200);
  const ccAfter = sqliteDb.prepare("SELECT id FROM customer_credit WHERE id = 'cc_ord_ord_RiderFlipTest0000001'").get();
  assert.equal(ccAfter, undefined, 'Expected cc_ord_ row to be deleted when flipping udhaar -> cash');

  // Settle rider cash -> subsequent mutation by rider must return 409
  const settleRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/rider-settlements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ riderId: riderUid }),
    }),
    env
  );
  assert.equal(settleRes.status, 201);

  const secondSettle = await handleApiRequest(
    new Request('https://tokra.test/api/admin/rider-settlements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ riderId: riderUid }),
    }),
    env
  );
  assert.equal(secondSettle.status, 400);

  const mutateSettled = await handleApiRequest(
    new Request('https://tokra.test/api/rider/orders/ord_RiderFlipTest0000001/complete-delivery', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${riderToken}` },
      body: JSON.stringify({ method: 'udhaar' }),
    }),
    env
  );
  assert.equal(mutateSettled.status, 409);
});

test('Watchdog Telemetry Beacon: daily salted visitor deduplication (zero raw PII), Navigation Timing validation, and product view tallies', async () => {
  const { sqliteDb, env } = createTestContext({
    SESSION_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  });
  const today = getTodayDateKey();

  // 1. Visitor A first beacon (valid 1200ms load time + valid & invalid product IDs)
  const b1 = await handleApiRequest(
    new Request('https://tokra.test/api/telemetry/beacon', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'cf-connecting-ip': '203.0.113.10',
        'user-agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8)',
      },
      body: JSON.stringify({
        loadTimeMs: 1200,
        viewedProductIds: ['tomato', 'potato', 'tomato', '../bad_path', '<script>alert(1)</script>'],
      }),
    }),
    env
  );
  assert.equal(b1.status, 200);

  // 2. Visitor A repeat beacon (same IP + UA on same day -> must NOT increment unique_visitors; invalid loadTimeMs ignored)
  const b2 = await handleApiRequest(
    new Request('https://tokra.test/api/telemetry/beacon', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'cf-connecting-ip': '203.0.113.10',
        'user-agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8)',
      },
      body: JSON.stringify({
        loadTimeMs: -500,
        viewedProductIds: ['tomato'],
      }),
    }),
    env
  );
  assert.equal(b2.status, 200);

  // 3. Visitor B beacon (different IP -> increments unique_visitors to 2; 1800ms load time -> avg = 1500ms = 1.5s)
  const b3 = await handleApiRequest(
    new Request('https://tokra.test/api/telemetry/beacon', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'cf-connecting-ip': '203.0.113.99',
        'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4)',
      },
      body: JSON.stringify({
        loadTimeMs: 1800,
        viewedProductIds: ['onion'],
      }),
    }),
    env
  );
  assert.equal(b3.status, 200);

  const metricsRow = sqliteDb
    .prepare('SELECT * FROM daily_site_metrics WHERE date_key = ?')
    .get(today) as {
    unique_visitors: number;
    page_views: number;
    load_time_sum_ms: number;
    load_time_samples: number;
    top_items_json: string;
  };
  assert.equal(metricsRow.unique_visitors, 2);
  assert.equal(metricsRow.page_views, 3);
  assert.equal(metricsRow.load_time_sum_ms, 3000);
  assert.equal(metricsRow.load_time_samples, 2);

  const topItems = JSON.parse(metricsRow.top_items_json) as Record<string, number>;
  assert.equal(topItems.tomato, 2);
  assert.equal(topItems.potato, 1);
  assert.equal(topItems.onion, 1);
  assert.equal(Object.hasOwn(topItems, '../bad_path'), false);
  assert.equal(Object.hasOwn(topItems, '<script>alert(1)</script>'), false);

  // Ensure raw IP and User-Agent PII are NEVER stored in daily_visitor_hashes
  const hashRows = sqliteDb.prepare('SELECT visitor_hash FROM daily_visitor_hashes').all() as Array<{
    visitor_hash: string;
  }>;
  assert.equal(hashRows.length, 2);
  for (const hr of hashRows) {
    assert.match(hr.visitor_hash, /^[0-9a-f]{32}$/);
    assert.equal(hr.visitor_hash.includes('203.0.113'), false);
    assert.equal(hr.visitor_hash.includes('Mozilla'), false);
  }
});

test('Watchdog Security Events, Zero-Secret Redaction, Auth Guards & Throttled Emergency Alerts (Admin Lockout + 500 Spike)', async () => {
  const { sqliteDb, env } = createTestContext({
    ADMIN_USERNAME: 'admin_lockout_wd',
    BREVO_API_KEY: 'xkeysib-watchdog-secret-api-key-777',
    BREVO_FROM_EMAIL: 'sender@tokra.pk',
    BREVO_FROM_NAME: 'Tokra Watchdog',
    ADMIN_ALERT_EMAIL: 'owner.alerts@tokra.pk',
    DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/123456789/tokra_test_hook',
  });

  // 1. Unauthenticated (401) and non-admin customer (403) cannot access Watchdog endpoints
  const unauthGet = await handleApiRequest(
    new Request('https://tokra.test/api/admin/watchdog-report'),
    env
  );
  assert.equal(unauthGet.status, 401);

  const unauthSend = await handleApiRequest(
    new Request('https://tokra.test/api/admin/watchdog-report/send', { method: 'POST' }),
    env
  );
  assert.equal(unauthSend.status, 401);

  const regCust = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.230' },
      body: JSON.stringify({
        name: 'Normal Customer',
        username: 'norm_cust_wd',
        phone: '03017778899',
        email: 'norm.wd@example.com',
        password: 'CustSecretPassword!1',
      }),
    }),
    env
  );
  assert.equal(regCust.status, 201);
  const custToken = ((await regCust.json()) as { token: string }).token;

  const custForbiddenGet = await handleApiRequest(
    new Request('https://tokra.test/api/admin/watchdog-report', {
      headers: { Authorization: `Bearer ${custToken}` },
    }),
    env
  );
  assert.equal(custForbiddenGet.status, 403);

  const custForbiddenSend = await handleApiRequest(
    new Request('https://tokra.test/api/admin/watchdog-report/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${custToken}` },
    }),
    env
  );
  assert.equal(custForbiddenSend.status, 403);

  // Intercept Brevo + Discord calls and verify AbortSignal timeout is always passed
  const origFetch = globalThis.fetch;
  const externalCalls: Array<{ url: string; body: string; hasAbortSignal: boolean }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    externalCalls.push({
      url,
      body: String(init?.body || ''),
      hasAbortSignal: Boolean(init?.signal),
    });
    return new Response(JSON.stringify({ ok: true, messageId: 'msg-alert' }), { status: 200 });
  }) as typeof fetch;

  try {
    // 2. Admin login with Cloudflare request.cf geo metadata
    const adminReq = new Request('https://tokra.test/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '39.45.10.22' },
      body: JSON.stringify({ username: 'admin_lockout_wd', password: 'StrongAdminPassword123!' }),
    });
    Object.defineProperty(adminReq, 'cf', { value: { city: 'Arifwala', country: 'PK' } });
    const adminLoginRes = await handleApiRequest(adminReq, env);
    assert.equal(adminLoginRes.status, 200);
    const adminToken = ((await adminLoginRes.json()) as { token: string }).token;

    // 3. Password reset request logs masked identity without storing raw OTP
    const forgotRes = await handleApiRequest(
      new Request('https://tokra.test/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '39.45.10.25' },
        body: JSON.stringify({
          mode: 'email_phone',
          email: 'norm.wd@example.com',
          phone: '03017778899',
        }),
      }),
      env
    );
    assert.equal(forgotRes.status, 200);
    // Clear the Brevo OTP call so we can count emergency alerts cleanly
    externalCalls.length = 0;

    // 4. Trigger Admin Brute-Force Lockout (5 failed attempts -> trips lockout + sends 1 Brevo + 1 Discord emergency alert)
    for (let i = 0; i < 5; i++) {
      const badReq = new Request('https://tokra.test/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': `198.51.100.${10 + i}` },
        body: JSON.stringify({ username: 'admin_lockout_wd', password: 'WrongAttemptPassword!999' }),
      });
      Object.defineProperty(badReq, 'cf', { value: { city: 'Lahore', country: 'PK' } });
      const badRes = await handleApiRequest(badReq, env);
      assert.equal(badRes.status, 401);
    }

    // 6th attempt returns 429; emergency alert MUST NOT re-fire within 30-min throttle window!
    const lockedRes = await handleApiRequest(
      new Request('https://tokra.test/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.99' },
        body: JSON.stringify({ username: 'admin_lockout_wd', password: 'WrongAttemptPassword!999' }),
      }),
      env
    );
    assert.equal(lockedRes.status, 429);

    assert.equal(externalCalls.length, 2, 'Expected 1 Brevo + 1 Discord alert (throttled on 6th attempt)');
    assert.ok(externalCalls.every((c) => c.hasAbortSignal), 'Every external fetch must have AbortSignal.timeout');
    const brevoLockoutCall = externalCalls.find((c) => c.url.includes('brevo.com'))!;
    assert.ok(brevoLockoutCall.body.includes('owner.alerts@tokra.pk'));
    assert.ok(brevoLockoutCall.body.includes('TOKRA SECURITY ALERT'));

    // 5. Simulate 5 unhandled 500 DB errors with embedded secrets in error message -> scrubs secrets & fires 500-spike alert
    externalCalls.length = 0;
    sqliteDb.exec(
      `CREATE TRIGGER sim_500_fail BEFORE INSERT ON bank_transfers
       BEGIN
         SELECT RAISE(FAIL, 'Crash with password=SuperSecretLeak123! and Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOiJhZG1pbiJ9.signature12345 and xkeysib-leakedkey999');
       END;`
    );
    for (let i = 0; i < 5; i++) {
      const errRes = await handleApiRequest(
        new Request('https://tokra.test/api/admin/bank-transfers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ amount: 500, dateKey: getTodayDateKey(), note: 'Trigger 500' }),
        }),
        env
      );
      assert.equal(errRes.status, 500);
    }
    sqliteDb.exec('DROP TRIGGER sim_500_fail;');

    // 5th 500 error in 10 minutes fires Brevo + Discord server_500_spike alert
    assert.equal(externalCalls.length, 2);
    assert.ok(externalCalls.some((c) => c.url.includes('discord.com') && c.body.includes('TOKRA SERVER ALERT')));

    // 6. Inspect ALL security_audit_events rows: verify ZERO raw passwords, JWTs, OTPs, or API keys
    const allSecRows = sqliteDb.prepare('SELECT * FROM security_audit_events').all() as Array<
      Record<string, unknown>
    >;
    assert.ok(allSecRows.length >= 15);
    const serializedEvents = JSON.stringify(allSecRows);
    assert.equal(serializedEvents.includes('StrongAdminPassword123!'), false);
    assert.equal(serializedEvents.includes('WrongAttemptPassword!999'), false);
    assert.equal(serializedEvents.includes('CustSecretPassword!1'), false);
    assert.equal(serializedEvents.includes('SuperSecretLeak123!'), false);
    assert.equal(serializedEvents.includes('xkeysib-watchdog-secret-api-key-777'), false);
    assert.equal(serializedEvents.includes('xkeysib-leakedkey999'), false);
    assert.equal(serializedEvents.includes(adminToken), false);
    assert.equal(serializedEvents.includes('signature12345'), false);
    assert.ok(serializedEvents.includes('Arifwala, PK'));

    // 7. Verify Watchdog report surfaces sanitized recent 500/429 events with normalized routes
    const wdErrRes = await handleApiRequest(
      new Request('https://tokra.test/api/admin/watchdog-report', {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env
    );
    assert.equal(wdErrRes.status, 200);
    const wdErrBody = (await wdErrRes.json()) as {
      verdict: { level: string };
      errorsAndRateLimits: {
        server500Count: number;
        rateLimitBlocks: number;
        recentEvents: Array<{ httpStatus: number; normalizedRoute: string; message: string; timePkt: string }>;
      };
    };
    assert.equal(wdErrBody.verdict.level, 'action_needed');
    assert.equal(wdErrBody.errorsAndRateLimits.server500Count, 5);
    assert.ok(wdErrBody.errorsAndRateLimits.rateLimitBlocks >= 1);
    assert.ok(wdErrBody.errorsAndRateLimits.recentEvents.length > 0 && wdErrBody.errorsAndRateLimits.recentEvents.length <= 5);
    assert.ok(
      wdErrBody.errorsAndRateLimits.recentEvents.some(
        (ev) => ev.httpStatus === 500 && ev.normalizedRoute === 'POST /api/admin/bank-transfers'
      )
    );
    const serializedRecent = JSON.stringify(wdErrBody.errorsAndRateLimits.recentEvents);
    assert.equal(serializedRecent.includes('SuperSecretLeak123!'), false);
    assert.equal(serializedRecent.includes('xkeysib-leakedkey999'), false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Watchdog 8 PM Site Health & Security Report: Zero Business Clutter, 2-Monitor UptimeRobot Incidents, Latency Exclusion, Discord Embed & Dual Cron Pruning', async () => {
  const { default: worker } = await import('./worker');
  const { shiftPktDateKey } = await import('./api/watchdog');
  const { sqliteDb, env } = createTestContext({
    BREVO_API_KEY: 'xkeysib-test-daily-report',
    BREVO_FROM_EMAIL: 'reports@tokra.pk',
    BREVO_FROM_NAME: 'Tokra Fresh',
    ADMIN_ALERT_EMAIL: 'founder@tokra.pk',
    DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/987654321/daily_digest',
    UPTIMEROBOT_API_KEY: 'ur998877-readonlykey123456',
  });
  const today = getTodayDateKey();

  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.240');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  // Seed storefront traffic beacon + storefront API call + admin API call + out-of-stock item
  await handleApiRequest(
    new Request('https://tokra.test/api/telemetry/beacon', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'cf-connecting-ip': '203.0.113.55',
        'user-agent': 'TokraTestBrowser/1.0',
      },
      body: JSON.stringify({ loadTimeMs: 1400, viewedProductIds: ['tomato', 'onion'] }),
    }),
    env
  );

  // Storefront API request (tracked under storefrontAvgApiMs)
  const prodRes = await handleApiRequest(
    new Request('https://tokra.test/api/products', {
      headers: { 'cf-connecting-ip': '203.0.113.55' },
    }),
    env
  );
  assert.equal(prodRes.status, 200);

  // Admin API request (tracked under adminAvgApiMs)
  const admOrdRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/orders', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(admOrdRes.status, 200);

  // Mark one seeded product out of stock to confirm quick storefront availability indicator (no money/sales)
  sqliteDb.prepare("UPDATE products SET in_stock = 0 WHERE id = 'mango'").run();

  const origFetch = globalThis.fetch;
  let uptimeRobotShouldFail = false;
  let discordShouldFail = false;
  const dispatchedCalls: Array<{ url: string; body: string }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const bodyStr = String(init?.body || '');
    dispatchedCalls.push({ url, body: bodyStr });

    if (url === 'https://api.uptimerobot.com/v2/getMonitors') {
      // Simulate slow external UptimeRobot response to verify Watchdog route is excluded from API latency!
      await new Promise((r) => setTimeout(r, 45));
      if (uptimeRobotShouldFail) {
        return new Response('Gateway Timeout', { status: 504 });
      }
      const nowEpochSec = Math.floor(Date.now() / 1000);
      return new Response(
        JSON.stringify({
          stat: 'ok',
          monitors: [
            {
              id: 778801,
              friendly_name: 'Tokra Fresh Storefront',
              url: 'https://tokra.pk',
              status: 2,
              custom_uptime_ratio: '99.98-99.95',
              average_response_time: '165',
              response_times: [{ datetime: nowEpochSec, value: 142 }],
              logs: [],
            },
            {
              id: 778802,
              friendly_name: 'Tokra Products API',
              url: 'https://tokra.pk/api/products',
              status: 9,
              custom_uptime_ratio: '94.20-98.10',
              average_response_time: '310',
              response_times: [{ datetime: nowEpochSec - 60, value: 295 }],
              logs: [
                {
                  type: 1,
                  datetime: nowEpochSec - 600,
                  duration: 750, // 12m 30s
                  reason: { code: '503', detail: 'Service Unavailable' },
                },
              ],
            },
          ],
        }),
        { status: 200 }
      );
    }

    if (url.startsWith('https://discord.com/api/webhooks/')) {
      if (discordShouldFail) {
        return new Response('Discord Outage', { status: 500 });
      }
      return new Response('', { status: 204 });
    }

    if (url === 'https://api.brevo.com/v3/smtp/email') {
      return new Response(JSON.stringify({ messageId: 'msg-8pm' }), { status: 201 });
    }

    return origFetch(input, init);
  }) as typeof fetch;

  try {
    // 1. Verify GET /api/admin/watchdog-report?fresh=1 returns clean Health & Security payload (ZERO business/accounting fields)
    const repRes = await handleApiRequest(
      new Request('https://tokra.test/api/admin/watchdog-report?fresh=1', {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env
    );
    assert.equal(repRes.status, 200);
    const report = (await repRes.json()) as Record<string, unknown> & {
      dateKey: string;
      generatedAtPkt: string;
      verdict: { level: string; label: string; reasons: string[] };
      summary: {
        uptimeLabel: string;
        avgLoadLabel: string;
        storefrontApiLabel: string;
        server500Count: number;
        failedAdminLoginsCount: number;
      };
      uptimeRobot: {
        available: boolean;
        overallStatus: string;
        statusHeadline: string;
        monitorsTotal: number;
        monitorsUp: number;
        monitorsDown: number;
        monitors: Array<{
          friendlyName: string;
          displayUrl: string;
          statusLabel: string;
          uptime24hPercent: number | null;
          uptime7dPercent: number | null;
          avgResponseTimeMs: number | null;
          latestResponseTimeMs: number | null;
        }>;
        downtimeIncidents24h: Array<{
          monitorName: string;
          startedAtPkt: string;
          durationSec: number;
          durationLabel: string;
          reason: string;
        }>;
      };
      performance: {
        avgPageLoadSec: number | null;
        storefrontApiSamples: number;
        adminApiSamples: number;
        peakApiMs: number | null;
        slowestEndpoints: Array<{ route: string; scope: string; avgMs: number; calls: number }>;
      };
      errorsAndRateLimits: { server500Count: number; rateLimitBlocks: number; recentEvents: Array<unknown> };
      security: { adminLoginsToday: Array<{ username: string }> };
      trafficAndStorefront: {
        uniqueVisitorsToday: number;
        pageViewsToday: number;
        topViewedToday: Array<{ productId: string }>;
        outOfStockCount: number;
        outOfStockItems: Array<{ productId: string; nameEn: string }>;
      };
      last7Days: Array<Record<string, unknown>>;
    };

    // Confirm removed business/accounting fields do NOT exist in Watchdog payload
    assert.equal('ordersAndSales' in report, false);
    assert.equal('khataAndCashFlow' in report, false);
    assert.equal('riderActivity' in report, false);
    assert.equal('productsAndInventory' in report, false);
    assert.equal('totalOrders' in report.last7Days[0], false);
    assert.equal('netRevenue' in report.last7Days[0], false);

    assert.equal(report.dateKey, today);
    assert.match(report.generatedAtPkt, /PKT$/);
    assert.equal(report.verdict.level, 'action_needed');
    assert.equal(report.verdict.label, 'Action Needed');

    // Per-monitor UptimeRobot accuracy (2 monitors: 1 UP + 1 DOWN -> "1 of 2 Monitors DOWN")
    assert.equal(report.uptimeRobot.available, true);
    assert.equal(report.uptimeRobot.overallStatus, 'down');
    assert.equal(report.uptimeRobot.statusHeadline, '1 of 2 Monitors DOWN');
    assert.equal(report.uptimeRobot.monitorsTotal, 2);
    assert.equal(report.uptimeRobot.monitorsUp, 1);
    assert.equal(report.uptimeRobot.monitorsDown, 1);
    const downMon = report.uptimeRobot.monitors.find((m) => m.friendlyName === 'Tokra Products API');
    const upMon = report.uptimeRobot.monitors.find((m) => m.friendlyName === 'Tokra Fresh Storefront');
    assert.ok(downMon && upMon);
    assert.equal(downMon!.statusLabel, 'DOWN');
    assert.equal(downMon!.displayUrl, 'tokra.pk/api/products');
    assert.equal(upMon!.statusLabel, 'UP');
    assert.equal(upMon!.latestResponseTimeMs, 142);

    assert.equal(report.uptimeRobot.downtimeIncidents24h.length, 1);
    const inc = report.uptimeRobot.downtimeIncidents24h[0];
    assert.equal(inc.monitorName, 'Tokra Products API');
    assert.match(inc.startedAtPkt, /PKT$/);
    assert.equal(inc.durationLabel, '12m 30s');
    assert.ok(inc.reason.includes('HTTP 503'));

    // Storefront vs Admin API latency tracked, Watchdog route excluded!
    assert.equal(report.performance.avgPageLoadSec, 1.4);
    assert.ok(report.performance.storefrontApiSamples >= 2); // /api/login + /api/products
    assert.equal(report.performance.adminApiSamples, 1); // ONLY /api/admin/orders, NOT /api/admin/watchdog-report!
    assert.equal(
      report.performance.slowestEndpoints.some((ep) => ep.route.includes('watchdog-report')),
      false,
      '/api/admin/watchdog-report must be excluded from slowestEndpoints'
    );

    // Call watchdog-report a 2nd time and verify sample counts did NOT grow from the 1st watchdog-report call
    const repRes2 = await handleApiRequest(
      new Request('https://tokra.test/api/admin/watchdog-report', {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env
    );
    assert.equal(repRes2.status, 200);
    const report2 = (await repRes2.json()) as typeof report;
    assert.equal(report2.performance.storefrontApiSamples, report.performance.storefrontApiSamples);
    assert.equal(report2.performance.adminApiSamples, report.performance.adminApiSamples);

    assert.equal(report.trafficAndStorefront.uniqueVisitorsToday, 1);
    assert.ok(report.trafficAndStorefront.topViewedToday.some((i) => i.productId === 'tomato'));
    assert.ok(report.trafficAndStorefront.outOfStockItems.some((i) => i.productId === 'mango'));
    assert.equal(report.security.adminLoginsToday.length, 1);
    assert.equal(report.last7Days.length, 7);

    // 2. Verify 8:00 PM PKT Cron ("0 15 * * *") dispatches Clean Brevo HTML/Text Email + Color-Coded Discord Embed
    dispatchedCalls.length = 0;
    const workerEnv = {
      ...env,
      ASSETS: { async fetch() { return new Response('ok'); } },
    };
    await worker.scheduled({ cron: '0 15 * * *' }, workerEnv);

    const brevoCronCall = dispatchedCalls.find((c) => c.url === 'https://api.brevo.com/v3/smtp/email');
    const discordCronCall = dispatchedCalls.find((c) => c.url.startsWith('https://discord.com/api/webhooks/'));
    assert.ok(brevoCronCall, 'Expected 8 PM cron to send Brevo report email');
    assert.ok(discordCronCall, 'Expected 8 PM cron to send Discord webhook embed');

    const brevoPayload = JSON.parse(brevoCronCall!.body) as {
      to: Array<{ email: string }>;
      subject: string;
      htmlContent: string;
      textContent: string;
    };
    assert.equal(brevoPayload.to[0].email, 'founder@tokra.pk');
    assert.ok(brevoPayload.subject.includes('Action Needed'));
    assert.ok(brevoPayload.htmlContent.includes('1 of 2 Monitors DOWN'));
    assert.ok(brevoPayload.htmlContent.includes('Tokra Fresh Storefront'));
    assert.ok(brevoPayload.htmlContent.includes('Tokra Products API'));
    assert.ok(brevoPayload.htmlContent.includes('12m 30s'));
    assert.ok(brevoPayload.htmlContent.includes('HTTP 503'));
    assert.ok(brevoPayload.textContent.includes('UPTIMEROBOT MONITORS & INCIDENTS'));
    assert.ok(brevoPayload.textContent.includes('SECURITY & ADMIN ACCESS'));

    // Strictly verify ZERO business/accounting text and ZERO A./B./C. letter prefixes in Email
    for (const forbidden of [
      'A. Orders',
      'B. Khata',
      'C. Products',
      'D. Customers',
      'E. Rider',
      'F. Website',
      'G. Security',
      'Net Revenue',
      'Live Wallet',
      'Unsettled Rider',
      'Best-Selling',
      'xkeysib-test-daily-report',
      'ur998877-readonlykey123456',
    ]) {
      assert.equal(brevoPayload.htmlContent.includes(forbidden), false, `HTML email must not contain "${forbidden}"`);
      assert.equal(brevoPayload.textContent.includes(forbidden), false, `Text email must not contain "${forbidden}"`);
    }

    // Verify Discord payload uses clean Embed within Discord limits and zero business/accounting text
    const discordPayload = JSON.parse(discordCronCall!.body) as {
      embeds?: Array<{
        title: string;
        description: string;
        color: number;
        fields: Array<{ name: string; value: string }>;
        footer?: { text: string };
      }>;
    };
    assert.ok(Array.isArray(discordPayload.embeds) && discordPayload.embeds.length === 1);
    const embed = discordPayload.embeds![0];
    assert.equal(embed.color, 0xdc2626); // Red for Action Needed
    assert.ok(embed.title.length <= 256);
    assert.ok(embed.fields.length >= 4 && embed.fields.length <= 25);
    let totalEmbedChars = embed.title.length + embed.description.length + (embed.footer?.text.length ?? 0);
    for (const fld of embed.fields) {
      assert.ok(fld.name.length <= 256);
      assert.ok(fld.value.length <= 1024, `Field "${fld.name}" exceeded 1024 chars`);
      totalEmbedChars += fld.name.length + fld.value.length;
    }
    assert.ok(totalEmbedChars <= 6000, `Total embed chars (${totalEmbedChars}) exceeded 6000`);

    const serializedEmbed = JSON.stringify(embed);
    assert.ok(serializedEmbed.includes('1 of 2 Monitors DOWN'));
    assert.ok(serializedEmbed.includes('Tokra Fresh Storefront'));
    assert.ok(serializedEmbed.includes('Tokra Products API'));
    assert.ok(serializedEmbed.includes('12m 30s'));
    assert.ok(serializedEmbed.includes('HTTP 503'));
    for (const forbidden of [
      'A. Orders',
      'B. Khata',
      'Net Revenue',
      'Live Galla',
      'Unsettled Pending',
      'Best-Selling',
      'xkeysib-test-daily-report',
      'ur998877-readonlykey123456',
    ]) {
      assert.equal(serializedEmbed.includes(forbidden), false, `Discord embed must not contain "${forbidden}"`);
    }

    // 3. Fault Isolation: UptimeRobot 504 + Discord 500 must NOT break manual report generation or Brevo delivery!
    uptimeRobotShouldFail = true;
    discordShouldFail = true;
    const manualSendRes = await handleApiRequest(
      new Request('https://tokra.test/api/admin/watchdog-report/send', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'cf-connecting-ip': '198.51.100.240' },
      }),
      env
    );
    assert.equal(manualSendRes.status, 200);
    const manualBody = (await manualSendRes.json()) as {
      ok: boolean;
      delivery: { emailSent: boolean; discordSent: boolean };
      report: { uptimeRobot: { available: boolean }; verdict: { level: string } };
    };
    assert.equal(manualBody.ok, true);
    assert.equal(manualBody.report.uptimeRobot.available, false);
    assert.equal(manualBody.report.verdict.level, 'warning');
    assert.equal(manualBody.delivery.emailSent, true);
    assert.equal(manualBody.delivery.discordSent, false);

    // 4. Nightly 12:15 AM PKT Cron ("15 19 * * *") prunes daily_visitor_hashes > 2d and security_audit_events > 14d WITHOUT sending 8 PM report
    const oldVisitorDate = shiftPktDateKey(today, -4);
    const oldSecurityDate = shiftPktDateKey(today, -16);
    sqliteDb
      .prepare("INSERT INTO daily_visitor_hashes (date_key, visitor_hash, created_at) VALUES (?, 'oldhash123', datetime('now', '-4 days'))")
      .run(oldVisitorDate);
    sqliteDb
      .prepare(
        "INSERT INTO security_audit_events (id, created_at, date_key, event_type, username, ip, geo, details) VALUES ('sec_old_16d', datetime('now', '-16 days'), ?, 'admin_login_success', 'admintokra', '127.0.0.1', 'PK', 'Old')"
      )
      .run(oldSecurityDate);

    dispatchedCalls.length = 0;
    await worker.scheduled({ cron: '15 19 * * *' }, workerEnv);

    assert.equal(
      dispatchedCalls.some((c) => c.url.includes('brevo.com') || c.url.includes('discord.com')),
      false,
      'Nightly 12:15 AM maintenance cron must NOT send the 8 PM report'
    );
    const oldVisLeft = sqliteDb
      .prepare('SELECT COUNT(*) AS cnt FROM daily_visitor_hashes WHERE date_key = ?')
      .get(oldVisitorDate) as { cnt: number };
    assert.equal(oldVisLeft.cnt, 0);
    const todayVisLeft = sqliteDb
      .prepare('SELECT COUNT(*) AS cnt FROM daily_visitor_hashes WHERE date_key = ?')
      .get(today) as { cnt: number };
    assert.equal(todayVisLeft.cnt, 1);
    const oldSecLeft = sqliteDb
      .prepare("SELECT COUNT(*) AS cnt FROM security_audit_events WHERE id = 'sec_old_16d'")
      .get() as { cnt: number };
    assert.equal(oldSecLeft.cnt, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('33-Page Upgrade: /api/health, Cancel Requests (Keep & Approve), Customer Block/Orders & Review Feature/Delete', async () => {
  const { sqliteDb, env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.241');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  // 1. Public /api/health fast liveness + D1 ping
  const healthRes = await handleApiRequest(new Request('https://tokra.test/api/health'), env);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get('Cache-Control'), 'no-store');
  const healthBody = (await healthRes.json()) as { status: string; db_ok: boolean; latency_ms: number };
  assert.equal(healthBody.status, 'ok');
  assert.equal(healthBody.db_ok, true);
  assert.ok(typeof healthBody.latency_ms === 'number' && healthBody.latency_ms >= 0);

  // 2. Place an order, submit guest cancel request, keep it, then approve cancel
  const orderRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.81' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_CancelFlowTest12345678',
          customerName: 'Usman Cancel Test',
          customerPhone: '03005551122',
        })
      ),
    }),
    env
  );
  assert.equal(orderRes.status, 201);
  const createdOrder = (await orderRes.json()) as { id: string; orderNumber: string };

  // Missing reason fails with 400
  const badCancelRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders/cancel-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.81' },
      body: JSON.stringify({ orderNumber: createdOrder.orderNumber, phone: '03005551122', reason: 'no' }),
    }),
    env
  );
  assert.equal(badCancelRes.status, 400);

  // Valid guest cancel request sets cancel_requested = 1
  const reqCancelRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders/cancel-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.81' },
      body: JSON.stringify({
        orderNumber: createdOrder.orderNumber,
        phone: '+923005551122',
        reason: 'Ordered wrong quantity by mistake',
      }),
    }),
    env
  );
  assert.equal(reqCancelRes.status, 200);
  const flaggedRow = sqliteDb
    .prepare('SELECT cancel_requested, cancel_reason, status FROM orders WHERE id = ?')
    .get(createdOrder.id) as { cancel_requested: number; cancel_reason: string; status: string };
  assert.equal(flaggedRow.cancel_requested, 1);
  assert.equal(flaggedRow.cancel_reason, 'Ordered wrong quantity by mistake');
  assert.equal(flaggedRow.status, 'pending');

  // Admin clicks "Keep Order"
  const keepRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/orders/${createdOrder.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ cancelAction: 'keep' }),
    }),
    env
  );
  assert.equal(keepRes.status, 200);
  const keptRow = sqliteDb
    .prepare('SELECT cancel_requested, status FROM orders WHERE id = ?')
    .get(createdOrder.id) as { cancel_requested: number; status: string };
  assert.equal(keptRow.cancel_requested, 0);
  assert.equal(keptRow.status, 'pending');

  // Admin clicks "Approve Cancel" -> cancels order
  const approveRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/orders/${createdOrder.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ cancelAction: 'approve' }),
    }),
    env
  );
  assert.equal(approveRes.status, 200);
  const cancelledRow = sqliteDb
    .prepare('SELECT cancel_requested, status FROM orders WHERE id = ?')
    .get(createdOrder.id) as { cancel_requested: number; status: string };
  assert.equal(cancelledRow.cancel_requested, 0);
  assert.equal(cancelledRow.status, 'cancelled');

  // 3. Customer Directory: register customer, view admin orders, block -> blocks checkout & login, unblock -> works
  const regRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.82' },
      body: JSON.stringify({
        name: 'Tariq Block Test',
        username: 'tariq_block_test',
        email: 'tariq.block@example.com',
        phone: '03005551122',
        password: 'CustomerPassword123!',
      }),
    }),
    env
  );
  assert.equal(regRes.status, 201);
  const regData = (await regRes.json()) as { user: { uid: string } };
  const custId = regData.user.uid;

  const custOrdersRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/customers/${custId}/orders`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(custOrdersRes.status, 200);
  const custOrdersBody = (await custOrdersRes.json()) as { orders: { id: string }[] };
  assert.ok(custOrdersBody.orders.length >= 1);

  // Block customer
  const blockRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/customers/${custId}/block`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ blocked: true, reason: 'Fake orders' }),
    }),
    env
  );
  assert.equal(blockRes.status, 200);

  // Blocked customer cannot login (403)
  const blockedLogin = await loginAs(env, 'tariq_block_test', 'CustomerPassword123!', '203.0.113.82');
  assert.equal(blockedLogin.status, 403);

  // Blocked phone cannot place order (403)
  const blockedOrderRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.82' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_BlockedOrderTest123456',
          customerName: 'Tariq Block Test',
          customerPhone: '03005551122',
        })
      ),
    }),
    env
  );
  assert.equal(blockedOrderRes.status, 403);

  // Unblock restores login
  const unblockRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/customers/${custId}/block`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ blocked: false }),
    }),
    env
  );
  assert.equal(unblockRes.status, 200);
  const unblockedLogin = await loginAs(env, 'tariq_block_test', 'CustomerPassword123!', '203.0.113.82');
  assert.equal(unblockedLogin.status, 200);

  // 4. Review feature toggle & crimson delete
  sqliteDb
    .prepare(
      "INSERT INTO reviews (id, order_id, customer_name, phone, rating, comment, admin_reply, created_at) VALUES ('rev_feat_1', ?, 'Usman', '03005551122', 5, 'Super fresh produce!', '', datetime('now'))"
    )
    .run(createdOrder.id);

  const featRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/reviews/rev_feat_1/feature', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ featured: true }),
    }),
    env
  );
  assert.equal(featRes.status, 200);
  const revFeaturedRow = sqliteDb
    .prepare('SELECT featured FROM reviews WHERE id = ?')
    .get('rev_feat_1') as { featured: number };
  assert.equal(revFeaturedRow.featured, 1);

  const delRevRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/reviews/rev_feat_1', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(delRevRes.status, 200);
  const revGone = sqliteDb
    .prepare('SELECT COUNT(*) AS cnt FROM reviews WHERE id = ?')
    .get('rev_feat_1') as { cnt: number };
  assert.equal(revGone.cnt, 0);
});

test('33-Page Upgrade: Extended Riders, Bank Rider Settlement, Security Controls, Maintenance Gate, Session Revoke & Diagnostics', async () => {
  const { sqliteDb, env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.242');
  assert.equal(adminLogin.status, 200);
  let adminToken = adminLogin.data.token!;

  // 1. Create Rider with full Page 25 login credentials + CNIC/vehicle/zone fields
  const createRiderRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/riders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Bilal Fleet Rider',
        phone: '03009998877',
        username: 'rider_bilal_fleet',
        password: 'RiderPass123!',
        cnic: '36401-7654321-1',
        vehicleType: 'Motorcycle / Bike',
        vehiclePlate: 'AWL-7788',
        zone: 'Central Town',
        emergencyContact: '03001112233',
      }),
    }),
    env
  );
  assert.equal(createRiderRes.status, 201);
  const riderLogin = await loginAs(env, 'rider_bilal_fleet', 'RiderPass123!', '203.0.113.85');
  assert.equal(riderLogin.status, 200);
  const riderProfile = (riderLogin.data as { riderProfile?: { uid: string; zone?: string; vehiclePlate?: string } }).riderProfile;
  assert.equal(riderProfile?.zone, 'Central Town');
  assert.equal(riderProfile?.vehiclePlate, 'AWL-7788');
  const riderUid = riderProfile!.uid;

  // Assign a delivered unpaid COD order to rider and settle into Bank Account
  const today = getTodayDateKey();
  sqliteDb
    .prepare(
      `INSERT INTO orders (id, order_number, customer_name, customer_phone, house_no, delivery_slot, delivery_date, items_json, subtotal, delivery_fee, total, status, payment_method, payment_status, payment_collected_method, rider_id, rider_name, date_key, created_at)
       VALUES ('ord_settle_bank_1', 'TK-1225-9001', 'Bilal Customer', '03007776655', 'Street 2', 'morning', ?, '[]', 1000, 0, 1000, 'delivered', 'cod', 'paid', 'cash', ?, 'Bilal Fleet Rider', ?, datetime('now'))`
    )
    .run(today, riderUid, today);

  const settleBankRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/rider-settlements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        riderId: riderUid,
        amount: 1000,
        receivedIn: 'bank',
        receivedBy: 'Zaid Admin',
        note: 'Evening bank deposit',
      }),
    }),
    env
  );
  assert.equal(settleBankRes.status, 201);
  const bankTransferRow = sqliteDb
    .prepare("SELECT COUNT(*) AS cnt FROM bank_transfers WHERE note LIKE '%Rider COD Bank Deposit%'")
    .get() as { cnt: number };
  assert.ok(bankTransferRow.cnt >= 1, 'Bank rider settlement must record a Cash->Bank transfer');

  // 2. Site Security Controls & Maintenance Mode 503 checkout gate
  const putCtrlRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/security-controls', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        maintenanceMode: true,
        maintenanceMessage: 'Restocking fresh mandi produce, back in 15 mins.',
      }),
    }),
    env
  );
  assert.equal(putCtrlRes.status, 200);

  const maintOrderRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.86' },
      body: JSON.stringify({
        customerName: 'Maint Test',
        customerPhone: '03004443322',
        houseNo: 'Street 9',
        deliverySlot: 'morning',
        paymentMethod: 'cod',
        lat: 30.2906,
        lng: 73.0658,
        items: [{ productId: 'tomato', qty: 1 }],
      }),
    }),
    env
  );
  assert.equal(maintOrderRes.status, 503);

  // Turn maintenance back off
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/security-controls', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ maintenanceMode: false }),
    }),
    env
  );

  // 3. Watchdog Diagnostics & Clear Logs
  const diagRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/watchdog-diagnostics', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(diagRes.status, 200);
  const diagBody = (await diagRes.json()) as {
    ok: boolean;
    report: { storageAndRecovery?: { d1Healthy: boolean; activeRidersCount: number } };
  };
  assert.equal(diagBody.ok, true);
  assert.equal(diagBody.report.storageAndRecovery?.d1Healthy, true);
  assert.ok((diagBody.report.storageAndRecovery?.activeRidersCount ?? 0) >= 1);

  const clearLogsRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/watchdog-logs', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(clearLogsRes.status, 200);

  // 4. Revoke All Admin Sessions rotates token_version & invalidates old adminToken
  const oldToken = adminToken;
  const revokeRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/sessions/revoke-all', {
      method: 'POST',
      headers: { Authorization: `Bearer ${oldToken}` },
    }),
    env
  );
  assert.equal(revokeRes.status, 200);
  const revokeBody = (await revokeRes.json()) as { ok: boolean; token: string };
  assert.equal(revokeBody.ok, true);
  assert.ok(revokeBody.token && revokeBody.token !== oldToken);
  adminToken = revokeBody.token;

  const revokedCountRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM revoked_tokens').first<{ cnt: number }>();
  assert.ok(Number(revokedCountRow?.cnt ?? 0) >= 1, 'Expected revoked token hash persisted in revoked_tokens');

  const oldTokenCheck = await handleApiRequest(
    new Request('https://tokra.test/api/admin/security-controls', {
      headers: { Authorization: `Bearer ${oldToken}` },
    }),
    env
  );
  assert.equal(oldTokenCheck.status, 401);

  const newTokenCheck = await handleApiRequest(
    new Request('https://tokra.test/api/admin/security-controls', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(newTokenCheck.status, 200);
});

test('Zero-Inventory Mandi Profit Model: Delivered-Only Sales, Anti-Double-Counting (Supplier Udhaar, Rider COD, Non-Op Flows), Pre-Settlement Warning & Immutable Reset', async () => {
  const { env } = createTestContext();
  const today = getTodayDateKey();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.245');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  // Seed product & rider
  const seedProdRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/products/prod_mandi_test_1', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        nameEn: 'Tomatoes',
        nameUr: 'ٹماٹر',
        category: 'everyday',
        unit: 'kg',
        pricePerUnit: 1000,
        inStock: true,
        showOnHome: true,
      }),
    }),
    env
  );
  assert.equal(seedProdRes.status, 200);
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ deliveryFee: 0, freeDeliveryAbove: 500 }),
    }),
    env
  );
  const riderRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/riders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Mandi Test Rider',
        username: 'mandi_cod_rider',
        phone: '03007771122',
        password: 'RiderPass!2026',
      }),
    }),
    env
  );
  assert.equal(riderRes.status, 201);
  const riderUid = ((await riderRes.json()) as { uid: string }).uid;
  const riderLogin = await loginAs(env, 'mandi_cod_rider', 'RiderPass!2026', '198.51.100.246');
  const riderToken = riderLogin.data.token!;

  // 1. Place TWO online orders: Order A (Rs 10,000, Delivered COD by Rider) and Order B (Rs 5,000, stays Pending -> MUST BE EXCLUDED!)
  for (const spec of [
    { id: 'ord_MandiDelivered00001', num: 'TK-MND-01', qty: 10, phone: '03001112233' },
    { id: 'ord_MandiPending0000002', num: 'TK-MND-02', qty: 5, phone: '03001112244' },
  ]) {
    const oRes = await handleApiRequest(
      new Request('https://tokra.test/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.247' },
        body: JSON.stringify({
          id: spec.id,
          orderNumber: spec.num,
          customerName: 'Buyer',
          customerPhone: spec.phone,
          houseNo: 'Street 5',
          deliverySlot: 'morning',
          items: [
            {
              productId: 'prod_mandi_test_1',
              nameEn: 'Tomatoes',
              nameUr: 'ٹماٹر',
              qty: spec.qty,
              unit: 'kg',
              pricePerUnit: 1000,
              lineTotal: spec.qty * 1000,
            },
          ],
          subtotal: spec.qty * 1000,
          deliveryFee: 0,
          total: spec.qty * 1000,
          paymentMethod: 'cod',
          dateKey: today,
        }),
      }),
      env
    );
    assert.equal(oRes.status, 201);
  }

  // Assign & Deliver ONLY Order A via Rider COD (Rs 10,000)
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/orders/ord_MandiDelivered00001', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'confirmed', riderId: riderUid, riderName: 'Mandi Test Rider' }),
    }),
    env
  );
  const compRes = await handleApiRequest(
    new Request('https://tokra.test/api/rider/orders/ord_MandiDelivered00001/complete-delivery', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${riderToken}` },
      body: JSON.stringify({ method: 'cash' }),
    }),
    env
  );
  assert.equal(compRes.status, 200);

  // 2. Offline Counter Sale Rs 20,000 (Cash)
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/channel-sales', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ channel: 'offline_dukaan', amount: 20000, paymentMethod: 'cash', dateKey: today, note: 'Counter cash' }),
    }),
    env
  );

  // 3. Supplier Mandi Purchase Bill = Rs 15,000 (Rs 5,000 paid cash now + Rs 10,000 Udhaar)
  //    Then pay Rs 6,000 of Supplier Udhaar via Parties -> Give Payment: MUST NOT reduce Net Profit twice!
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ id: 'sup_haji_aslam', supplier: { name: 'Haji Aslam Sabzi Mandi', phone: '03006912345', balance: 0 } }),
    }),
    env
  );
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'pur_mandi_bill_1',
        purchase: {
          supplierId: 'sup_haji_aslam',
          supplierName: 'Haji Aslam Sabzi Mandi',
          vegetableName: 'Mixed Sabzi',
          kgBought: 100,
          ratePerKg: 150,
          totalAmount: 15000,
          amountPaidNow: 5000,
          paymentMethod: 'cash',
          dateKey: today,
        },
      }),
    }),
    env
  );
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/supplier-payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'sp_mandi_udhaar_1',
        payment: {
          supplierId: 'sup_haji_aslam',
          supplierName: 'Haji Aslam Sabzi Mandi',
          amount: 6000,
          paymentMethod: 'cash',
          dateKey: today,
          note: 'Old udhaar installment',
        },
      }),
    }),
    env
  );

  // 4. Operating Expense (Rs 2,000 transport) + Staff Salary (Rs 1,500) + Customer Refund (Rs 500 cash)
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'exp_mandi_trans_1',
        expense: { category: 'phadi_kiraya', amount: 2000, paymentMethod: 'cash', dateKey: today, note: 'Mandi Suzuki' },
      }),
    }),
    env
  );
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/equity-payouts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personName: 'Helper Ali',
        role: 'staff',
        payoutType: 'salary',
        amount: 1500,
        paymentMethod: 'cash',
        dateKey: today,
      }),
    }),
    env
  );
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/refunds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        customerName: 'Buyer',
        amount: 500,
        refundMode: 'cash',
        reason: 'Damaged tomatoes',
        dateKey: today,
      }),
    }),
    env
  );

  // 5. Non-Operating Flows (MUST NOT change Weekly Net Profit!):
  //    - Cash -> Bank Transfer Rs 1,000
  //    - Fresh Investment Rs 50,000 (Bank) + Capital Spend Rs 8,000 (Bank)
  //    - Partner Advance Withdrawal Rs 1,200 (Cash)
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/bank-transfers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ amount: 1000, dateKey: today, note: 'Bank deposit' }),
    }),
    env
  );
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/capital-transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personId: 'owner',
        personName: 'Me (Owner)',
        role: 'owner',
        txType: 'in',
        amount: 50000,
        paymentMethod: 'bank',
        dateKey: today,
      }),
    }),
    env
  );
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/capital-transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personId: 'owner',
        personName: 'Me (Owner)',
        role: 'owner',
        txType: 'purchase',
        title: 'Digital Scale',
        amount: 8000,
        paymentMethod: 'bank',
        dateKey: today,
      }),
    }),
    env
  );
  await handleApiRequest(
    new Request('https://tokra.test/api/admin/partner-withdrawals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        personId: 'partner_1',
        personName: 'Salman',
        role: 'partner',
        amount: 1200,
        paymentMethod: 'cash',
        dateKey: today,
        note: 'Partner advance',
      }),
    }),
    env
  );

  // EXPECTED EXACT ZERO-INVENTORY MANDI NUMBERS:
  // Total Weekly Sales = 10,000 (Delivered Online) + 20,000 (Offline) = 30,000 (Pending Rs 5,000 order EXCLUDED!)
  // Total Weekly Costs = 15,000 (Mandi Cash+Udhaar Bill ONCE!) + 2,000 (OpEx) + 1,500 (Staff Salary) + 500 (Refund) = 19,000
  // Weekly Net Profit  = 30,000 - 19,000 = 11,000 (Supplier Udhaar Rs 6,000, Bank Transfer Rs 1,000, Capital Rs 50k/-8k, Partner Advance Rs 1,200 ALL EXCLUDED!)
  const anaRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/analytics?start=${today}&end=${today}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(anaRes.status, 200);
  const ana = (await anaRes.json()) as {
    overview: {
      onlineOrdersTotal: number;
      dukaanNaqad: number;
      totalCombinedSales: number;
      mandiPurchasesTotal: number;
      deliveryExpensesTotal: number;
      fixedStaffSalariesPaid: number;
      refundsTotal: number;
      netBusinessProfit: number;
    };
  };
  assert.equal(ana.overview.onlineOrdersTotal, 10000);
  assert.equal(ana.overview.dukaanNaqad, 20000);
  assert.equal(ana.overview.totalCombinedSales, 30000);
  assert.equal(ana.overview.mandiPurchasesTotal, 15000);
  assert.equal(ana.overview.deliveryExpensesTotal, 2000);
  assert.equal(ana.overview.fixedStaffSalariesPaid, 1500);
  assert.equal(ana.overview.refundsTotal, 500);
  assert.equal(ana.overview.netBusinessProfit, 11000);

  // 6. Check Tijori Workspace BEFORE Rider COD Collection:
  //    - Pre-Settlement Safety Check MUST flag unsettledRiderCodTotal = Rs 10,000 (1 rider)
  //    - Cash in Hand (Galla) = 20,000 (offline) - 5,000 (mandi paid) - 6,000 (supp pay) - 2,000 (exp) - 1,500 (sal) - 500 (refund) - 1,000 (bank transfer) - 1,200 (partner advance) = 2,800 (does NOT include Rider's Rs 10,000 yet!)
  let wsRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/tijori-workspace?endDate=${today}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(wsRes.status, 200);
  let ws = (await wsRes.json()) as {
    cashInHand: number;
    bankBalance: number;
    unsettledRiderCodTotal: number;
    unsettledRidersCount: number;
    fridayHisab: {
      hasUnsettledPeriod: boolean;
      combinedSales: number;
      refundsTotal: number;
      totalCosts: number;
      split: { netProfit: number; investmentFundShare: number; allahFundShare: number };
      settlements: unknown[];
    };
  };
  assert.equal(ws.unsettledRiderCodTotal, 10000);
  assert.equal(ws.unsettledRidersCount, 1);
  assert.equal(ws.cashInHand, 2800);
  assert.equal(ws.fridayHisab.combinedSales, 30000);
  assert.equal(ws.fridayHisab.refundsTotal, 500);
  assert.equal(ws.fridayHisab.totalCosts, 19000);
  assert.equal(ws.fridayHisab.split.netProfit, 11000);
  assert.equal(ws.fridayHisab.split.investmentFundShare, 1100);
  assert.equal(ws.fridayHisab.split.allahFundShare, 1100);

  // 7. Collect Rs 10,000 COD Cash from Rider into Galla ->
  //    - unsettledRiderCodTotal drops 10,000 -> 0
  //    - Cash in Hand (Galla) jumps 2,800 -> 12,800
  //    - Weekly Sales & Weekly Net Profit remain EXACTLY 30,000 and 11,000 (ZERO double-counting!)
  const settleRiderRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/rider-settlements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ riderId: riderUid, receivedIn: 'cash', note: 'COD collected at counter' }),
    }),
    env
  );
  assert.equal(settleRiderRes.status, 201);

  wsRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/tijori-workspace?endDate=${today}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  ws = (await wsRes.json()) as typeof ws;
  assert.equal(ws.unsettledRiderCodTotal, 0);
  assert.equal(ws.unsettledRidersCount, 0);
  assert.equal(ws.cashInHand, 12800);
  assert.equal(ws.fridayHisab.combinedSales, 30000);
  assert.equal(ws.fridayHisab.split.netProfit, 11000);

  // 8. Settle & Lock Friday -> Immutable record saved & active week profit counter resets to Rs 0!
  const friSettleRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/friday-hisab/settle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ periodEnd: today, payoutMethod: 'cash', note: 'Weekly Friday Lock' }),
    }),
    env
  );
  assert.equal(friSettleRes.status, 201);

  wsRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/tijori-workspace?endDate=${today}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  ws = (await wsRes.json()) as typeof ws;
  assert.equal(ws.fridayHisab.hasUnsettledPeriod, false);
  assert.equal(ws.fridayHisab.split.netProfit, 0);
  assert.equal(ws.fridayHisab.settlements.length, 1);
});

test('Customers directory deduplicates normalized Pakistani phone variants and aggregates totals', async () => {
  const { env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.241');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  await env.DB.prepare(
    `INSERT INTO customers (id, name, phone, username, email, zone, last_house_no, total_orders, total_spent, last_order_at, updated_at)
     VALUES ('cust_zaid_acct', 'Zaid Ch', '03257300909', 'zaidch', 'zaid@example.com', 'Scheme No. 2', 'H-14', 2, 400, '2026-12-25T10:00:00Z', '2026-12-25T10:00:00Z')`
  ).run();
  await env.DB.prepare(
    `INSERT INTO customers (id, name, phone, zone, last_house_no, total_orders, total_spent, last_order_at, updated_at)
     VALUES ('923257300909', 'Zaid Ch', '+92 325-7300909', 'Arifwala', 'H-14', 1, 110, '2026-12-24T08:00:00Z', '2026-12-24T08:00:00Z')`
  ).run();
  await env.DB.prepare(
    `INSERT INTO customers (id, name, phone, zone, last_house_no, total_orders, total_spent, last_order_at, updated_at)
     VALUES ('0325-7300909', 'Zaid', '923257300909', 'Arifwala', '', 1, 90, '2026-12-26T09:00:00Z', '2026-12-26T09:00:00Z')`
  ).run();

  const listRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/customers', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(listRes.status, 200);
  const listData = (await listRes.json()) as {
    customers: Array<{
      id: string;
      name: string;
      phone: string;
      zone: string;
      totalOrders: number;
      totalSpent: number;
      blocked: boolean;
    }>;
  };
  assert.equal(listData.customers.length, 1);
  assert.equal(listData.customers[0].id, 'cust_zaid_acct');
  assert.equal(listData.customers[0].phone, '03257300909');
  assert.equal(listData.customers[0].zone, 'Scheme No. 2');
  assert.equal(listData.customers[0].totalOrders, 4);
  assert.equal(listData.customers[0].totalSpent, 600);

  const blockRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/customers/cust_zaid_acct/block', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ blocked: true, reason: 'Duplicate test block' }),
    }),
    env
  );
  assert.equal(blockRes.status, 200);

  const listAfterBlock = await handleApiRequest(
    new Request('https://tokra.test/api/admin/customers', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  const afterData = (await listAfterBlock.json()) as { customers: Array<{ blocked: boolean }> };
  assert.equal(afterData.customers.length, 1);
  assert.equal(afterData.customers[0].blocked, true);
});

test('Site Health watchdog report syncs active recovery code count with Settings account endpoint', async () => {
  const { env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.242');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  const regenRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/account', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        currentPassword: 'StrongAdminPassword123!',
        regenerateRecoveryCodes: true,
      }),
    }),
    env
  );
  assert.equal(regenRes.status, 200);

  const accountRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/account', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(accountRes.status, 200);
  const accountData = (await accountRes.json()) as {
    recoveryCodesRemaining: number;
  };
  assert.equal(accountData.recoveryCodesRemaining, 8);

  const watchdogRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/watchdog-report', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(watchdogRes.status, 200);
  const watchdogData = (await watchdogRes.json()) as {
    storageAndRecovery: { recoveryCodesRemaining: number; recoveryCodesTotal: number };
  };
  assert.equal(watchdogData.storageAndRecovery.recoveryCodesRemaining, 8);
  assert.equal(watchdogData.storageAndRecovery.recoveryCodesTotal, 8);

  const credRow = await env.DB.prepare(
    "SELECT recovery_codes_json FROM admin_credentials WHERE id = 'primary' LIMIT 1"
  ).first<{ recovery_codes_json: string }>();
  const codes = JSON.parse(credRow!.recovery_codes_json) as Array<{ salt: string; hash: string; used: boolean }>;
  codes[0].used = true;
  await env.DB.prepare(
    "UPDATE admin_credentials SET recovery_codes_json = ? WHERE id = 'primary'"
  )
    .bind(JSON.stringify(codes))
    .run();

  const watchdogAfterRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/watchdog-report', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(watchdogAfterRes.status, 200);
  const watchdogAfter = (await watchdogAfterRes.json()) as {
    storageAndRecovery: { recoveryCodesRemaining: number; recoveryCodesTotal: number };
  };
  assert.equal(watchdogAfter.storageAndRecovery.recoveryCodesRemaining, 7);
  assert.equal(watchdogAfter.storageAndRecovery.recoveryCodesTotal, 8);
});

test('Security hardening: legacy 6-char PBKDF2 customer login still works, new signups enforce 8+ chars and weak-password denylist, and /api/voice-order is removed', async () => {
  const { env, sqliteDb } = createTestContext();

  // 1. Seed a legacy customer with an existing 6-char PBKDF2-SHA256 password hash directly in D1
  const salt = new Uint8Array(16).fill(7);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode('ab12cd'),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, keyMaterial, 256)
  );
  const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const legacyHash = `pbkdf2_sha256$${toHex(salt)}$${toHex(derived)}`;
  sqliteDb
    .prepare(
      `INSERT INTO customers (id, name, phone, email, username, password_hash, token_version, created_at, updated_at)
       VALUES ('legacy-cust-1', 'Legacy User', '03007776655', 'legacy@example.com', 'legacy_user', ?, 1, datetime('now'), datetime('now'))`
    )
    .run(legacyHash);

  // Existing legacy customer MUST still be able to log in seamlessly
  const legacyLogin = await loginAs(env, 'legacy_user', 'ab12cd', '198.51.100.245');
  assert.equal(legacyLogin.status, 200);
  assert.equal(legacyLogin.data.user?.role, 'customer');

  // 2. New customer signup rejects <8 char password
  const shortSignup = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.246' },
      body: JSON.stringify({
        name: 'Short Pw',
        username: 'short_pw_user',
        email: 'short@example.com',
        phone: '03007776601',
        password: 'ab12cd',
      }),
    }),
    env
  );
  assert.equal(shortSignup.status, 400);

  // 3. New customer signup rejects common weak 8-char password ("12345678") and username match
  const weakSignup = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.247' },
      body: JSON.stringify({
        name: 'Weak Pw',
        username: 'weak_pw_user',
        email: 'weak@example.com',
        phone: '03007776602',
        password: '12345678',
      }),
    }),
    env
  );
  assert.equal(weakSignup.status, 400);

  const sameAsUserSignup = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.248' },
      body: JSON.stringify({
        name: 'Same User',
        username: 'same_user_pw',
        email: 'same@example.com',
        phone: '03007776603',
        password: 'same_user_pw',
      }),
    }),
    env
  );
  assert.equal(sameAsUserSignup.status, 400);

  // 4. Strong 8+ char password succeeds
  const strongSignup = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.249' },
      body: JSON.stringify({
        name: 'Strong User',
        username: 'strong_user_ok',
        email: 'strong@example.com',
        phone: '03007776604',
        password: 'FreshMandi#2026',
      }),
    }),
    env
  );
  assert.equal(strongSignup.status, 201);

  // 5. Removed /api/voice-order endpoint returns 404
  const voiceRes = await handleApiRequest(
    new Request('https://tokra.test/api/voice-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.250' },
      body: JSON.stringify({ text: '2 kilo aloo' }),
    }),
    env
  );
  assert.equal(voiceRes.status, 404);
});

test('Phase 1A: GET /api/orders/:id masks houseNo for unauthenticated callers and exposes it to admin/owner/assigned rider', async () => {
  const { sqliteDb, env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.251');
  const adminToken = adminLogin.data.token!;

  const regRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.252' },
      body: JSON.stringify({
        name: 'Ayesha Khan',
        username: 'ayesha_orders',
        email: 'ayesha@example.com',
        phone: '03005554433',
        password: 'FreshMandi#2026',
      }),
    }),
    env
  );
  assert.equal(regRes.status, 201);
  const regData = (await regRes.json()) as { token: string; user: { uid: string } };
  const ownerToken = regData.token;
  const ownerUid = regData.user.uid;

  const orderId = 'ord_Phase1AMaskHouseNoTest01';
  const createRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
        'cf-connecting-ip': '198.51.100.253',
      },
      body: JSON.stringify(
        makeOrderPayload({
          id: orderId,
          customerName: 'Ayesha Khan',
          customerPhone: '03005554433',
          houseNo: 'House 88-B, Canal View, Arifwala',
        })
      ),
    }),
    env
  );
  assert.equal(createRes.status, 201);
  sqliteDb.prepare('UPDATE orders SET customer_id = ? WHERE id = ?').run(ownerUid, orderId);

  // 1. Unauthenticated caller -> houseNo is masked
  const unauthRes = await handleApiRequest(
    new Request(`https://tokra.test/api/orders/${orderId}`, {
      headers: { 'cf-connecting-ip': '198.51.100.254' },
    }),
    env
  );
  assert.equal(unauthRes.status, 200);
  const unauthBody = (await unauthRes.json()) as { order: { houseNo: string; customerPhone: string } };
  assert.equal(unauthBody.order.houseNo, '');
  assert.ok(unauthBody.order.customerPhone.includes('••••'));

  // 2. Owning customer -> receives full houseNo
  const ownerRes = await handleApiRequest(
    new Request(`https://tokra.test/api/orders/${orderId}`, {
      headers: { Authorization: `Bearer ${ownerToken}`, 'cf-connecting-ip': '198.51.100.254' },
    }),
    env
  );
  assert.equal(ownerRes.status, 200);
  const ownerBody = (await ownerRes.json()) as { order: { houseNo: string } };
  assert.equal(ownerBody.order.houseNo, 'House 88-B, Canal View, Arifwala');

  // 3. Admin -> receives full houseNo
  const adminRes = await handleApiRequest(
    new Request(`https://tokra.test/api/orders/${orderId}`, {
      headers: { Authorization: `Bearer ${adminToken}`, 'cf-connecting-ip': '198.51.100.254' },
    }),
    env
  );
  assert.equal(adminRes.status, 200);
  const adminBody = (await adminRes.json()) as { order: { houseNo: string } };
  assert.equal(adminBody.order.houseNo, 'House 88-B, Canal View, Arifwala');
});

test('Phase 1A: public GET /api/settings omits rateLimitEnabled and production forbids disabling Turnstile', async () => {
  const { sqliteDb, env } = createTestContext({
    ENVIRONMENT: 'production',
    TURNSTILE_SECRET_KEY: 'test-turnstile-secret-key',
  });

  // 1. Public settings omit rateLimitEnabled
  const pubSetRes = await handleApiRequest(new Request('https://tokra.test/api/settings'), env);
  assert.equal(pubSetRes.status, 200);
  const pubSetBody = (await pubSetRes.json()) as { settings: Record<string, unknown> };
  assert.equal('rateLimitEnabled' in pubSetBody.settings, false);

  // 2. Even if turnstile_enabled = 0 in DB, production POST /api/orders still enforces Turnstile
  sqliteDb.prepare("UPDATE business_settings SET turnstile_enabled = 0 WHERE id = 'business'").run();
  const orderNoToken = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.255' },
      body: JSON.stringify(makeOrderPayload({ id: 'ord_ProdTurnstileCheck01' })),
    }),
    env
  );
  assert.equal(orderNoToken.status, 400);
  const errBody = (await orderNoToken.json()) as { error?: string };
  assert.match(String(errBody.error || ''), /security verification/i);

  // 3. Production PUT /api/admin/security-controls rejects disabling Turnstile
  const devEnv: WorkerEnv = { ...env, ENVIRONMENT: 'development', TURNSTILE_SECRET_KEY: '' };
  const adminLogin = await loginAs(devEnv, 'admintokra', 'StrongAdminPassword123!', '198.51.100.255');
  const adminToken = adminLogin.data.token!;

  const disableAttempt = await handleApiRequest(
    new Request('https://tokra.test/api/admin/security-controls', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ turnstileEnabled: false }),
    }),
    env
  );
  assert.equal(disableAttempt.status, 400);
});

test('Phase 1B: categoryAvailability defaults & persists via PUT /api/admin/settings and supports meat & dairy_eggs products', async () => {
  const { env } = createTestContext();

  // 1. Default public settings include expected categoryAvailability
  const initialRes = await handleApiRequest(new Request('https://tokra.test/api/settings'), env);
  assert.equal(initialRes.status, 200);
  const initialBody = (await initialRes.json()) as {
    settings: { categoryAvailability: Record<string, string> };
  };
  assert.deepEqual(initialBody.settings.categoryAvailability, {
    vegetables: 'available',
    fruits: 'available',
    meat: 'upcoming',
    dairy_eggs: 'upcoming',
  });

  // 2. Admin updates categoryAvailability via PUT /api/admin/settings
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.251');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  const updateRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        businessNameEn: 'Tokra',
        categoryAvailability: {
          vegetables: 'available',
          fruits: 'available',
          meat: 'available',
          dairy_eggs: 'upcoming',
        },
      }),
    }),
    env
  );
  assert.equal(updateRes.status, 200);

  const afterRes = await handleApiRequest(new Request('https://tokra.test/api/settings'), env);
  assert.equal(afterRes.status, 200);
  const afterBody = (await afterRes.json()) as {
    settings: { categoryAvailability: Record<string, string> };
  };
  assert.deepEqual(afterBody.settings.categoryAvailability, {
    vegetables: 'available',
    fruits: 'available',
    meat: 'available',
    dairy_eggs: 'upcoming',
  });

  // 3. Omitting categoryAvailability on a subsequent settings save preserves the existing toggle state
  const keepRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ businessNameEn: 'Tokra' }),
    }),
    env
  );
  assert.equal(keepRes.status, 200);

  const persistedRes = await handleApiRequest(new Request('https://tokra.test/api/settings'), env);
  const persistedBody = (await persistedRes.json()) as {
    settings: { categoryAvailability: Record<string, string> };
  };
  assert.equal(persistedBody.settings.categoryAvailability.meat, 'available');
  assert.equal(persistedBody.settings.categoryAvailability.dairy_eggs, 'upcoming');

  // 4. Admin can create products in meat and dairy_eggs categories
  const createMeat = await handleApiRequest(
    new Request('https://tokra.test/api/admin/products/meat_chicken_1', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        nameEn: 'Fresh Chicken Boneless',
        nameUr: 'بون لیس چکن',
        category: 'meat',
        unit: 'kg',
        pricePerUnit: 780,
        inStock: true,
        showOnHome: true,
      }),
    }),
    env
  );
  assert.equal(createMeat.status, 200);

  const createDairy = await handleApiRequest(
    new Request('https://tokra.test/api/admin/products/dairy_milk_1', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        nameEn: 'Farm Fresh Milk',
        nameUr: 'تازہ دودھ',
        category: 'dairy_eggs',
        unit: 'kg',
        pricePerUnit: 220,
        inStock: true,
        showOnHome: true,
      }),
    }),
    env
  );
  assert.equal(createDairy.status, 200);

  const prodsRes = await handleApiRequest(new Request('https://tokra.test/api/products'), env);
  assert.equal(prodsRes.status, 200);
  const prodsBody = (await prodsRes.json()) as { products: Array<{ id: string; category: string }> };
  assert.equal(prodsBody.products.find((p) => p.id === 'meat_chicken_1')?.category, 'meat');
  assert.equal(prodsBody.products.find((p) => p.id === 'dairy_milk_1')?.category, 'dairy_eggs');
});

test('Multi-unit (litre & piece) products and server-authoritative multi-pack order validation + combined stock deduction', async () => {
  const { env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.145');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  // 1. Admin creates a Litre product (Milk, stock 5 L, Rs 220/L) and Piece product (Bread, stock 10 pcs, Rs 180/pc)
  const createMilk = await handleApiRequest(
    new Request('https://tokra.test/api/admin/products/milk_litre_1', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        nameEn: 'Fresh Buffalo Milk',
        nameUr: 'تازہ دودھ',
        category: 'dairy_eggs',
        unit: 'litre',
        pricePerUnit: 220,
        stockQty: 5,
        inStock: true,
        showOnHome: true,
      }),
    }),
    env
  );
  assert.equal(createMilk.status, 200);

  const createBread = await handleApiRequest(
    new Request('https://tokra.test/api/admin/products/bread_piece_1', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        nameEn: 'Desi Tandoor Bread',
        nameUr: 'روٹی',
        category: 'dairy_eggs',
        unit: 'piece',
        pricePerUnit: 180,
        stockQty: 10,
        inStock: true,
        showOnHome: true,
      }),
    }),
    env
  );
  assert.equal(createBread.status, 200);

  // 2. Reject forged/invalid packMultiplier (e.g., 0.25 is invalid for litre; -1 is invalid; 0.5 is invalid for piece)
  const badLitrePack = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.146' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_BadPackMultiplier01',
          customerPhone: '03004441122',
          items: [
            {
              productId: 'milk_litre_1',
              nameEn: 'Fresh Buffalo Milk',
              nameUr: 'تازہ دودھ',
              unit: 'litre',
              qty: 0.25,
              packMultiplier: 0.25,
              packCount: 1,
              pricePerUnit: 1, // forged low price
              lineTotal: 1,
            },
          ],
        })
      ),
    }),
    env
  );
  assert.equal(badLitrePack.status, 400);

  const badPiecePack = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.147' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_BadPieceMultiplier02',
          customerPhone: '03004441123',
          items: [
            {
              productId: 'bread_piece_1',
              nameEn: 'Desi Tandoor Bread',
              nameUr: 'روٹی',
              unit: 'piece',
              qty: 0.5,
              packMultiplier: 0.5,
              packCount: 1,
              pricePerUnit: 180,
              lineTotal: 90,
            },
          ],
        })
      ),
    }),
    env
  );
  assert.equal(badPiecePack.status, 400);

  // 3. Reject combined multi-pack stock overflow for same product (2 × 2 L + 3 × 0.5 L = 5.5 L > 5 L stock)
  const stockOverflowRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.148' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_CombinedStockOverflow3',
          customerPhone: '03004441124',
          items: [
            {
              productId: 'milk_litre_1',
              nameEn: 'Fresh Buffalo Milk',
              nameUr: 'تازہ دودھ',
              unit: 'litre',
              qty: 4,
              packMultiplier: 2,
              packCount: 2,
              pricePerUnit: 220,
              lineTotal: 880,
            },
            {
              productId: 'milk_litre_1',
              nameEn: 'Fresh Buffalo Milk',
              nameUr: 'تازہ دودھ',
              unit: 'litre',
              qty: 1.5,
              packMultiplier: 0.5,
              packCount: 3,
              pricePerUnit: 220,
              lineTotal: 330,
            },
          ],
        })
      ),
    }),
    env
  );
  assert.equal(stockOverflowRes.status, 400);

  // 4. Valid multi-pack order: Milk 1 L × 2 (Rs 440) + Milk 500 ml × 1 (Rs 110) + Bread 2 Pieces × 1 (Rs 360)
  // Forged client pricePerUnit/lineTotal must be ignored; server computes exact Rs 440 + 110 + 360 = Rs 910
  // Combined stock deducted for milk = 2.5 L (remaining = 2.5 L), bread = 2 pcs (remaining = 8 pcs)
  const validMultiPackRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.149' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_ValidMultiPackOrder004',
          customerPhone: '03004441125',
          items: [
            {
              productId: 'milk_litre_1',
              nameEn: 'Fresh Buffalo Milk',
              nameUr: 'تازہ دودھ',
              unit: 'litre',
              qty: 2,
              packMultiplier: 1,
              packCount: 2,
              pricePerUnit: 1,
              lineTotal: 2,
            },
            {
              productId: 'milk_litre_1',
              nameEn: 'Fresh Buffalo Milk',
              nameUr: 'تازہ دودھ',
              unit: 'litre',
              qty: 0.5,
              packMultiplier: 0.5,
              packCount: 1,
              pricePerUnit: 1,
              lineTotal: 1,
            },
            {
              productId: 'bread_piece_1',
              nameEn: 'Desi Tandoor Bread',
              nameUr: 'روٹی',
              unit: 'piece',
              qty: 2,
              packMultiplier: 2,
              packCount: 1,
              pricePerUnit: 1,
              lineTotal: 1,
            },
          ],
        })
      ),
    }),
    env
  );
  assert.equal(validMultiPackRes.status, 201);
  const created = (await validMultiPackRes.json()) as {
    subtotal: number;
    items: Array<{ productId: string; unit: string; qty: number; packMultiplier?: number; packCount?: number; lineTotal: number }>;
  };
  assert.equal(created.subtotal, 910);
  assert.equal(created.items.length, 3);
  assert.equal(created.items[0].lineTotal, 440);
  assert.equal(created.items[1].lineTotal, 110);
  assert.equal(created.items[2].lineTotal, 360);
  assert.equal(created.items[2].unit, 'piece');

  // Verify combined stock deduction in DB
  const afterProdsRes = await handleApiRequest(new Request('https://tokra.test/api/products'), env);
  const afterProdsBody = (await afterProdsRes.json()) as {
    products: Array<{ id: string; unit: string; stockQty: number | null }>;
  };
  const milkAfter = afterProdsBody.products.find((p) => p.id === 'milk_litre_1');
  const breadAfter = afterProdsBody.products.find((p) => p.id === 'bread_piece_1');
  assert.equal(milkAfter?.unit, 'litre');
  assert.equal(milkAfter?.stockQty, 2.5);
  assert.equal(breadAfter?.unit, 'piece');
  assert.equal(breadAfter?.stockQty, 8);
});

test('Phase 3B: HttpOnly cookie sessions, local vs HTTPS Secure flag, cookie auth, logout revocation & recovery token_version bump', async () => {
  const { env } = createTestContext({ ADMIN_RECOVERY_SECRET: 'VAULT-SECRET-3B' });

  // 1. HTTPS login sets HttpOnly; SameSite=Lax; Path=/; Secure cookie
  const httpsLoginRes = await handleApiRequest(
    new Request('https://tokra.test/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.201' },
      body: JSON.stringify({ username: 'admintokra', password: 'StrongAdminPassword123!' }),
    }),
    env
  );
  assert.equal(httpsLoginRes.status, 200);
  const httpsSetCookie = httpsLoginRes.headers.get('set-cookie') || '';
  assert.match(httpsSetCookie, /tokra_session=/);
  assert.match(httpsSetCookie, /HttpOnly/i);
  assert.match(httpsSetCookie, /SameSite=Lax/i);
  assert.match(httpsSetCookie, /Path=\//i);
  assert.match(httpsSetCookie, /;\s*Secure/i);

  const httpsCookiePair = httpsSetCookie.split(';')[0];

  // 2. Local plain http://localhost login omits Secure flag so local browser dev works
  const localLoginRes = await handleApiRequest(
    new Request('http://localhost:3000/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.202' },
      body: JSON.stringify({ username: 'admintokra', password: 'StrongAdminPassword123!' }),
    }),
    env
  );
  assert.equal(localLoginRes.status, 200);
  const localSetCookie = localLoginRes.headers.get('set-cookie') || '';
  assert.match(localSetCookie, /tokra_session=/);
  assert.match(localSetCookie, /HttpOnly/i);
  assert.match(localSetCookie, /SameSite=Lax/i);
  assert.doesNotMatch(localSetCookie, /;\s*Secure/i);

  // 3. Authenticate using Cookie header ONLY (no Authorization: Bearer)
  const meCookieRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/me', {
      method: 'GET',
      headers: { Cookie: httpsCookiePair },
    }),
    env
  );
  assert.equal(meCookieRes.status, 200);
  const meBody = (await meCookieRes.json()) as { user: { username: string; role: string } };
  assert.equal(meBody.user.username, 'admintokra');
  assert.equal(meBody.user.role, 'admin');

  // 4. Logout clears cookie (Max-Age=0) and revokes the token hash immediately
  const logoutRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/logout', {
      method: 'POST',
      headers: {
        Cookie: httpsCookiePair,
        Origin: 'https://tokra.test',
      },
    }),
    env
  );
  assert.equal(logoutRes.status, 200);
  const clearCookieHeader = logoutRes.headers.get('set-cookie') || '';
  assert.match(clearCookieHeader, /tokra_session=;/);
  assert.match(clearCookieHeader, /Max-Age=0/i);

  // Replaying the revoked cookie fails with 401
  const replayedMeRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/me', {
      method: 'GET',
      headers: { Cookie: httpsCookiePair },
    }),
    env
  );
  assert.equal(replayedMeRes.status, 401);

  // 5. Recovery bumps token_version (invalidating existing cookie) and clears cookie
  const secondLogin = await handleApiRequest(
    new Request('https://tokra.test/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.203' },
      body: JSON.stringify({ username: 'admintokra', password: 'StrongAdminPassword123!' }),
    }),
    env
  );
  const secondCookie = (secondLogin.headers.get('set-cookie') || '').split(';')[0];

  const regenRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/account', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: secondCookie,
        Origin: 'https://tokra.test',
      },
      body: JSON.stringify({
        currentPassword: 'StrongAdminPassword123!',
        regenerateRecoveryCodes: true,
      }),
    }),
    env
  );
  assert.equal(regenRes.status, 200);
  const regenJson = (await regenRes.json()) as { recoveryCodes: string[] };
  const freshCookie = (regenRes.headers.get('set-cookie') || '').split(';')[0];

  const recovRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/owner-vault-recovery', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: freshCookie,
        Origin: 'https://tokra.test',
        'cf-connecting-ip': '198.51.100.204',
      },
      body: JSON.stringify({
        username: 'admintokra',
        recoveryCode: regenJson.recoveryCodes[0],
        recoverySecret: 'VAULT-SECRET-3B',
        newPassword: 'PostRecoveryPassword99!',
      }),
    }),
    env
  );
  assert.equal(recovRes.status, 200);
  assert.match(recovRes.headers.get('set-cookie') || '', /Max-Age=0/i);

  const staleAfterRecov = await handleApiRequest(
    new Request('https://tokra.test/api/auth/me', {
      method: 'GET',
      headers: { Cookie: freshCookie },
    }),
    env
  );
  assert.equal(staleAfterRecov.status, 401);
});

test('Phase 3B: Strict Origin/Referer CSRF check on cookie-authenticated mutations', async () => {
  const { env } = createTestContext();
  const loginRes = await handleApiRequest(
    new Request('https://tokra.test/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.210' },
      body: JSON.stringify({ username: 'admintokra', password: 'StrongAdminPassword123!' }),
    }),
    env
  );
  assert.equal(loginRes.status, 200);
  const cookiePair = (loginRes.headers.get('set-cookie') || '').split(';')[0];

  // Cross-origin Origin header -> 403
  const evilOriginRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookiePair,
        Origin: 'https://evil.example',
      },
      body: JSON.stringify({ businessNameEn: 'Hacked' }),
    }),
    env
  );
  assert.equal(evilOriginRes.status, 403);

  // Origin: null -> 403
  const nullOriginRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookiePair,
        Origin: 'null',
      },
      body: JSON.stringify({ businessNameEn: 'Hacked' }),
    }),
    env
  );
  assert.equal(nullOriginRes.status, 403);

  // Missing Origin + cross-origin Referer -> 403
  const evilRefererRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookiePair,
        Referer: 'https://evil.example/phish',
      },
      body: JSON.stringify({ businessNameEn: 'Hacked' }),
    }),
    env
  );
  assert.equal(evilRefererRes.status, 403);

  // Missing both Origin and Referer on cookie-authenticated mutation -> 403
  const noOriginNoRefererRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookiePair,
      },
      body: JSON.stringify({ businessNameEn: 'Hacked' }),
    }),
    env
  );
  assert.equal(noOriginNoRefererRes.status, 403);

  // Missing Origin + same-origin Referer fallback -> allowed (200)
  const sameRefererRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookiePair,
        Referer: 'https://tokra.test/admin',
      },
      body: JSON.stringify({
        businessNameEn: 'Tokra',
        businessNameUr: 'ٹوکرہ',
        whatsappNumber: '03001234567',
        deliveryFee: 50,
        standardDeliveryFee: 50,
        freeDeliveryAbove: 1200,
        urgentDeliveryFee: 100,
      }),
    }),
    env
  );
  assert.equal(sameRefererRes.status, 200);

  // Same-origin Origin header -> allowed (200)
  const sameOriginRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookiePair,
        Origin: 'https://tokra.test',
      },
      body: JSON.stringify({
        businessNameEn: 'Tokra Fresh',
        businessNameUr: 'ٹوکرہ',
        whatsappNumber: '03001234567',
        deliveryFee: 50,
        standardDeliveryFee: 50,
        freeDeliveryAbove: 1200,
        urgentDeliveryFee: 100,
      }),
    }),
    env
  );
  assert.equal(sameOriginRes.status, 200);
});

test('Phase 3B: Persistent D1 rate_limit_counters lockout + zero D1 writes on public GET /api/products & /api/settings', async () => {
  const { sqliteDb, env } = createTestContext();

  // 1. Public GET /api/products and GET /api/settings must NEVER write to rate_limit_counters
  const pRes = await handleApiRequest(
    new Request('https://tokra.test/api/products?fresh=1', {
      headers: { 'cf-connecting-ip': '198.51.100.220' },
    }),
    env
  );
  assert.equal(pRes.status, 200);
  const sRes = await handleApiRequest(
    new Request('https://tokra.test/api/settings?fresh=1', {
      headers: { 'cf-connecting-ip': '198.51.100.220' },
    }),
    env
  );
  assert.equal(sRes.status, 200);

  const publicCounterCount = sqliteDb
    .prepare('SELECT COUNT(*) AS cnt FROM rate_limit_counters')
    .get() as { cnt: number };
  assert.equal(publicCounterCount.cnt, 0);

  // 2. Repeated failed logins persist in D1 rate_limit_counters and lock out on attempt 6
  const attackerIp = '198.51.100.221';
  for (let i = 0; i < 5; i++) {
    const failRes = await handleApiRequest(
      new Request('https://tokra.test/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': attackerIp },
        body: JSON.stringify({ username: 'admintokra', password: 'WrongPassword123!' }),
      }),
      env
    );
    assert.equal(failRes.status, 401);
  }

  // Row exists in D1 rate_limit_counters
  const persistedRows = sqliteDb
    .prepare('SELECT bucket_key, count FROM rate_limit_counters WHERE bucket_key LIKE ?')
    .all(`%${attackerIp}%`) as Array<{ bucket_key: string; count: number }>;
  assert.ok(persistedRows.length >= 1);
  assert.ok(persistedRows[0].count >= 5);

  // 6th attempt is blocked with 429 even with the right password (D1-backed lockout)
  const lockedRes = await handleApiRequest(
    new Request('https://tokra.test/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': attackerIp },
      body: JSON.stringify({ username: 'admintokra', password: 'StrongAdminPassword123!' }),
    }),
    env
  );
  assert.equal(lockedRes.status, 429);
});

test('Phase 3B: POST /api/orders Idempotency-Key replay, mismatch 409, active pending 409, failure release, and rollback audit', async () => {
  const { sqliteDb, env } = createTestContext();

  // Set stock to 10 kg on tomato so we can assert exact stock deductions
  sqliteDb.prepare(`UPDATE products SET stock_qty = 10 WHERE id = 'tomato'`).run();

  const idemKey = 'idem-order-key-1111-2222-3333';
  const payload = makeOrderPayload({
    id: 'ord_IdempotentOrder00001',
    customerPhone: '03006667788',
    items: [
      {
        productId: 'tomato',
        nameEn: 'Tomato',
        nameUr: 'ٹماٹر',
        unit: 'kg',
        qty: 2,
        pricePerUnit: 140,
        lineTotal: 280,
      },
    ],
  });

  // 1. First request succeeds (201) and deducts 2 kg (remaining = 8 kg)
  const firstRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idemKey,
        'cf-connecting-ip': '198.51.100.230',
      },
      body: JSON.stringify(payload),
    }),
    env
  );
  assert.equal(firstRes.status, 201);
  const firstOrder = (await firstRes.json()) as { id: string; orderNumber: string; total: number };
  assert.equal(firstOrder.id, 'ord_IdempotentOrder00001');

  const stockAfterFirst = sqliteDb
    .prepare(`SELECT stock_qty FROM products WHERE id = 'tomato'`)
    .get() as { stock_qty: number };
  assert.equal(stockAfterFirst.stock_qty, 8);

  // 2. Duplicate replay with same Idempotency-Key + same payload returns exact same order, X-Idempotent-Replay: true, NO second stock deduction
  const replayRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idemKey,
        'cf-connecting-ip': '198.51.100.230',
      },
      body: JSON.stringify(payload),
    }),
    env
  );
  assert.equal(replayRes.status, 201);
  assert.equal(replayRes.headers.get('X-Idempotent-Replay'), 'true');
  const replayOrder = (await replayRes.json()) as { id: string; orderNumber: string; total: number };
  assert.equal(replayOrder.id, firstOrder.id);
  assert.equal(replayOrder.orderNumber, firstOrder.orderNumber);
  assert.equal(replayOrder.total, firstOrder.total);

  const stockAfterReplay = sqliteDb
    .prepare(`SELECT stock_qty FROM products WHERE id = 'tomato'`)
    .get() as { stock_qty: number };
  assert.equal(stockAfterReplay.stock_qty, 8);

  const orderCount = sqliteDb
    .prepare(`SELECT COUNT(*) AS cnt FROM orders WHERE customer_phone = '03006667788'`)
    .get() as { cnt: number };
  assert.equal(orderCount.cnt, 1);

  // 3. Reusing same Idempotency-Key with a DIFFERENT payload returns 409 Conflict
  const mismatchRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idemKey,
        'cf-connecting-ip': '198.51.100.230',
      },
      body: JSON.stringify({
        ...payload,
        items: [{ ...payload.items[0], qty: 5 }],
      }),
    }),
    env
  );
  assert.equal(mismatchRes.status, 409);

  // 4. Active pending claim returns 409 Conflict
  const activeKey = 'idem-active-pending-4444';
  sqliteDb
    .prepare(
      `INSERT INTO order_idempotency (idempotency_key, payload_hash, status, expires_at)
       VALUES (?, 'some-hash', 'pending', ?)`
    )
    .run(activeKey, Date.now() + 24 * 60 * 60 * 1000);

  const pendingConflictRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': activeKey,
        'cf-connecting-ip': '198.51.100.231',
      },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_PendingConflict00002',
          customerPhone: '03006667799',
        })
      ),
    }),
    env
  );
  assert.equal(pendingConflictRes.status, 409);

  // 5. Failed stock check releases pending claim so retrying with the same Idempotency-Key succeeds once stock is replenished
  const retryKey = 'idem-release-on-fail-5555';
  const bigOrder = makeOrderPayload({
    id: 'ord_RetryAfterRestock003',
    customerPhone: '03006667755',
    items: [
      {
        productId: 'tomato',
        nameEn: 'Tomato',
        nameUr: 'ٹماٹر',
        unit: 'kg',
        qty: 12,
        pricePerUnit: 140,
        lineTotal: 1680,
      },
    ],
  });

  const failStockRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': retryKey,
        'cf-connecting-ip': '198.51.100.232',
      },
      body: JSON.stringify(bigOrder),
    }),
    env
  );
  assert.equal(failStockRes.status, 400);

  // Pending claim MUST be released (deleted)
  const releasedRow = sqliteDb
    .prepare('SELECT idempotency_key FROM order_idempotency WHERE idempotency_key = ?')
    .get(retryKey);
  assert.equal(releasedRow, undefined);

  // Restock tomato to 20 kg and retry with the exact same Idempotency-Key -> succeeds (201)
  sqliteDb.prepare(`UPDATE products SET stock_qty = 20 WHERE id = 'tomato'`).run();
  const retrySuccessRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': retryKey,
        'cf-connecting-ip': '198.51.100.232',
      },
      body: JSON.stringify(bigOrder),
    }),
    env
  );
  assert.equal(retrySuccessRes.status, 201);

  // 6. Rollback failure auditing: if order batch fails AND stock restoration fails, log to BOTH audit_log and security_audit_events
  const baseDb = createTestD1(sqliteDb);
  let batchCallCount = 0;
  const failingBatchEnv: WorkerEnv = {
    ...env,
    DB: {
      prepare(sql: string) {
        return baseDb.prepare(sql);
      },
      async batch(statements) {
        batchCallCount += 1;
        // Batch #2 = atomic order insert (simulate failure -> triggers rollbackStockDeductions)
        // Batch #3 = stock rollback batch (simulate failure -> triggers dual audit logging)
        if (batchCallCount === 2 || batchCallCount === 3) {
          throw new Error(`Simulated D1 batch failure #${batchCallCount}`);
        }
        return baseDb.batch(statements);
      },
    },
  };

  const batchFailRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': 'idem-rollback-audit-6666',
        'cf-connecting-ip': '198.51.100.233',
      },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_RollbackAuditTest004',
          customerPhone: '03006667744',
          items: [
            {
              productId: 'tomato',
              nameEn: 'Tomato',
              nameUr: 'ٹماٹر',
              unit: 'kg',
              qty: 1,
              pricePerUnit: 140,
              lineTotal: 140,
            },
          ],
        })
      ),
    }),
    failingBatchEnv
  );
  assert.equal(batchFailRes.status, 500);

  const auditRow = sqliteDb
    .prepare(`SELECT action, entity_id FROM audit_log WHERE action = 'order_stock_rollback_failed' AND entity_id = 'ord_RollbackAuditTest004'`)
    .get() as { action: string; entity_id: string } | undefined;
  assert.ok(auditRow, 'Expected order_stock_rollback_failed row in audit_log');

  const secRow = sqliteDb
    .prepare(`SELECT event_type, details FROM security_audit_events WHERE event_type = 'server_500' AND details LIKE '%Stock rollback failed%'`)
    .get() as { event_type: string; details: string } | undefined;
  assert.ok(secRow, 'Expected Stock rollback failed row in security_audit_events');
});

test('POST /api/orders accepts Option A stepped merged quantities across all 5 units and rejects forged values', async () => {
  const { env, sqliteDb } = createTestContext();
  const today = getTodayDateKey();

  // Seed products covering kg, litre, dozen, bunch, piece
  sqliteDb
    .prepare(
      `INSERT OR REPLACE INTO products (id, name_en, name_ur, category, price_per_unit, unit, in_stock, show_on_home, image_url, sort_order, stock_qty)
       VALUES
         ('opt_a_kg', 'Option A Tomato', 'ٹماٹر', 'everyday', 140, 'kg', 1, 1, '', 1, 50),
         ('opt_a_litre', 'Option A Milk', 'دودھ', 'dairy_eggs', 220, 'litre', 1, 1, '', 2, 50),
         ('opt_a_dozen', 'Option A Eggs', 'انڈے', 'dairy_eggs', 320, 'dozen', 1, 1, '', 3, 50),
         ('opt_a_bunch', 'Option A Coriander', 'دھنیا', 'everyday', 40, 'bunch', 1, 1, '', 4, 50),
         ('opt_a_piece', 'Option A Coconut', 'ناریل', 'fruits', 150, 'piece', 1, 1, '', 5, 50)`
    )
    .run();

  // 1. Valid Option A merged quantities (0.75 kg, 6 litre, 2.5 dozen, 6 bunch, 7 piece)
  const validRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'cf-connecting-ip': '198.51.100.240',
      },
      body: JSON.stringify({
        id: 'ord_OptionASteppedValid01',
        orderNumber: 'TK-OPTA-01',
        customerName: 'Option A Buyer',
        customerPhone: '03005551234',
        houseNo: 'House 10, Arifwala',
        deliverySlot: 'morning',
        items: [
          { productId: 'opt_a_kg', nameEn: 'Option A Tomato', nameUr: 'ٹماٹر', unit: 'kg', qty: 0.75, packMultiplier: 0.75, packCount: 1, pricePerUnit: 1, lineTotal: 1 },
          { productId: 'opt_a_litre', nameEn: 'Option A Milk', nameUr: 'دودھ', unit: 'litre', qty: 6, packMultiplier: 6, packCount: 1, pricePerUnit: 1, lineTotal: 1 },
          { productId: 'opt_a_dozen', nameEn: 'Option A Eggs', nameUr: 'انڈے', unit: 'dozen', qty: 2.5, packMultiplier: 2.5, packCount: 1, pricePerUnit: 1, lineTotal: 1 },
          { productId: 'opt_a_bunch', nameEn: 'Option A Coriander', nameUr: 'دھنیا', unit: 'bunch', qty: 6, packMultiplier: 6, packCount: 1, pricePerUnit: 1, lineTotal: 1 },
          { productId: 'opt_a_piece', nameEn: 'Option A Coconut', nameUr: 'ناریل', unit: 'piece', qty: 7, packMultiplier: 7, packCount: 1, pricePerUnit: 1, lineTotal: 1 },
        ],
        subtotal: 5,
        deliveryFee: 0,
        total: 5,
        paymentMethod: 'cod',
        dateKey: today,
      }),
    }),
    env
  );
  assert.equal(validRes.status, 201);
  const savedOrderRow = sqliteDb
    .prepare('SELECT subtotal, items_json FROM orders WHERE id = ?')
    .get('ord_OptionASteppedValid01') as { subtotal: number; items_json: string } | undefined;
  assert.ok(savedOrderRow);
  // 0.75*140=105 + 6*220=1320 + 2.5*320=800 + 6*40=240 + 7*150=1050 = 3515
  assert.equal(savedOrderRow.subtotal, 3515);
  const savedItems = JSON.parse(savedOrderRow.items_json) as Array<{ productId: string; qty: number; lineTotal: number }>;
  assert.equal(savedItems.length, 5);

  // 2. Reject forged/off-ladder quantities (packMultiplier 0.33 kg, cross-unit 0.25 litre, legacy 0.5 piece)
  const forgedCases = [
    { productId: 'opt_a_kg', unit: 'kg', qty: 0.33, packMultiplier: 0.33, packCount: 1 },
    { productId: 'opt_a_litre', unit: 'litre', qty: 0.25, packMultiplier: 0.25, packCount: 1 },
    { productId: 'opt_a_piece', unit: 'piece', qty: 0.5 },
  ];
  for (let i = 0; i < forgedCases.length; i++) {
    const item = forgedCases[i];
    const badRes = await handleApiRequest(
      new Request('https://tokra.test/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': `198.51.100.${241 + i}`,
        },
        body: JSON.stringify({
          id: `ord_OptionAForgeb0${i}`,
          orderNumber: `TK-FORGE-0${i}`,
          customerName: 'Forged Buyer',
          customerPhone: '03005551235',
          houseNo: 'House 11, Arifwala',
          deliverySlot: 'morning',
          items: [{ ...item, nameEn: 'Item', nameUr: 'آئٹم', pricePerUnit: 100, lineTotal: 50 }],
          subtotal: 50,
          deliveryFee: 50,
          total: 100,
          paymentMethod: 'cod',
          dateKey: today,
        }),
      }),
      env
    );
    assert.equal(badRes.status, 400, `Expected 400 for forged case #${i}`);
  }
});

test('Part A: Urgent 9 AM–5 PM PKT enforcement, PKT midnight orderNumber sync, 11 PM PKT daily backup deduplication, and Mandi Stall folding', async () => {
  const { sqliteDb, env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.245');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  // 1. Urgent order rejected outside 9:00 AM – 5:00 PM PKT (8:59 AM PKT & 5:00 PM PKT)
  const orderTodayKey = getTodayDateKey();
  const [yNum, mNum, dNum] = orderTodayKey.split('-').map(Number);
  const before9AmPkt = new Date(Date.UTC(yNum, mNum - 1, dNum, 3, 59, 0)); // 08:59 AM PKT
  const at5PmPkt = new Date(Date.UTC(yNum, mNum - 1, dNum, 12, 0, 0)); // 05:00 PM PKT
  const at9AmPkt = new Date(Date.UTC(yNum, mNum - 1, dNum, 4, 0, 0)); // 09:00 AM PKT

  const earlyUrgentRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.246' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_UrgentEarly000000001',
          deliverySlot: 'urgent',
          isUrgent: true,
          dateKey: orderTodayKey,
          deliveryDate: orderTodayKey,
        })
      ),
    }),
    env,
    undefined,
    { now: before9AmPkt }
  );
  assert.equal(earlyUrgentRes.status, 400);

  const lateUrgentRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.247' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_UrgentLate0000000001',
          customerPhone: '03001234562',
          deliverySlot: 'urgent',
          isUrgent: true,
          dateKey: orderTodayKey,
          deliveryDate: orderTodayKey,
        })
      ),
    }),
    env,
    undefined,
    { now: at5PmPkt }
  );
  assert.equal(lateUrgentRes.status, 400);

  // Accepted inside 9:00 AM – 5:00 PM PKT
  const okUrgentRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.248' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_UrgentOk000000000001',
          customerPhone: '03001234563',
          deliverySlot: 'urgent',
          isUrgent: true,
          dateKey: orderTodayKey,
          deliveryDate: orderTodayKey,
        })
      ),
    }),
    env,
    undefined,
    { now: at9AmPkt }
  );
  assert.equal(okUrgentRes.status, 201);

  // 2. PKT midnight boundary: 19:05 UTC previous day = 00:05 PKT today -> orderNumber starts with TK-MMDD-
  const pktMidnightBoundary = new Date(Date.UTC(yNum, mNum - 1, dNum, 0, 5, 0) - 5 * 60 * 60 * 1000);
  const mmdd = `${String(mNum).padStart(2, '0')}${String(dNum).padStart(2, '0')}`;
  const midnightRes = await handleApiRequest(
    new Request('https://tokra.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.249' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_PktMidnight000000001',
          customerPhone: '03001234564',
          deliverySlot: 'morning',
          isUrgent: false,
          dateKey: orderTodayKey,
          deliveryDate: orderTodayKey,
        })
      ),
    }),
    env,
    undefined,
    { now: pktMidnightBoundary }
  );
  assert.equal(midnightRes.status, 201);
  const midnightJson = (await midnightRes.json()) as { orderNumber: string };
  assert.match(midnightJson.orderNumber, new RegExp(`^TK-${mmdd}-\\d{4}$`));

  // 3. Scheduled 11:00 PM PKT daily backup: runs even on inactive day, uses PKT filename, deduplicates once per PKT day,
  //    and archiveOldOrders no longer triggers duplicate backup webhooks!
  const webhookUrl = 'https://script.google.com/macros/s/AKfycbTestTokraDailyBackup/exec';
  const saveHookRes = await handleApiRequest(
    new Request('https://tokra.test/api/admin/backup/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ webhookUrl }),
    }),
    env
  );
  assert.equal(saveHookRes.status, 200);

  const postedPayloads: Array<{ dateKey: string; fileName: string; trigger: string; exportedAt: string }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.body && typeof init.body === 'string') {
      postedPayloads.push(JSON.parse(init.body));
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  try {
    // 2026-12-31 18:00 UTC = 2026-12-31 23:00 PKT (11:00 PM PKT)
    const elevenPmPkt = new Date('2026-12-31T18:00:00Z');
    const run1 = await runScheduledDailyBackup(env, elevenPmPkt);
    assert.equal(run1.ok, true);
    assert.equal(run1.skipped, false);
    assert.equal(run1.dateKey, '2026-12-31');
    assert.equal(run1.fileName, 'Tokra_Backup_2026-12-31.json');
    assert.equal(postedPayloads.length, 1);
    assert.equal(postedPayloads[0].dateKey, '2026-12-31');
    assert.equal(postedPayloads[0].fileName, 'Tokra_Backup_2026-12-31.json');
    assert.equal(postedPayloads[0].trigger, 'scheduled_daily');
    assert.ok(postedPayloads[0].exportedAt.startsWith('2026-12-31T23:00:00+05:00'));

    // Second cron run on the same PKT day MUST skip cleanly (zero duplicates!)
    const run2 = await runScheduledDailyBackup(env, new Date('2026-12-31T18:05:00Z'));
    assert.equal(run2.ok, true);
    assert.equal(run2.skipped, true);
    assert.equal(run2.reason, 'already_backed_up_today');
    assert.equal(postedPayloads.length, 1);

    // Next PKT day (2027-01-01 23:00 PKT) runs cleanly again
    const runNextDay = await runScheduledDailyBackup(env, new Date('2027-01-01T18:00:00Z'));
    assert.equal(runNextDay.ok, true);
    assert.equal(runNextDay.skipped, false);
    assert.equal(runNextDay.fileName, 'Tokra_Backup_2027-01-01.json');
    assert.equal(postedPayloads.length, 2);

    // Manual "Send Test Backup" works unconditionally on demand even after daily backup ran
    const manualRes = await handleApiRequest(
      new Request('https://tokra.test/api/admin/backup/send', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env
    );
    assert.equal(manualRes.status, 200);
    assert.equal(postedPayloads.length, 3);
    assert.equal(postedPayloads[2].trigger, 'manual');

    // archiveOldOrders MUST NOT fire backup webhooks
    sqliteDb
      .prepare(
        `INSERT INTO orders (id, order_number, customer_id, customer_name, customer_phone, house_no, delivery_slot, delivery_date, items_json, subtotal, delivery_fee, urgent_fee, total, payment_method, payment_status, status, date_key, created_at, updated_at)
         VALUES ('ord_ArchNoHook000000001', 'TK-1001-0099', 'cust_arch', 'Old Buyer', '03001119999', 'H2', 'morning', '2026-10-01', '[]', 200, 0, 0, 200, 'cod', 'paid', 'delivered', '2026-10-01', '2026-10-01 09:00:00', '2026-10-01 09:00:00')`
      )
      .run();
    const archRes = await archiveOldOrders(env.DB);
    assert.equal(archRes.archivedOrdersCount, 1);
    assert.equal(postedPayloads.length, 3); // Unchanged!
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 4. Historical mandi_phadi channel sales safely fold into Offline Counter with zero mandi_stall row
  const todayKey = getTodayDateKey();
  sqliteDb
    .prepare(
      `INSERT INTO channel_sales (id, channel, amount, payment_method, date_key, note, created_at)
       VALUES ('cs_legacy_phadi_1', 'mandi_phadi', 2500, 'cash', ?, 'Historical stall row', datetime('now'))`
    )
    .run(todayKey);
  sqliteDb
    .prepare(
      `INSERT INTO channel_sales (id, channel, amount, payment_method, date_key, note, created_at)
       VALUES ('cs_offline_shop_1', 'offline_dukaan', 1500, 'cash', ?, 'Counter sale', datetime('now'))`
    )
    .run(todayKey);

  const analyticsRes = await handleApiRequest(
    new Request(`https://tokra.test/api/admin/analytics?start=${todayKey}&end=${todayKey}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(analyticsRes.status, 200);
  const analyticsData = (await analyticsRes.json()) as {
    overview: {
      channelComparison: Array<{ channel: string; label: string; sales: number }>;
    };
  };
  assert.equal(analyticsData.overview.channelComparison.length, 2);
  const offlineRow = analyticsData.overview.channelComparison.find((c) => c.channel === 'offline_shop');
  assert.ok(offlineRow);
  assert.equal(offlineRow.sales, 4000); // 1500 + 2500 folded safely!
  assert.equal(
    analyticsData.overview.channelComparison.some((c) => c.channel === 'mandi_stall'),
    false
  );
});

