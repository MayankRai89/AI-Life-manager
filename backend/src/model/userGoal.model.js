import mongoose from "mongoose";

const userGoalSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: [true, "Goal title is required"],
      trim: true,
      minlength: 2,
      maxlength: 160,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    horizon: {
      type: String,
      enum: ["short_term", "long_term", "habit"],
      default: "short_term",
      index: true,
    },
    category: {
      type: String,
      enum: ["work", "study", "health", "fitness", "personal", "finance", "wellness", "other"],
      default: "personal",
    },
    priority: {
      type: String,
      enum: ["low", "medium", "high"],
      default: "medium",
    },
    status: {
      type: String,
      enum: ["active", "completed", "paused", "archived"],
      default: "active",
      index: true,
    },
    targetDate: {
      type: Date,
      default: null,
    },
    progress: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

userGoalSchema.index({ userId: 1, status: 1, horizon: 1 });

userGoalSchema.pre("save", function () {
  if (this.progress >= 100 && this.status === "active") {
    this.status = "completed";
    this.completedAt = this.completedAt || new Date();
  }
});

const UserGoal = mongoose.model("UserGoal", userGoalSchema);
export default UserGoal;
export { UserGoal, userGoalSchema };
