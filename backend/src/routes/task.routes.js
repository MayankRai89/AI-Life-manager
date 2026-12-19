import express from "express";
import {
  getTasks,
  getTaskById,
  createTask,
  updateTask,
  updateTaskStatus,
  deleteTask,
  getTaskStats,
} from "../controller/task.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import {
  validate,
  mongoIdParamRule,
  createTaskValidationRules,
  updateTaskValidationRules,
  updateTaskStatusValidationRules,
} from "../middleware/validate.middleware.js";

const router = express.Router();

router.use(protect);

router
  .route("/")
  .get(getTasks)
  .post(validate(createTaskValidationRules), createTask);

router.get("/stats", getTaskStats);

router
  .route("/:id")
  .get(validate(mongoIdParamRule), getTaskById)
  .put(validate(mongoIdParamRule), validate(updateTaskValidationRules), updateTask)
  .delete(validate(mongoIdParamRule), deleteTask);

router.patch("/:id/status", validate(updateTaskStatusValidationRules), updateTaskStatus);

export default router;
