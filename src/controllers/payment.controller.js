import Razorpay from "razorpay";
import crypto from "crypto";
import mongoose from "mongoose";
import { asyncHandler } from "../utils/AsyncHandler.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import Order from "../models/order.model.js";
import Payment from "../models/payment.model.js";

let razorpayClient = null;

function getRazorpayClient() {
  if (razorpayClient) return razorpayClient;

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    throw new ApiError(503, "Payment gateway is not configured on the server");
  }

  razorpayClient = new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });
  return razorpayClient;
}

function isSignatureMatch(expectedHex, receivedHex) {
  if (
    typeof expectedHex !== "string" ||
    typeof receivedHex !== "string" ||
    expectedHex.length !== receivedHex.length
  ) {
    return false;
  }

  return crypto.timingSafeEqual(
    Buffer.from(expectedHex, "utf8"),
    Buffer.from(receivedHex, "utf8")
  );
}

// Create Razorpay Order
export const createRazorpayOrder = asyncHandler(async (req, res) => {
  const { orderId } = req.body || {};

  if (!orderId || !mongoose.isValidObjectId(orderId)) {
    throw new ApiError(400, "Valid Order ID is required");
  }

  const order = await Order.findById(orderId);
  if (!order) {
    throw new ApiError(404, "Order not found");
  }

  if (!req.user || !req.user._id) {
    throw new ApiError(401, "User not authenticated");
  }

  if (
    req.user.role !== "admin" &&
    String(order.user) !== String(req.user._id)
  ) {
    throw new ApiError(403, "Access denied");
  }

  if (order.paymentStatus === "paid") {
    throw new ApiError(400, "Order has already been paid");
  }

  if (order.deliveryStatus === "Cancelled") {
    throw new ApiError(400, "Cannot initiate payment for a cancelled order");
  }

  const razorpay = getRazorpayClient();

  try {
    const amountInPaise = Math.round(Number(order.totalPrice) * 100);
    if (!Number.isInteger(amountInPaise) || amountInPaise <= 0) {
      throw new ApiError(400, "Order total amount is invalid");
    }

    const options = {
      amount: amountInPaise,
      currency: "INR",
      receipt: `receipt_${order._id}`,
    };

    const razorpayOrder = await razorpay.orders.create(options);

    const payment = new Payment({
      order: order._id,
      user: req.user._id,
      paymentIntentId: razorpayOrder.id,
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency,
      status: "pending",
    });

    await payment.save();

    res
      .status(200)
      .json(
        new ApiResponse(
          200,
          razorpayOrder,
          "Razorpay order created successfully"
        )
      );
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    console.error("[PAYMENT] Failed to create Razorpay order:", error.message);
    throw new ApiError(500, "Failed to create Razorpay order");
  }
});

// Verify Razorpay Payment
export const verifyRazorpayPayment = asyncHandler(async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } =
    req.body || {};

  if (!req.user || !req.user._id) {
    throw new ApiError(401, "User not authenticated");
  }

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    throw new ApiError(400, "All payment verification fields are required");
  }

  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keySecret) {
    throw new ApiError(503, "Payment gateway is not configured on the server");
  }

  const generatedSignature = crypto
    .createHmac("sha256", keySecret)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest("hex");

  if (!isSignatureMatch(generatedSignature, razorpay_signature)) {
    throw new ApiError(400, "Invalid payment signature");
  }

  const payment = await Payment.findOne({ paymentIntentId: razorpay_order_id });
  if (!payment) {
    throw new ApiError(404, "Payment record not found");
  }

  if (
    req.user.role !== "admin" &&
    String(payment.user) !== String(req.user._id)
  ) {
    throw new ApiError(403, "Access denied");
  }

  if (payment.status === "succeeded") {
    return res
      .status(200)
      .json(new ApiResponse(200, {}, "Payment already verified"));
  }

  payment.status = "succeeded";
  await payment.save();

  const order = await Order.findById(payment.order);
  if (!order) {
    throw new ApiError(404, "Order not found for the payment");
  }

  order.paymentStatus = "paid";
  await order.save();

  res
    .status(200)
    .json(new ApiResponse(200, {}, "Payment verified successfully"));
});
