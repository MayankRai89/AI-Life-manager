import mongoose from "mongoose";
import * as aiService from "../services/ai/ai.service.js";
import * as moodService from "../services/mood.service.js";
import * as taskService from "../services/task.service.js";
import * as conversationService from "../services/conversation.service.js";
import { runDailyPlanningWorkflow } from "../services/ai/plannerWorkflow.js";
import {
  computeAvailableCapacityMinutes,
  scoreAndRankTasks,
} from "../services/ai/prioritizer.js";
import { detectPromptInjection } from "../services/ai/promptSafety.js";
import { enqueueAIJob } from "../queues/aiQueue.js";
import { logActivity } from "../services/activity.service.js";
import DayPlan from "../model/dayPlan.model.js";
import Task from "../model/task.model.js";
import UserGoal from "../model/userGoal.model.js";
import UserPreferences from "../model/userPreferences.model.js";
import AIRecommendationFeedback from "../model/aiRecommendationFeedback.model.js";
import asyncHandler from "../utils/asyncHandler.js";
import { AppError } from "../middleware/errorHandler.middleware.js";
import { PROMPT_VERSION } from "../services/ai/promptTemplate.js";

// In-flight deduplication map prevents duplicate concurrent plan generations per user/mood
const inFlightDayPlans = new Map();

/**
 * Helper: load average completed tasks per day over last 14 days
 */
async function getRecentCompletionAverage(userId) {
  try {
    const start = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const completed = await Task.countDocuments({
      userId,
      status: "completed",
      completedAt: { $gte: start },
    });
    return Number((completed / 14).toFixed(1));
  } catch {
    return null;
  }
}

/**
 * @desc    Get a personalized daily plan via LangGraph.js workflow (cached, deduped, optional async queue)
 * @route   GET /api/ai/daily-suggestion
 * @access  Private
 */
