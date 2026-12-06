import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import {
  handleApiRequest,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type D1ResultLike,
  type WorkerEnv,
} from './apiHandler';
import { getTodayDateKey } from './utils/calculations';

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

function createTestContext() {
  const sqliteDb = new DatabaseSync(':memory:');
  const schemaSql = fs.readFileSync(path.resolve(process.cwd(), 'schema.sql'), 'utf-8');
  sqliteDb.exec(schemaSql);

  sqliteDb
    .prepare(
      `INSERT INTO business_settings (
         id, business_name_en, business_name_ur, whatsapp_number,
         delivery_fee, free_delivery_above, urgent_delivery_fee, online_payment_enabled
       ) VALUES ('business', 'TazaSabzi', 'تازہ سبزی', '03001234567', 50, 1200, 50, 0)`
    )
    .run();

  sqliteDb
    .prepare(
      `INSERT INTO colonies (id, name_en, name_ur, slug, city, default_lat, default_lng, active)
       VALUES
         ('col_bahria', 'Bahria Town', 'بحریہ ٹاؤن', 'bahria-town', 'Rawalpindi', 33.5, 73.1, 1),
         ('col_inactive', 'Closed Sector', 'بند سیکٹر', 'closed-sector', 'Rawalpindi', 33.5, 73.1, 0)`
    )
    .run();

  sqliteDb
    .prepare(
      `INSERT INTO products (id, name_en, name_ur, category, price_per_unit, unit, in_stock, image_url, sort_order)
       VALUES
         ('tomato', 'Tomato', 'ٹماٹر', 'everyday', 140, 'kg', 1, '/tomato.jpg', 1),
         ('mango', 'Mango', 'آم', 'fruits', 300, 'kg', 0, '/mango.jpg', 2)`
    )
    .run();

  const env: WorkerEnv = {
    DB: createTestD1(sqliteDb),
    ADMIN_USERNAME: 'admintokra',
    ADMIN_PASSWORD: 'StrongAdminPassword123!',
    SESSION_SECRET: 'test-session-secret-0123456789abcdef',
  };

  return { sqliteDb, env };
}

function makeOrderPayload(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ord_AbCdEfGhIjKlMnOpQrStUvWx',
    orderNumber: 'TS-1205-1001',
    colonyId: 'col_bahria',
    colonySlug: 'bahria-town',
    colonyName: 'Bahria Town',
    customerName: 'Ali Raza',
    customerPhone: '03001234567',
    houseNo: 'House 12, Street 4',
    deliverySlot: 'morning',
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
  const req = new Request('https://tazasabzi.test/api/auth/login', {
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

test('POST /api/orders recomputes authoritative pricing, delivery fees, urgent fees, status, and payment status', async () => {
  const { sqliteDb, env } = createTestContext();
  const res = await handleApiRequest(
    new Request('https://tazasabzi.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.21' },
      body: JSON.stringify(makeOrderPayload()),
    }),
    env
  );

  assert.equal(res.status, 201);
  const json = (await res.json()) as { subtotal: number; deliveryFee: number; urgentFee: number; total: number };
  assert.equal(json.subtotal, 280);
  assert.equal(json.deliveryFee, 50);
  assert.equal(json.urgentFee, 50);
  assert.equal(json.total, 380);

  const row = sqliteDb
    .prepare('SELECT subtotal, delivery_fee, urgent_fee, total, status, payment_status, rider_id FROM orders WHERE id = ?')
    .get('ord_AbCdEfGhIjKlMnOpQrStUvWx') as Record<string, unknown>;
  assert.equal(row.subtotal, 280);
  assert.equal(row.delivery_fee, 50);
  assert.equal(row.urgent_fee, 50);
  assert.equal(row.total, 380);
  assert.equal(row.status, 'new');
  assert.equal(row.payment_status, 'pending');
  assert.equal(row.rider_id, '');
});

test('POST /api/orders rejects out-of-stock products, inactive colonies, disabled online payment, and backdated dateKeys', async () => {
  const { env } = createTestContext();

  const outOfStockRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.22' },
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

  const inactiveColonyRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.23' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_InactiveColony12345678',
          colonyId: 'col_inactive',
          colonySlug: 'closed-sector',
        })
      ),
    }),
    env
  );
  assert.equal(inactiveColonyRes.status, 400);

  const disabledOnlineRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.24' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_OnlineDisabled12345678',
          paymentMethod: 'online_now',
        })
      ),
    }),
    env
  );
  assert.equal(disabledOnlineRes.status, 400);

  const oldDateRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.25' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_BackdatedOrder12345678',
          dateKey: '2020-01-01',
        })
      ),
    }),
    env
  );
  assert.equal(oldDateRes.status, 400);
});

