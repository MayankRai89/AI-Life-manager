import MoodCheckIn from "../model/moodCheckIns.model.js";
import Task from "../model/task.model.js";
import UserPreferences from "../model/userPreferences.model.js";
import { AppError } from "../middleware/errorHandler.middleware.js";
import logger from "../utils/logger.js";
import { getDerivedContext } from "./ai/ai.service.js";
import { enqueueAIJob } from "../queues/aiQueue.js";
import { logActivity } from "./activity.service.js";

/**
 * Record a new mood check-in
 */
export const createMoodCheckIn = async (userId, moodData) => {
  const { mood, moodScore } = moodData;

  if (!mood || moodScore === undefined) {
    throw new AppError("Mood and mood score (1-10) are required", 400);
  }

  const checkInDate = moodData.checkInTime
    ? new Date(moodData.checkInTime)
    : new Date();

  const allowedFields = [
    "mood",
    "moodScore",
    "energyLevel",
    "stressLevel",
    "emotions",
    "triggers",
    "note",
    "capacityLevel",
    "timeZone",
  ];
  const sanitizedData = {};
  for (const field of allowedFields) {
    if (moodData[field] !== undefined) {
      sanitizedData[field] = moodData[field];
    }
  }

  const checkIn = await MoodCheckIn.create({
    ...sanitizedData,
    userId,
    energyLevel: sanitizedData.energyLevel !== undefined ? sanitizedData.energyLevel : 5,
    stressLevel: sanitizedData.stressLevel !== undefined ? sanitizedData.stressLevel : 5,
    capacityLevel: sanitizedData.capacityLevel || "normal",
    checkInTime: checkInDate,
    timeZone: sanitizedData.timeZone || "UTC",
  });

  // Fire-and-forget: extract derived context from free-text note only when consented.
  // Queued via BullMQ when Redis is active, otherwise runs non-blocking in-process.
  if (checkIn.note && checkIn.note.trim()) {
    const prefs = await UserPreferences.findOne({ userId }).select("aiConsent").lean();
    const allowNotesToAI =
      prefs?.aiConsent?.journalNotesToAI !== undefined
        ? Boolean(prefs.aiConsent.journalNotesToAI)
        : process.env.NODE_ENV === "test";

    if (allowNotesToAI) {
      const queued = await enqueueAIJob(
        "extract-mood-context",
        { userId: String(userId), moodCheckInId: String(checkIn._id), note: checkIn.note },
        { jobId: `ctx-${checkIn._id}` }
      );
      if (!queued.queued) {
        getDerivedContext(checkIn.note)
          .then(async (derivedContext) => {
            if (derivedContext) {
              await MoodCheckIn.findByIdAndUpdate(checkIn._id, { derivedContext });
            }
          })
          .catch((err) =>
            logger.warn(
              `[MoodService] derivedContext update failed for ${checkIn._id}: ${err.message}`
            )
          );
      }
    }
  }

  await logActivity({
    userId,
    type: "mood_logged",
    entityType: "MoodCheckIn",
    entityId: checkIn._id,
    metadata: { mood: checkIn.mood, capacityLevel: checkIn.capacityLevel },
  });

  return checkIn;
};

/**
 * Get all mood check-ins for a user with filters & pagination
 */
export const getMoodCheckIns = async (userId, options = {}) => {
  const {
    mood,
    startDate,
    endDate,
    page = 1,
    limit = 20,
    sortBy = "checkInTime",
    order = "desc",
    cursor,
  } = options;

  const query = { userId };

  if (mood) {
    query.mood = mood.toLowerCase();
  }

  if (startDate || endDate) {
    query.checkInTime = {};
    if (startDate) query.checkInTime.$gte = new Date(startDate);
    if (endDate) query.checkInTime.$lte = new Date(endDate);
  }

  const pageNum = parseInt(page, 10) || 1;
  const limitNum = Math.min(parseInt(limit, 10) || 20, 100);
  const sortOrder = order === "asc" ? 1 : -1;

  if (cursor) {
    query._id = sortOrder === 1 ? { $gt: cursor } : { $lt: cursor };
  }
  const skip = cursor ? 0 : (pageNum - 1) * limitNum;

  const [moodCheckIns, totalCheckIns] = await Promise.all([
    MoodCheckIn.find(query)
      .sort(cursor ? { _id: sortOrder } : { [sortBy]: sortOrder })
      .skip(skip)
      .limit(limitNum)
      .lean(),
    MoodCheckIn.countDocuments(query),
  ]);

  const nextCursor =
    moodCheckIns.length === limitNum
      ? moodCheckIns[moodCheckIns.length - 1]._id
      : null;

  return {
    moodCheckIns,
    pagination: {
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(totalCheckIns / limitNum),
      totalCheckIns,
      nextCursor,
    },
  };
};

