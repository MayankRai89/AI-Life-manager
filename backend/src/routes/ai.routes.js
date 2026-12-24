import express from "express";
import {
  getDailySuggestion,
  decideDayPlan,
  getMoodAnalysis,
  getPrioritizedTasks,
  chat,
  listConversations,
  createConversation,
  getConversation,
  deleteConversation,
  rateDayPlanFeedback,
  getNudge,
} from "../controller/ai.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import { body, param } from "express-validator";
import { validate, mongoIdParamRule } from "../middleware/validate.middleware.js";

const router = express.Router();

// All AI routes require authentication
router.use(protect);

router.get("/nudge", getNudge);
router.get("/daily-suggestion", getDailySuggestion);

router.patch(
  "/daily-suggestion/:id/feedback",
  validate([
    param("id").isMongoId().withMessage("Invalid day plan ID"),
    body("rating")
      .notEmpty()
      .withMessage("Rating is required")
      .isIn(["up", "down"])
      .withMessage("Rating must be either 'up' or 'down'"),
    body("reason")
      .optional()
      .isString()
      .trim()
      .isLength({ max: 200 })
      .withMessage("Reason cannot exceed 200 characters"),
  ]),
  rateDayPlanFeedback
);

router.post(
  "/daily-suggestion/:id/decision",
  validate([
    param("id").isMongoId().withMessage("Invalid day plan ID"),
    body("action")
      .notEmpty()
      .isIn(["accept", "reject", "edit"])
      .withMessage("Action must be 'accept', 'reject', or 'edit'"),
    body("reason").optional().isString().trim().isLength({ max: 300 }),
  ]),
  decideDayPlan
);

router.get("/mood-analysis", getMoodAnalysis);
router.get("/prioritize-tasks", getPrioritizedTasks);

router.post(
  "/chat",
  validate([
    body("message")
      .trim()
      .notEmpty()
      .withMessage("Message is required")
      .isLength({ min: 2, max: 2000 })
      .withMessage("Message must be between 2 and 2000 characters"),
    body("conversationId").optional().isMongoId().withMessage("Invalid conversation ID"),
  ]),
  chat
);

// Conversation memory management
router
  .route("/conversations")
  .get(listConversations)
  .post(
    validate([body("title").optional().isString().trim().isLength({ max: 120 })]),
    createConversation
  );

router
  .route("/conversations/:id")
  .get(validate(mongoIdParamRule), getConversation)
  .delete(validate(mongoIdParamRule), deleteConversation);

export default router;