test('GET /api/orders/:id masks phone and omits GPS/rider PII while keeping order tracking fields', async () => {
  const { env } = createTestContext();
  const createRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.26' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_PublicTracking12345678',
          customerPhone: '03219876543',
        })
      ),
    }),
    env
  );
  assert.equal(createRes.status, 201);

  const getRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/orders/ord_PublicTracking12345678', {
      headers: { 'cf-connecting-ip': '198.51.100.27' },
    }),
    env
  );
  assert.equal(getRes.status, 200);
  const data = (await getRes.json()) as { order: Record<string, unknown> };
  assert.equal(data.order.customerPhone, '0321••••543');
  assert.equal(data.order.lat, null);
  assert.equal(data.order.lng, null);
  assert.equal(data.order.riderId, '');
  assert.equal(data.order.total, 380);
});

test('Admin and Rider route authorization enforces roles and rejects unauthenticated/disabled users', async () => {
  const { env } = createTestContext();

  const unauthAdmin = await handleApiRequest(new Request('https://tazasabzi.test/api/admin/orders'), env);
  assert.equal(unauthAdmin.status, 403);

  const unauthRider = await handleApiRequest(new Request('https://tazasabzi.test/api/rider/orders'), env);
  assert.equal(unauthRider.status, 403);

  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.30');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  // Admin cannot call rider endpoints
  const adminOnRider = await handleApiRequest(
    new Request('https://tazasabzi.test/api/rider/orders', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(adminOnRider.status, 403);

  // Create rider via admin endpoint using username (phone optional)
  const createRiderRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/admin/riders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Bilal', username: 'ridertokra', password: 'RiderPassword123!', phone: '03111234567' }),
    }),
    env
  );
  assert.equal(createRiderRes.status, 201);
  const riderCreated = (await createRiderRes.json()) as { uid: string };

  // Phone number login is NOT allowed for riders
  const riderPhoneLogin = await loginAs(env, '03111234567', 'RiderPassword123!', '198.51.100.31');
  assert.equal(riderPhoneLogin.status, 401);

  // Case-insensitive + trimmed username login succeeds
  const riderLogin = await loginAs(env, '  RiderTokra  ', 'RiderPassword123!', '198.51.100.32');
  assert.equal(riderLogin.status, 200);
  assert.equal(riderLogin.data.user?.role, 'rider');
  assert.equal(riderLogin.data.user?.username, 'ridertokra');
  const riderToken = riderLogin.data.token!;

  // Rider cannot call admin endpoints
  const riderOnAdmin = await handleApiRequest(
    new Request('https://tazasabzi.test/api/admin/orders', {
      headers: { Authorization: `Bearer ${riderToken}` },
    }),
    env
  );
  assert.equal(riderOnAdmin.status, 403);

  // Admin can edit rider username and password
  const editRiderRes = await handleApiRequest(
    new Request(`https://tazasabzi.test/api/admin/riders/${riderCreated.uid}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Bilal Khan', username: 'bilal_rider', password: 'NewRiderPassword1!' }),
    }),
    env
  );
  assert.equal(editRiderRes.status, 200);

  const oldRiderPassLogin = await loginAs(env, 'bilal_rider', 'RiderPassword123!', '198.51.100.33');
  assert.equal(oldRiderPassLogin.status, 401);

  const updatedRiderLogin = await loginAs(env, 'bilal_rider', 'NewRiderPassword1!', '198.51.100.34');
  assert.equal(updatedRiderLogin.status, 200);

  // Disable rider and ensure existing token is immediately rejected
  await handleApiRequest(
    new Request(`https://tazasabzi.test/api/admin/riders/${riderCreated.uid}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ active: false }),
    }),
    env
  );

  const disabledRiderMe = await handleApiRequest(
    new Request('https://tazasabzi.test/api/auth/me', {
      headers: { Authorization: `Bearer ${updatedRiderLogin.data.token!}` },
    }),
    env
  );
  assert.equal(disabledRiderMe.status, 401);
});

