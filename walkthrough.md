# Security Summary

**Reviewed Files**: 26  
**Issues Resolved**: 10

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Client-Trusted Pricing & Fees | `src/apiHandler.ts` | 1185 | `POST /api/orders` trusted client-submitted item prices, line totals, subtotals, delivery fees, urgent fees, stock flags, and colony status. | Critical | Fixed | Replaced client totals with authoritative parallel D1 lookups for active colony, in-stock product prices, and `business_settings` fees, recomputing every total server-side. |
| Single-Key Order Rate Limit & Auth Throttling | `src/apiHandler.ts` | 224 | Order submission rate limit combined IP and phone into one key (bypassable by rotating phone numbers), had unbounded map growth, and login/setup endpoints lacked rate limiting. | High | Fixed | Added bounded `SlidingWindowLimiter` checks per IP, per phone, and duplicate-order fingerprint, plus IP and IP+email throttling on login and admin setup; edge WAF rate limiting is recommended for multi-isolate scale. |
| Unbounded Request Payloads & Input Validation | `src/apiHandler.ts` | 506 | Handlers parsed JSON without byte caps, allowed invalid `NaN` values into SQL `LIMIT`/`OFFSET`, accepted arbitrary `dateKey`/`lat`/`lng`/order IDs, and skipped active-rider checks on order assignment. | High | Fixed | Added `readJsonBody` size limits (`16KB`–`1MB`), bounded integer parsing, calendar `dateKey` validation, GPS bounds, regex order IDs, and active-rider verification. |
| SVG Data URI Upload Risk | `src/apiHandler.ts` | 493 | `isSafeImageUrl` allowed `data:image/svg+xml` and protocol-relative `//` URLs for product and QR images, which can carry embedded scripts if opened directly. | High | Fixed | Restricted `data:image/*` URLs strictly to `png`, `jpeg`, `jpg`, `webp`, and `gif` base64 payloads and rejected protocol-relative URLs. |
| Public Order Tracking Data Exposure | `src/apiHandler.ts` | 571 | `GET /api/orders/:id` returned unmasked customer phone numbers and exact GPS `lat`/`lng` coordinates to any caller holding an order ID. | Medium | Fixed | Added `mapPublicOrderRow` to mask `customerPhone` (`0321••••543`) and omit `lat`, `lng`, rider IDs, and internal payment metadata while keeping customer tracking fields intact. |
| Error Message & Response Hardening | `src/apiHandler.ts`, `src/worker.ts` | 2368, 22 | Unhandled errors returned raw exception messages to callers, and static/JSON responses lacked `X-Content-Type-Options` and `Referrer-Policy` headers. | Medium | Fixed | Returned generic `'Internal server error'` on 500s, handled primary-key collisions as `409`, and added `nosniff` and `strict-origin-when-cross-origin` headers. |
| Export/Reset Prototype Lookup | `src/apiHandler.ts` | 2338 | `TABLE_ALLOWLIST[key]` could resolve inherited `Object.prototype` property names such as `toString` or `constructor`. | Medium | Fixed | Switched lookups to `Object.hasOwn(TABLE_ALLOWLIST, key)` before preparing table queries. |
| CSV Formula Injection | `src/utils/calculations.ts` | 390 | `escapeCsvCell` did not prefix cells starting with `=`, `+`, `-`, `@`, tab, or carriage return, risking spreadsheet formula evaluation on admin export. | Medium | Fixed | Escaped leading formula characters with a single quote while preserving valid negative numbers. |
| Unsafe `tel:` Link Formatting | `src/components/admin/AdminOrders.tsx`, `src/components/RiderPanel.tsx` | 305, 198 | Phone numbers interpolated into `tel:` links were not stripped of unexpected non-phone characters. | Low | Fixed | Sanitized `tel:` links with `.replace(/[^\d+]/g, '')`. |
| Session Signing Secret Configuration | `.env.example` | 14 | `SESSION_SECRET` was omitted from `.env.example`, making it easy to deploy without a dedicated random signing secret. | Medium | Needs Follow-Up | Documented `SESSION_SECRET=` in `.env.example`; configure a 32+ byte secret via `wrangler secret put SESSION_SECRET` in production. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| SQL Injection Prevention | `src/apiHandler.ts` | All D1 queries use parameterized prepared statements (`.bind(...)`) with allowlisted table names and validated `dateKey`/numeric bounds. |
| Role-Based Access Control | `src/apiHandler.ts` | Every `/api/admin/*` and `/api/rider/*` route verifies an HMAC-SHA256 Bearer token and enforces `admin` or active-in-D1 `rider` role before any read or write. |
| Password Hashing & Timing Safety | `src/apiHandler.ts` | Passwords use 100,000-iteration PBKDF2-SHA256 with random 16-byte salts; env-var password comparison uses SHA-256 constant-time byte comparison. |
| Cross-Site Scripting (UI) | `src/` components | React JSX bindings render all customer, order, and product text safely; zero raw HTML sinks exist in the codebase. |
| Browser/Worker Dependency Audit | `package.json` | `bun audit` reported only 4 moderate build-time advisories (`glob`, `minimatch`) inside ESLint/Workbox build tooling; zero vulnerabilities in Worker or browser runtime packages. |

