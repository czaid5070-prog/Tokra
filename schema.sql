-- Tokra Cloudflare D1 (SQLite) Database Schema (Phase 1 Optimized)
-- Keep existing Cloudflare D1 binding/database names in wrangler.jsonc untouched.
-- Run locally: npx wrangler d1 execute tazasabzi-db --local --file=./schema.sql
-- Run remotely: npx wrangler d1 execute tazasabzi-db --remote --file=./schema.sql
-- NOTE: All statements are idempotent (CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS)
--       and never drop existing tables or data.

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_ur TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'everyday',
  price_per_unit REAL NOT NULL,
  unit TEXT NOT NULL DEFAULT 'kg',
  in_stock INTEGER NOT NULL DEFAULT 1,
  stock_qty REAL DEFAULT NULL,
  show_on_home INTEGER NOT NULL DEFAULT 1,
  image_url TEXT NOT NULL DEFAULT '', -- Supports 200-300KB+ base64 WebP/JPEG data URLs
  image_version TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 10,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_products_sort ON products(sort_order, name_en);
CREATE INDEX IF NOT EXISTS idx_products_instock ON products(in_stock);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL,
  customer_id TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  house_no TEXT NOT NULL,
  delivery_slot TEXT NOT NULL DEFAULT 'morning', -- 'morning' | 'evening' | 'urgent'
  delivery_date TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  lat REAL,
  lng REAL,
  items_json TEXT NOT NULL,
  subtotal REAL NOT NULL,
  delivery_fee REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'cod', -- 'cod' | 'online_on_delivery'
  payment_status TEXT NOT NULL DEFAULT 'pending',
  payment_collected_method TEXT NOT NULL DEFAULT '',
  payment_collected_note TEXT NOT NULL DEFAULT '',
  transaction_id TEXT NOT NULL DEFAULT '',
  sender_number TEXT NOT NULL DEFAULT '',
  is_urgent INTEGER NOT NULL DEFAULT 0,
  urgent_fee REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'confirmed' | 'delivered' | 'failed' | 'cancelled'
  failed_reason TEXT NOT NULL DEFAULT '',
  cancel_requested INTEGER NOT NULL DEFAULT 0,
  cancel_reason TEXT NOT NULL DEFAULT '',
  cancel_requested_at TEXT,
  rider_id TEXT NOT NULL DEFAULT '',
  rider_name TEXT NOT NULL DEFAULT '',
  rider_settled_at TEXT,
  date_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Trimmed indexes optimized for D1 free-tier read/write budgets and incremental polling
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_updated_at ON orders(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_date_status ON orders(date_key, status);
CREATE INDEX IF NOT EXISTS idx_orders_rider_status_created ON orders(rider_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_customer_phone ON orders(customer_phone);

-- Compressed archive of orders older than 2 days (older than yesterday), grouped by date_key
CREATE TABLE IF NOT EXISTS archived_orders (
  date_key TEXT PRIMARY KEY,
  compressed_payload TEXT NOT NULL,
  order_count INTEGER NOT NULL DEFAULT 0,
  total_sales REAL NOT NULL DEFAULT 0,
  cash_in REAL NOT NULL DEFAULT 0,
  bank_in REAL NOT NULL DEFAULT 0,
  refund_cash REAL NOT NULL DEFAULT 0,
  refund_bank REAL NOT NULL DEFAULT 0,
  archived_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Compressed archive of customer order history older than 2 days (keeps customer profiles & repeat counts intact)
CREATE TABLE IF NOT EXISTS archived_customer_orders (
  id TEXT PRIMARY KEY,
  customer_key TEXT NOT NULL,
  date_key TEXT NOT NULL,
  compressed_payload TEXT NOT NULL,
  order_count INTEGER NOT NULL DEFAULT 0,
  total_spent REAL NOT NULL DEFAULT 0,
  archived_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_archived_cust_orders_key ON archived_customer_orders(customer_key, date_key DESC);

CREATE TABLE IF NOT EXISTS riders (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  cnic TEXT NOT NULL DEFAULT '',
  vehicle_type TEXT NOT NULL DEFAULT 'Motorcycle (Bike)',
  vehicle_plate TEXT NOT NULL DEFAULT '',
  zone TEXT NOT NULL DEFAULT 'Arifwala Central',
  emergency_contact TEXT NOT NULL DEFAULT '',
  cnic_photo TEXT NOT NULL DEFAULT '',
  license_photo TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  token_version INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_riders_username ON riders(username);
CREATE INDEX IF NOT EXISTS idx_riders_active ON riders(active);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  username TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  token_version INTEGER NOT NULL DEFAULT 1,
  blocked INTEGER NOT NULL DEFAULT 0,
  blocked_reason TEXT NOT NULL DEFAULT '',
  zone TEXT NOT NULL DEFAULT 'Arifwala',
  last_house_no TEXT NOT NULL DEFAULT '',
  last_lat REAL,
  last_lng REAL,
  total_orders INTEGER NOT NULL DEFAULT 0,
  total_spent REAL NOT NULL DEFAULT 0,
  last_order_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_customers_updated ON customers(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
CREATE INDEX IF NOT EXISTS idx_customers_username ON customers(username);

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  mandi_location TEXT NOT NULL DEFAULT 'Sabzi Mandi',
  total_bought REAL NOT NULL DEFAULT 0,
  total_paid REAL NOT NULL DEFAULT 0,
  balance REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY,
  date_key TEXT NOT NULL,
  vegetable_name TEXT NOT NULL,
  product_id TEXT NOT NULL DEFAULT '',
  kg_bought REAL NOT NULL,
  rate_per_kg REAL NOT NULL,
  total_amount REAL NOT NULL,
  supplier_id TEXT NOT NULL,
  supplier_name TEXT NOT NULL,
  amount_paid_now REAL NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_purchases_date ON purchases(date_key);
CREATE INDEX IF NOT EXISTS idx_purchases_supplier ON purchases(supplier_id);

CREATE TABLE IF NOT EXISTS supplier_payments (
  id TEXT PRIMARY KEY,
  supplier_id TEXT NOT NULL,
  supplier_name TEXT NOT NULL,
  date_key TEXT NOT NULL,
  amount REAL NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'cash',
  note TEXT NOT NULL DEFAULT '',
  receipt_image TEXT NOT NULL DEFAULT '',
  sync_wallet INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_supplier_payments_date ON supplier_payments(date_key);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  date_key TEXT NOT NULL,
  category TEXT NOT NULL,
  amount REAL NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  receipt_image TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date_key);

CREATE TABLE IF NOT EXISTS customer_credit (
  id TEXT PRIMARY KEY,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  amount_due REAL NOT NULL DEFAULT 0,
  amount_paid REAL NOT NULL DEFAULT 0,
  balance REAL NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  date_key TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_credit_phone ON customer_credit(customer_phone);

CREATE TABLE IF NOT EXISTS daily_summary (
  id TEXT PRIMARY KEY,
  date_key TEXT NOT NULL UNIQUE,
  orders_count INTEGER NOT NULL DEFAULT 0,
  total_sales REAL NOT NULL DEFAULT 0,
  total_mandi_purchases REAL NOT NULL DEFAULT 0,
  total_mandi_paid REAL NOT NULL DEFAULT 0,
  total_other_expenses REAL NOT NULL DEFAULT 0,
  gross_profit REAL NOT NULL DEFAULT 0,
  net_profit REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_daily_summary_date ON daily_summary(date_key DESC);

CREATE TABLE IF NOT EXISTS business_settings (
  id TEXT PRIMARY KEY,
  business_name_en TEXT NOT NULL DEFAULT 'Tokra',
  business_name_ur TEXT NOT NULL DEFAULT 'ٹوکرہ',
  whatsapp_number TEXT NOT NULL DEFAULT '',
  facebook_url TEXT NOT NULL DEFAULT '',
  tiktok_url TEXT NOT NULL DEFAULT '',
  delivery_fee REAL NOT NULL DEFAULT 50,
  standard_delivery_fee REAL NOT NULL DEFAULT 50,
  free_delivery_above REAL NOT NULL DEFAULT 0,
  minimum_order_amount REAL NOT NULL DEFAULT 0,
  urgent_delivery_fee REAL NOT NULL DEFAULT 100,
  online_payment_enabled INTEGER NOT NULL DEFAULT 0,
  online_payment_mode TEXT NOT NULL DEFAULT 'personal',
  online_account_name TEXT NOT NULL DEFAULT '',
  online_account_number TEXT NOT NULL DEFAULT '',
  online_business_name TEXT NOT NULL DEFAULT '',
  online_qr_code TEXT NOT NULL DEFAULT '',
  online_till_id TEXT NOT NULL DEFAULT '',
  backup_webhook_url TEXT NOT NULL DEFAULT '',
  backup_last_sent_at TEXT NOT NULL DEFAULT '',
  admin_recovery_codes_json TEXT NOT NULL DEFAULT '[]',
  turnstile_enabled INTEGER NOT NULL DEFAULT 1,
  rate_limit_enabled INTEGER NOT NULL DEFAULT 1,
  maintenance_mode INTEGER NOT NULL DEFAULT 0,
  maintenance_message TEXT NOT NULL DEFAULT 'Tokra is temporarily paused for maintenance. Please try again shortly.',
  category_availability_json TEXT NOT NULL DEFAULT '{"vegetables":"available","fruits":"available","meat":"upcoming","dairy_eggs":"upcoming"}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admin_credentials (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  token_version INTEGER NOT NULL DEFAULT 1,
  recovery_codes_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_admin_credentials_username ON admin_credentials(username);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL DEFAULT '',
  order_id TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment TEXT NOT NULL,
  featured INTEGER NOT NULL DEFAULT 0,
  admin_reply TEXT NOT NULL DEFAULT '',
  replied_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_reviews_created_at ON reviews(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reviews_customer_id ON reviews(customer_id);

-- 3-Channel Cash Sales (Offline Dukaan Naqad & Mandi Phadi Naqad)
CREATE TABLE IF NOT EXISTS channel_sales (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL, -- 'offline_dukaan' | 'mandi_phadi'
  amount REAL NOT NULL,
  date_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_channel_sales_date ON channel_sales(date_key DESC);

-- Customer Udhaar Vasooli (Dated repayment receipts linked to customer_credit)
CREATE TABLE IF NOT EXISTS customer_credit_payments (
  id TEXT PRIMARY KEY,
  credit_id TEXT NOT NULL DEFAULT '',
  customer_key TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'cash',
  date_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  receipt_image TEXT NOT NULL DEFAULT '',
  sync_wallet INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_credit_payments_date ON customer_credit_payments(date_key DESC);
CREATE INDEX IF NOT EXISTS idx_credit_payments_key ON customer_credit_payments(customer_key);

-- Capital & Borrowed Loans Ledger
CREATE TABLE IF NOT EXISTS capital_loans (
  id TEXT PRIMARY KEY,
  person_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  entry_type TEXT NOT NULL DEFAULT 'own_capital', -- 'own_capital' | 'borrowed_loan'
  amount REAL NOT NULL,
  repaid_amount REAL NOT NULL DEFAULT 0,
  date_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_capital_loans_date_key ON capital_loans(date_key DESC);

CREATE TABLE IF NOT EXISTS capital_repayments (
  id TEXT PRIMARY KEY,
  capital_id TEXT NOT NULL,
  person_name TEXT NOT NULL,
  amount REAL NOT NULL,
  funding_source TEXT NOT NULL DEFAULT 'galla', -- 'galla' | 'owner_profit' | 'investment_fund'
  date_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_capital_repayments_date_key ON capital_repayments(date_key DESC);

-- Staff, Partners & Owner Profiles
CREATE TABLE IF NOT EXISTS staff_partners (
  id TEXT PRIMARY KEY,
  person_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff', -- 'staff' | 'partner' | 'owner'
  pay_type TEXT NOT NULL DEFAULT 'fixed_salary', -- 'fixed_salary' | 'profit_share' | 'owner_drawing'
  pay_cycle TEXT NOT NULL DEFAULT 'monthly', -- 'daily' | 'weekly' | 'monthly'
  status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'inactive'
  partner_slot TEXT NOT NULL DEFAULT '', -- 'partner_1' | 'partner_2' | ''
  share_percent_or_salary REAL NOT NULL DEFAULT 0,
  phone TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Staff Salaries, Partner Profit Shares & Owner Drawings
CREATE TABLE IF NOT EXISTS equity_payouts (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL DEFAULT '',
  person_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff', -- 'staff' | 'partner' | 'owner'
  payout_type TEXT NOT NULL DEFAULT 'salary', -- 'salary' | 'profit_share' | 'owner_drawing'
  amount REAL NOT NULL,
  date_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_equity_payouts_date_key ON equity_payouts(date_key DESC);
CREATE INDEX IF NOT EXISTS idx_equity_payouts_person ON equity_payouts(person_id);

-- Daily Cash Deposits from Physical Galla to Tokra Business Bank Account
CREATE TABLE IF NOT EXISTS bank_transfers (
  id TEXT PRIMARY KEY,
  amount REAL NOT NULL,
  date_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bank_transfers_date_key ON bank_transfers(date_key DESC);

-- 100% Owner-Controlled Business Account & Investment Fund
CREATE TABLE IF NOT EXISTS investment_fund_entries (
  id TEXT PRIMARY KEY,
  entry_type TEXT NOT NULL, -- 'own_investment' | 'profit_deposit' | 'friday_allocation' | 'withdrawal'
  amount REAL NOT NULL,
  purpose TEXT NOT NULL DEFAULT '',
  settlement_id TEXT NOT NULL DEFAULT '',
  date_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_investment_fund_date_key ON investment_fund_entries(date_key DESC);

-- Allah Fund (10% Sadqah / Charity Share)
CREATE TABLE IF NOT EXISTS allah_fund_entries (
  id TEXT PRIMARY KEY,
  entry_type TEXT NOT NULL, -- 'friday_allocation' | 'sadqah_given'
  amount REAL NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'cash', -- 'cash' | 'bank'
  note TEXT NOT NULL DEFAULT '',
  settlement_id TEXT NOT NULL DEFAULT '',
  date_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_allah_fund_date_key ON allah_fund_entries(date_key DESC);

-- Mid-Week Peshgi / Cash Advances (Owner, Partners, Workers)
CREATE TABLE IF NOT EXISTS peshgi_advances (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL DEFAULT '',
  person_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff', -- 'owner' | 'partner' | 'staff'
  amount REAL NOT NULL,
  date_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  settled_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_peshgi_date_key ON peshgi_advances(date_key DESC);
CREATE INDEX IF NOT EXISTS idx_peshgi_settled ON peshgi_advances(settled_id);

-- Friday Hisab Weekly Settlements (Locks settled periods so no week is ever settled twice)
CREATE TABLE IF NOT EXISTS friday_settlements (
  id TEXT PRIMARY KEY,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  combined_sales REAL NOT NULL DEFAULT 0,
  mandi_purchases REAL NOT NULL DEFAULT 0,
  daily_expenses REAL NOT NULL DEFAULT 0,
  staff_salaries REAL NOT NULL DEFAULT 0,
  net_profit REAL NOT NULL DEFAULT 0,
  partner1_name TEXT NOT NULL DEFAULT 'Partner 1',
  partner1_percent REAL NOT NULL DEFAULT 20,
  partner1_gross REAL NOT NULL DEFAULT 0,
  partner1_peshgi REAL NOT NULL DEFAULT 0,
  partner1_net_payable REAL NOT NULL DEFAULT 0,
  partner2_name TEXT NOT NULL DEFAULT 'Partner 2',
  partner2_percent REAL NOT NULL DEFAULT 20,
  partner2_gross REAL NOT NULL DEFAULT 0,
  partner2_peshgi REAL NOT NULL DEFAULT 0,
  partner2_net_payable REAL NOT NULL DEFAULT 0,
  investment_fund_share REAL NOT NULL DEFAULT 0,
  allah_fund_share REAL NOT NULL DEFAULT 0,
  owner_percent REAL NOT NULL DEFAULT 40,
  owner_gross REAL NOT NULL DEFAULT 0,
  owner_peshgi REAL NOT NULL DEFAULT 0,
  owner_net_available REAL NOT NULL DEFAULT 0,
  owner_disposition TEXT NOT NULL DEFAULT 'personal',
  owner_deposited_to_fund REAL NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  settled_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_friday_settlements_end ON friday_settlements(period_end DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_friday_settlements_period ON friday_settlements(period_start, period_end);

-- Staff Daily Attendance & Working Days Tracking
CREATE TABLE IF NOT EXISTS staff_attendance (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  person_name TEXT NOT NULL DEFAULT '',
  date_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'present', -- 'present' | 'half_day' | 'absent'
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(person_id, date_key)
);

CREATE INDEX IF NOT EXISTS idx_staff_attendance_person_date ON staff_attendance(person_id, date_key DESC);
CREATE INDEX IF NOT EXISTS idx_staff_attendance_date ON staff_attendance(date_key DESC);

-- Unified DigiKhata Cashbook (Idempotent Auto-Sync via UNIQUE ref_id)
CREATE TABLE IF NOT EXISTS cashbook_entries (
  id TEXT PRIMARY KEY,
  ref_id TEXT NOT NULL UNIQUE,
  date_key TEXT NOT NULL,
  direction TEXT NOT NULL DEFAULT 'out', -- 'in' | 'out'
  amount REAL NOT NULL DEFAULT 0,
  payment_mode TEXT NOT NULL DEFAULT 'cash', -- 'cash' | 'bank'
  category TEXT NOT NULL DEFAULT 'other',
  source_type TEXT NOT NULL DEFAULT 'manual', -- 'order' | 'sale' | 'purchase' | 'expense' | 'customer_pay' | 'supplier_pay' | 'staff_salary' | 'staff_peshgi' | 'bank_transfer' | 'capital' | 'partner_withdrawal' | 'partner_payout' | 'owner_loan' | 'manual'
  source_id TEXT NOT NULL DEFAULT '',
  party_name TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  receipt_image TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_cashbook_date_created ON cashbook_entries(date_key DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cashbook_source ON cashbook_entries(source_type, source_id);

-- Investment / Capital Management Ledger (Strict Bank-Only: Add Fresh, Reinvest Profit, Buy/Spend from Investment, Withdraw Capital)
CREATE TABLE IF NOT EXISTS capital_transactions (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL DEFAULT '',
  person_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner', -- 'owner' | 'partner'
  tx_type TEXT NOT NULL, -- 'in' | 'reinvest' | 'purchase' | 'out'
  amount REAL NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'bank', -- strict 'bank' only
  title TEXT NOT NULL DEFAULT '',
  receipt_image_url TEXT NOT NULL DEFAULT '',
  date_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_capital_tx_date ON capital_transactions(date_key DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_capital_tx_person ON capital_transactions(person_id);

-- Partner & Owner Running Carry-Forward Profit Ledger
CREATE TABLE IF NOT EXISTS partner_ledger_entries (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  person_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'partner', -- 'owner' | 'partner'
  entry_type TEXT NOT NULL, -- 'profit_share' | 'withdrawal' | 'reinvest' | 'qarz_deduction' | 'payout'
  amount REAL NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'cash', -- 'cash' | 'bank'
  settlement_id TEXT NOT NULL DEFAULT '',
  date_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_partner_ledger_person_date ON partner_ledger_entries(person_id, date_key ASC, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_partner_ledger_settlement ON partner_ledger_entries(settlement_id);

-- My Loans / Qarz (Owner Personal/Business Loans Repayable from Owner Profit Share, Cash, or Bank)
CREATE TABLE IF NOT EXISTS owner_loans (
  id TEXT PRIMARY KEY,
  lender_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  total_amount REAL NOT NULL DEFAULT 0,
  repaid_amount REAL NOT NULL DEFAULT 0,
  deposit_mode TEXT NOT NULL DEFAULT 'cash', -- 'cash' | 'bank' | 'personal'
  date_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_owner_loans_date ON owner_loans(date_key DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS owner_loan_repayments (
  id TEXT PRIMARY KEY,
  loan_id TEXT NOT NULL,
  lender_name TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'profit_share', -- 'profit_share' | 'cash' | 'bank'
  settlement_id TEXT NOT NULL DEFAULT '',
  date_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_owner_loan_repayments_loan ON owner_loan_repayments(loan_id, date_key DESC);
CREATE INDEX IF NOT EXISTS idx_owner_loan_repayments_date ON owner_loan_repayments(date_key DESC, created_at DESC);

-- Revoked Session Tokens (Server-side immediate logout revocation)
CREATE TABLE IF NOT EXISTS revoked_tokens (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  revoked_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_revoked_tokens_exp ON revoked_tokens(expires_at);

-- Admin Activity / Audit Log
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_entity ON audit_log(entity_type, entity_id);

-- Customer Refunds & Returns (Deducts from Cash/Bank or Customer Udhaar without corrupting sales totals)
CREATE TABLE IF NOT EXISTS refunds (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL DEFAULT '',
  order_number TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL DEFAULT 0,
  refund_mode TEXT NOT NULL DEFAULT 'cash', -- 'cash' | 'bank' | 'customer_credit'
  reason TEXT NOT NULL DEFAULT '',
  date_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_refunds_date ON refunds(date_key DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_refunds_order ON refunds(order_id);

-- Email OTP Password Resets (Brevo)
CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_password_resets_email ON password_resets(email, created_at DESC);

-- Monthly Sequential Order Number Sequences (YYYY-MM -> last_seq)
CREATE TABLE IF NOT EXISTS order_sequences (
  month_key TEXT PRIMARY KEY,
  last_seq INTEGER NOT NULL
);

-- Rider Cash Settlement Tracking
CREATE TABLE IF NOT EXISTS rider_cash_settlements (
  id TEXT PRIMARY KEY,
  rider_id TEXT NOT NULL,
  rider_name TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL DEFAULT 0,
  date_key TEXT NOT NULL,
  order_ids_json TEXT NOT NULL DEFAULT '[]',
  note TEXT NOT NULL DEFAULT '',
  settled_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_rider_settlements_rider ON rider_cash_settlements(rider_id, created_at DESC);

-- Schema version gate table (prevents cold-start migration bursts)
CREATE TABLE IF NOT EXISTS schema_meta (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 1,
  orders_legacy_colony INTEGER NOT NULL DEFAULT 0,
  customers_legacy_colony INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Pre-launch performance & integrity indexes
CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email);
CREATE INDEX IF NOT EXISTS idx_purchases_date_created ON purchases(date_key DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_order_number ON orders(order_number);
CREATE INDEX IF NOT EXISTS idx_customer_credit_date ON customer_credit(date_key);
CREATE INDEX IF NOT EXISTS idx_partner_ledger_date ON partner_ledger_entries(date_key);
CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_order_id_unique ON reviews(order_id) WHERE order_id != '';



-- Daily Website Traffic, Performance & Health Telemetry (keyed by PKT date_key)
CREATE TABLE IF NOT EXISTS daily_site_metrics (
  date_key TEXT PRIMARY KEY,
  unique_visitors INTEGER NOT NULL DEFAULT 0,
  page_views INTEGER NOT NULL DEFAULT 0,
  load_time_sum_ms INTEGER NOT NULL DEFAULT 0,
  load_time_samples INTEGER NOT NULL DEFAULT 0,
  api_time_sum_ms INTEGER NOT NULL DEFAULT 0,
  api_samples INTEGER NOT NULL DEFAULT 0,
  storefront_api_time_sum_ms INTEGER NOT NULL DEFAULT 0,
  storefront_api_samples INTEGER NOT NULL DEFAULT 0,
  admin_api_time_sum_ms INTEGER NOT NULL DEFAULT 0,
  admin_api_samples INTEGER NOT NULL DEFAULT 0,
  api_max_ms INTEGER NOT NULL DEFAULT 0,
  endpoint_perf_json TEXT NOT NULL DEFAULT '{}',
  server_500_count INTEGER NOT NULL DEFAULT 0,
  rate_limit_blocks INTEGER NOT NULL DEFAULT 0,
  top_items_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Daily Salted Visitor Hashes (dedupes unique_visitors without storing raw IP or User-Agent PII; pruned > 2 days)
CREATE TABLE IF NOT EXISTS daily_visitor_hashes (
  date_key TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (date_key, visitor_hash)
);

CREATE INDEX IF NOT EXISTS idx_daily_visitor_hashes_date ON daily_visitor_hashes(date_key);

-- Security & Admin Login Audit Events (pruned > 14 days; never stores passwords, JWTs, OTPs, or API keys)
CREATE TABLE IF NOT EXISTS security_audit_events (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  date_key TEXT NOT NULL,
  event_type TEXT NOT NULL, -- 'admin_login_success' | 'admin_login_failed' | 'admin_lockout' | 'customer_lockout' | 'password_reset_requested' | 'server_500' | 'rate_limit_block'
  username TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  geo TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_security_audit_date_type ON security_audit_events(date_key DESC, event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_audit_type_created ON security_audit_events(event_type, created_at DESC);

-- Emergency Alert Throttle State (enforces max 1 emergency alert per 30 min per event type across isolates)
CREATE TABLE IF NOT EXISTS watchdog_alert_state (
  alert_type TEXT PRIMARY KEY,
  last_sent_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Staff Web Push Subscriptions (Admin & Rider ONLY — never used for buyers)
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL, -- 'admin' | 'rider'
  user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  device_label TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_role_user ON push_subscriptions(role, user_id);

-- Persistent D1 Rate Limits & Brute-Force Lockouts (for /api/auth/*, /api/login, /api/register, POST /api/orders)
CREATE TABLE IF NOT EXISTS rate_limit_counters (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  reset_at INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_counters_reset ON rate_limit_counters(reset_at, locked_until);

-- Persistent D1 Order Submission Idempotency (prevents duplicate orders on double-tap / retry)
CREATE TABLE IF NOT EXISTS order_idempotency (
  idempotency_key TEXT PRIMARY KEY,
  payload_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'completed')),
  order_id TEXT NOT NULL DEFAULT '',
  response_json TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_order_idempotency_expires ON order_idempotency(expires_at);


