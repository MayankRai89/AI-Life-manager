import express from "express";
import {
  exportMyData,
  getConsent,
  updateConsent,
  getGrievanceInfo,
} from "../controller/privacy.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

// Public transparency endpoint
router.get("/grievance", getGrievanceInfo);

// Authenticated user privacy rights
router.get("/export", protect, exportMyData);
router.get("/consent", protect, getConsent);
router.put("/consent", protect, updateConsent);

export default router;
