import Notification from "../model/notification.model.js";
import User from "../model/user.model.js";
import UserPreferences from "../model/userPreferences.model.js";
import Task from "../model/task.model.js";
import MoodCheckIn from "../model/moodCheckIns.model.js";
import { AppError } from "../middleware/errorHandler.middleware.js";

function parseMinutes(timeStr, fallback) {
  if (!timeStr || typeof timeStr !== "string") return fallback;
  const [h, m] = timeStr.split(":").map((v) => parseInt(v, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) return fallback;
  return h * 60 + m;
}

function isInWindow(currentMinutes, startMinutes, endMinutes) {
  if (startMinutes <= endMinutes) {
    return currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }
  return currentMinutes >= startMinutes || currentMinutes < endMinutes;
}

function getLocalClockMinutes(timezone = "UTC") {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      timeZone: timezone,
    }).formatToParts(new Date());
    const h = parseInt(parts.find((p) => p.type === "hour")?.value || "12", 10) % 24;
    const m = parseInt(parts.find((p) => p.type === "minute")?.value || "0", 10);
    return h * 60 + m;
  } catch {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }
}

/**
 * Deterministic notification generator (zero LLM token cost).
 * Uses unique per-user dedupeKey to prevent duplicate reminders across browser tabs/devices.
 */
export async function evaluateAndCreateNotifications(userId) {
  const [user, prefs, latestMood, openTasks] = await Promise.all([
    User.findById(userId).lean(),
    UserPreferences.findOne({ userId }).lean(),
    MoodCheckIn.findOne({ userId }).sort({ checkInTime: -1 }).lean(),
    Task.find({ userId, status: { $in: ["pending", "in_progress"] } })
      .sort({ dueDate: 1 })
      .limit(10)
      .lean(),
  ]);

  if (!user) return [];

  const settings = prefs?.reminderSettings || {};
  if (settings.enabled === false) return [];
  if (settings.pausedUntil && new Date(settings.pausedUntil) > new Date()) {
    return [];
  }

  const tz = user.timezone || "UTC";
  const nowMin = getLocalClockMinutes(tz);
  const quietStart = parseMinutes(settings.quietHoursStart, 22 * 60 + 30);
  const quietEnd = parseMinutes(settings.quietHoursEnd, 7 * 60);

  // Respect quiet hours
  if (isInWindow(nowMin, quietStart, quietEnd)) return [];

  const todayKey = new Date().toISOString().split("T")[0];
  const hourBucket = Math.floor(Date.now() / (1000 * 60 * 75)); // 75-min bucket for pacing
  const candidates = [];

  // 1. Deadline reminders (within next 24h)
  if (settings.deadlineEnabled !== false) {
    const in24h = Date.now() + 24 * 60 * 60 * 1000;
    const soonTasks = openTasks.filter((t) => {
      if (!t.dueDate) return false;
      const dueMs = new Date(t.dueDate).getTime();
      return dueMs > Date.now() - 3600000 && dueMs <= in24h;
    });
    if (soonTasks.length > 0) {
      const top = soonTasks[0];
      candidates.push({
        type: "deadline",
        title: "Upcoming Deadline",
        message: `"${top.title}" is due soon. Consider scheduling a focused block.`,
        dedupeKey: `deadline:${top._id}:${todayKey}`,
      });
    }
  }

  // 2. Sleep routine reminder (within 45 mins of sleepTime)
  const sleepMin = parseMinutes(user.schedule?.sleepTime, 23 * 60);
  const minsUntilSleep = (sleepMin - nowMin + 1440) % 1440;
  if (settings.sleepRoutineEnabled !== false && minsUntilSleep > 0 && minsUntilSleep <= 45) {
    candidates.push({
      type: "sleep_routine",
      title: "Wind-Down Time",
      message: "Your target sleep time is approaching. Dim screens and wrap up open tasks.",
      dedupeKey: `sleep:${todayKey}`,
    });
  }

  // 3. Routine hydration / break / movement reminder
  const workStart = parseMinutes(user.schedule?.workingHours?.start, 9 * 60);
  const workEnd = parseMinutes(user.schedule?.workingHours?.end, 18 * 60);
  if (isInWindow(nowMin, workStart, workEnd)) {
    const highStress = Number(latestMood?.stressLevel || 0) >= 7;
    if (highStress && settings.restEnabled !== false) {
      candidates.push({
        type: "rest",
        title: "Calm Reset",
        message: "Your latest check-in showed elevated stress. Take 3 slow breaths and drop your shoulders.",
        dedupeKey: `rest:${hourBucket}`,
      });
    } else if (settings.hydrationEnabled !== false && hourBucket % 2 === 0) {
      candidates.push({
        type: "hydration",
        title: "Hydration Check",
        message: "Pause for a glass of water and rest your eyes for 20 seconds.",
        dedupeKey: `hydration:${hourBucket}`,
      });
    } else if (settings.movementEnabled !== false) {
      candidates.push({
        type: "movement",
        title: "Light Movement Break",
        message: "Stand up, stretch your neck and back, or walk briefly to refresh focus.",
        dedupeKey: `movement:${hourBucket}`,
      });
    }
  }

  const created = [];
  for (const c of candidates) {
    try {
      const doc = await Notification.create({
        userId,
        type: c.type,
        title: c.title,
        message: c.message,
        source: "deterministic",
        dedupeKey: c.dedupeKey,
        status: "delivered",
      });
      created.push(doc);
    } catch (err) {
      // Duplicate dedupeKey (11000) means another tab/device already created it — ignore cleanly
      if (err?.code !== 11000) throw err;
    }
  }
  return created;
}

export async function listNotifications(userId, { limit = 20, includeDismissed = false } = {}) {
  const query = { userId };
  if (!includeDismissed) {
    query.status = { $in: ["pending", "delivered", "read"] };
  }
  const l = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
  const [items, unreadCount] = await Promise.all([
    Notification.find(query).sort({ createdAt: -1 }).limit(l).lean(),
    Notification.countDocuments({ userId, status: { $in: ["pending", "delivered"] } }),
  ]);
  return { notifications: items, unreadCount };
}

export async function markNotificationRead(userId, notificationId) {
  const doc = await Notification.findOneAndUpdate(
    { _id: notificationId, userId },
    { $set: { status: "read", readAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!doc) throw new AppError("Notification not found", 404);
  return doc;
}

export async function dismissNotification(userId, notificationId) {
  const doc = await Notification.findOneAndUpdate(
    { _id: notificationId, userId },
    { $set: { status: "dismissed", dismissedAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!doc) throw new AppError("Notification not found", 404);
  return doc;
}

export default {
  evaluateAndCreateNotifications,
  listNotifications,
  markNotificationRead,
  dismissNotification,
};
