import mongoose from "mongoose";
import Cart from "../models/cart.model.js";
import Product from "../models/product.model.js";
import { asyncHandler } from "../utils/AsyncHandler.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";

const parsePositiveInteger = (value, fieldName = "quantity") => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new ApiError(400, `${fieldName} must be a positive integer`);
  }
  return parsed;
};

const recalculateCartTotalPrice = async (cart) => {
  const productIds = cart.products.map((item) =>
    item.productId?._id ? item.productId._id : item.productId
  );

  if (!productIds.length) {
    cart.totalPrice = 0;
    return;
  }

  const products = await Product.find({ _id: { $in: productIds } })
    .select("price")
    .lean();
  const priceByProductId = new Map(
    products.map((product) => [String(product._id), Number(product.price) || 0])
  );

  cart.products = cart.products.filter((item) => {
    const id = String(item.productId?._id || item.productId);
    return priceByProductId.has(id);
  });

  cart.totalPrice = cart.products.reduce((total, item) => {
    const id = String(item.productId?._id || item.productId);
    const unitPrice = priceByProductId.get(id) || 0;
    return total + item.quantity * unitPrice;
  }, 0);
};

// Add product to cart
export const addToCart = asyncHandler(async (req, res, next) => {
  const { productId } = req.body || {};
  const quantity = parsePositiveInteger(req.body?.quantity ?? 1, "quantity");
  const userId = req.user._id;

  if (!mongoose.isValidObjectId(productId)) {
    return next(new ApiError(400, "Invalid product ID"));
  }

  const product = await Product.findById(productId);
  if (!product) {
    return next(new ApiError(404, "Product not found"));
  }

  if (product.stock < 1) {
    return next(new ApiError(400, "Product is currently out of stock"));
  }

  let cart = await Cart.findOne({ userId });
  if (cart) {
    const productIndex = cart.products.findIndex(
      (p) => String(p.productId) === String(productId)
    );

    if (productIndex > -1) {
      const nextQuantity = cart.products[productIndex].quantity + quantity;
      if (nextQuantity > product.stock) {
        return next(
          new ApiError(400, `Only ${product.stock} unit(s) available in stock`)
        );
      }
      cart.products[productIndex].quantity = nextQuantity;
    } else {
      if (quantity > product.stock) {
        return next(
          new ApiError(400, `Only ${product.stock} unit(s) available in stock`)
        );
      }
      cart.products.push({ productId, quantity });
    }

    await recalculateCartTotalPrice(cart);
    cart = await cart.save();
    return res
      .status(201)
      .json(new ApiResponse(201, cart, "Cart updated successfully"));
  }

  if (quantity > product.stock) {
    return next(
      new ApiError(400, `Only ${product.stock} unit(s) available in stock`)
    );
  }

  const newCart = await Cart.create({
    userId,
    products: [{ productId, quantity }],
    totalPrice: quantity * product.price,
  });

  return res
    .status(201)
    .json(new ApiResponse(201, newCart, "Product added to cart"));
});

// Get cart by user ID (returns empty cart cleanly for new users instead of 404)
export const getCart = asyncHandler(async (req, res, next) => {
  const { userId } = req.params;
  if (String(userId) !== String(req.user._id)) {
    return next(new ApiError(403, "Access denied"));
  }

  const cart = await Cart.findOne({ userId }).populate("products.productId");
  if (!cart) {
    return res.status(200).json(
      new ApiResponse(
        200,
        { _id: "", userId, products: [], totalPrice: 0 },
        "Cart fetched successfully"
      )
    );
  }

  // Filter out references to products that may have been deleted
  const validProducts = cart.products.filter((item) => Boolean(item.productId));
  const recalculatedTotal = validProducts.reduce(
    (sum, item) => sum + Number(item.productId.price || 0) * item.quantity,
    0
  );

  if (
    validProducts.length !== cart.products.length ||
    cart.totalPrice !== recalculatedTotal
  ) {
    cart.products = validProducts;
    cart.totalPrice = recalculatedTotal;
    await cart.save();
  }

  return res
    .status(200)
    .json(new ApiResponse(200, cart, "Cart fetched successfully"));
});

// Update cart product quantity
export const updateCart = asyncHandler(async (req, res, next) => {
  const productId = req.params.productId || req.body?.productId;
  const quantity = parsePositiveInteger(req.body?.quantity, "quantity");
  const userId = req.user._id;

  if (!mongoose.isValidObjectId(productId)) {
    return next(new ApiError(400, "Invalid product ID"));
  }

  const product = await Product.findById(productId);
  if (!product) {
    return next(new ApiError(404, "Product not found"));
  }

  if (quantity > product.stock) {
    return next(
      new ApiError(400, `Only ${product.stock} unit(s) available in stock`)
    );
  }

  const cart = await Cart.findOne({ userId });
  if (!cart) {
    return next(new ApiError(404, "Cart not found"));
  }

  const productIndex = cart.products.findIndex(
    (p) => String(p.productId) === String(productId)
  );
  if (productIndex === -1) {
    return next(new ApiError(404, "Product not found in cart"));
  }

  cart.products[productIndex].quantity = quantity;
  await recalculateCartTotalPrice(cart);
  await cart.save();

  return res
    .status(200)
    .json(new ApiResponse(200, cart, "Cart updated successfully"));
});

// Remove product from cart
export const removeFromCart = asyncHandler(async (req, res, next) => {
  const productId = req.params.productId || req.body?.productId;
  const userId = req.user._id;

  if (!mongoose.isValidObjectId(productId)) {
    return next(new ApiError(400, "Invalid product ID"));
  }

  const cart = await Cart.findOne({ userId });
  if (!cart) {
    return res.status(200).json(
      new ApiResponse(
        200,
        { _id: "", userId, products: [], totalPrice: 0 },
        "Cart is already empty"
      )
    );
  }

  const productIndex = cart.products.findIndex(
    (p) => String(p.productId) === String(productId)
  );
  if (productIndex > -1) {
    cart.products.splice(productIndex, 1);
    await recalculateCartTotalPrice(cart);
    await cart.save();
  }

  return res
    .status(200)
    .json(new ApiResponse(200, cart, "Item removed from cart"));
});
