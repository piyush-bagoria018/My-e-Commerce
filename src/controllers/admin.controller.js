import mongoose from "mongoose";
import { asyncHandler } from "../utils/AsyncHandler.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import { User } from "../models/user.model.js";
import Product from "../models/product.model.js";
import Order from "../models/order.model.js";
import {
  uploadOnCloudinary,
  deleteFromCloudinary,
} from "../utils/Cloudinary.js";
import { syncProductPrice, normalizePrice } from "../utils/priceSync.js";

const toNumberOrThrow = (value, fieldName) => {
  const parsed = Number(value);
  if (Number.isNaN(parsed)) {
    throw new ApiError(400, `Invalid ${fieldName}`);
  }
  return parsed;
};

const toBooleanOrThrow = (value, fieldName) => {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new ApiError(400, `Invalid ${fieldName}`);
};

const normalizeImagesInput = (rawImages) => {
  if (Array.isArray(rawImages)) return rawImages.filter(Boolean);
  if (typeof rawImages === "string" && rawImages.trim()) {
    return [rawImages.trim()];
  }
  return [];
};

// Get all non-admin users
export const getAllUsers = asyncHandler(async (_req, res) => {
  const users = await User.find({ role: "user" })
    .select("-password -refreshToken")
    .sort({ createdAt: -1 });
  res
    .status(200)
    .json(new ApiResponse(200, users, "Users fetched successfully"));
});

// Delete a user
export const deleteUser = asyncHandler(async (req, res) => {
  const { userId } = req.params;
  if (!mongoose.isValidObjectId(userId)) {
    throw new ApiError(400, "Invalid user ID");
  }

  const user = await User.findByIdAndDelete(userId);
  if (!user) {
    throw new ApiError(404, "User not found");
  }
  res.status(200).json(new ApiResponse(200, {}, "User deleted successfully"));
});

// Get all orders (explicitly projecting safe customer fields only)
export const getAllOrders = asyncHandler(async (_req, res) => {
  const orders = await Order.find()
    .populate("user", "fullname email phone role")
    .populate("orderItems.product")
    .sort({ createdAt: -1 });
  res
    .status(200)
    .json(new ApiResponse(200, orders, "Orders fetched successfully"));
});

// Get all products
export const getAllProducts = asyncHandler(async (_req, res) => {
  const products = await Product.find()
    .select(
      "name description price category stock productImages isFeatured ratings slug createdAt updatedAt"
    )
    .sort({ createdAt: -1 });
  res
    .status(200)
    .json(new ApiResponse(200, products, "Products fetched successfully"));
});

// Create a new product
export const createProduct = asyncHandler(async (req, res) => {
  const { name, description, price, category, stock, isFeatured, ratings } =
    req.body || {};

  if (!name?.trim() || !description?.trim() || !category?.trim()) {
    throw new ApiError(400, "Name, description, and category are required");
  }

  const normalizedPrice = normalizePrice(price, "price");
  const normalizedStock = toNumberOrThrow(stock, "stock");
  if (normalizedStock < 0) {
    throw new ApiError(400, "Stock cannot be negative");
  }
  const normalizedRatings =
    typeof ratings !== "undefined" ? toNumberOrThrow(ratings, "ratings") : 0;
  const normalizedFeatured =
    typeof isFeatured !== "undefined"
      ? toBooleanOrThrow(isFeatured, "isFeatured")
      : false;

  const productImages = [];
  if (req.files && req.files.length > 0) {
    for (const file of req.files) {
      const result = await uploadOnCloudinary(file.path);
      if (result?.secure_url) {
        productImages.push(result.secure_url);
      }
    }
  }

  const product = new Product({
    name: name.trim(),
    description: description.trim(),
    price: normalizedPrice,
    category: category.trim(),
    stock: normalizedStock,
    productImages,
    isFeatured: normalizedFeatured,
    ratings: normalizedRatings,
  });

  syncProductPrice(product, normalizedPrice);

  await product.save();
  res
    .status(201)
    .json(new ApiResponse(201, product, "Product created successfully"));
});

// Update an existing product
export const updateProduct = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  if (!mongoose.isValidObjectId(productId)) {
    throw new ApiError(400, "Invalid product ID");
  }

  const product = await Product.findById(productId);
  if (!product) {
    throw new ApiError(404, "Product not found");
  }

  const { name, description, price, category, stock, isFeatured, ratings } =
    req.body || {};
  const normalizedPrice =
    typeof price !== "undefined" ? normalizePrice(price, "price") : undefined;

  const productImages = normalizeImagesInput(req.body?.productImages);
  if (req.files && req.files.length > 0) {
    for (const file of req.files) {
      const result = await uploadOnCloudinary(file.path);
      if (result?.secure_url) {
        productImages.push(result.secure_url);
      }
    }
  }

  if (typeof normalizedPrice !== "undefined") {
    syncProductPrice(product, normalizedPrice);
  }
  if (typeof name === "string" && name.trim()) product.name = name.trim();
  if (typeof description === "string" && description.trim()) {
    product.description = description.trim();
  }
  if (typeof category === "string" && category.trim()) {
    product.category = category.trim();
  }
  if (typeof stock !== "undefined") {
    const nextStock = toNumberOrThrow(stock, "stock");
    if (nextStock < 0) throw new ApiError(400, "Stock cannot be negative");
    product.stock = nextStock;
  }
  if (typeof isFeatured !== "undefined") {
    product.isFeatured = toBooleanOrThrow(isFeatured, "isFeatured");
  }
  if (typeof ratings !== "undefined") {
    product.ratings = toNumberOrThrow(ratings, "ratings");
  }
  if (productImages.length > 0) {
    product.productImages = productImages;
  }

  await product.save();
  res
    .status(200)
    .json(new ApiResponse(200, product, "Product updated successfully"));
});

// Delete a product
export const deleteProduct = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  if (!mongoose.isValidObjectId(productId)) {
    throw new ApiError(400, "Invalid product ID");
  }

  const product = await Product.findByIdAndDelete(productId);
  if (!product) {
    throw new ApiError(404, "Product not found");
  }

  if (product.productImages?.length) {
    for (const imageUrl of product.productImages) {
      await deleteFromCloudinary(imageUrl);
    }
  }

  res
    .status(200)
    .json(new ApiResponse(200, null, "Product deleted successfully"));
});
