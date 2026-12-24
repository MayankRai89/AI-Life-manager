import UserGoal from "../model/userGoal.model.js";
import asyncHandler from "../utils/asyncHandler.js";
import { AppError } from "../middleware/errorHandler.middleware.js";
import { logActivity } from "../services/activity.service.js";

const ALLOWED_GOAL_FIELDS = [
  "title",
  "description",
  "horizon",
  "category",
  "priority",
  "status",
  "targetDate",
  "progress",
];

function pickGoalFields(body = {}) {
  const result = {};
  for (const field of ALLOWED_GOAL_FIELDS) {
    if (body[field] !== undefined) {
      result[field] = body[field];
    }
  }
  return result;
}

export const getGoals = asyncHandler(async (req, res) => {
  const { status, horizon } = req.query;
  const query = { userId: req.user._id };
  if (status) query.status = status;
  if (horizon) query.horizon = horizon;

  const goals = await UserGoal.find(query).sort({ status: 1, priority: -1, createdAt: -1 }).lean();
  res.status(200).json({
    status: "success",
    results: goals.length,
    data: { goals },
  });
});

export const createGoal = asyncHandler(async (req, res) => {
  const payload = pickGoalFields(req.body);
  const goal = await UserGoal.create({ ...payload, userId: req.user._id });
  await logActivity({
    userId: req.user._id,
    type: "goal_created",
    entityType: "UserGoal",
    entityId: goal._id,
    metadata: { horizon: goal.horizon },
  });
  res.status(201).json({
    status: "success",
    message: "Goal created successfully",
    data: { goal },
  });
});

export const updateGoal = asyncHandler(async (req, res) => {
  const goal = await UserGoal.findOne({ _id: req.params.id, userId: req.user._id });
  if (!goal) throw new AppError("Goal not found", 404);

  const prevStatus = goal.status;
  Object.assign(goal, pickGoalFields(req.body));
  await goal.save();

  if (prevStatus !== "completed" && goal.status === "completed") {
    await logActivity({
      userId: req.user._id,
      type: "goal_completed",
      entityType: "UserGoal",
      entityId: goal._id,
    });
  }

  res.status(200).json({
    status: "success",
    message: "Goal updated successfully",
    data: { goal },
  });
});

export const updateGoalProgress = asyncHandler(async (req, res) => {
  const goal = await UserGoal.findOne({ _id: req.params.id, userId: req.user._id });
  if (!goal) throw new AppError("Goal not found", 404);

  const progress = Math.max(0, Math.min(100, Number(req.body.progress)));
  const prevStatus = goal.status;
  goal.progress = progress;
  if (progress >= 100) {
    goal.status = "completed";
    goal.completedAt = goal.completedAt || new Date();
  }
  await goal.save();

  if (prevStatus !== "completed" && goal.status === "completed") {
    await logActivity({
      userId: req.user._id,
      type: "goal_completed",
      entityType: "UserGoal",
      entityId: goal._id,
    });
  }

  res.status(200).json({
    status: "success",
    data: { goal },
  });
});

export const deleteGoal = asyncHandler(async (req, res) => {
  const goal = await UserGoal.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!goal) throw new AppError("Goal not found", 404);
  res.status(200).json({
    status: "success",
    message: "Goal deleted successfully",
  });
});