/**
 * Get the latest mood check-in for a user
 */
export const getLatestMoodCheckIn = async (userId) => {
  return await MoodCheckIn.findOne({ userId }).sort({ checkInTime: -1 });
};

/**
 * Get a specific mood check-in by ID
 */
export const getMoodCheckInById = async (userId, checkInId) => {
  const checkIn = await MoodCheckIn.findOne({ _id: checkInId, userId });
  if (!checkIn) {
    throw new AppError("Mood check-in not found", 404);
  }
  return checkIn;
};

/**
 * Update a mood check-in by ID
 */
export const updateMoodCheckIn = async (userId, checkInId, updateData) => {
  const allowedFields = [
    "mood",
    "moodScore",
    "energyLevel",
    "stressLevel",
    "emotions",
    "triggers",
    "note",
    "capacityLevel",
    "timeZone",
  ];
  const sanitizedUpdates = {};
  for (const field of allowedFields) {
    if (updateData[field] !== undefined) {
      sanitizedUpdates[field] = updateData[field];
    }
  }

  const checkIn = await MoodCheckIn.findOneAndUpdate(
    { _id: checkInId, userId },
    { $set: sanitizedUpdates },
    { returnDocument: "after", runValidators: true }
  );

  if (!checkIn) {
    throw new AppError("Mood check-in not found", 404);
  }
  return checkIn;
};

/**
 * Delete a mood check-in by ID
 */
export const deleteMoodCheckIn = async (userId, checkInId) => {
  const checkIn = await MoodCheckIn.findOneAndDelete({ _id: checkInId, userId });
  if (!checkIn) {
    throw new AppError("Mood check-in not found", 404);
  }
  return true;
};

/**
 * Get mood analytics & aggregations for a specified time period
 */
