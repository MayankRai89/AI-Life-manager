import crypto from "crypto";
import { getRedisClient, isRedisReady } from "../../config/redis.js";

const MAX_MEMORY_ENTRIES = 500;
const memoryCache = new Map();

export function buildCacheKey(namespace, payload) {
  const hash = crypto
    .createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex")
    .slice(0, 24);
  return `ailife:${namespace}:${hash}`;
}

export async function getCachedValue(key) {
  if (isRedisReady()) {
    try {
      const raw = await getRedisClient().get(key);
      if (raw) return JSON.parse(raw);
      return null;
    } catch {
      // Fallback to in-memory cache
    }
  }

  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  return entry.value;
}

export async function setCachedValue(key, value, ttlSeconds = 300) {
  if (isRedisReady()) {
    try {
      await getRedisClient().set(key, JSON.stringify(value), "EX", ttlSeconds);
      return;
    } catch {
      // Fallback to in-memory cache
    }
  }

  if (memoryCache.size >= MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    memoryCache.delete(oldestKey);
  }
  memoryCache.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

export async function clearCacheNamespace(namespace) {
  const prefix = `ailife:${namespace}:`;
  for (const key of memoryCache.keys()) {
    if (key.startsWith(prefix)) memoryCache.delete(key);
  }
  if (isRedisReady()) {
    try {
      const client = getRedisClient();
      let cursor = "0";
      do {
        const [nextCursor, keys] = await client.scan(
          cursor,
          "MATCH",
          `${prefix}*`,
          "COUNT",
          100
        );
        cursor = nextCursor;
        if (keys.length > 0) await client.del(...keys);
      } while (cursor !== "0");
    } catch {
      // ignore
    }
  }
}

export default { buildCacheKey, getCachedValue, setCachedValue, clearCacheNamespace };
