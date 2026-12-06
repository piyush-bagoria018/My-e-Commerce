import mongoose from "mongoose";
import Wishlist from "../models/wishlist.model.js";
import Product from "../models/product.model.js";
import { asyncHandler } from "../utils/AsyncHandler.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";

// Add product to wishlist
export const addToWishlist = asyncHandler(async (req, res) => {
  const { productId } = req.body || {};

  if (!mongoose.isValidObjectId(productId)) {
    throw new ApiError(400, "Invalid product ID");
  }

  const product = await Product.findById(productId);
  if (!product) {
    throw new ApiError(404, "Product not found");
  }

  let wishlist = await Wishlist.findOne({ userId: req.user._id });
  if (!wishlist) {
    wishlist = await Wishlist.create({
      userId: req.user._id,
      products: [productId],
    });
  } else if (
    !wishlist.products.some((id) => String(id) === String(productId))
  ) {
    wishlist.products.push(productId);
    await wishlist.save();
  }

  res
    .status(200)
    .json(new ApiResponse(200, wishlist, "Product added to wishlist"));
});

// Remove product from wishlist
export const removeFromWishlist = asyncHandler(async (req, res) => {
  const productId = req.body?.productId || req.query?.productId;

  if (!mongoose.isValidObjectId(productId)) {
    throw new ApiError(400, "Invalid product ID");
  }

  const wishlist = await Wishlist.findOne({ userId: req.user._id });
  if (!wishlist) {
    return res.status(200).json(
      new ApiResponse(
        200,
        { _id: "", userId: req.user._id, products: [] },
        "Wishlist is already empty"
      )
    );
  }

  wishlist.products = wishlist.products.filter(
    (id) => String(id) !== String(productId)
  );
  await wishlist.save();

  res
    .status(200)
    .json(new ApiResponse(200, wishlist, "Product removed from wishlist"));
});

// Get user's wishlist (returns empty wishlist cleanly for new users instead of 404)
export const getWishlist = asyncHandler(async (req, res) => {
  const wishlist = await Wishlist.findOne({ userId: req.user._id }).populate(
    "products"
  );

  if (!wishlist) {
    return res.status(200).json(
      new ApiResponse(
        200,
        { _id: "", userId: req.user._id, products: [] },
        "Wishlist fetched successfully"
      )
    );
  }

  const validProducts = wishlist.products.filter(Boolean);
  if (validProducts.length !== wishlist.products.length) {
    wishlist.products = validProducts.map((p) => p._id);
    await wishlist.save();
    return res.status(200).json(
      new ApiResponse(
        200,
        {
          _id: wishlist._id,
          userId: wishlist.userId,
          products: validProducts,
        },
        "Wishlist fetched successfully"
      )
    );
  }

  res
    .status(200)
    .json(new ApiResponse(200, wishlist, "Wishlist fetched successfully"));
});
