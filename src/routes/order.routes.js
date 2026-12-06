import express from "express";
import {
  createOrder,
  getOrders,
  getOrderById,
  updateOrderToPaid,
  updateOrderDeliveryStatus,
  cancelOrder,
} from "../controllers/order.controller.js";
import { verifyJWT, verifyAdmin } from "../middlewares/auth.middleware.js";

const router = express.Router();

router.route("/create").post(verifyJWT, createOrder);
router.route("/all").get(verifyJWT, getOrders);
router.route("/:orderId").get(verifyJWT, getOrderById);
router.route("/:orderId/cancel").delete(verifyJWT, cancelOrder);

// Admin-only status transitions (online orders are marked paid via verified Razorpay signature)
router.route("/:orderId/pay").put(verifyJWT, verifyAdmin, updateOrderToPaid);
router
  .route("/:orderId/delivery-status")
  .put(verifyJWT, verifyAdmin, updateOrderDeliveryStatus);

export default router;
