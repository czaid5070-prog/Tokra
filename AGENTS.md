# Tokra Repository Rules for Developers & Coding Agents

1. **No Unapproved Packages:** Never run `npm install <package>` or add any new dependency to `package.json` without explicit approval from the repository owner. Prefer built-in Web / Cloudflare Workers / Node standard APIs.
2. **Preserve Existing Logins:** Never change the `PBKDF2-SHA256` password hash format or retroactively lock out existing Customer, Rider, or Admin accounts on login. Enforce password strength policies on signup, password change, and password reset only.
3. **Admin Recovery Isolation:** Never expose Admin password recovery on public login/forgot-password UI or endpoints. Admin recovery lives strictly at the hidden `/owner-vault-recovery` route (`POST /api/auth/owner-vault-recovery`), intended to sit behind Cloudflare Zero Trust / Access.
4. **D1 & Log Hygiene:** Always bound D1 `SELECT` queries with explicit `LIMIT` clauses (without truncating financial aggregates), batch multi-row writes/lookups instead of N+1 loops, and never log full third-party HTTP error bodies or full stack/raw error objects in production.
5. **Verification:** Before finishing changes, run `npm run lint`, `npm test`, and `npm run build`.
