import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { getJobStatusForUser } from "../queues/aiQueue.js";
import asyncHandler from "../utils/asyncHandler.js";
import { AppError } from "../middleware/errorHandler.middleware.js";

const router = express.Router();
router.use(protect);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const status = await getJobStatusForUser(req.params.id, req.user._id);
    if (status === null) {
      throw new AppError("Job not found or background queue is not enabled", 404);
    }
    if (status === "forbidden") {
      throw new AppError("Forbidden", 403);
    }
    res.status(200).json({
      status: "success",
      data: { job: status },
    });
  })
);

export default router;
