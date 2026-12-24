import logger from "../utils/logger.js";

let redisClient = null;
let redisReady = false;
let redisInitAttempted = false;
let RedisCtor = null;

/**
 * Lazily loads ioredis so tests/deployments without Redis or before install stay resilient.
 */
async function loadIORedis() {
  if (RedisCtor) return RedisCtor;
  try {
    const mod = await import("ioredis");
    RedisCtor = mod.default || mod.Redis;
    return RedisCtor;
  } catch (err) {
    logger.warn(`[Redis] ioredis package unavailable: ${err.message}`);
    return null;
  }
}

/**
 * Connects to Redis when REDIS_URL is configured.
 * Returns null gracefully when REDIS_URL is omitted.
 */
export async function connectRedis() {
  const url = process.env.REDIS_URL;
  if (!url) {
    redisInitAttempted = true;
    return null;
  }

  if (redisClient && redisReady) return redisClient;

  const Redis = await loadIORedis();
  if (!Redis) return null;

  try {
    redisClient = new Redis(url, {
      maxRetriesPerRequest: null, // Required for BullMQ compatibility
      enableReadyCheck: true,
      lazyConnect: true,
      retryStrategy: (times) => {
        if (times > 10) return null; // Stop hammering after 10 attempts
        return Math.min(times * 250, 3000);
      },
    });

    redisClient.on("ready", () => {
      redisReady = true;
      logger.success("[Redis] Connection established and ready.");
    });

    redisClient.on("error", (err) => {
      redisReady = false;
      logger.warn(`[Redis] Runtime error: ${err.message}`);
    });

    redisClient.on("end", () => {
      redisReady = false;
      logger.warn("[Redis] Connection closed.");
    });

    await redisClient.connect();
    redisInitAttempted = true;
    return redisClient;
  } catch (err) {
    redisReady = false;
    redisInitAttempted = true;
    logger.warn(`[Redis] Could not connect (${err.message}). Continuing with in-memory fallbacks.`);
    try {
      redisClient?.disconnect();
    } catch {
      // ignore
    }
    redisClient = null;
    return null;
  }
}

export const getRedisClient = () => (redisReady ? redisClient : null);
export const isRedisReady = () => Boolean(redisReady && redisClient);
export const isRedisConfigured = () => Boolean(process.env.REDIS_URL);
export const wasRedisInitAttempted = () => redisInitAttempted;

export async function closeRedis() {
  if (!redisClient) return;
  try {
    await redisClient.quit();
  } catch {
    redisClient.disconnect();
  } finally {
    redisClient = null;
    redisReady = false;
  }
}

export default {
  connectRedis,
  getRedisClient,
  isRedisReady,
  isRedisConfigured,
  closeRedis,
};
