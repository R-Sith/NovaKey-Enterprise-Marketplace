# NovaKey Enterprise Marketplace — Architecture & Deployment Guide

## Multi-Surface Architecture (Stages 1–13)
NovaKey serves four strict origin boundaries from one centralized pure Web-Standard API core (`/services/api/src/`):

- `store.example.com` — Public storefront, catalog, cart, checkout, orders vault, customer dashboard & double-entry wallet.
- `admin.example.com` — RBAC-protected Admin Console (analytics, refunds, coupons, bulk catalog, CSV export, tickets, staff roles, settings).
- `security.example.com` — Account Security Center (user status, session revocation, password resets, security alerts, auth log retention pruning).
- `preview.sandbox.example.com` — Opaque-origin sandbox for Website Builder custom CSS/HTML/JS previews (`sandbox="allow-scripts"`, no `allow-same-origin`).

## Runtime Stack
- **Production Edge API:** Cloudflare Workers (`services/api/src/worker.ts`)
- **Database:** Cloudflare D1 SQLite (`services/api/migrations/0001..0005_*.sql`)
- **Atomic Code Locks:** Durable Objects (`InventoryLockDO`)
- **Rate Limits & Cache:** Cloudflare KV (`RATE_LIMIT_KV`)
- **Asset Storage:** Cloudflare R2 (`ASSETS_BUCKET`)
- **Local Preview Bridge:** Express + Vite on port `3000` (`server.ts`) mounting the exact same `createApiApp()` router.

## Cloudflare Deployment Commands
```bash
cd services/api
npx wrangler d1 create novakey-db
npx wrangler kv namespace create RATE_LIMIT_KV
npx wrangler r2 bucket create novakey-assets

# Update database_id and KV id in services/api/wrangler.toml, then apply migrations:
npx wrangler d1 migrations apply novakey-db --remote

# Configure required secrets:
npx wrangler secret put SESSION_SIGNING_SECRET
npx wrangler secret put CODE_ENCRYPTION_KEY
npx wrangler secret put CODE_HMAC_KEY
npx wrangler secret put ADMIN_BOOTSTRAP_PASSCODE   # optional, 12+ chars for one-time prod claim

# Deploy API Worker:
npx wrangler deploy
```

## Security Safeguards Checklist
- Parameterized D1 SQL queries everywhere; no string-interpolated SQL.
- AES-256-GCM encrypted digital code vault + HMAC-SHA256 duplicate fingerprinting.
- `passwordHash` and raw reseller API keys (`nkr_...`) are never returned from read endpoints; API keys are stored as SHA-256 hashes and shown only once on creation.
- Staff mutations enforce RBAC permissions and MFA verification server-side.
- First-run `POST /api/v1/admin/bootstrap-claim` locks permanently once claimed and requires `ADMIN_BOOTSTRAP_PASSCODE` in production.
- CSV exports neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
- Website Builder custom HTML/CSS/JS runs inside `<iframe sandbox="allow-scripts">` (no `allow-same-origin`) with strict CSP `default-src 'none'`. Custom HTML/JS publishing requires `SUPER_ADMIN`.
- Automated backups via `./scripts/backup-d1.sh`.
