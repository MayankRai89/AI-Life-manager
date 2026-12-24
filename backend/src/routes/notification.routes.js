import express from "express";
import {
  getNotifications,
  evaluateNotifications,
  readNotification,
  dismissUserNotification,
} from "../controller/notification.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import { validate, mongoIdParamRule } from "../middleware/validate.middleware.js";

const router = express.Router();
router.use(protect);

router.get("/", getNotifications);
router.post("/evaluate", evaluateNotifications);
router.patch("/:id/read", validate(mongoIdParamRule), readNotification);
router.patch("/:id/dismiss", validate(mongoIdParamRule), dismissUserNotification);

export default router;