test('Sub-Admin can manage Orders and Products while strictly blocked from Main-Admin-only actions', async () => {
  const { sqliteDb, env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.50');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token!;

  // Create Sub-Admin and active Rider with separate passwords
  const createSubRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/admin/sub-admins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Usman Staff', username: 'subadmintokra', password: 'SubAdminPassword1!' }),
    }),
    env
  );
  assert.equal(createSubRes.status, 201);

  const createRiderRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/admin/riders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Kamran', username: 'ridertokra', password: 'RiderPassword1!' }),
    }),
    env
  );
  assert.equal(createRiderRes.status, 201);
  const { uid: riderUid } = (await createRiderRes.json()) as { uid: string };

  // Enable online payment and create a COD order + an Online order
  sqliteDb.prepare("UPDATE business_settings SET online_payment_enabled = 1 WHERE id = 'business'").run();

  const codOrderRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.51' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_SubAdminCodOrder123456',
          customerPhone: '03005551111',
          paymentMethod: 'cod',
        })
      ),
    }),
    env
  );
  assert.equal(codOrderRes.status, 201);

  const onlineOrderRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.52' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_SubAdminOnlineOrder1234',
          customerPhone: '03005552222',
          paymentMethod: 'online_now',
        })
      ),
    }),
    env
  );
  assert.equal(onlineOrderRes.status, 201);

  // Sub-Admin signs in with username + own password
  const subLogin = await loginAs(env, '  SubAdminTokra ', 'SubAdminPassword1!', '198.51.100.53');
  assert.equal(subLogin.status, 200);
  assert.equal(subLogin.data.user?.role, 'sub_admin');
  const subToken = subLogin.data.token!;

  // Sub-Admin can view Orders and Active Riders cleanly without 403
  const subOrdersRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/admin/orders?limit=50&offset=0', {
      headers: { Authorization: `Bearer ${subToken}` },
    }),
    env
  );
  assert.equal(subOrdersRes.status, 200);
  const subOrdersJson = (await subOrdersRes.json()) as { orders: Array<{ id: string }> };
  assert.equal(subOrdersJson.orders.length, 2);

  const activeRidersRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/admin/orders/active-riders', {
      headers: { Authorization: `Bearer ${subToken}` },
    }),
    env
  );
  assert.equal(activeRidersRes.status, 200);
  const activeRidersJson = (await activeRidersRes.json()) as {
    riders: Array<{ uid: string; name: string; active: boolean }>;
  };
  assert.equal(activeRidersJson.riders.length, 1);
  assert.equal(activeRidersJson.riders[0].active, true);

  // Sub-Admin can confirm/prepare, assign active rider, and mark COD payment received
  const subPatchCod = await handleApiRequest(
    new Request('https://tazasabzi.test/api/admin/orders/ord_SubAdminCodOrder123456', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${subToken}` },
      body: JSON.stringify({ status: 'preparing', riderId: riderUid, paymentStatus: 'paid' }),
    }),
    env
  );
  assert.equal(subPatchCod.status, 200);

  // Sub-Admin can cancel orders
  const subCancelOnline = await handleApiRequest(
    new Request('https://tazasabzi.test/api/admin/orders/ord_SubAdminOnlineOrder1234', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${subToken}` },
      body: JSON.stringify({ status: 'cancelled' }),
    }),
    env
  );
  assert.equal(subCancelOnline.status, 200);

  // Sub-Admin CANNOT verify online payments (403)
  const subVerifyOnline = await handleApiRequest(
    new Request('https://tazasabzi.test/api/admin/orders/ord_SubAdminOnlineOrder1234', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${subToken}` },
      body: JSON.stringify({ paymentStatus: 'paid' }),
    }),
    env
  );
  assert.equal(subVerifyOnline.status, 403);

  // Sub-Admin CANNOT access Main-Admin-only financial, summary, account, or staff routes (403)
  const restrictedPaths = [
    { method: 'GET', path: '/api/admin/daily-summaries' },
    { method: 'POST', path: `/api/admin/daily-summaries/${getTodayDateKey()}/recompute` },
    { method: 'GET', path: '/api/admin/account' },
    { method: 'GET', path: '/api/admin/riders' },
    { method: 'GET', path: '/api/admin/sub-admins' },
    { method: 'GET', path: '/api/admin/expenses' },
    { method: 'DELETE', path: '/api/admin/products/tomato' },
  ];
  for (const item of restrictedPaths) {
    const res = await handleApiRequest(
      new Request(`https://tazasabzi.test${item.path}`, {
        method: item.method,
        headers: { Authorization: `Bearer ${subToken}` },
      }),
      env
    );
    assert.equal(res.status, 403, `Expected 403 for sub_admin on ${item.method} ${item.path}`);
  }
});

