/**
 * Cloudflare Durable Object: InventoryLockDO
 *
 * One instance per `productId` (env.INVENTORY_LOCK.idFromName(productId)).
 * Single-threaded execution guarantees that concurrent reservation requests
 * for the same product are strictly serialized so no digital code can ever
 * be double-sold.
 */

import { D1MarketplaceRepository } from '../db/d1Repository';
import { badRequest, serializeErrorResponse } from '../errors';
import { readJsonBody } from '../middleware';
import type { WorkerEnv } from '../types';
import { validateReserveCodesInput } from '../validation';

export class InventoryLockDO {
  private readonly env: WorkerEnv;

  constructor(_state: unknown, env: WorkerEnv) {
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const requestId = request.headers.get('X-Request-Id') ?? crypto.randomUUID();
    const baseHeaders = new Headers({ 'X-Request-Id': requestId });

    try {
      if (request.method !== 'POST' || url.pathname !== '/reserve') {
        throw badRequest('Unsupported InventoryLockDO operation');
      }
      if (!this.env.DB) {
        throw new Error('D1 binding DB is required for InventoryLockDO');
      }

      const payload = validateReserveCodesInput(await readJsonBody(request));
      const repo = new D1MarketplaceRepository(this.env.DB);
      const result = await repo.reserveDigitalCodes(
        payload.orderId,
        payload.productId,
        payload.quantity,
        payload.ttlSeconds,
      );

      baseHeaders.set('Content-Type', 'application/json; charset=utf-8');
      return new Response(JSON.stringify({ reservation: result }), {
        status: 200,
        headers: baseHeaders,
      });
    } catch (error) {
      return serializeErrorResponse(error, requestId, baseHeaders);
    }
  }
}
