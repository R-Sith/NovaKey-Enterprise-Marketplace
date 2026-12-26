/**
 * Cloudflare Workers Production Entrypoint.
 * Binds D1 (env.DB), KV (env.RATE_LIMIT_KV), R2 (env.ASSETS_BUCKET),
 * and Durable Object (InventoryLockDO).
 */

import { createApiApp } from './app';
import { D1AuthRepository } from './auth/store';
import { D1MarketplaceRepository } from './db/d1Repository';
import { D1OrderRepository } from './db/ordersRepository';
import { D1CustomerRepository } from './db/customerRepository';
import { D1EnterpriseRepository } from './db/enterpriseRepository';
import { InventoryLockDO } from './durable-objects/InventoryLockDO';
import { serializeErrorResponse } from './errors';
import type { WorkerEnv } from './types';

export { InventoryLockDO };

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    if (!env.DB) {
      const requestId = request.headers.get('X-Request-Id') ?? crypto.randomUUID();
      return serializeErrorResponse(
        new Error('Cloudflare D1 binding DB is not configured'),
        requestId,
        new Headers(),
      );
    }

    const repo = new D1MarketplaceRepository(env.DB);
    const authRepo = new D1AuthRepository(env.DB);
    const orderRepo = new D1OrderRepository(env.DB);
    const customerRepo = new D1CustomerRepository(env.DB);
    const enterpriseRepo = new D1EnterpriseRepository(env.DB);
    const app = createApiApp({
      repo,
      authRepo,
      orderRepo,
      customerRepo,
      enterpriseRepo,
      env,
      runtimeName: 'cloudflare-workers',
      adapterName: 'd1',
    });

    return app.handleRequest(request);
  },
};