export const getDailySuggestion = asyncHandler(async (req, res) => {
  const user = req.user;
  const forceRefresh =
    req.query.forceRefresh === "true" || req.query.recalculate === "true";
  const runAsync = req.query.async === "true";

  const latestMood = await moodService.getLatestMoodCheckIn(user._id);
  if (!latestMood) {
    throw new AppError(
      "No mood check-in found. Please log your mood first to get personalized suggestions.",
      400
    );
  }

  const todayStr = new Date().toISOString().split("T")[0];

  // 1. Serve cached plan for this exact mood check-in
  if (!forceRefresh) {
    const existingPlan = await DayPlan.findOne({
      userId: user._id,
      moodCheckInId: latestMood._id,
    });

    if (existingPlan) {
      return res.status(200).json({
        status: "success",
        data: {
          plan: existingPlan,
          feedback: existingPlan.feedback || null,
          suggestion: existingPlan.summary,
          summary: existingPlan.summary,
          orderedTaskIds: existingPlan.orderedTaskIds || [],
          focusTasks: existingPlan.focusTasks || [],
          wellnessActivities: existingPlan.wellnessActivities || [],
          notes: existingPlan.notes || "",
          meta: {
            fromCache: true,
            provider: existingPlan.providerUsed || existingPlan.provider,
            providerUsed: existingPlan.providerUsed || existingPlan.provider,
            basedOnMood: latestMood.mood,
            date: existingPlan.date,
            availableMinutes: existingPlan.availableMinutes,
            totalScheduledMinutes: existingPlan.totalScheduledMinutes,
            validationScore: existingPlan.validationScore,
            workflowIterations: existingPlan.workflowIterations,
          },
        },
      });
    }
  }

  // 2. 60-Second Cooldown Check
  const recentPlan = await DayPlan.findOne({ userId: user._id }).sort({
    updatedAt: -1,
  });
  if (recentPlan) {
    const lastPlanTime = new Date(
      recentPlan.updatedAt || recentPlan.requestedAt || recentPlan.createdAt
    ).getTime();
    const elapsedMs = Date.now() - lastPlanTime;
    const COOLDOWN_MS = 60 * 1000;

    if (elapsedMs < COOLDOWN_MS) {
      return res.status(200).json({
        status: "success",
        data: {
          plan: recentPlan,
          feedback: recentPlan.feedback || null,
          suggestion: recentPlan.summary,
          summary: recentPlan.summary,
          orderedTaskIds: recentPlan.orderedTaskIds || [],
          focusTasks: recentPlan.focusTasks || [],
          wellnessActivities: recentPlan.wellnessActivities || [],
          notes: recentPlan.notes || "",
          meta: {
            fromCache: true,
            cooldown: true,
            cooldownRemainingSeconds: Math.ceil((COOLDOWN_MS - elapsedMs) / 1000),
            provider: recentPlan.providerUsed || recentPlan.provider,
            providerUsed: recentPlan.providerUsed || recentPlan.provider,
            basedOnMood: recentPlan.moodSnapshot?.mood || latestMood.mood,
            date: recentPlan.date,
            availableMinutes: recentPlan.availableMinutes,
            totalScheduledMinutes: recentPlan.totalScheduledMinutes,
            validationScore: recentPlan.validationScore,
            workflowIterations: recentPlan.workflowIterations,
          },
        },
      });
    }
  }

  // 3. Optional background queueing via BullMQ when Redis is active
  if (runAsync) {
    const jobId = `dayplan-${user._id}-${latestMood._id}-${Math.floor(Date.now() / 60000)}`;
    const queued = await enqueueAIJob(
      "generate-day-plan",
      { userId: String(user._id), moodCheckInId: String(latestMood._id) },
      { jobId }
    );
    if (queued.queued) {
      return res.status(202).json({
        status: "accepted",
        message: "Day plan generation queued.",
        data: { jobId: queued.jobId },
      });
    }
  }

  // 4. In-flight deduplication for simultaneous requests
  const dedupeKey = `${user._id}:${latestMood._id}`;
  if (inFlightDayPlans.has(dedupeKey)) {
    const shared = await inFlightDayPlans.get(dedupeKey);
    return res.status(200).json({
      status: "success",
      data: { ...shared, meta: { ...shared.meta, deduplicated: true } },
    });
  }

  const generationPromise = (async () => {
    const [{ tasks }, goals, preferences, recentCompletionAvg] = await Promise.all([
      taskService.getTasks(user._id, {
        status: ["pending", "in_progress"],
        limit: 12,
      }),
      UserGoal.find({ userId: user._id, status: "active" }).limit(10).lean(),
      UserPreferences.findOne({ userId: user._id }).lean(),
      getRecentCompletionAverage(user._id),
    ]);

    const wf = await runDailyPlanningWorkflow({
      user,
      moodCheckIn: latestMood,
      tasks,
      goals,
      preferences,
      recentCompletionAvg,
    });

    const savedPlan = await DayPlan.findOneAndUpdate(
      { userId: user._id, moodCheckInId: latestMood._id },
      {
        userId: user._id,
        moodCheckInId: latestMood._id,
        date: todayStr,
        moodSnapshot: {
          mood: latestMood.mood,
          moodScore: latestMood.moodScore,
          energyLevel: latestMood.energyLevel,
          stressLevel: latestMood.stressLevel,
          capacityLevel: latestMood.capacityLevel || "normal",
          derivedContext: latestMood.derivedContext || "",
          checkInTime: latestMood.checkInTime || latestMood.createdAt || new Date(),
          time: latestMood.time || "",
        },
        requestedAt: new Date(),
        summary: wf.plan.summary,
        focusTasks: wf.plan.focusTasks,
        wellnessActivities: wf.plan.wellnessActivities,
        notes: wf.plan.notes,
        orderedTaskIds: wf.plan.orderedTaskIds,
        provider: wf.providerUsed,
        providerUsed: wf.providerUsed,
        promptVersion: PROMPT_VERSION,
        availableMinutes: wf.availableMinutes,
        totalScheduledMinutes: wf.totalScheduledMinutes,
        validationScore: wf.validationScore,
        validationNotes: wf.validationNotes,
        workflowIterations: wf.workflowIterations,
        tokenUsage: wf.tokenUsage,
        estimatedCostUsd: wf.estimatedCostUsd,
        status: "suggested",
      },
      { upsert: true, returnDocument: "after", runValidators: true }
    );

    await logActivity({
      userId: user._id,
      type: "plan_generated",
      entityType: "DayPlan",
      entityId: savedPlan._id,
      metadata: {
        providerUsed: wf.providerUsed,
        iterations: wf.workflowIterations,
        validationScore: wf.validationScore,
      },
    });

    return {
      plan: savedPlan,
      feedback: savedPlan.feedback || null,
      suggestion: savedPlan.summary,
      summary: savedPlan.summary,
      orderedTaskIds: savedPlan.orderedTaskIds || [],
      focusTasks: savedPlan.focusTasks || [],
      wellnessActivities: savedPlan.wellnessActivities || [],
      notes: savedPlan.notes || "",
      meta: {
        fromCache: false,
        provider: wf.providerUsed,
        providerUsed: wf.providerUsed,
        duration: wf.latencyMs,
        latencyMs: wf.latencyMs,
        basedOnMood: latestMood.mood,
        taskCount: tasks.length,
        availableMinutes: wf.availableMinutes,
        totalScheduledMinutes: wf.totalScheduledMinutes,
        validationScore: wf.validationScore,
        validationNotes: wf.validationNotes,
        workflowIterations: wf.workflowIterations,
        tokenUsage: wf.tokenUsage,
        estimatedCostUsd: wf.estimatedCostUsd,
      },
    };
  })();

  inFlightDayPlans.set(dedupeKey, generationPromise);
  try {
    const responsePayload = await generationPromise;
    return res.status(200).json({
      status: "success",
      data: responsePayload,
    });
  } finally {
    inFlightDayPlans.delete(dedupeKey);
  }
});

