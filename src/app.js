import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

const app = express();

// Trust reverse proxy (Heroku / Vercel / Nginx) so secure cookies and rate-limit IPs work reliably
app.set("trust proxy", 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

const getAllowedOrigins = () =>
  (process.env.CORS_ORIGIN || "http://localhost:3000")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        return callback(null, true);
      }

      const normalized = origin.replace(/\/+$/, "");
      const allowedOrigins = getAllowedOrigins();

      if (allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }

      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
  })
);

app.use(express.json({ limit: "64kb" }));
app.use(express.urlencoded({ extended: true, limit: "64kb" }));
app.use(cookieParser());
app.use(express.static("public"));

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    statuscode: 429,
    data: null,
    message: "Too many authentication attempts. Please try again shortly.",
    success: false,
  },
});

app.get("/api/v1/health", (_req, res) => {
  res.status(200).json({
    statuscode: 200,
    data: { status: "ok", service: "storenova-api" },
    message: "StoreNova API is healthy",
    success: true,
  });
});

// Import routes
import userRouter from "./routes/user.routes.js";
import productRouter from "./routes/product.routes.js";
import cartRouter from "./routes/cart.routes.js";
import orderRouter from "./routes/order.routes.js";
import paymentRouter from "./routes/payment.routes.js";
import adminRouter from "./routes/admin.routes.js";
import wishlistRouter from "./routes/wishlist.routes.js";
import priceTrackingRouter from "./routes/priceTracking.routes.js";

// Rate-limit credential endpoints against brute-force attacks
app.use("/api/v1/users/login", authRateLimiter);
app.use("/api/v1/users/register", authRateLimiter);

// Routes declaration
app.use("/api/v1/users", userRouter);
app.use("/api/v1/products", productRouter);
app.use("/api/v1/cart", cartRouter);
app.use("/api/v1/orders", orderRouter);
app.use("/api/v1/payments", paymentRouter);
app.use("/api/v1/admin", adminRouter);
app.use("/api/v1/wishlist", wishlistRouter);
app.use("/api/v1/price-tracking", priceTrackingRouter);

// Global error handler middleware
app.use((err, _req, res, _next) => {
  let statusCode = err.statusCode || err.statuscode || 500;
  let message = err.message || "Internal Server Error";
  const data = err.data || null;

  if (err.name === "CastError") {
    statusCode = 400;
    message = `Invalid ${err.path || "identifier"}`;
  } else if (err.name === "ValidationError") {
    statusCode = 400;
    message = Object.values(err.errors || {})
      .map((item) => item.message)
      .join(", ") || "Validation failed";
  } else if (err.code === 11000) {
    statusCode = 409;
    const duplicateField = Object.keys(err.keyPattern || {})[0] || "record";
    message = `A record with this ${duplicateField} already exists`;
  } else if (err.name === "MulterError") {
    statusCode = 400;
    message = err.message || "File upload error";
  } else if (err.message === "Not allowed by CORS") {
    statusCode = 403;
  }

  res.status(statusCode).json({
    statuscode: statusCode,
    data,
    message,
    success: statusCode < 400,
  });
});

export { app };
