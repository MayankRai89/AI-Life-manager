import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: [
        "break",
        "hydration",
        "movement",
        "rest",
        "task_start",
        "deadline",
        "sleep_routine",
        "encouragement",
      ],
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    source: {
      type: String,
      enum: ["deterministic", "ai"],
      default: "deterministic",
    },
    dedupeKey: {
      type: String,
      default: undefined,
    },
    status: {
      type: String,
      enum: ["pending", "delivered", "read", "dismissed"],
      default: "delivered",
      index: true,
    },
    scheduledFor: {
      type: Date,
      default: Date.now,
    },
    deliveredAt: {
      type: Date,
      default: Date.now,
    },
    readAt: {
      type: Date,
      default: null,
    },
    dismissedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 90 * 24 * 60 * 60 * 1000), // 90-day retention TTL
      index: { expireAfterSeconds: 0 },
    },
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, status: 1, createdAt: -1 });
notificationSchema.index(
  { userId: 1, dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $type: "string" } } }
);

const Notification = mongoose.model("Notification", notificationSchema);
export default Notification;
export { Notification, notificationSchema };
