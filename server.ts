import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { createServer as createViteServer } from 'vite';
import {
  handleApiRequest,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type D1ResultLike,
  type WorkerEnv,
} from './src/apiHandler';

function createLocalD1Adapter(sqliteDb: DatabaseSync): D1DatabaseLike {
  const createStmt = (sql: string, boundParams: unknown[] = []): D1PreparedStatementLike => ({
    bind(...values: unknown[]) {
      return createStmt(sql, values);
    },
    async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
      const stmt = sqliteDb.prepare(sql);
      const row = stmt.get(...(boundParams as SQLInputValue[])) as Record<string, unknown> | undefined;
      if (!row) return null;
      if (colName) {
        return (row[colName] as T) ?? null;
      }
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

function ensureSqliteMigrations(sqliteDb: DatabaseSync): void {
  const safeAlter = (sql: string) => {
    try {
      sqliteDb.exec(sql);
    } catch {
      // Column already exists or table cannot be altered
    }
  };

  const hasProductsTable = Boolean(
    sqliteDb.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='products'").get()
  );
  if (hasProductsTable) {
    const prodCols = sqliteDb.prepare('PRAGMA table_info(products)').all() as Array<{ name: string }>;
    const prodColNames = new Set(prodCols.map((c) => c.name));
    if (!prodColNames.has('show_on_home')) {
      safeAlter('ALTER TABLE products ADD COLUMN show_on_home INTEGER NOT NULL DEFAULT 1;');
    }
    if (!prodColNames.has('stock_qty')) {
      safeAlter('ALTER TABLE products ADD COLUMN stock_qty REAL DEFAULT NULL;');
    }
  }

  const hasOrdersTable = Boolean(
    sqliteDb.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='orders'").get()
  );
  if (hasOrdersTable) {
    const orderCols = sqliteDb.prepare('PRAGMA table_info(orders)').all() as Array<{ name: string }>;
    const orderColNames = new Set(orderCols.map((c) => c.name));
    if (!orderColNames.has('is_urgent')) {
      safeAlter('ALTER TABLE orders ADD COLUMN is_urgent INTEGER NOT NULL DEFAULT 0;');
    }
    if (!orderColNames.has('urgent_fee')) {
      safeAlter('ALTER TABLE orders ADD COLUMN urgent_fee REAL NOT NULL DEFAULT 0;');
    }
    if (!orderColNames.has('delivery_date')) {
      safeAlter("ALTER TABLE orders ADD COLUMN delivery_date TEXT NOT NULL DEFAULT '';");
      safeAlter("UPDATE orders SET delivery_date = date_key WHERE delivery_date = '';");
    }
    if (!orderColNames.has('customer_id')) {
      safeAlter("ALTER TABLE orders ADD COLUMN customer_id TEXT NOT NULL DEFAULT '';");
    }
    // Non-destructive migration of legacy order statuses & payment methods
    safeAlter("UPDATE orders SET status = 'pending' WHERE status = 'new';");
    safeAlter("UPDATE orders SET status = 'confirmed' WHERE status IN ('preparing', 'out_for_delivery');");
    safeAlter("UPDATE orders SET payment_method = 'online_on_delivery' WHERE payment_method IN ('online_now', 'jazzcash', 'easypaisa');");
    if (orderColNames.has('rider_id') && orderColNames.has('status') && orderColNames.has('created_at')) {
      safeAlter('CREATE INDEX IF NOT EXISTS idx_orders_rider_status_created ON orders(rider_id, status, created_at DESC);');
    }
    if (orderColNames.has('updated_at')) {
      safeAlter('CREATE INDEX IF NOT EXISTS idx_orders_updated_at ON orders(updated_at DESC);');
    }
    if (orderColNames.has('customer_phone')) {
      safeAlter('CREATE INDEX IF NOT EXISTS idx_orders_customer_phone ON orders(customer_phone);');
    }
  }

  const hasCustomersTable = Boolean(
    sqliteDb.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='customers'").get()
  );
  if (hasCustomersTable) {
    const custCols = sqliteDb.prepare('PRAGMA table_info(customers)').all() as Array<{ name: string }>;
    const custColNames = new Set(custCols.map((c) => c.name));
    if (!custColNames.has('last_order_at')) {
      safeAlter("ALTER TABLE customers ADD COLUMN last_order_at TEXT NOT NULL DEFAULT '';");
    }
    if (!custColNames.has('username')) {
      safeAlter("ALTER TABLE customers ADD COLUMN username TEXT NOT NULL DEFAULT '';");
    }
    if (!custColNames.has('email')) {
      safeAlter("ALTER TABLE customers ADD COLUMN email TEXT NOT NULL DEFAULT '';");
    }
    if (!custColNames.has('password_hash')) {
      safeAlter("ALTER TABLE customers ADD COLUMN password_hash TEXT NOT NULL DEFAULT '';");
    }
    if (!custColNames.has('token_version')) {
      safeAlter('ALTER TABLE customers ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;');
    }
    safeAlter('CREATE INDEX IF NOT EXISTS idx_customers_username ON customers(username);');
  }

  const hasSettingsTable = Boolean(
    sqliteDb.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='business_settings'").get()
  );
  if (hasSettingsTable) {
    const settingCols = sqliteDb.prepare('PRAGMA table_info(business_settings)').all() as Array<{ name: string }>;
    const settingColNames = new Set(settingCols.map((c) => c.name));
    if (!settingColNames.has('urgent_delivery_fee')) {
      safeAlter('ALTER TABLE business_settings ADD COLUMN urgent_delivery_fee REAL NOT NULL DEFAULT 100;');
    }
    if (!settingColNames.has('standard_delivery_fee')) {
      safeAlter('ALTER TABLE business_settings ADD COLUMN standard_delivery_fee REAL NOT NULL DEFAULT 50;');
      safeAlter('UPDATE business_settings SET standard_delivery_fee = delivery_fee WHERE standard_delivery_fee = 50 AND delivery_fee != 50;');
    }
    if (!settingColNames.has('facebook_url')) {
      safeAlter("ALTER TABLE business_settings ADD COLUMN facebook_url TEXT NOT NULL DEFAULT '';");
    }
    if (!settingColNames.has('tiktok_url')) {
      safeAlter("ALTER TABLE business_settings ADD COLUMN tiktok_url TEXT NOT NULL DEFAULT '';");
    }
    if (!settingColNames.has('online_payment_enabled')) {
      safeAlter('ALTER TABLE business_settings ADD COLUMN online_payment_enabled INTEGER NOT NULL DEFAULT 0;');
    }
    if (!settingColNames.has('online_payment_mode')) {
      safeAlter("ALTER TABLE business_settings ADD COLUMN online_payment_mode TEXT NOT NULL DEFAULT 'personal';");
    }
    if (!settingColNames.has('online_account_name')) {
      safeAlter("ALTER TABLE business_settings ADD COLUMN online_account_name TEXT NOT NULL DEFAULT '';");
    }
    if (!settingColNames.has('online_account_number')) {
      safeAlter("ALTER TABLE business_settings ADD COLUMN online_account_number TEXT NOT NULL DEFAULT '';");
    }
    if (!settingColNames.has('online_business_name')) {
      safeAlter("ALTER TABLE business_settings ADD COLUMN online_business_name TEXT NOT NULL DEFAULT '';");
    }
    if (!settingColNames.has('online_qr_code')) {
      safeAlter("ALTER TABLE business_settings ADD COLUMN online_qr_code TEXT NOT NULL DEFAULT '';");
    }
    if (!settingColNames.has('online_till_id')) {
      safeAlter("ALTER TABLE business_settings ADD COLUMN online_till_id TEXT NOT NULL DEFAULT '';");
    }
    if (!settingColNames.has('admin_recovery_codes_json')) {
      safeAlter("ALTER TABLE business_settings ADD COLUMN admin_recovery_codes_json TEXT NOT NULL DEFAULT '[]';");
    }
    if (!settingColNames.has('backup_webhook_url')) {
      safeAlter("ALTER TABLE business_settings ADD COLUMN backup_webhook_url TEXT NOT NULL DEFAULT '';");
    }
    if (!settingColNames.has('category_availability_json')) {
      safeAlter(
        `ALTER TABLE business_settings ADD COLUMN category_availability_json TEXT NOT NULL DEFAULT '{"vegetables":"available","fruits":"available","meat":"upcoming","dairy_eggs":"upcoming"}';`
      );
    }
  }

  const hasRidersTable = Boolean(
    sqliteDb.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='riders'").get()
  );
  if (hasRidersTable) {
    const riderCols = sqliteDb.prepare('PRAGMA table_info(riders)').all() as Array<{ name: string }>;
    const riderColNames = new Set(riderCols.map((c) => c.name));
    if (!riderColNames.has('username')) {
      safeAlter("ALTER TABLE riders ADD COLUMN username TEXT NOT NULL DEFAULT '';");
      safeAlter(
        "UPDATE riders SET username = LOWER(CASE WHEN INSTR(email, '@') > 0 THEN SUBSTR(email, 1, INSTR(email, '@') - 1) ELSE email END) WHERE username = '';"
      );
    }
    if (!riderColNames.has('token_version')) {
      safeAlter('ALTER TABLE riders ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;');
    }
    safeAlter('CREATE INDEX IF NOT EXISTS idx_riders_username ON riders(username);');
  }

  const hasAdminCredsTable = Boolean(
    sqliteDb.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='admin_credentials'").get()
  );
  if (hasAdminCredsTable) {
    const adminCols = sqliteDb.prepare('PRAGMA table_info(admin_credentials)').all() as Array<{ name: string }>;
    const adminColNames = new Set(adminCols.map((c) => c.name));
    if (!adminColNames.has('username')) {
      safeAlter("ALTER TABLE admin_credentials ADD COLUMN username TEXT NOT NULL DEFAULT '';");
      safeAlter(
        "UPDATE admin_credentials SET username = CASE WHEN email != '' AND INSTR(email, '@') = 0 THEN LOWER(email) ELSE 'admintokra' END WHERE username = '';"
      );
    }
    if (!adminColNames.has('updated_at')) {
      safeAlter("ALTER TABLE admin_credentials ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';");
    }
    if (!adminColNames.has('recovery_codes_json')) {
      safeAlter("ALTER TABLE admin_credentials ADD COLUMN recovery_codes_json TEXT NOT NULL DEFAULT '[]';");
    }
    if (!adminColNames.has('token_version')) {
      safeAlter('ALTER TABLE admin_credentials ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;');
    }
    safeAlter('CREATE INDEX IF NOT EXISTS idx_admin_credentials_username ON admin_credentials(username);');
  }
}

async function startServer() {
  const dataDir = path.resolve(process.cwd(), '.data');
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'tokra.sqlite');

  const sqliteDb = new DatabaseSync(dbPath);
  ensureSqliteMigrations(sqliteDb);
  const schemaSql = fs.readFileSync(path.resolve(process.cwd(), 'schema.sql'), 'utf-8');
  sqliteDb.exec(schemaSql);

  const d1Adapter = createLocalD1Adapter(sqliteDb);
  const workerEnv: WorkerEnv = {
    DB: d1Adapter,
    ADMIN_USERNAME: process.env.ADMIN_USERNAME,
    ADMIN_EMAIL: process.env.ADMIN_EMAIL,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    ADMIN_ALERT_EMAIL: process.env.ADMIN_ALERT_EMAIL,
    SESSION_SECRET: process.env.SESSION_SECRET,
    ADMIN_RECOVERY_SECRET: process.env.ADMIN_RECOVERY_SECRET,
    SETUP_SECRET: process.env.SETUP_SECRET,
    TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
    BREVO_API_KEY: process.env.BREVO_API_KEY,
    BREVO_FROM_EMAIL: process.env.BREVO_FROM_EMAIL,
    BREVO_FROM_NAME: process.env.BREVO_FROM_NAME,
    DISCORD_WEBHOOK_URL: process.env.DISCORD_WEBHOOK_URL,
    UPTIMEROBOT_API_KEY: process.env.UPTIMEROBOT_API_KEY,
    VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
    VAPID_SUBJECT: process.env.VAPID_SUBJECT,
    ENVIRONMENT: process.env.ENVIRONMENT,
    NODE_ENV: process.env.NODE_ENV,
  };

  const app = express();
  const httpServer = http.createServer(app);

  // Route all /api/* requests through the exact same Web-Standard Worker handler
  app.use('/api', express.raw({ type: '*/*', limit: '5mb' }), async (req, res) => {
    try {
      const host = req.headers.host || 'localhost:3000';
      const protocol = req.headers['x-forwarded-proto'] || 'http';
      const fullUrl = `${protocol}://${host}${req.originalUrl}`;

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') headers.set(k, v);
        else if (Array.isArray(v)) headers.set(k, v.join(', '));
      }

      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const bodyBuffer = hasBody && Buffer.isBuffer(req.body) && req.body.length > 0 ? req.body : undefined;

      const webReq = new Request(fullUrl, {
        method: req.method,
        headers,
        body: bodyBuffer ? new Uint8Array(bodyBuffer) : undefined,
      });

      const localCtx = {
        waitUntil(promise: Promise<unknown>) {
          void promise.catch((err) => console.error('[local waitUntil]', err));
        },
      };
      const webRes = await handleApiRequest(webReq, workerEnv, localCtx);
      res.status(webRes.status);
      const getSetCookieFn = (webRes.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
      const setCookies = typeof getSetCookieFn === 'function' ? getSetCookieFn.call(webRes.headers) : [];
      if (setCookies.length > 0) {
        res.setHeader('set-cookie', setCookies);
      }
      webRes.headers.forEach((value, key) => {
        if (key.toLowerCase() === 'set-cookie' && setCookies.length > 0) return;
        res.setHeader(key, value);
      });
      const arrayBuf = await webRes.arrayBuffer();
      res.send(Buffer.from(arrayBuf));
    } catch (err) {
      console.error('Server API bridge error:', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Tokra D1 local server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
