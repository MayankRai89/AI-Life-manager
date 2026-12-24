import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import compression from "compression";
import mongoose from "mongoose";
import authRoutes from "./routes/auth.routes.js";
import taskRoutes from "./routes/task.routes.js";
import moodRoutes from "./routes/mood.routes.js";
import aiRoutes from "./routes/ai.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import preferencesRoutes from "./routes/preferences.routes.js";
import goalRoutes from "./routes/goal.routes.js";
import notificationRoutes from "./routes/notification.routes.js";
import privacyRoutes from "./routes/privacy.routes.js";
import jobRoutes from "./routes/job.routes.js";
import { createDistributedRateLimiter } from "./middleware/distributedRateLimit.js";
import { isRedisReady, isRedisConfigured } from "./config/redis.js";
import { errorHandler } from "./middleware/errorHandler.middleware.js";
import logger from "./utils/logger.js";

const app = express();

// Trust reverse proxy (needed for accurate IP rate limiting behind ALB, Nginx, Render)
app.set("trust proxy", 1);

// Security Headers & Payload Compression
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);
app.use(compression());

// CORS (supports single URL or comma-separated CLIENT_URL origins)
const allowedOrigins = (process.env.CLIENT_URL || "http://localhost:5173")
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const normalizedOrigin = origin.replace(/\/+$/, "");
      if (allowedOrigins.includes(normalizedOrigin) || allowedOrigins.includes("*")) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
  })
);
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true, limit: "2mb" }));
app.use(cookieParser());
app.use(logger.httpMiddleware);

// Distributed Rate Limiters (uses Redis automatically when connected)
const generalLimiter = createDistributedRateLimiter({
  prefix: "general",
  windowMs: 15 * 60 * 1000,
  max: Number.parseInt(process.env.RATE_LIMIT_GENERAL_MAX || "500", 10),
  message: {
    status: "fail",
    message: "Too many requests from this IP. Please try again later.",
  },
});

const authLimiter = createDistributedRateLimiter({
  prefix: "auth",
  windowMs: 15 * 60 * 1000,
  max: Number.parseInt(process.env.RATE_LIMIT_AUTH_MAX || "25", 10),
  message: {
    status: "fail",
    message: "Too many authentication attempts. Please try again after 15 minutes.",
  },
});

const aiLimiter = createDistributedRateLimiter({
  prefix: "ai",
  windowMs: 60 * 1000,
  max: Number.parseInt(process.env.RATE_LIMIT_AI_MAX || "30", 10),
  message: {
    status: "fail",
    message: "AI processing capacity reached. Please wait a moment before sending more requests.",
  },
});

// ============================================================
// Health & Readiness Probes (bypass DB gate & rate limiter)
// ============================================================
app.get("/", (req, res) => {
  res.json({
    status: "success",
    message: "AI Life Manager API is running",
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/health/live", (req, res) => {
  res.status(200).json({
    status: "alive",
    uptime: process.uptime(),
  });
});

const readinessPayload = () => {
  const dbConnected = mongoose.connection.readyState === 1;
  const redisStatus = isRedisConfigured()
    ? isRedisReady()
      ? "connected"
      : "disconnected"
    : "not_configured";
  return {
    dbConnected,
    body: {
      status: dbConnected ? "healthy" : "degraded",
      database: dbConnected ? "connected" : "disconnected",
      redis: redisStatus,
      uptime: process.uptime(),
    },
  };
};

app.get("/api/health/ready", (req, res) => {
  const { dbConnected, body } = readinessPayload();
  res.status(dbConnected ? 200 : 503).json(body);
});

app.get("/api/health", (req, res) => {
  const { dbConnected, body } = readinessPayload();
  res.status(dbConnected ? 200 : 503).json(body);
});

// Public privacy transparency endpoint does not require DB readiness
app.get("/api/privacy/grievance", (req, res, next) => next());

// Database readiness gate — refuse normal API traffic if MongoDB is disconnected
app.use("/api", (req, res, next) => {
  if (
    req.path === "/health" ||
    req.path === "/health/live" ||
    req.path === "/health/ready" ||
    req.path === "/privacy/grievance"
  ) {
    return next();
  }
  if (mongoose.connection.readyState !== 1) {
    res.setHeader("Retry-After", "5");
    return res.status(503).json({
      status: "error",
      message: "Database is initializing or temporarily unavailable. Please retry shortly.",
    });
  }
  next();
});

// Apply General Rate Limiter to API routes
app.use("/api", generalLimiter);

// Feature Routes
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register", authLimiter);
app.use("/api/auth/refresh", authLimiter);
app.use("/api/auth/forgot-password", authLimiter);
app.use("/api/auth/reset-password", authLimiter);
app.use("/api/auth", authRoutes);
app.use("/api/tasks", taskRoutes);
app.use("/api/moods", moodRoutes);
app.use("/api/ai", aiLimiter, aiRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/preferences", preferencesRoutes);
app.use("/api/goals", goalRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/privacy", privacyRoutes);
app.use("/api/jobs", jobRoutes);

// 404 Route Handler
app.use((req, res) => {
  res.status(404).json({
    status: "fail",
    message: `Route ${req.originalUrl} not found`,
  });
});

// Centralized Global Error Handler
app.use(errorHandler);

export default app;