/**
 * @desc    Accept, reject, or edit a DayPlan
 * @route   POST /api/ai/daily-suggestion/:id/decision
 * @access  Private
 */
export const decideDayPlan = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { action, reason, edits } = req.body;

  const plan = await DayPlan.findOne({ _id: id, userId: req.user._id });
  if (!plan) {
    throw new AppError("Day plan not found or unauthorized", 404);
  }

  const statusMap = {
    accept: "accepted",
    reject: "rejected",
    edit: "edited",
  };
  const nextStatus = statusMap[action];
  if (!nextStatus) {
    throw new AppError("Action must be 'accept', 'reject', or 'edit'", 400);
  }

  plan.status = nextStatus;
  if (nextStatus === "accepted") plan.acceptedAt = new Date();
  if (nextStatus === "edited" && edits && typeof edits === "object") {
    plan.userEdits = edits;
    if (typeof edits.summary === "string" && edits.summary.trim()) {
      plan.summary = edits.summary.trim().slice(0, 1000);
    }
    if (Array.isArray(edits.focusTasks)) {
      plan.focusTasks = edits.focusTasks;
    }
  }
  await plan.save();

  await Promise.all([
    AIRecommendationFeedback.create({
      userId: req.user._id,
      dayPlanId: plan._id,
      recommendationType: "day_plan",
      action: nextStatus,
      reason: reason ? String(reason).trim().slice(0, 300) : "",
      providerUsed: plan.providerUsed || "unknown",
      promptVersion: plan.promptVersion || PROMPT_VERSION,
      mood: plan.moodSnapshot?.mood || null,
      capacityLevel: plan.moodSnapshot?.capacityLevel || null,
    }),
    logActivity({
      userId: req.user._id,
      type: `plan_${nextStatus}`,
      entityType: "DayPlan",
      entityId: plan._id,
    }),
  ]);

  res.status(200).json({
    status: "success",
    message: `Day plan ${nextStatus}`,
    data: { plan },
  });
});

/**
 * @desc    Analyze mood patterns and return wellness insights
 * @route   GET /api/ai/mood-analysis
 * @access  Private
 */
