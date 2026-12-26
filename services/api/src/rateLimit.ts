/**
 * Fixed-window rate limiter supporting both Cloudflare KV (production)
 * and in-memory buckets (local preview & unit tests).
 */

import { rateLimited } from './errors';
import type { KVNamespaceLike } from './types';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

export class RateLimiter {
  private readonly memory = new Map<string, { count: number; resetAtMs: number }>();

  async check(
    key: string,
    limit: number,
    windowSeconds: number,
    kv?: KVNamespaceLike,
  ): Promise<RateLimitResult> {
    const nowMs = Date.now();
    const bucket = Math.floor(nowMs / (windowSeconds * 1000));
    const bucketKey = `rl:${key}:${bucket}`;
    const resetAtMs = (bucket + 1) * windowSeconds * 1000;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000));

    if (kv) {
      const existing = await kv.get(bucketKey);
      const currentCount = existing ? Number.parseInt(existing, 10) || 0 : 0;
      if (currentCount >= limit) {
        return { allowed: false, limit, remaining: 0, retryAfterSeconds };
      }
      const nextCount = currentCount + 1;
      await kv.put(bucketKey, String(nextCount), { expirationTtl: windowSeconds + 5 });
      return {
        allowed: true,
        limit,
        remaining: Math.max(0, limit - nextCount),
        retryAfterSeconds,
      };
    }

    const entry = this.memory.get(bucketKey);
    if (entry && entry.resetAtMs > nowMs) {
      if (entry.count >= limit) {
        return { allowed: false, limit, remaining: 0, retryAfterSeconds };
      }
      entry.count += 1;
      return {
        allowed: true,
        limit,
        remaining: Math.max(0, limit - entry.count),
        retryAfterSeconds,
      };
    }

    // Opportunistic pruning so memory map stays bounded
    if (this.memory.size > 2000) {
      for (const [k, v] of this.memory) {
        if (v.resetAtMs <= nowMs) {
          this.memory.delete(k);
        }
      }
    }

    this.memory.set(bucketKey, { count: 1, resetAtMs });
    return { allowed: true, limit, remaining: limit - 1, retryAfterSeconds };
  }

  async enforce(
    key: string,
    limit: number,
    windowSeconds: number,
    kv?: KVNamespaceLike,
  ): Promise<RateLimitResult> {
    const result = await this.check(key, limit, windowSeconds, kv);
    if (!result.allowed) {
      throw rateLimited(result.retryAfterSeconds);
    }
    return result;
  }
}