---

## PoC Verification

### 1. Client-Side Price and Fee Tampering on Order Creation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Price & Total Calculation Integrity |
| Impact | Critical |
| Affected File | `src/apiHandler.ts:1185-1289` |
| Test Scenario | `POST /api/orders` submitting 2 kg of Tomato (`pricePerUnit: 1`, `lineTotal: 2`, `subtotal: 2`, `deliveryFee: 0`, `urgentFee: 0`, `total: 2`, `status: 'delivered'`) when DB Tomato price is Rs 140/kg, delivery fee is Rs 50, and urgent fee is Rs 50. |

#### How It Was Fixed
The backend ignores client-supplied item names, units, prices, totals, delivery fees, urgent flags' monetary values, status, and rider assignments, instead querying `colonies`, `products`, and `business_settings` directly from D1 and recomputing all monetary fields on the server.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Tampered order payload arrives at `POST /api/orders` (`src/apiHandler.ts:1082`) | Body parsed under `64KB` limit; quantities aggregated per `productId`. |
| 2 | Authoritative D1 lookup executes at `src/apiHandler.ts:1185-1219` | Active colony verified; Tomato fetched with `price_per_unit = 140`, `in_stock = 1`. |
| 3 | Server recalculates line totals, subtotal, delivery fee, and urgent fee (`src/apiHandler.ts:1229-1268`) | `subtotal = 280`, `deliveryFee = 50`, `urgentFee = 50`, `total = 380`. |
| 4 | Insert binds server-computed totals and fixed `'new'` status (`src/apiHandler.ts:1305-1338`) | **Handled Safely** — HTTP `201` stores and returns `total: 380`. |

#### Conclusion
**Fix Verified** - Verified by automated integration test in `src/apiHandler.test.ts`; manipulated client prices cannot alter persisted order totals.

---

### 2. Rotated-Phone Order Flood and Unauthenticated Role Bypass

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing IP-Wide Anti-Abuse & Role Authorization Verification |
| Impact | High |
| Affected File | `src/apiHandler.ts:224-228, 1155, 1399-1467` |
| Test Scenario | 12 rapid `POST /api/orders` requests from the same client IP using distinct `030012310xx` phone numbers, plus cross-role and unauthenticated requests to `/api/admin/orders` and `/api/rider/orders`. |

#### How It Was Fixed
Separate `SlidingWindowLimiter` buckets enforce limits per IP (`10/15m`) independently from per-phone (`4/15m`) and duplicate fingerprints (`60s`), while protected routes enforce signed token role checks (`admin` vs active D1 `rider`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Requests 1–10 with unique phones arrive at `src/apiHandler.ts:1155` | `orderIpLimiter` tracks each hit under `ip:<clientIp>`. |
| 2 | Request 11 arrives from the same IP with a new phone number | `orderIpLimiter.allow(...)` returns `false` before touching D1. |
| 3 | Response returned at `src/apiHandler.ts:1156` | **Handled Safely** — HTTP `429` blocks flood and preserves D1 quota. |

#### Conclusion
**Fix Verified** - Verified by automated tests in `src/apiHandler.test.ts`; rotating phone numbers from one IP hits `429`, and cross-role or disabled-rider requests return `403`/`401`.

---

### 3. Public Order Tracking PII Exposure & Unsafe SVG / Prototype Table Inputs

#### Summary
| Field | Value |
|---|---|
| Issue Type | Excessive PII Exposure & Permissive Input Validation |
| Impact | Medium / High |
| Affected File | `src/apiHandler.ts:493-504, 571-583, 2338-2353` |
| Test Scenario | Public `GET /api/orders/:id` lookup, `PUT /api/admin/products/tomato` with `data:image/svg+xml;base64,...`, and `GET /api/admin/export/toString`. |

#### How It Was Fixed
Public order reads pass through `mapPublicOrderRow` to mask phone digits and strip `lat`/`lng`, `isSafeImageUrl` rejects SVG data URIs, and `Object.hasOwn(TABLE_ALLOWLIST, key)` blocks prototype property names.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `GET /api/orders/:id` validates `ORDER_ID_REGEX` and fetches row (`src/apiHandler.ts:1388-1394`) | Calls `mapPublicOrderRow(row)` (`customerPhone: 0321••••543`, `lat: null`, `lng: null`). |
| 2 | `PUT /api/admin/products/tomato` checks `isSafeImageUrl` (`src/apiHandler.ts:497, 1498`) | SVG MIME rejected -> HTTP `400`. |
| 3 | `GET /api/admin/export/toString` checks `Object.hasOwn(TABLE_ALLOWLIST, key)` (`src/apiHandler.ts:2338`) | Returns `undefined` -> HTTP `400` (`Invalid table name`). |

#### Conclusion
**Fix Verified** - Verified by automated integration tests in `src/apiHandler.test.ts`; public tracking responses protect customer phone/GPS privacy and invalid SVG/prototype inputs are blocked.
