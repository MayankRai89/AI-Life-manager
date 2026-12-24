import "dotenv/config";
import { Worker } from "bullmq";
import { connectDB, disconnectDB } from "../config/mongodb.js";
import { connectRedis, getRedisClient, closeRedis } from "../config/redis.js";
import { validateStartupEnv } from "../config/env.js";
import logger from "../utils/logger.js";
import User from "../model/user.model.js";
import MoodCheckIn from "../model/moodCheckIns.model.js";
import Task from "../model/task.model.js";
import UserGoal from "../model/userGoal.model.js";
import UserPreferences from "../model/userPreferences.model.js";
import DayPlan from "../model/dayPlan.model.js";
import { getDerivedContext, analyzeMoodPatterns } from "../services/ai/ai.service.js";
import { runDailyPlanningWorkflow } from "../services/ai/plannerWorkflow.js";
import { getMoodAnalytics } from "../services/mood.service.js";
import { evaluateAndCreateNotifications } from "../services/notification.service.js";
import { PROMPT_VERSION } from "../services/ai/promptTemplate.js";

const CONCURRENCY = Number.parseInt(process.env.BULLMQ_CONCURRENCY || "5", 10);

async function processAIJob(job) {
  const { userId } = job.data || {};
  logger.info(`[Worker] Processing job '${job.name}' (${job.id}) for user ${userId}`);

  if (job.name === "extract-mood-context") {
    const { moodCheckInId, note } = job.data;
    const derivedContext = await getDerivedContext(note);
    if (derivedContext && moodCheckInId) {
      await MoodCheckIn.findOneAndUpdate(
        { _id: moodCheckInId, userId },
        { $set: { derivedContext } }
      );
    }
    return { updated: Boolean(derivedContext), derivedContext };
  }

  if (job.name === "generate-day-plan") {
    const [user, moodCheckIn, tasks, goals, preferences] = await Promise.all([
      User.findById(userId),
      MoodCheckIn.findOne({ userId }).sort({ checkInTime: -1 }),
      Task.find({ userId, status: { $in: ["pending", "in_progress"] } })
        .sort({ createdAt: -1 })
        .limit(12)
        .lean(),
      UserGoal.find({ userId, status: "active" }).limit(10).lean(),
      UserPreferences.findOne({ userId }).lean(),
    ]);

    if (!user || !moodCheckIn) {
      return { skipped: true, reason: "Missing user or mood check-in" };
    }

    const workflowResult = await runDailyPlanningWorkflow({
      user,
      moodCheckIn,
      tasks,
      goals,
      preferences,
    });

    const todayStr = new Date().toISOString().split("T")[0];
    const saved = await DayPlan.findOneAndUpdate(
      { userId, moodCheckInId: moodCheckIn._id },
      {
        userId,
        moodCheckInId: moodCheckIn._id,
        date: todayStr,
        moodSnapshot: {
          mood: moodCheckIn.mood,
          moodScore: moodCheckIn.moodScore,
          energyLevel: moodCheckIn.energyLevel,
          stressLevel: moodCheckIn.stressLevel,
          capacityLevel: moodCheckIn.capacityLevel || "normal",
          derivedContext: moodCheckIn.derivedContext || "",
          checkInTime: moodCheckIn.checkInTime || new Date(),
          time: moodCheckIn.time || "",
        },
        requestedAt: new Date(),
        summary: workflowResult.plan.summary,
        focusTasks: workflowResult.plan.focusTasks,
        wellnessActivities: workflowResult.plan.wellnessActivities,
        notes: workflowResult.plan.notes,
        orderedTaskIds: workflowResult.plan.orderedTaskIds,
        provider: workflowResult.providerUsed,
        providerUsed: workflowResult.providerUsed,
        promptVersion: PROMPT_VERSION,
        availableMinutes: workflowResult.availableMinutes,
        totalScheduledMinutes: workflowResult.totalScheduledMinutes,
        validationScore: workflowResult.validationScore,
        validationNotes: workflowResult.validationNotes,
        workflowIterations: workflowResult.workflowIterations,
        tokenUsage: workflowResult.tokenUsage,
        estimatedCostUsd: workflowResult.estimatedCostUsd,
      },
      { upsert: true, returnDocument: "after", runValidators: true }
    );

    return { planId: String(saved._id), providerUsed: workflowResult.providerUsed };
  }

  if (job.name === "generate-mood-insights") {
    const days = Number(job.data.days) || 30;
    const [user, analytics] = await Promise.all([
      User.findById(userId),
      getMoodAnalytics(userId, days),
    ]);
    if (!user || !analytics?.summary?.totalEntries) {
      return { skipped: true };
    }
    const result = await analyzeMoodPatterns({ user, analytics, days });
    return { providerUsed: result.providerUsed, preview: String(result.text || "").slice(0, 120) };
  }

  throw new Error(`Unknown AI job name: ${job.name}`);
}

async function processNotificationJob(job) {
  const { userId } = job.data || {};
  if (job.name === "evaluate-notifications" && userId) {
    const created = await evaluateAndCreateNotifications(userId);
    return { createdCount: created.length };
  }
  return { skipped: true };
}

async function startWorker() {
  validateStartupEnv();
  if (!process.env.REDIS_URL) {
    logger.warn("[Worker] REDIS_URL not configured. Worker exiting cleanly.");
    process.exit(0);
  }

  await connectDB();
  const connection = await connectRedis();
  if (!connection) {
    logger.error("[Worker] Could not connect to Redis. Exiting.");
    await disconnectDB();
    process.exit(1);
  }

  const aiWorker = new Worker("ai-tasks", processAIJob, {
    connection: getRedisClient(),
    concurrency: CONCURRENCY,
  });

  const notifWorker = new Worker("notifications", processNotificationJob, {
    connection: getRedisClient(),
    concurrency: Math.max(2, CONCURRENCY),
  });

  for (const w of [aiWorker, notifWorker]) {
    w.on("failed", (job, err) => {
      logger.error(`[Worker] Job '${job?.name}' (${job?.id}) failed: ${err.message}`);
    });
    w.on("completed", (job) => {
      logger.success(`[Worker] Job '${job?.name}' (${job?.id}) completed.`);
    });
  }

  const shutdown = async (signal) => {
    logger.warn(`[Worker] Received ${signal}. Closing workers...`);
    await Promise.all([aiWorker.close(), notifWorker.close()]);
    await closeRedis();
    await disconnectDB();
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  logger.success(`[Worker] BullMQ AI & Notification workers running (concurrency: ${CONCURRENCY}).`);
}

startWorker().catch((err) => {
  logger.error(`[Worker] Fatal startup error: ${err.message}`);
  process.exit(1);
});
