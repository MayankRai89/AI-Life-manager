/**
 * Centralized environment validation and typed configuration.
 * Fails fast in production when mandatory security settings are missing or weak.
 */
import logger from "../utils/logger.js";

const parsePositiveInt = (raw, fallback) => {
  const num = Number.parseInt(String(raw ?? ""), 10);
  return Number.isFinite(num) && num > 0 ? num : fallback;
};

const parseOriginList = (raw) =>
  (raw || "http://localhost:5173")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);

export function validateStartupEnv() {
  const nodeEnv = process.env.NODE_ENV || "development";
  const isProd = nodeEnv === "production";
  const isTest = nodeEnv === "test";
  const errors = [];
  const warnings = [];

  if (!isTest && !process.env.MONGODB_URI) {
    errors.push("MONGODB_URI is required.");
  }

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    if (isProd) {
      errors.push("JWT_SECRET is required in production.");
    } else if (!isTest) {
      warnings.push("JWT_SECRET is not set; using an ephemeral dev secret.");
    }
  } else if (isProd && jwtSecret.length < 32) {
    errors.push("JWT_SECRET must be at least 32 characters in production.");
  }

  if (
    !process.env.GOOGLE_API_KEY &&
    !process.env.GEMINI_API_KEY &&
    !process.env.GEMNI_API &&
    !process.env.MISTRALAI_API_KEY &&
    !process.env.COHERE_API_KEY
  ) {
    warnings.push(
      "No AI provider API key is configured. Deterministic fallbacks will be used where supported."
    );
  }

  if (isProd && !process.env.REDIS_URL) {
    warnings.push(
      "REDIS_URL is not configured. Running with in-memory rate limiting, caching, and synchronous AI execution (not recommended for multi-instance scaling)."
    );
  }

  if (isProd && (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS)) {
    warnings.push("SMTP settings are incomplete. Password reset emails will fail in production.");
  }

  for (const w of warnings) {
    logger.warn(`[Config] ${w}`);
  }

  if (errors.length > 0) {
    const message = `Invalid startup configuration:\n- ${errors.join("\n- ")}`;
    logger.error(`[Config] ${message}`);
    throw new Error(message);
  }

  return {
    nodeEnv,
    isProd,
    isTest,
    port: parsePositiveInt(process.env.PORT, 3000),
    clientOrigins: parseOriginList(process.env.CLIENT_URL),
    mongoUri: process.env.MONGODB_URI,
    mongoMaxPoolSize: parsePositiveInt(process.env.MONGO_MAX_POOL_SIZE, 100),
    mongoMinPoolSize: parsePositiveInt(process.env.MONGO_MIN_POOL_SIZE, 10),
    redisUrl: process.env.REDIS_URL || null,
    jwtAccessExpiresIn:
      process.env.JWT_ACCESS_EXPIRES_IN || process.env.JWT_EXPIRES_IN || "15m",
    refreshTokenDays: parsePositiveInt(process.env.REFRESH_TOKEN_DAYS, 7),
    aiMode: (process.env.AI_MODE || "fallback").toLowerCase().trim(),
    promptVersion: process.env.PROMPT_VERSION || "v2",
    privacyPolicyVersion: process.env.PRIVACY_POLICY_VERSION || "2026-12-24",
    grievanceOfficer: {
      name: process.env.GRIEVANCE_OFFICER_NAME || "Grievance Officer (Configure in env)",
      email: process.env.GRIEVANCE_OFFICER_EMAIL || "privacy@ailifemanager.app",
      responseSlaDays: parsePositiveInt(process.env.GRIEVANCE_SLA_DAYS, 15),
    },
    retentionDays: {
      activityLogs: parsePositiveInt(process.env.RETENTION_ACTIVITY_DAYS, 180),
      notifications: parsePositiveInt(process.env.RETENTION_NOTIFICATION_DAYS, 90),
    },
  };
}

export default { validateStartupEnv };
