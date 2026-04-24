import Cart from '../models/cart.model.js';
import Product from '../models/product.model.js'; // Import Product model
import { asyncHandler } from '../utils/AsyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';

const recalculateCartTotalPrice = async (cart) => {
    const productIds = cart.products.map((item) => item.productId);

    if (!productIds.length) {
        cart.totalPrice = 0;
        return;
    }

    const products = await Product.find({ _id: { $in: productIds } }).select('price').lean();
    const priceByProductId = new Map(
        products.map((product) => [String(product._id), Number(product.price) || 0])
    );

    cart.totalPrice = cart.products.reduce((total, item) => {
        const unitPrice = priceByProductId.get(String(item.productId)) || 0;
        return total + item.quantity * unitPrice;
    }, 0);
};

// Add product to cart
export const addToCart = asyncHandler(async (req, res, next) => {
    const { productId, quantity } = req.body;
    const userId = req.user._id;
    const product = await Product.findById(productId); // Fetch product details
    if (!product) {
        return next(new ApiError(404, 'Product not found'));
    }
    let cart = await Cart.findOne({ userId });
    if (cart) {
        const productIndex = cart.products.findIndex(p => p.productId == productId);
        if (productIndex > -1) {
            let productItem = cart.products[productIndex];
            productItem.quantity += quantity;
            cart.products[productIndex] = productItem;
        } else {
            cart.products.push({ productId, quantity });
        }
        cart.totalPrice += quantity * product.price;
        cart = await cart.save();
        return res.status(201).json(new ApiResponse(201, cart));
    } else {
        const newCart = await Cart.create({
            userId,
            products: [{ productId, quantity }],
            totalPrice: quantity * product.price
        });
        return res.status(201).json(new ApiResponse(201, newCart));
    }
});

// Get cart by user ID
export const getCart = asyncHandler(async (req, res, next) => {
    const { userId } = req.params;
    if (String(userId) !== String(req.user._id)) {
        return next(new ApiError(403, 'Access denied'));
    }
    const cart = await Cart.findOne({ userId }).populate('products.productId');
    if (!cart) {
        return next(new ApiError(404, 'Cart not found'));
    }
    return res.status(200).json(new ApiResponse(200, cart));
});

// Update cart product quantity
export const updateCart = asyncHandler(async (req, res, next) => {
    const { productId, quantity } = req.body;
    const userId = req.user._id;
    const product = await Product.findById(productId); // Fetch product details
    if (!product) {
        return next(new ApiError(404, 'Product not found'));
    }
    const cart = await Cart.findOne({ userId });
    if (!cart) {
        return next(new ApiError(404, 'Cart not found'));
    }
    const productIndex = cart.products.findIndex(p => p.productId == productId);
    if (productIndex > -1) {
        let productItem = cart.products[productIndex];
        productItem.quantity = quantity;
        cart.products[productIndex] = productItem;

        await recalculateCartTotalPrice(cart);
        await cart.save();
        return res.status(200).json(new ApiResponse(200, cart));
    } else {
        return next(new ApiError(404, 'Product not found in cart'));
    }
});

// Remove product from cart
export const removeFromCart = asyncHandler(async (req, res, next) => {
    const { productId } = req.body;
    const userId = req.user._id;
    const cart = await Cart.findOne({ userId });
    if (!cart) {
        return next(new ApiError(404, 'Cart not found'));
    }
    const productIndex = cart.products.findIndex(p => p.productId == productId);
    if (productIndex > -1) {
        cart.products.splice(productIndex, 1);

        await recalculateCartTotalPrice(cart);
        await cart.save();
        return res.status(200).json(new ApiResponse(200, cart));
    } else {
        return next(new ApiError(404, 'Product not found in cart'));
    }
});
