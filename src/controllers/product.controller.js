import mongoose from "mongoose";
import Product from "../models/product.model.js";
import { asyncHandler } from "../utils/AsyncHandler.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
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

export const getProducts = asyncHandler(async (_req, res) => {
  const products = await Product.find()
    .select(
      "name description price category stock productImages isFeatured ratings createdAt updatedAt"
    )
    .sort({ createdAt: -1 })
    .lean();
  res.status(200).json(new ApiResponse(200, products));
});

export const getProductById = asyncHandler(async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return next(new ApiError(400, "Invalid product ID"));
  }

  const product = await Product.findById(req.params.id);
  if (!product) {
    return next(new ApiError(404, "Product not found"));
  }
  res.status(200).json(new ApiResponse(200, product));
});

export const updateProduct = asyncHandler(async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return next(new ApiError(400, "Invalid product ID"));
  }

  const product = await Product.findById(req.params.id);
  if (!product) {
    return next(new ApiError(404, "Product not found"));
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

export const deleteProduct = asyncHandler(async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return next(new ApiError(400, "Invalid product ID"));
  }

  const product = await Product.findByIdAndDelete(req.params.id);
  if (!product) {
    return next(new ApiError(404, "Product not found"));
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