export const getMoodAnalysis = asyncHandler(async (req, res) => {
  const user = req.user;
  const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 90);
  const analytics = await moodService.getMoodAnalytics(user._id, days);

  if (!analytics?.summary?.totalEntries) {
    throw new AppError(
      "Not enough mood data for analysis. Please log at least one mood check-in.",
      400
    );
  }

  const result = await aiService.analyzeMoodPatterns({ user, analytics, days });

  res.status(200).json({
    status: "success",
    data: {
      analysis: result.data || result.text,
      analyticsSnapshot: analytics.summary,
      meta: {
        provider: result.providerUsed || result.provider,
        providerUsed: result.providerUsed || result.provider,
        duration: result.latencyMs || result.duration,
        latencyMs: result.latencyMs || result.duration,
        cached: Boolean(result.cached),
        daysCovered: days,
        tokenUsage: result.tokenUsage,
        estimatedCostUsd: result.estimatedCostUsd,
      },
    },
  });
});

/**
 * @desc    Get structured task ranking combining deterministic multi-factor scoring + AI reasoning
 * @route   GET /api/ai/prioritize-tasks
 * @access  Private
 */
export const getPrioritizedTasks = asyncHandler(async (req, res) => {
  const user = req.user;
  const latestMood = await moodService.getLatestMoodCheckIn(user._id);
  if (!latestMood) {
    throw new AppError(
      "No mood check-in found. Please log your mood first to enable smart task prioritization.",
      400
    );
  }

  const [{ tasks }, goals, preferences] = await Promise.all([
    taskService.getTasks(user._id, {
      status: ["pending", "in_progress"],
      limit: 12,
    }),
    UserGoal.find({ userId: user._id, status: "active" }).limit(10).lean(),
    UserPreferences.findOne({ userId: user._id }).lean(),
  ]);

  if (!tasks.length) {
    throw new AppError("No pending or in-progress tasks found to prioritize.", 400);
  }

  const availableMinutes = computeAvailableCapacityMinutes({
    baseAvailableMinutes: preferences?.availableDailyMinutes || 360,
    moodCheckIn: latestMood,
  });

  // Always compute deterministic baseline (guarantees valid scores, dependencies, and capacity)
  const deterministicTasks = scoreAndRankTasks({
    tasks,
    moodCheckIn: latestMood,
    goals,
    workingHours: user.schedule?.workingHours,
    availableMinutes,
  });

  let finalTasks = deterministicTasks;
  let summary = `Ranked ${deterministicTasks.length} tasks around your ${latestMood.mood} state (${availableMinutes} min available).`;
  let providerUsed = "deterministic_scorer";
  let latencyMs = 0;

  try {
    const aiResult = await aiService.prioritizeTasks({
      user,
      moodCheckIn: latestMood,
      tasks,
      goals,
      availableMinutes,
    });

    if (Array.isArray(aiResult.data?.tasks) && aiResult.data.tasks.length > 0) {
      const detMap = new Map(deterministicTasks.map((d) => [d.taskId, d]));
      const titleMap = new Map(
        deterministicTasks.map((d) => [d.title.toLowerCase().trim(), d])
      );

      const merged = [];
      const seen = new Set();

      for (const item of aiResult.data.tasks) {
        const rawId = String(item.taskId || item.id || item._id || "").trim();
        const baseline =
          detMap.get(rawId) ||
          titleMap.get(String(item.title || "").toLowerCase().trim());
        if (!baseline || seen.has(baseline.taskId)) continue;
        seen.add(baseline.taskId);

        const rawScore = Number(item.priorityScore ?? item.score);
        const aiScore = Number.isFinite(rawScore)
          ? Math.max(0.05, Math.min(1, rawScore > 1 ? rawScore / 100 : rawScore))
          : baseline.priorityScore;

        // Blend AI score (55%) with deterministic baseline (45%) for stability
        const blended = Number((aiScore * 0.55 + baseline.priorityScore * 0.45).toFixed(2));
        merged.push({
          taskId: baseline.taskId,
          id: baseline.taskId,
          title: baseline.title,
          priorityScore: blended,
          score: blended,
          ranking: item.ranking || merged.length + 1,
          reason: item.reason || baseline.reason,
          suggestedTime: item.suggestedTime || item.timeSlot || baseline.suggestedTime,
          timeSlot: item.suggestedTime || item.timeSlot || baseline.suggestedTime,
          estimatedDuration: item.estimatedDuration || baseline.estimatedDuration,
          energyRequired: item.energyRequired || baseline.energyRequired,
          postpone: baseline.hasBlockedDeps ? true : Boolean(item.postpone),
        });
      }

      // Append any task omitted by AI using deterministic score
      for (const d of deterministicTasks) {
        if (!seen.has(d.taskId)) merged.push(d);
      }

      merged.sort((a, b) => b.priorityScore - a.priorityScore);
      finalTasks = merged.map((item, idx) => ({ ...item, ranking: idx + 1 }));
      summary = aiResult.data.summary || summary;
      providerUsed = aiResult.providerUsed || "ai";
      latencyMs = aiResult.latencyMs || 0;
    }
  } catch {
    // Graceful fallback: deterministicTasks already computed above
  }

  res.status(200).json({
    status: "success",
    data: {
      prioritization: { summary, tasks: finalTasks },
      summary,
      tasks: finalTasks,
      meta: {
        provider: providerUsed,
        providerUsed,
        duration: latencyMs,
        latencyMs,
        availableMinutes,
        taskCount: finalTasks.length,
        currentMood: latestMood.mood,
      },
    },
  });
});

