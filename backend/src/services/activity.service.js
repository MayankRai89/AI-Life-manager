import UserActivity from "../model/userActivity.model.js";
import logger from "../utils/logger.js";

/**
 * Non-blocking activity logger for user analytics & auditability.
 * Never throws so callers' primary mutations stay resilient.
 */
export async function logActivity({
  userId,
  type,
  entityType = null,
  entityId = null,
  metadata = {},
}) {
  if (!userId || !type) return null;
  try {
    return await UserActivity.create({
      userId,
      type,
      entityType,
      entityId: entityId ? String(entityId) : null,
      metadata,
    });
  } catch (err) {
    logger.warn(`[Activity] Failed to record '${type}': ${err.message}`);
    return null;
  }
}

export default { logActivity };
