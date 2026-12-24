import mongoose from "mongoose";

const dayAvailabilitySchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: true },
    availableMinutes: { type: Number, min: 0, max: 960, default: 360 },
  },
  { _id: false }
);

const userPreferencesSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
      index: true,
    },
    // Essential progressive personalization
    workingOrStudyingStatus: {
      type: String,
      enum: ["working", "studying", "both", "freelance", "other", "prefer_not_to_say"],
      default: "prefer_not_to_say",
    },
    availableDailyMinutes: {
      type: Number,
      min: 30,
      max: 960,
      default: 360,
    },
    // Optional personalization
    preferredBreakMinutes: {
      type: Number,
      min: 5,
      max: 90,
      default: 15,
    },
    productivityStyle: {
      type: String,
      enum: ["deep_blocks", "pomodoro", "short_sprints", "flexible", "time_blocking"],
      default: "flexible",
    },
    learningStyle: {
      type: String,
      enum: ["visual", "reading", "hands_on", "audio", "mixed", "unspecified"],
      default: "unspecified",
    },
    communicationStyle: {
      type: String,
      enum: ["concise", "warm_supportive", "direct_analytical", "motivational"],
      default: "warm_supportive",
    },
    preferredActivityTypes: {
      type: [String],
      default: ["walk", "breathing", "hydrate", "stretch"],
    },
    habitGoals: {
      type: [String],
      default: [],
    },
    weeklyAvailability: {
      mon: { type: dayAvailabilitySchema, default: () => ({}) },
      tue: { type: dayAvailabilitySchema, default: () => ({}) },
      wed: { type: dayAvailabilitySchema, default: () => ({}) },
      thu: { type: dayAvailabilitySchema, default: () => ({}) },
      fri: { type: dayAvailabilitySchema, default: () => ({}) },
      sat: { type: dayAvailabilitySchema, default: () => ({ enabled: true, availableMinutes: 180 }) },
      sun: { type: dayAvailabilitySchema, default: () => ({ enabled: false, availableMinutes: 60 }) },
    },
    reminderSettings: {
      enabled: { type: Boolean, default: true },
      pausedUntil: { type: Date, default: null },
      breakIntervalMinutes: { type: Number, min: 25, max: 180, default: 75 },
      hydrationEnabled: { type: Boolean, default: true },
      movementEnabled: { type: Boolean, default: true },
      restEnabled: { type: Boolean, default: true },
      taskStartEnabled: { type: Boolean, default: true },
      deadlineEnabled: { type: Boolean, default: true },
      sleepRoutineEnabled: { type: Boolean, default: true },
      quietHoursStart: { type: String, default: "22:30" },
      quietHoursEnd: { type: String, default: "07:00" },
    },
    // Granular DPDP-aligned AI data-sharing consents
    aiConsent: {
      moodContextToAI: { type: Boolean, default: true },
      taskContextToAI: { type: Boolean, default: true },
      journalNotesToAI: { type: Boolean, default: false },
      healthFlagsToAI: { type: Boolean, default: false },
      feedbackForImprovement: { type: Boolean, default: true },
      updatedAt: { type: Date, default: Date.now },
      withdrawnAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

const UserPreferences = mongoose.model("UserPreferences", userPreferencesSchema);
export default UserPreferences;
export { UserPreferences, userPreferencesSchema };
