import crypto from "crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import RefreshToken from "../model/refreshToken.model.js";

const SALT_ROUNDS = 10;

const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("JWT_SECRET environment variable must be set in production");
    }
    return "ai_life_manager_dev_secret_key_change_me";
  }
  return secret;
};

const getAccessExpiresIn = () =>
  process.env.JWT_ACCESS_EXPIRES_IN || process.env.JWT_EXPIRES_IN || "15m";

const getRefreshTokenDays = () => {
  const days = Number.parseInt(process.env.REFRESH_TOKEN_DAYS || "7", 10);
  return Number.isFinite(days) && days > 0 ? days : 7;
};

export const hashToken = (rawToken) =>
  crypto.createHash("sha256").update(String(rawToken)).digest("hex");

export const hashPassword = async (password) => {
  if (!password) {
    throw new Error("Password is required for hashing");
  }
  const salt = await bcrypt.genSalt(SALT_ROUNDS);
  return await bcrypt.hash(password, salt);
};

export const comparePassword = async (candidatePassword, hashedPassword) => {
  if (!candidatePassword || !hashedPassword) {
    return false;
  }
  return await bcrypt.compare(candidatePassword, hashedPassword);
};

/**
 * Sign a JWT access token
 */
export const generateToken = (payload, expiresIn) => {
  let tokenPayload;

  if (
    typeof payload === "string" ||
    typeof payload === "number" ||
    (payload && payload.constructor && payload.constructor.name === "ObjectId")
  ) {
    tokenPayload = { id: payload.toString(), type: "access" };
  } else if (
    payload &&
    typeof payload === "object" &&
    !(payload instanceof Buffer)
  ) {
    tokenPayload = { ...payload, type: "access" };
    if (tokenPayload.id && typeof tokenPayload.id !== "string") {
      tokenPayload.id = tokenPayload.id.toString();
    }
  } else {
    tokenPayload = { id: String(payload), type: "access" };
  }

  return jwt.sign(tokenPayload, getJwtSecret(), {
    expiresIn: expiresIn || getAccessExpiresIn(),
  });
};

export const verifyToken = (token) => {
  if (!token) {
    throw new Error("No token provided");
  }
  return jwt.verify(token, getJwtSecret());
};

/**
 * Issue a new opaque refresh token stored as SHA-256 hash in MongoDB.
 */
export const createRefreshToken = async ({
  userId,
  family = null,
  userAgent = "",
}) => {
  const rawToken = crypto.randomBytes(48).toString("hex");
  const tokenHash = hashToken(rawToken);
  const tokenFamily = family || crypto.randomUUID();
  const expiresAt = new Date(
    Date.now() + getRefreshTokenDays() * 24 * 60 * 60 * 1000
  );

  await RefreshToken.create({
    userId,
    tokenHash,
    family: tokenFamily,
    expiresAt,
    userAgent: String(userAgent || "").slice(0, 256),
  });

  return { rawToken, tokenHash, family: tokenFamily, expiresAt };
};

/**
 * Rotate a refresh token with reuse detection.
 * If an already-revoked token is replayed, revokes the entire token family.
 */
export const rotateRefreshToken = async ({ rawToken, userAgent = "" }) => {
  if (!rawToken || typeof rawToken !== "string") {
    throw new Error("Refresh token is required");
  }

  const presentedHash = hashToken(rawToken);
  const existing = await RefreshToken.findOne({ tokenHash: presentedHash });

  if (!existing) {
    const err = new Error("Invalid refresh token");
    err.statusCode = 401;
    throw err;
  }

  // Token reuse detected — compromise assumed; revoke entire family
  if (existing.revokedAt) {
    await RefreshToken.updateMany(
      { family: existing.family, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    const err = new Error("Refresh token reuse detected. Please log in again.");
    err.statusCode = 401;
    throw err;
  }

  if (existing.expiresAt < new Date()) {
    existing.revokedAt = new Date();
    await existing.save();
    const err = new Error("Refresh token expired. Please log in again.");
    err.statusCode = 401;
    throw err;
  }

  const next = await createRefreshToken({
    userId: existing.userId,
    family: existing.family,
    userAgent,
  });

  existing.revokedAt = new Date();
  existing.replacedByHash = next.tokenHash;
  await existing.save();

  const accessToken = generateToken(existing.userId);
  return {
    userId: existing.userId,
    accessToken,
    refreshToken: next.rawToken,
    refreshExpiresAt: next.expiresAt,
  };
};

export const revokeRefreshToken = async (rawToken) => {
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  await RefreshToken.updateOne(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
};

export const revokeAllUserRefreshTokens = async (userId) => {
  await RefreshToken.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
};

export default {
  hashPassword,
  comparePassword,
  hashToken,
  generateToken,
  verifyToken,
  createRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllUserRefreshTokens,
};
