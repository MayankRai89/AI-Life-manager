import express from "express";
import { body } from "express-validator";
import {
  getGoals,
  createGoal,
  updateGoal,
  updateGoalProgress,
  deleteGoal,
} from "../controller/goal.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import { validate, mongoIdParamRule } from "../middleware/validate.middleware.js";

const router = express.Router();
router.use(protect);

const createRules = [
  body("title").trim().notEmpty().isLength({ min: 2, max: 160 }),
  body("description").optional().isString().isLength({ max: 1000 }),
  body("horizon").optional().isIn(["short_term", "long_term", "habit"]),
  body("category")
    .optional()
    .isIn(["work", "study", "health", "fitness", "personal", "finance", "wellness", "other"]),
  body("priority").optional().isIn(["low", "medium", "high"]),
  body("progress").optional().isInt({ min: 0, max: 100 }),
  body("targetDate").optional({ values: "falsy" }).isISO8601(),
];

router.route("/").get(getGoals).post(validate(createRules), createGoal);

router
  .route("/:id")
  .put(validate(mongoIdParamRule), updateGoal)
  .delete(validate(mongoIdParamRule), deleteGoal);

router.patch(
  "/:id/progress",
  validate([
    ...mongoIdParamRule,
    body("progress").isInt({ min: 0, max: 100 }).withMessage("Progress must be 0-100"),
  ]),
  updateGoalProgress
);

export default router;
