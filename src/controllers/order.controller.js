import mongoose from "mongoose";
import Order from "../models/order.model.js";
import Product from "../models/product.model.js";
import { asyncHandler } from "../utils/AsyncHandler.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";

const ALLOWED_PAYMENT_METHODS = new Set(["cod", "razorpay"]);
const ALLOWED_DELIVERY_STATUSES = [
  "Pending",
  "Shipped",
  "Delivered",
  "Cancelled",
];

const canAccessOrder = (reqUser, orderUserId) => {
  if (!reqUser) return false;
  return (
    reqUser.role === "admin" || String(orderUserId) === String(reqUser._id)
  );
};

// Create a new order with atomic stock reservation and server-side pricing
export const createOrder = asyncHandler(async (req, res) => {
  const { orderItems, shippingAddress, paymentMethod } = req.body || {};

  if (!Array.isArray(orderItems) || orderItems.length === 0) {
    throw new ApiError(400, "No order items provided");
  }

  if (!ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
    throw new ApiError(400, "Invalid payment method. Choose 'cod' or 'razorpay'");
  }

  const normalizedAddress = {
    address:
      typeof shippingAddress?.address === "string"
        ? shippingAddress.address.trim()
        : "",
    city:
      typeof shippingAddress?.city === "string"
        ? shippingAddress.city.trim()
        : "",
    postalCode:
      typeof shippingAddress?.postalCode === "string"
        ? shippingAddress.postalCode.trim()
        : "",
    country:
      typeof shippingAddress?.country === "string"
        ? shippingAddress.country.trim()
        : "",
  };

  if (
    !normalizedAddress.address ||
    !normalizedAddress.city ||
    !normalizedAddress.postalCode ||
    !normalizedAddress.country
  ) {
    throw new ApiError(400, "Complete shipping address is required");
  }

  // Merge duplicate product lines and validate positive integer quantities up front
  const quantityByProductId = new Map();
  for (const item of orderItems) {
    if (!mongoose.isValidObjectId(item?.product)) {
      throw new ApiError(400, `Invalid product ID: ${item?.product}`);
    }
    const qty = Number(item.quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      throw new ApiError(400, "Order item quantity must be a positive integer");
    }
    const key = String(item.product);
    quantityByProductId.set(key, (quantityByProductId.get(key) || 0) + qty);
  }

  const reservedItems = [];
  const pricedOrderItems = [];
  let totalPrice = 0;

  try {
    for (const [productId, quantity] of quantityByProductId.entries()) {
      const updatedProduct = await Product.findOneAndUpdate(
        { _id: productId, stock: { $gte: quantity } },
        { $inc: { stock: -quantity } },
        { new: true }
      );

      if (!updatedProduct) {
        const existingProduct = await Product.findById(productId).select(
          "name stock"
        );
        if (!existingProduct) {
          throw new ApiError(404, `Product not found: ${productId}`);
        }
        throw new ApiError(
          400,
          `Insufficient stock for ${existingProduct.name} (available: ${existingProduct.stock})`
        );
      }

      reservedItems.push({ productId, quantity });
      pricedOrderItems.push({
        product: updatedProduct._id,
        quantity,
        price: updatedProduct.price,
      });
      totalPrice += updatedProduct.price * quantity;
    }

    const order = await Order.create({
      user: req.user._id,
      orderItems: pricedOrderItems,
      shippingAddress: normalizedAddress,
      paymentMethod,
      totalPrice,
    });

    res
      .status(201)
      .json(new ApiResponse(201, order, "Order placed successfully"));
  } catch (error) {
    // Roll back any stock decrements if a later item or order write fails
    await Promise.all(
      reservedItems.map(({ productId, quantity }) =>
        Product.findByIdAndUpdate(productId, { $inc: { stock: quantity } })
      )
    );
    throw error;
  }
});

// Get all orders for the authenticated user (newest first)
export const getOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({ user: req.user._id })
    .populate("orderItems.product")
    .sort({ createdAt: -1 });
  res
    .status(200)
    .json(new ApiResponse(200, orders, "Orders fetched successfully"));
});

// Get a single order by ID
export const getOrderById = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.orderId)) {
    throw new ApiError(400, "Invalid order ID");
  }

  const order = await Order.findById(req.params.orderId).populate(
    "orderItems.product"
  );
  if (!order) {
    throw new ApiError(404, "Order not found");
  }
  if (!canAccessOrder(req.user, order.user)) {
    throw new ApiError(403, "Access denied");
  }
  res.status(200).json(new ApiResponse(200, order, "Order details fetched"));
});

// Admin-only: manually mark an order (e.g., COD collection) as paid
export const updateOrderToPaid = asyncHandler(async (req, res) => {
  if (!req.user || req.user.role !== "admin") {
    throw new ApiError(403, "Only admins can manually mark orders as paid");
  }

  if (!mongoose.isValidObjectId(req.params.orderId)) {
    throw new ApiError(400, "Invalid order ID");
  }

  const order = await Order.findById(req.params.orderId);
  if (!order) {
    throw new ApiError(404, "Order not found");
  }

  order.paymentStatus = "paid";
  await order.save();
  res.status(200).json(new ApiResponse(200, order, "Order payment updated"));
});

// Admin-only: update order delivery status
export const updateOrderDeliveryStatus = asyncHandler(async (req, res) => {
  const { status } = req.body || {};

  if (!req.user || req.user.role !== "admin") {
    throw new ApiError(403, "Only admins can update delivery status");
  }

  if (!mongoose.isValidObjectId(req.params.orderId)) {
    throw new ApiError(400, "Invalid order ID");
  }

  if (!ALLOWED_DELIVERY_STATUSES.includes(status)) {
    throw new ApiError(400, "Invalid delivery status");
  }

  const order = await Order.findById(req.params.orderId);
  if (!order) {
    throw new ApiError(404, "Order not found");
  }

  order.deliveryStatus = status;
  await order.save();
  res
    .status(200)
    .json(
      new ApiResponse(200, order, `Order marked as ${status.toLowerCase()}`)
    );
});

// Cancel an order by ID and restore stock
export const cancelOrder = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.orderId)) {
    throw new ApiError(400, "Invalid order ID");
  }

  const order = await Order.findById(req.params.orderId);
  if (!order) {
    throw new ApiError(404, "Order not found");
  }
  if (!canAccessOrder(req.user, order.user)) {
    throw new ApiError(403, "Access denied");
  }
  if (order.deliveryStatus === "Delivered") {
    throw new ApiError(400, "Delivered orders cannot be cancelled");
  }
  if (order.deliveryStatus === "Cancelled") {
    return res
      .status(200)
      .json(new ApiResponse(200, order, "Order is already cancelled"));
  }

  order.deliveryStatus = "Cancelled";
  await order.save();

  // Restore stock for cancelled order items
  await Promise.all(
    order.orderItems.map((item) =>
      Product.findByIdAndUpdate(item.product, {
        $inc: { stock: item.quantity },
      })
    )
  );

  res
    .status(200)
    .json(new ApiResponse(200, order, "Order cancelled successfully"));
});
