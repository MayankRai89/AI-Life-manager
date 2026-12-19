import express from "express";
import {
  createMoodCheckIn,
  getMoodCheckIns,
  getLatestMoodCheckIn,
  getMoodCheckInById,
  updateMoodCheckIn,
  deleteMoodCheckIn,
  getMoodAnalytics,
  getMoodInsights,
} from "../controller/mood.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import {
  validate,
  mongoIdParamRule,
  createMoodValidationRules,
  updateMoodValidationRules,
} from "../middleware/validate.middleware.js";

const router = express.Router();

// All mood routes require authentication
router.use(protect);

router
  .route("/")
  .get(getMoodCheckIns)
  .post(validate(createMoodValidationRules), createMoodCheckIn);

router.get("/latest", getLatestMoodCheckIn);
router.get("/analytics", getMoodAnalytics);
router.get("/insights", getMoodInsights);

router
  .route("/:id")
  .get(validate(mongoIdParamRule), getMoodCheckInById)
  .put(validate(updateMoodValidationRules), updateMoodCheckIn)
  .delete(validate(mongoIdParamRule), deleteMoodCheckIn);

export default router;
