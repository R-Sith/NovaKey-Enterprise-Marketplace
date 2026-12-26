/**
 * Local full-stack preview bridge (Express + Vite on port 3000).
 * Mounts the exact same runtime-portable Cloudflare Workers API core
 * (`/services/api/src/app.ts`) behind `/api/*` using the serialized
 * in-memory D1-equivalent repository.
 */

import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './services/api/src/app.ts';
import { MemoryAuthRepository } from './services/api/src/auth/store.ts';
import { MemoryMarketplaceRepository } from './services/api/src/db/memoryRepository.ts';
import { MemoryOrderRepository } from './services/api/src/db/ordersRepository.ts';
import { MemoryCustomerRepository } from './services/api/src/db/customerRepository.ts';
import { MemoryEnterpriseRepository } from './services/api/src/db/enterpriseRepository.ts';
import type { WorkerEnv } from './services/api/src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const repo = new MemoryMarketplaceRepository(true);
  const authRepo = new MemoryAuthRepository();
  const orderRepo = new MemoryOrderRepository(repo, true);
  const customerRepo = new MemoryCustomerRepository();
  const enterpriseRepo = new MemoryEnterpriseRepository(true);
  const { computeCodeFingerprint, encryptDigitalCode, generateRandomKeyBase64Url } = await import(
    './services/api/src/crypto.ts'
  );
  const bootEncKey = process.env.CODE_ENCRYPTION_KEY || generateRandomKeyBase64Url(32);
  const bootHmacKey = process.env.CODE_HMAC_KEY || generateRandomKeyBase64Url(32);
  const starterInventory: Array<{ productId: string; count: number; prefix: string }> = [
    { productId: 'prd_steam_50_usd', count: 14, prefix: 'STM50' },
    { productId: 'prd_psn_25_usd', count: 9, prefix: 'PSN25' },
    { productId: 'prd_xbox_gp_3m', count: 6, prefix: 'XBGPU' },
    { productId: 'prd_elden_deluxe_key', count: 11, prefix: 'ECLPS' },
    { productId: 'prd_mobile_gems_3280', count: 24, prefix: 'MBGEM' },
    { productId: 'prd_workstation_pro', count: 8, prefix: 'WKPRO' },
  ];
  for (const entry of starterInventory) {
    const items = await Promise.all(
      Array.from({ length: entry.count }, async (_, idx) => {
        const sampleCode = `${entry.prefix}-DEMO-${String(idx + 1).padStart(4, '0')}`;
        return {
          encrypted: await encryptDigitalCode(sampleCode, bootEncKey, 1),
          fingerprint: await computeCodeFingerprint(sampleCode, bootHmacKey),
        };
      }),
    );
    await repo.importDigitalCodes({
      productId: entry.productId,
      importedBy: 'system_seed',
      source: 'MANUAL',
      items,
    });
  }

  const env: WorkerEnv = {
    ENVIRONMENT: process.env.ENVIRONMENT ?? (isProduction ? 'production' : 'development'),
    API_VERSION: process.env.API_VERSION ?? 'v1',
    APP_URL: process.env.APP_URL,
    ALLOWED_ORIGINS:
      process.env.ALLOWED_ORIGINS ??
      'http://localhost:3000,https://store.example.com,https://admin.example.com,https://security.example.com',
    SANDBOX_PREVIEW_ORIGIN:
      process.env.SANDBOX_PREVIEW_ORIGIN ?? 'https://preview.sandbox.example.com',
    ACCESS_COOKIE_NAME: process.env.ACCESS_COOKIE_NAME ?? 'nk_session',
    AUTH_LOG_RETENTION_DAYS: process.env.AUTH_LOG_RETENTION_DAYS ?? '90',
    SESSION_SIGNING_SECRET: process.env.SESSION_SIGNING_SECRET,
    CODE_ENCRYPTION_KEY: bootEncKey,
    CODE_HMAC_KEY: bootHmacKey,
    PAYMENT_WEBHOOK_SECRET: process.env.PAYMENT_WEBHOOK_SECRET,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    ADMIN_BOOTSTRAP_PASSCODE: process.env.ADMIN_BOOTSTRAP_PASSCODE,
    OAUTH_GOOGLE_CLIENT_ID: process.env.OAUTH_GOOGLE_CLIENT_ID,
    OAUTH_GOOGLE_CLIENT_SECRET: process.env.OAUTH_GOOGLE_CLIENT_SECRET,
    OAUTH_DISCORD_CLIENT_ID: process.env.OAUTH_DISCORD_CLIENT_ID,
    OAUTH_DISCORD_CLIENT_SECRET: process.env.OAUTH_DISCORD_CLIENT_SECRET,
    OAUTH_TIKTOK_CLIENT_ID: process.env.OAUTH_TIKTOK_CLIENT_ID,
    OAUTH_TIKTOK_CLIENT_SECRET: process.env.OAUTH_TIKTOK_CLIENT_SECRET,
    OAUTH_MICROSOFT_CLIENT_ID: process.env.OAUTH_MICROSOFT_CLIENT_ID,
    OAUTH_MICROSOFT_CLIENT_SECRET: process.env.OAUTH_MICROSOFT_CLIENT_SECRET,
  };

  const apiApp = createApiApp({
    repo,
    authRepo,
    orderRepo,
    customerRepo,
    enterpriseRepo,
    env,
    runtimeName: 'node-preview',
    adapterName: 'memory',
  });

  // Forward /api/* AND both /auth/callback and /auth/callback/ through the Web Standard router
  app.all(['/api/*', '/auth/callback', '/auth/callback/'], async (req, res) => {
    try {
      const protocol = req.protocol || 'http';
      const host = req.get('host') || `localhost:${PORT}`;
      const url = new URL(req.originalUrl, `${protocol}://${host}`);

      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
          for (const v of value) headers.append(key, v);
        } else {
          headers.set(key, value);
        }
      }

      const method = req.method.toUpperCase();
      let body: Buffer | undefined;
      if (method !== 'GET' && method !== 'HEAD') {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        body = Buffer.concat(chunks);
      }

      const webRequest = new Request(url.toString(), {
        method,
        headers,
        body: body && body.byteLength > 0 ? new Uint8Array(body) : undefined,
      });

      const webResponse = await apiApp.handleRequest(webRequest);

      res.status(webResponse.status);
      webResponse.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });

      const responseBuffer = Buffer.from(await webResponse.arrayBuffer());
      res.send(responseBuffer);
    } catch (error) {
      console.error('[Server] Bridge error:', error);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' },
      });
    }
  });

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.get('*', async (req, res, next) => {
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        const template = fs.readFileSync(indexPath, 'utf-8');
        const html = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (err) {
        next(err);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NovaKey API & preview server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
