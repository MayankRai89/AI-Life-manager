import UserPreferences from "../model/userPreferences.model.js";
import User from "../model/user.model.js";
import asyncHandler from "../utils/asyncHandler.js";
import { logActivity } from "../services/activity.service.js";

export const getPreferences = asyncHandler(async (req, res) => {
  let preferences = await UserPreferences.findOne({ userId: req.user._id }).lean();
  if (!preferences) {
    const created = await UserPreferences.create({ userId: req.user._id });
    preferences = created.toObject();
  }
  res.status(200).json({
    status: "success",
    data: { preferences },
  });
});

export const updatePreferences = asyncHandler(async (req, res) => {
  const allowedFields = [
    "workingOrStudyingStatus",
    "availableDailyMinutes",
    "preferredBreakMinutes",
    "productivityStyle",
    "learningStyle",
    "communicationStyle",
    "preferredActivityTypes",
    "habitGoals",
    "weeklyAvailability",
    "reminderSettings",
    "aiConsent",
  ];

  const updates = {};
  for (const field of allowedFields) {
    if (req.body[field] !== undefined) {
      updates[field] = req.body[field];
    }
  }

  if (updates.aiConsent) {
    const existing = await UserPreferences.findOne({ userId: req.user._id }).lean();
    const mergedConsent = {
      ...(existing?.aiConsent || {}),
      ...updates.aiConsent,
      updatedAt: new Date(),
    };
    const anyWithdrawn =
      updates.aiConsent.healthFlagsToAI === false ||
      updates.aiConsent.journalNotesToAI === false ||
      updates.aiConsent.moodContextToAI === false ||
      updates.aiConsent.taskContextToAI === false;
    if (anyWithdrawn) {
      mergedConsent.withdrawnAt = new Date();
    }
    updates.aiConsent = mergedConsent;

    // Keep legacy User.consent.aiPersonalization in sync
    if (updates.aiConsent.healthFlagsToAI !== undefined) {
      await User.findByIdAndUpdate(req.user._id, {
        $set: {
          "consent.aiPersonalization": Boolean(updates.aiConsent.healthFlagsToAI),
          ...(updates.aiConsent.healthFlagsToAI
            ? { "consent.consentedAt": new Date(), "consent.withdrawnAt": null }
            : { "consent.withdrawnAt": new Date() }),
        },
      });
    }
  }

  const preferences = await UserPreferences.findOneAndUpdate(
    { userId: req.user._id },
    { $set: updates },
    { upsert: true, returnDocument: "after", runValidators: true }
  );

  await logActivity({
    userId: req.user._id,
    type: updates.aiConsent ? "consent_updated" : "preferences_updated",
    entityType: "UserPreferences",
    entityId: preferences._id,
  });

  res.status(200).json({
    status: "success",
    message: "Preferences updated successfully",
    data: { preferences },
  });
});
