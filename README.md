# Tokra — Fresh & Clean Produce Storefront & Digital Khata

Tokra is a mobile-first fresh vegetables & fruits e-commerce storefront, delivery rider portal, and multi-channel business accounting (**Digital Khata**, **Tijori**, **Partners**, **Qarz**, and **Sales & Profit**) platform built for Arifwala.

## Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, Leaflet, PWA (`vite-plugin-pwa`)
- **Production Backend:** Cloudflare Workers (`src/worker.ts` + `src/apiHandler.ts`) + Cloudflare D1 SQLite (`schema.sql`)
- **Local Development Server:** Express + Vite middleware + local SQLite (`server.ts`, stored in `.data/tokra.sqlite`)

## Local Development

```bash
npm install
cp .env.example .env
npm run dev
```

The app runs on `http://localhost:3000`.

### Quality Checks

```bash
npm run lint   # TypeScript typecheck (tsc --noEmit) + ESLint
npm test       # Pure calculations & API security/business unit tests
npm run build  # Production Vite bundle in dist/
```

## Required Environment Variables & Cloudflare Secrets

Configure these secrets on your Cloudflare Worker before deploying to production (`npx wrangler secret put <NAME>`):

| Variable | Required in Production | Purpose |
| --- | --- | --- |
| `SESSION_SECRET` | **Yes** | Strong random signing secret (32+ chars) for HMAC session tokens. Production rejects auth with `503` if unset. |
| `ADMIN_PASSWORD` | Recommended | Enables env-based admin bootstrap or default credentials (12+ chars recommended). |
| `SETUP_SECRET` | **Yes** (if first-run Admin Setup is used) | Protects `POST /api/auth/setup-admin` in production so only the owner can claim the initial Admin account. |
| `ADMIN_RECOVERY_SECRET` | Recommended | Second factor required alongside one-time recovery codes on the hidden Owner Vault recovery route (`POST /api/auth/owner-vault-recovery`, UI at `/owner-vault-recovery`). Protect both paths behind Cloudflare Zero Trust / Access in production. |
| `TURNSTILE_SECRET_KEY` | Optional | Enables Cloudflare Turnstile bot verification on `POST /api/orders` and `POST /api/reviews`. Skipped gracefully when unset. |
| `VITE_TURNSTILE_SITE_KEY` | Optional | Public Turnstile site key for client-side widget rendering when Turnstile is enabled. |
| `ENVIRONMENT` | Recommended (`production`) | Marks the Cloudflare Worker runtime as production (auto-detected on non-localhost requests as well). |

## Dependency & Supply-Chain Policy

- **Explicit Approval Required:** Do NOT run `npm install <package>` or add any new dependency to `package.json` without explicit approval from the repository owner first.
- Prefer built-in Web Platform / Cloudflare Workers APIs (Web Crypto, Fetch, Web Animations API, native SQLite/D1) over third-party packages.
- Always commit `package-lock.json` cleanly when an approved dependency change is made, and verify `npm audit --audit-level=high` passes in CI.

## Database Schema & Cloudflare D1 Migration

`wrangler.jsonc` keeps the live D1 binding (`DB` -> `tazasabzi-db`) intact.

Apply the latest schema updates (including `products.stock_qty`, `token_version`, `revoked_tokens`, `audit_log`, and `refunds`) to your live Cloudflare D1 database:

```bash
npx wrangler d1 execute tazasabzi-db --remote --file=./schema.sql
```

> Note: Existing databases running on older schema versions should also run the idempotent column additions if `stock_qty` or `token_version` are not yet present:
>
> ```bash
> npx wrangler d1 execute tazasabzi-db --remote --command="ALTER TABLE products ADD COLUMN stock_qty REAL;"
> npx wrangler d1 execute tazasabzi-db --remote --command="ALTER TABLE admin_credentials ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;"
> npx wrangler d1 execute tazasabzi-db --remote --command="ALTER TABLE riders ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;"
> npx wrangler d1 execute tazasabzi-db --remote --command="ALTER TABLE customers ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;"
> ```

## Deployment (Cloudflare Workers)

```bash
npm run build
npx wrangler deploy
```

Ensure all Worker secrets listed above are set in the Cloudflare Dashboard (Workers & Pages -> Settings -> Variables and Secrets) or via `wrangler secret put`.