test('Main Admin Account endpoint verifies current password, updates username/password safely, and refreshes token', async () => {
  const { env } = createTestContext();
  const initialLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.60');
  assert.equal(initialLogin.status, 200);
  const initialToken = initialLogin.data.token!;

  // Wrong current password is rejected with 401
  const wrongCurRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/admin/account', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${initialToken}` },
      body: JSON.stringify({
        currentPassword: 'WrongPassword!',
        newUsername: 'newadmin',
      }),
    }),
    env
  );
  assert.equal(wrongCurRes.status, 401);

  // Update username and password with valid current password
  const updateRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/admin/account', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${initialToken}` },
      body: JSON.stringify({
        currentPassword: 'StrongAdminPassword123!',
        newUsername: 'MainAdminTokra',
        newPassword: 'UpdatedAdminPassword99!',
      }),
    }),
    env
  );
  assert.equal(updateRes.status, 200);
  const updatedBody = (await updateRes.json()) as {
    ok: boolean;
    token: string;
    user: { username: string; role: string };
  };
  assert.equal(updatedBody.ok, true);
  assert.equal(updatedBody.user.username, 'mainadmintokra');
  assert.equal(updatedBody.user.role, 'admin');

  // Fresh token works immediately on /api/auth/me without lockout
  const meRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/auth/me', {
      headers: { Authorization: `Bearer ${updatedBody.token}` },
    }),
    env
  );
  assert.equal(meRes.status, 200);
  const meBody = (await meRes.json()) as { user: { username: string } };
  assert.equal(meBody.user.username, 'mainadmintokra');

  // Old credentials fail while new credentials succeed
  const oldLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.61');
  assert.equal(oldLogin.status, 401);

  const newLogin = await loginAs(env, 'mainadmintokra', 'UpdatedAdminPassword99!', '198.51.100.62');
  assert.equal(newLogin.status, 200);
});

test('Input validation blocks prototype-property table lookup, SVG data URIs, bad dateKey, and oversized bodies', async () => {
  const { env } = createTestContext();
  const adminLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', '198.51.100.40');
  const adminToken = adminLogin.data.token!;

  const protoExport = await handleApiRequest(
    new Request('https://tazasabzi.test/api/admin/export/toString', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(protoExport.status, 400);

  const badDateOrders = await handleApiRequest(
    new Request("https://tazasabzi.test/api/admin/orders?dateKey='OR'1'='1&limit=abc", {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env
  );
  assert.equal(badDateOrders.status, 400);

  const svgProduct = await handleApiRequest(
    new Request('https://tazasabzi.test/api/admin/products/tomato', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        nameEn: 'Tomato',
        nameUr: 'ٹماٹر',
        category: 'everyday',
        pricePerUnit: 140,
        unit: 'kg',
        inStock: true,
        imageUrl: 'data:image/svg+xml;base64,PHN2Zy8+',
        sortOrder: 1,
      }),
    }),
    env
  );
  assert.equal(svgProduct.status, 400);

  const hugeBody = JSON.stringify({ padding: 'x'.repeat(70_000) });
  const oversizedRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.41' },
      body: hugeBody,
    }),
    env
  );
  assert.equal(oversizedRes.status, 413);
});