export const getMoodAnalytics = async (userId, days = 30) => {
  const daysNum = parseInt(days, 10) || 30;
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - daysNum);

  const [averages, moodDistribution, commonTriggers, dailyTrends] =
    await Promise.all([
      // 1. Overall Averages
      MoodCheckIn.aggregate([
        { $match: { userId, checkInTime: { $gte: startDate } } },
        {
          $group: {
            _id: null,
            avgMood: { $avg: "$moodScore" },
            avgEnergy: { $avg: "$energyLevel" },
            avgStress: { $avg: "$stressLevel" },
            totalEntries: { $sum: 1 },
          },
        },
      ]),

      // 2. Mood Type Breakdown
      MoodCheckIn.aggregate([
        { $match: { userId, checkInTime: { $gte: startDate } } },
        { $group: { _id: "$mood", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),

      // 3. Top Triggers Breakdown
      MoodCheckIn.aggregate([
        { $match: { userId, checkInTime: { $gte: startDate } } },
        { $unwind: "$triggers" },
        { $group: { _id: "$triggers", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 5 },
      ]),

      // 4. Daily Trends
      MoodCheckIn.aggregate([
        { $match: { userId, checkInTime: { $gte: startDate } } },
        {
          $group: {
            _id: {
              $dateToString: { format: "%Y-%m-%d", date: "$checkInTime" },
            },
            avgMoodScore: { $avg: "$moodScore" },
            avgEnergyLevel: { $avg: "$energyLevel" },
            avgStressLevel: { $avg: "$stressLevel" },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

  const summary = averages[0] || {
    avgMood: 0,
    avgEnergy: 0,
    avgStress: 0,
    totalEntries: 0,
  };

  return {
    period: `Last ${daysNum} days`,
    summary: {
      totalEntries: summary.totalEntries,
      avgMood: parseFloat(summary.avgMood.toFixed(1)),
      avgEnergy: parseFloat(summary.avgEnergy.toFixed(1)),
      avgStress: parseFloat(summary.avgStress.toFixed(1)),
    },
    moodDistribution: moodDistribution.reduce(
      (acc, item) => ({ ...acc, [item._id]: item.count }),
      {}
    ),
    topTriggers: commonTriggers.map((item) => ({
      trigger: item._id,
      count: item.count,
    })),
    dailyTrends: dailyTrends.map((d) => ({
      date: d._id,
      avgMoodScore: parseFloat(d.avgMoodScore.toFixed(1)),
      avgEnergyLevel: parseFloat(d.avgEnergyLevel.toFixed(1)),
      avgStressLevel: parseFloat(d.avgStressLevel.toFixed(1)),
      entriesCount: d.count,
    })),
  };
};

/**
 * Get mood insights including 7-day daily trends, task completion by capacity and mood
 */
export const getMoodInsights = async (userId, days = 7, userTimezone = "UTC") => {
  const daysNum = Math.min(Math.max(parseInt(days, 10) || 7, 1), 30);
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - daysNum);

  let tz = userTimezone || "UTC";
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
  } catch {
    tz = "UTC";
  }

  // 1. Daily mood check-in aggregations with user timezone
  let dailyAgg = [];
  try {
    dailyAgg = await MoodCheckIn.aggregate([
      {
        $match: {
          userId,
          checkInTime: { $gte: startDate },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$checkInTime",
              timezone: tz,
            },
          },
          avgMood: { $avg: "$moodScore" },
          avgEnergy: { $avg: "$energyLevel" },
          avgStress: { $avg: "$stressLevel" },
          checkIns: { $sum: 1 },
          capacities: { $addToSet: "$capacityLevel" },
          moods: { $addToSet: "$mood" },
        },
      },
      { $sort: { _id: 1 } },
    ]);
  } catch (err) {
    dailyAgg = await MoodCheckIn.aggregate([
      {
        $match: {
          userId,
          checkInTime: { $gte: startDate },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$checkInTime",
            },
          },
          avgMood: { $avg: "$moodScore" },
          avgEnergy: { $avg: "$energyLevel" },
          avgStress: { $avg: "$stressLevel" },
          checkIns: { $sum: 1 },
          capacities: { $addToSet: "$capacityLevel" },
          moods: { $addToSet: "$mood" },
        },
      },
      { $sort: { _id: 1 } },
    ]);
  }

  if (!dailyAgg || dailyAgg.length === 0) {
    return {
      daily: [],
      completionByCapacity: [],
      completionByMood: [],
    };
  }

  // 2. Completed tasks aggregation
  let completedTasksAgg = [];
  try {
    completedTasksAgg = await Task.aggregate([
      {
        $match: {
          userId,
          status: "completed",
          completedAt: { $gte: startDate },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$completedAt",
              timezone: tz,
            },
          },
          completedCount: { $sum: 1 },
        },
      },
    ]);
  } catch (err) {
    completedTasksAgg = await Task.aggregate([
      {
        $match: {
          userId,
          status: "completed",
          completedAt: { $gte: startDate },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$completedAt",
            },
          },
          completedCount: { $sum: 1 },
        },
      },
    ]);
  }

  const completedMap = new Map();
  for (const item of completedTasksAgg) {
    completedMap.set(item._id, item.completedCount);
  }

  const daily = dailyAgg.map((d) => ({
    date: d._id,
    avgMood: parseFloat((d.avgMood || 0).toFixed(1)),
    avgEnergy: parseFloat((d.avgEnergy || 0).toFixed(1)),
    avgStress: parseFloat((d.avgStress || 0).toFixed(1)),
    checkIns: d.checkIns || 0,
  }));

  const capacityStats = {
    high: { tasks: 0, days: 0 },
    normal: { tasks: 0, days: 0 },
    light: { tasks: 0, days: 0 },
  };

  const moodStats = {};

  for (const day of dailyAgg) {
    const tasksCompleted = completedMap.get(day._id) || 0;

    const dayCapacities = Array.isArray(day.capacities) ? day.capacities : [];
    for (const cap of ["high", "normal", "light"]) {
      if (dayCapacities.includes(cap)) {
        capacityStats[cap].tasks += tasksCompleted;
        capacityStats[cap].days += 1;
      }
    }

    const dayMoods = Array.isArray(day.moods) ? day.moods : [];
    for (const m of dayMoods) {
      if (!m) continue;
      if (!moodStats[m]) {
        moodStats[m] = { tasks: 0, days: 0 };
      }
      moodStats[m].tasks += tasksCompleted;
      moodStats[m].days += 1;
    }
  }

  const completionByCapacity = ["high", "normal", "light"]
    .map((cap) => ({
      capacityLevel: cap,
      avgTasksCompleted:
        capacityStats[cap].days > 0
          ? parseFloat(
              (capacityStats[cap].tasks / capacityStats[cap].days).toFixed(1)
            )
          : 0,
      daysCounted: capacityStats[cap].days,
    }))
    .filter((c) => c.daysCounted > 0);

  const completionByMood = Object.keys(moodStats)
    .map((mood) => ({
      mood,
      avgTasksCompleted:
        moodStats[mood].days > 0
          ? parseFloat(
              (moodStats[mood].tasks / moodStats[mood].days).toFixed(1)
            )
          : 0,
      daysCounted: moodStats[mood].days,
    }))
    .sort((a, b) => b.avgTasksCompleted - a.avgTasksCompleted);

  return {
    daily,
    completionByCapacity,
    completionByMood,
  };
};

export default {
  createMoodCheckIn,
  getMoodCheckIns,
  getLatestMoodCheckIn,
  getMoodCheckInById,
  updateMoodCheckIn,
  deleteMoodCheckIn,
  getMoodAnalytics,
  getMoodInsights,
};
