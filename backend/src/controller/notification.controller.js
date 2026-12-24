import asyncHandler from "../utils/asyncHandler.js";
import {
  evaluateAndCreateNotifications,
  listNotifications,
  markNotificationRead,
  dismissNotification,
} from "../services/notification.service.js";
import { logActivity } from "../services/activity.service.js";

export const getNotifications = asyncHandler(async (req, res) => {
  const result = await listNotifications(req.user._id, {
    limit: req.query.limit,
    includeDismissed: req.query.includeDismissed === "true",
  });
  res.status(200).json({
    status: "success",
    data: result,
  });
});

export const evaluateNotifications = asyncHandler(async (req, res) => {
  const created = await evaluateAndCreateNotifications(req.user._id);
  const result = await listNotifications(req.user._id, { limit: 20 });
  res.status(200).json({
    status: "success",
    data: {
      createdCount: created.length,
      ...result,
    },
  });
});

export const readNotification = asyncHandler(async (req, res) => {
  const notification = await markNotificationRead(req.user._id, req.params.id);
  res.status(200).json({
    status: "success",
    data: { notification },
  });
});

export const dismissUserNotification = asyncHandler(async (req, res) => {
  const notification = await dismissNotification(req.user._id, req.params.id);
  await logActivity({
    userId: req.user._id,
    type: "notification_dismissed",
    entityType: "Notification",
    entityId: notification._id,
  });
  res.status(200).json({
    status: "success",
    data: { notification },
  });
});