test('Rate limiting blocks rotated-phone order floods and scopes login lockouts per-(IP + username)', async () => {
  const { env } = createTestContext();
  const floodIp = '198.51.100.99';

  let lastStatus = 0;
  for (let i = 0; i < 12; i++) {
    const suffix = String(1000 + i);
    const res = await handleApiRequest(
      new Request('https://tazasabzi.test/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': floodIp },
        body: JSON.stringify(
          makeOrderPayload({
            id: `ord_FloodTestOrder_${suffix}_12345`,
            customerPhone: `0300123${suffix}`,
          })
        ),
      }),
      env
    );
    lastStatus = res.status;
    if (res.status === 429) break;
  }
  assert.equal(lastStatus, 429);

  // Brute-force failed attempts on one account from shared office/mobile IP
  const sharedIp = '198.51.100.101';
  let authStatus = 0;
  for (let i = 0; i < 10; i++) {
    const attempt = await loginAs(env, 'ridertokra', `wrong-pass-${i}`, sharedIp);
    authStatus = attempt.status;
    if (authStatus === 429) break;
  }
  assert.equal(authStatus, 429);

  // Main Admin signing in from the EXACT SAME IP is NOT locked out!
  const adminSameIpLogin = await loginAs(env, 'admintokra', 'StrongAdminPassword123!', sharedIp);
  assert.equal(adminSameIpLogin.status, 200);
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

  const res = await handleApiRequest(new Request('https://tazasabzi.test/api/colonies'), failingEnv);
  assert.equal(res.status, 500);
  const body = (await res.json()) as { error: string };
  assert.equal(body.error, 'Internal server error');
});

test('POST /api/orders enforces houseNo conditionally based on delivery map pin presence', async () => {
  const { sqliteDb, env } = createTestContext();

  // 1. GPS pin active + empty houseNo -> allowed (201)
  const pinOnlyRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.120' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_PinOnlyOrder123456789012',
          customerPhone: '03005551101',
          houseNo: '   ',
          lat: 33.5495,
          lng: 73.1243,
        })
      ),
    }),
    env
  );
  assert.equal(pinOnlyRes.status, 201);
  const pinOnlyRow = sqliteDb
    .prepare('SELECT house_no, lat, lng FROM orders WHERE id = ?')
    .get('ord_PinOnlyOrder123456789012') as { house_no: string; lat: number | null; lng: number | null };
  assert.equal(pinOnlyRow.house_no, '');
  assert.equal(pinOnlyRow.lat, 33.5495);
  assert.equal(pinOnlyRow.lng, 73.1243);

  // 2. No GPS pin (null) + empty houseNo -> rejected (400)
  const missingBothRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.121' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_MissingBothOrder12345678',
          customerPhone: '03005551102',
          houseNo: '',
          lat: null,
          lng: null,
        })
      ),
    }),
    env
  );
  assert.equal(missingBothRes.status, 400);
  const missingBothJson = (await missingBothRes.json()) as { error: string };
  assert.match(missingBothJson.error, /Flat \/ House \/ Street No\. is required/i);

  // 3. No GPS pin + non-empty houseNo -> allowed (201)
  const addressOnlyRes = await handleApiRequest(
    new Request('https://tazasabzi.test/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.122' },
      body: JSON.stringify(
        makeOrderPayload({
          id: 'ord_AddressOnlyOrder1234567',
          customerPhone: '03005551103',
          houseNo: 'House 22, Street 9',
          lat: null,
          lng: null,
        })
      ),
    }),
    env
  );
  assert.equal(addressOnlyRes.status, 201);
  const addressOnlyRow = sqliteDb
    .prepare('SELECT house_no, lat, lng FROM orders WHERE id = ?')
    .get('ord_AddressOnlyOrder1234567') as { house_no: string; lat: number | null; lng: number | null };
  assert.equal(addressOnlyRow.house_no, 'House 22, Street 9');
  assert.equal(addressOnlyRow.lat, null);
  assert.equal(addressOnlyRow.lng, null);
});

