import express from "express";
import { body } from "express-validator";
import { getPreferences, updatePreferences } from "../controller/preferences.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import { validate } from "../middleware/validate.middleware.js";

const router = express.Router();
router.use(protect);

router
  .route("/")
  .get(getPreferences)
  .put(
    validate([
      body("availableDailyMinutes")
        .optional()
        .isInt({ min: 30, max: 960 })
        .withMessage("Available daily minutes must be between 30 and 960"),
      body("preferredBreakMinutes")
        .optional()
        .isInt({ min: 5, max: 90 })
        .withMessage("Preferred break duration must be between 5 and 90 minutes"),
      body("workingOrStudyingStatus")
        .optional()
        .isIn(["working", "studying", "both", "freelance", "other", "prefer_not_to_say"]),
      body("productivityStyle")
        .optional()
        .isIn(["deep_blocks", "pomodoro", "short_sprints", "flexible", "time_blocking"]),
      body("communicationStyle")
        .optional()
        .isIn(["concise", "warm_supportive", "direct_analytical", "motivational"]),
      body("learningStyle")
        .optional()
        .isIn(["visual", "reading", "hands_on", "audio", "mixed", "unspecified"]),
    ]),
    updatePreferences
  );

export default router;
