import rateLimit from "express-rate-limit";
import { getRedisClient, isRedisReady } from "../config/redis.js";

/**
 * Lightweight Redis Store compatible with express-rate-limit v7.
 * Uses Redis atomic INCR + PEXPIRE when Redis is connected so limits are
 * enforced consistently across horizontally scaled backend instances.
 */
class OptionalRedisRateLimitStore {
  constructor(prefix, windowMs) {
    this.prefix = prefix;
    this.windowMs = windowMs;
    this.memoryFallback = new Map();
  }

  async increment(key) {
    if (isRedisReady()) {
      const client = getRedisClient();
      const redisKey = `ailife:rl:${this.prefix}:${key}`;
      try {
        const count = await client.incr(redisKey);
        if (count === 1) {
          await client.pexpire(redisKey, this.windowMs);
        }
        const ttl = await client.pttl(redisKey);
        return {
          totalHits: count,
          resetTime: new Date(Date.now() + Math.max(ttl, 1000)),
        };
      } catch {
        // Fallback to memory below
      }
    }

    const now = Date.now();
    const existing = this.memoryFallback.get(key);
    if (!existing || existing.resetAt <= now) {
      const resetAt = now + this.windowMs;
      this.memoryFallback.set(key, { count: 1, resetAt });
      return { totalHits: 1, resetTime: new Date(resetAt) };
    }
    existing.count += 1;
    return { totalHits: existing.count, resetTime: new Date(existing.resetAt) };
  }

  async decrement(key) {
    if (isRedisReady()) {
      try {
        await getRedisClient().decr(`ailife:rl:${this.prefix}:${key}`);
        return;
      } catch {
        // ignore
      }
    }
    const existing = this.memoryFallback.get(key);
    if (existing && existing.count > 0) existing.count -= 1;
  }

  async resetKey(key) {
    if (isRedisReady()) {
      try {
        await getRedisClient().del(`ailife:rl:${this.prefix}:${key}`);
      } catch {
        // ignore
      }
    }
    this.memoryFallback.delete(key);
  }
}

export function createDistributedRateLimiter({ prefix, windowMs, max, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message,
    store: new OptionalRedisRateLimitStore(prefix, windowMs),
  });
}

export default { createDistributedRateLimiter };
