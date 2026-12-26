# NovaKey Centralized API — Stage 2 (Cloudflare Workers + D1)

Runtime-portable modular backend built with pure Web Standard APIs (`Request`, `Response`, `crypto.subtle`) so the exact same API core executes on **Cloudflare Workers + D1 + Durable Objects** in production and on the **Express + Vite preview server** locally.

## Cloudflare Deployment Setup

1. Create resources:
   ```bash
   wrangler d1 create novakey-db
   wrangler kv namespace create RATE_LIMIT_KV
   wrangler r2 bucket create novakey-assets
   ```
2. Update `database_id` and KV `id` in `services/api/wrangler.toml`.
3. Apply D1 SQL migrations:
   ```bash
   wrangler d1 migrations apply novakey-db --local
   wrangler d1 migrations apply novakey-db --remote
   ```
4. Set required secrets (never commit these values):
   ```bash
   wrangler secret put SESSION_SIGNING_SECRET
   wrangler secret put CODE_ENCRYPTION_KEY
   wrangler secret put CODE_HMAC_KEY
   ```
5. Deploy Worker:
   ```bash
   cd services/api && wrangler deploy
   ```

## Local Verification & Tests

```bash
npm run test:api
```
