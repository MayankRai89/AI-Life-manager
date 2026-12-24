import mongoose from "mongoose";

const aiRecommendationFeedbackSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    dayPlanId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DayPlan",
      default: null,
      index: true,
    },
    recommendationType: {
      type: String,
      enum: ["day_plan", "task_prioritization", "nudge", "chat"],
      required: true,
      index: true,
    },
    action: {
      type: String,
      enum: ["accepted", "rejected", "edited", "regenerated", "rated_up", "rated_down"],
      required: true,
    },
    rating: {
      type: String,
      enum: ["up", "down"],
      default: null,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    providerUsed: {
      type: String,
      default: "unknown",
    },
    promptVersion: {
      type: String,
      default: "v2",
    },
    latencyMs: {
      type: Number,
      default: 0,
    },
    estimatedCostUsd: {
      type: Number,
      default: 0,
    },
    mood: {
      type: String,
      default: null,
    },
    capacityLevel: {
      type: String,
      default: null,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true }
);

aiRecommendationFeedbackSchema.index({ recommendationType: 1, action: 1, createdAt: -1 });
aiRecommendationFeedbackSchema.index({ providerUsed: 1, promptVersion: 1 });

const AIRecommendationFeedback = mongoose.model(
  "AIRecommendationFeedback",
  aiRecommendationFeedbackSchema
);
export default AIRecommendationFeedback;
export { AIRecommendationFeedback, aiRecommendationFeedbackSchema };
