import express from "express";
import {
  getPriceHistory,
  checkPriceDropChance,
  createAlert,
  getUserAlerts,
  getAIAnalysis,
} from "../controllers/priceTracking.controller.js";
import { verifyJWT } from "../middlewares/auth.middleware.js";

const router = express.Router();

router.route("/:productId/history").get(getPriceHistory);
router.route("/:productId/drop-chance").get(checkPriceDropChance);
router.route("/:productId/ai-analysis").get(getAIAnalysis);
router.route("/:productId/create-alert").post(createAlert);
router.route("/alerts/user").get(verifyJWT, getUserAlerts);

export default router;
