// v2 - Tokra Phase 1 API Handler Test Suite (D1 caching, incremental polling, archival, unified auth & recovery)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import {
  archiveOldOrders,
  handleApiRequest,
  isValidGoogleAppsScriptWebhookUrl,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type D1ResultLike,
  type WorkerEnv,
} from './apiHandler';
import { getTodayDateKey, getYesterdayDateKey } from './utils/calculations';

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
    lat: 33.5495,
    lng: 73.1243,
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
        onlineQrCode: 'data:image/webp;base64,AAAA',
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
  assert.equal(json.deliveryFee, 50);
  assert.equal(json.urgentFee, 100);
  assert.equal(json.total, 430);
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

  // Customer forgot password fails when any of username/email/phone mismatches
  const badReset = await handleApiRequest(
    new Request('https://tokra.test/api/auth/customer-reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.46' },
      body: JSON.stringify({
        username: 'sana_tariq',
        email: 'sana@example.com',
        phone: '03000000000',
        newPassword: 'ResetPassword2!',
      }),
    }),
    env
  );
  assert.equal(badReset.status, 401);

  // Customer forgot password succeeds when all 3 match
  const okReset = await handleApiRequest(
    new Request('https://tokra.test/api/auth/customer-reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.47' },
      body: JSON.stringify({
        username: 'sana_tariq',
        email: 'sana@example.com',
        phone: '0300-7654321',
        newPassword: 'ResetPassword2!',
      }),
    }),
    env
  );
  assert.equal(okReset.status, 200);

  const oldPassFail = await loginAs(env, 'sana_tariq', 'InitialPassword1!', '198.51.100.48');
  assert.equal(oldPassFail.status, 401);

  const newPassOk = await loginAs(env, 'sana_tariq', 'ResetPassword2!', '198.51.100.49');
  assert.equal(newPassOk.status, 200);
  assert.equal(newPassOk.data.user?.role, 'customer');

  // Customer "Forgot username?" recovers username + resets password via email + phone
  const badForgotUser = await handleApiRequest(
    new Request('https://tokra.test/api/auth/customer-reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.50' },
      body: JSON.stringify({
        forgotUsername: true,
        email: 'sana@example.com',
        phone: '03009999999',
        newPassword: 'ForgotUserPass3!',
      }),
    }),
    env
  );
  assert.equal(badForgotUser.status, 401);

  const okForgotUser = await handleApiRequest(
    new Request('https://tokra.test/api/auth/customer-reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.51' },
      body: JSON.stringify({
        forgotUsername: true,
        email: 'sana@example.com',
        phone: '0300-7654321',
        newPassword: 'ForgotUserPass3!',
      }),
    }),
    env
  );
  assert.equal(okForgotUser.status, 200);
  const forgotUserJson = (await okForgotUser.json()) as { ok: boolean; username: string };
  assert.equal(forgotUserJson.ok, true);
  assert.equal(forgotUserJson.username, 'sana_tariq');

  const recoveredLogin = await loginAs(env, 'sana_tariq', 'ForgotUserPass3!', '198.51.100.52');
  assert.equal(recoveredLogin.status, 200);
  assert.equal(recoveredLogin.data.user?.role, 'customer');
});

test('Admin password change generates 8 one-time recovery codes; /api/auth/admin-reset-password enforces unused code + optional ADMIN_RECOVERY_SECRET', async () => {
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

  // Missing ADMIN_RECOVERY_SECRET is rejected (401)
  const missingSecretRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/admin-reset-password', {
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

  // Valid recovery code + valid ADMIN_RECOVERY_SECRET succeeds and rotates 8 new codes
  const resetOk = await handleApiRequest(
    new Request('https://tokra.test/api/auth/admin-reset-password', {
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
    new Request('https://tokra.test/api/auth/admin-reset-password', {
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

test('Customer can register with username + password without email and update saved profile details', async () => {
  const { env } = createTestContext();

  // Register without email (as in Checkout "Create an account?")
  const regRes = await handleApiRequest(
    new Request('https://tokra.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.88' },
      body: JSON.stringify({
        name: 'Bilal',
        username: 'bilal_arifwala',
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

  // Unauthenticated profile update is rejected
  const unauthRes = await handleApiRequest(
    new Request('https://tokra.test/api/customer/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hacker' }),
    }),
    env
  );
  assert.equal(unauthRes.status, 403);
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

  // 3. Live analytics endpoint aggregates sales, mandi, operating expenses, and pending udhaar (5000 - 3000 - 1000 = 1000)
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
  assert.equal(anaBody.days[0].totalSales, 430);
  assert.equal(anaBody.days[0].totalMandiPurchases, 5000);
  assert.equal(anaBody.days[0].totalOtherExpenses, 400);
  assert.equal(anaBody.days[0].netProfit, 430 - 5000 - 400);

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

  // Unauthenticated access rejected
  const unauthGet = await handleApiRequest(
    new Request('https://tokra.test/api/admin/backup/config'),
    env
  );
  assert.equal(unauthGet.status, 403);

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