/**
 * @desc    Context-aware chat with persistent conversation memory & prompt-injection checks
 * @route   POST /api/ai/chat
 * @access  Private
 */
export const chat = asyncHandler(async (req, res) => {
  const { message, conversationId } = req.body;
  const trimmed = String(message || "").trim();

  if (trimmed.length < 2) {
    throw new AppError("Please provide a message to chat with the AI.", 400);
  }

  const injectionCheck = detectPromptInjection(trimmed);

  // Resolve or create conversation strictly scoped to req.user._id
  let conv = null;
  if (conversationId) {
    conv = await conversationService.getConversationForUser(
      req.user._id,
      conversationId
    );
  } else {
    conv = await conversationService.createConversation(
      req.user._id,
      trimmed.slice(0, 60)
    );
  }

  const [latestMood, tasksResult, goals, preferences, historyMessages] =
    await Promise.all([
      moodService.getLatestMoodCheckIn(req.user._id).catch(() => null),
      taskService
        .getTasks(req.user._id, {
          status: ["pending", "in_progress"],
          limit: 8,
        })
        .catch(() => ({ tasks: [] })),
      UserGoal.find({ userId: req.user._id, status: "active" }).limit(6).lean(),
      UserPreferences.findOne({ userId: req.user._id }).lean(),
      conversationService.retrieveRelevantContextMessages(
        req.user._id,
        conv._id,
        trimmed
      ),
    ]);

  const result = await aiService.quickChat({
    user: req.user,
    message: trimmed,
    moodCheckIn: latestMood,
    tasks: tasksResult?.tasks || [],
    goals,
    preferences,
    historyMessages,
  });

  const replyText = result.data || result.text;

  await Promise.all([
    conversationService.appendChatTurn({
      userId: req.user._id,
      conversationId: conv._id,
      userMessage: trimmed,
      assistantReply: replyText,
      providerUsed: result.providerUsed || result.provider,
      latencyMs: result.latencyMs || result.duration,
      tokenUsage: result.tokenUsage,
      estimatedCostUsd: result.estimatedCostUsd,
      flaggedInjection: injectionCheck.flagged,
    }),
    logActivity({
      userId: req.user._id,
      type: "chat_sent",
      entityType: "AIConversation",
      entityId: conv._id,
      metadata: { flaggedInjection: injectionCheck.flagged },
    }),
  ]);

  res.status(200).json({
    status: "success",
    data: {
      conversationId: String(conv._id),
      reply: replyText,
      meta: {
        provider: result.providerUsed || result.provider,
        providerUsed: result.providerUsed || result.provider,
        duration: result.latencyMs || result.duration,
        latencyMs: result.latencyMs || result.duration,
        contextMessagesUsed: historyMessages.length,
        tokenUsage: result.tokenUsage,
        estimatedCostUsd: result.estimatedCostUsd,
      },
    },
  });
});

