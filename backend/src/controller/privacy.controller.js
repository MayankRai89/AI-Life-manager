import User from "../model/user.model.js";
import UserPreferences from "../model/userPreferences.model.js";
import UserGoal from "../model/userGoal.model.js";
import Task from "../model/task.model.js";
import MoodCheckIn from "../model/moodCheckIns.model.js";
import DayPlan from "../model/dayPlan.model.js";
import AIConversation from "../model/aiConversation.model.js";
import AIMessage from "../model/aiMessage.model.js";
import AIRecommendationFeedback from "../model/aiRecommendationFeedback.model.js";
import Notification from "../model/notification.model.js";
import UserActivity from "../model/userActivity.model.js";
import asyncHandler from "../utils/asyncHandler.js";
import { logActivity } from "../services/activity.service.js";

/**
 * @desc    Export all personal data belonging to the authenticated user (DPDP Act 2023 access/portability)
 * @route   GET /api/privacy/export
 * @access  Private
 */
export const exportMyData = asyncHandler(async (req, res) => {
  const userId = req.user._id;

  const [
    user,
    preferences,
    goals,
    tasks,
    moodCheckIns,
    dayPlans,
    conversations,
    messages,
    feedback,
    notifications,
    activities,
  ] = await Promise.all([
    User.findById(userId).select("-password -passwordResetToken -passwordResetExpires").lean(),
    UserPreferences.findOne({ userId }).lean(),
    UserGoal.find({ userId }).lean(),
    Task.find({ userId }).lean(),
    MoodCheckIn.find({ userId }).lean(),
    DayPlan.find({ userId }).lean(),
    AIConversation.find({ userId }).lean(),
    AIMessage.find({ userId }).lean(),
    AIRecommendationFeedback.find({ userId }).lean(),
    Notification.find({ userId }).lean(),
    UserActivity.find({ userId }).sort({ createdAt: -1 }).limit(500).lean(),
  ]);

  await logActivity({
    userId,
    type: "data_exported",
    entityType: "User",
    entityId: userId,
  });

  const exportPayload = {
    exportedAt: new Date().toISOString(),
    privacyPolicyVersion: process.env.PRIVACY_POLICY_VERSION || "2026-12-24",
    notice:
      "This archive contains your personal data stored by AI Life Manager. Passwords and security tokens are excluded.",
    account: user,
    preferences,
    goals,
    tasks,
    moodCheckIns,
    dayPlans,
    aiConversations: conversations,
    aiMessages: messages,
    recommendationFeedback: feedback,
    notifications,
    activityLog: activities,
  };

  res.setHeader("Content-Type", "application/json");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="ai-life-manager-data-export-${new Date().toISOString().split("T")[0]}.json"`
  );
  res.status(200).json(exportPayload);
});

/**
 * @desc    View granular consent settings & policy version
 * @route   GET /api/privacy/consent
 * @access  Private
 */
export const getConsent = asyncHandler(async (req, res) => {
  const [user, prefs] = await Promise.all([
    User.findById(req.user._id).select("consent parentalConsent").lean(),
    UserPreferences.findOne({ userId: req.user._id }).select("aiConsent").lean(),
  ]);

  res.status(200).json({
    status: "success",
    data: {
      privacyPolicyVersion: process.env.PRIVACY_POLICY_VERSION || "2026-12-24",
      legacyConsent: user?.consent || {},
      parentalConsent: user?.parentalConsent || {},
      aiConsent: prefs?.aiConsent || {
        moodContextToAI: true,
        taskContextToAI: true,
        journalNotesToAI: false,
        healthFlagsToAI: false,
        feedbackForImprovement: true,
      },
    },
  });
});

/**
 * @desc    Update or withdraw granular AI consent settings
 * @route   PUT /api/privacy/consent
 * @access  Private
 */
export const updateConsent = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const incoming = req.body || {};
  const existing = await UserPreferences.findOne({ userId }).lean();

  const updatedAIConsent = {
    moodContextToAI:
      incoming.moodContextToAI !== undefined
        ? Boolean(incoming.moodContextToAI)
        : existing?.aiConsent?.moodContextToAI ?? true,
    taskContextToAI:
      incoming.taskContextToAI !== undefined
        ? Boolean(incoming.taskContextToAI)
        : existing?.aiConsent?.taskContextToAI ?? true,
    journalNotesToAI:
      incoming.journalNotesToAI !== undefined
        ? Boolean(incoming.journalNotesToAI)
        : existing?.aiConsent?.journalNotesToAI ?? false,
    healthFlagsToAI:
      incoming.healthFlagsToAI !== undefined
        ? Boolean(incoming.healthFlagsToAI)
        : existing?.aiConsent?.healthFlagsToAI ?? false,
    feedbackForImprovement:
      incoming.feedbackForImprovement !== undefined
        ? Boolean(incoming.feedbackForImprovement)
        : existing?.aiConsent?.feedbackForImprovement ?? true,
    updatedAt: new Date(),
  };

  if (
    !updatedAIConsent.healthFlagsToAI ||
    !updatedAIConsent.journalNotesToAI ||
    !updatedAIConsent.moodContextToAI ||
    !updatedAIConsent.taskContextToAI
  ) {
    updatedAIConsent.withdrawnAt = new Date();
  }

  await Promise.all([
    UserPreferences.findOneAndUpdate(
      { userId },
      { $set: { aiConsent: updatedAIConsent } },
      { upsert: true, runValidators: true }
    ),
    User.findByIdAndUpdate(userId, {
      $set: {
        "consent.aiPersonalization": updatedAIConsent.healthFlagsToAI,
        "consent.privacyPolicyVersion": process.env.PRIVACY_POLICY_VERSION || "2026-12-24",
        ...(updatedAIConsent.healthFlagsToAI
          ? { "consent.consentedAt": new Date(), "consent.withdrawnAt": null }
          : { "consent.withdrawnAt": new Date() }),
      },
    }),
    logActivity({
      userId,
      type: "consent_updated",
      entityType: "Consent",
      entityId: userId,
      metadata: updatedAIConsent,
    }),
  ]);

  res.status(200).json({
    status: "success",
    message: "Consent preferences updated successfully",
    data: { aiConsent: updatedAIConsent },
  });
});

/**
 * @desc    Public grievance redressal & retention policy details (DPDP Act 2023)
 * @route   GET /api/privacy/grievance
 * @access  Public
 */
export const getGrievanceInfo = (req, res) => {
  res.status(200).json({
    status: "success",
    data: {
      privacyPolicyVersion: process.env.PRIVACY_POLICY_VERSION || "2026-12-24",
      grievanceOfficer: {
        name: process.env.GRIEVANCE_OFFICER_NAME || "Grievance Officer (Configure in env)",
        email: process.env.GRIEVANCE_OFFICER_EMAIL || "privacy@ailifemanager.app",
        responseSlaDays: Number.parseInt(process.env.GRIEVANCE_SLA_DAYS || "15", 10),
      },
      retentionPolicy: {
        activityLogsDays: Number.parseInt(process.env.RETENTION_ACTIVITY_DAYS || "180", 10),
        notificationsDays: Number.parseInt(process.env.RETENTION_NOTIFICATION_DAYS || "90", 10),
        accountData: "Retained until account deletion requested by the user.",
      },
      thirdPartyAIProviders: [
        { name: "Google Gemini", purpose: "Daily planning, prioritization, chat, mood analysis" },
        { name: "Mistral AI", purpose: "Fallback LLM provider" },
        { name: "Cohere", purpose: "Fallback LLM provider" },
      ],
      legalReviewNotice:
        "Technical controls are implemented in good faith toward DPDP Act 2023 / Rules 2025 principles; formal legal compliance requires review by qualified Indian legal counsel.",
    },
  });
};
