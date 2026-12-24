import mongoose from "mongoose";

const userActivitySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    type: {
      type: String,
      required: true,
      enum: [
        "task_created",
        "task_completed",
        "task_deleted",
        "mood_logged",
        "goal_created",
        "goal_completed",
        "plan_generated",
        "plan_accepted",
        "plan_rejected",
        "plan_edited",
        "chat_sent",
        "notification_dismissed",
        "consent_updated",
        "data_exported",
        "preferences_updated",
      ],
      index: true,
    },
    entityType: {
      type: String,
      default: null,
    },
    entityId: {
      type: String,
      default: null,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 180 * 24 * 60 * 60 * 1000), // 180-day retention TTL
      index: { expireAfterSeconds: 0 },
    },
  },
  { timestamps: true }
);

userActivitySchema.index({ userId: 1, createdAt: -1 });

const UserActivity = mongoose.model("UserActivity", userActivitySchema);
export default UserActivity;
export { UserActivity, userActivitySchema };