// ============================================================
// CONVERSATION MANAGEMENT (STRICTLY USER-SCOPED)
// ============================================================

export const listConversations = asyncHandler(async (req, res) => {
  const data = await conversationService.listConversations(req.user._id, req.query);
  res.status(200).json({ status: "success", data });
});

export const createConversation = asyncHandler(async (req, res) => {
  const conversation = await conversationService.createConversation(
    req.user._id,
    req.body?.title
  );
  res.status(201).json({ status: "success", data: { conversation } });
});

export const getConversation = asyncHandler(async (req, res) => {
  const data = await conversationService.getConversationMessages(
    req.user._id,
    req.params.id,
    { limit: req.query.limit }
  );
  res.status(200).json({ status: "success", data });
});

export const deleteConversation = asyncHandler(async (req, res) => {
  await conversationService.deleteConversation(req.user._id, req.params.id);
  res.status(200).json({
    status: "success",
    message: "Conversation deleted successfully",
  });
});

/**
 * @desc    Submit feedback (thumbs up/down + optional reason) for a day plan
 * @route   PATCH /api/ai/daily-suggestion/:id/feedback
 * @access  Private
 */
export const rateDayPlanFeedback = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { rating, reason } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError("Invalid day plan ID", 400);
  }

  const plan = await DayPlan.findOne({ _id: id, userId: req.user._id });
  if (!plan) {
    throw new AppError("Day plan not found or unauthorized", 404);
  }

  const cleanReason = reason ? String(reason).trim().slice(0, 200) : "";
  const feedbackPayload = {
    rating,
    reason: cleanReason,
    ratedAt: new Date(),
  };

  plan.feedback = feedbackPayload;
  plan.userFeedback = feedbackPayload;
  await plan.save();

  await AIRecommendationFeedback.create({
    userId: req.user._id,
    dayPlanId: plan._id,
    recommendationType: "day_plan",
    action: rating === "up" ? "rated_up" : "rated_down",
    rating,
    reason: cleanReason,
    providerUsed: plan.providerUsed || "unknown",
    promptVersion: plan.promptVersion || PROMPT_VERSION,
    mood: plan.moodSnapshot?.mood || null,
    capacityLevel: plan.moodSnapshot?.capacityLevel || null,
  });

  res.status(200).json({
    status: "success",
    message: "Feedback submitted successfully",
    data: {
      plan,
      feedback: plan.feedback,
    },
  });
});

/**
 * @desc    Get an empathetic in-app wellness nudge
 * @route   GET /api/ai/nudge
 * @access  Private
 */
export const getNudge = asyncHandler(async (req, res) => {
  const user = req.user;
  const minutesSinceLastBreak = parseInt(req.query.minutesSinceLastBreak, 10) || 0;

  const [latestMood, preferences] = await Promise.all([
    moodService.getLatestMoodCheckIn(user._id),
    UserPreferences.findOne({ userId: user._id }).lean(),
  ]);

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const tasksCompletedToday = await Task.countDocuments({
    userId: user._id,
    status: "completed",
    completedAt: { $gte: startOfDay },
  });

  const capacityLevel = latestMood?.capacityLevel || "normal";

  const result = await aiService.getNudge({
    user,
    moodCheckIn: latestMood,
    capacityLevel,
    tasksCompletedToday,
    minutesSinceLastBreak,
    preferences,
  });

  res.status(200).json({
    status: "success",
    data: {
      nudge: result.data.nudge,
      category: result.data.category,
      meta: {
        providerUsed: result.providerUsed,
        latencyMs: result.latencyMs,
      },
    },
  });
});
