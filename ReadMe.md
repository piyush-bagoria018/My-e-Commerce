# StoreNova

![CI](https://github.com/piyush-bagoria018/My-e-Commerce/actions/workflows/ci.yml/badge.svg)

Full-stack e-commerce platform built with **Next.js 16 (App Router)**, **React 19**, **TypeScript**, **Node.js / Express**, **MongoDB**, **Razorpay**, **Cloudinary**, **Resend**, and a **Price Intelligence** pipeline powered by **scikit-learn** + **Gemini API**.

- **Live Storefront:** https://my-e-commerce-green.vercel.app
- **Demo Shopper Login:** Click **Try Demo Login** on `/login` (or use `demo@storenova.in` / `Demo@1234`)
- **Engineering Trade-offs & Design Notes:** See [ENGINEERING_DECISIONS.md](./ENGINEERING_DECISIONS.md)

---

## Architecture Overview

```text
Browser (Next.js 16 Storefront on Vercel)
   │  Same-origin /api/v1/* rewrite proxy (first-party httpOnly cookies)
   ▼
Express 5 REST API (Heroku)
   ├── Auth & Security: JWT access/refresh rotation, httpOnly cookies, Helmet, rate limiting
   ├── Commerce Core: Catalog, Cart, Wishlist, Atomic Stock-Validated Orders, Admin CRUD
   ├── Payments: Razorpay Order Creation + constant-time HMAC-SHA256 verification
   ├── Price Intelligence: 90-day history, Logistic Regression drop probability, Gemini TTL cache
   └── Schedulers (node-cron): Hourly target-price email alerts (Resend) + 6-hr rolling price sync
   │
   ▼
MongoDB Atlas  |  Cloudinary (Images)  |  Python scikit-learn (Offline Model Training)
```

---

## Key Features

- **Storefront & Discovery:** Catalog search, category filters, sorting, related items, responsive product gallery, wishlist, and persistent cart.
- **Session & Security Hardening:**
  - First-party `httpOnly` JWT access (15m) + refresh (7d) cookies routed via a Next.js `/api/v1/*` reverse proxy so authentication persists cleanly across refreshes in Chrome, Safari, and Incognito.
  - Single-flight token refresh lock preventing parallel 401 token-rotation race conditions.
  - Refresh-token reuse detection, `helmet` headers, credential rate limiting, and role-based `verifyAdmin` gating.
- **Checkout & Inventory Integrity:**
  - Server-side pricing (never trusts client totals), atomic MongoDB stock reservation (`stock: { $gte: qty }` + `$inc: { stock: -qty }`) with automatic rollback on partial failure, and stock restoration on order cancellation.
  - Razorpay checkout with `crypto.timingSafeEqual` HMAC-SHA256 signature verification and duplicate-order protection on retry.
- **Price Intelligence & Alerts:**
  - Note: scheduled price changes in this demo are simulated (a small random move every 6 hours), not live market prices.
  - 90-day / 30-day interactive Chart.js history graphs, drop-probability gauge, fair-price range band, and Gemini AI buy/wait explanations cached in MongoDB + memory (1-hour TTL).
  - Offline Python (`train_price_model.py`) trains a chronologically split Logistic Regression model (preventing temporal leakage) and exports weights for sub-2ms Node.js inference with graceful fallback.
  - Hourly `node-cron` + Resend email alerts when a product drops below a user's target price.

---

## Project Structure

```text
StoreNova/
├── src/                        # Express 5 REST API
│   ├── controllers/            # Auth, Product, Cart, Wishlist, Order, Payment, Admin, PriceTracking
│   ├── db/                     # MongoDB connection
│   ├── middlewares/            # verifyJWT, verifyAdmin, Multer image upload
│   ├── models/                 # Mongoose schemas
│   ├── routes/                 # /api/v1/* route mounts
│   ├── services/               # Resend email service & node-cron schedulers
│   ├── utils/                  # ApiError, ApiResponse, Cloudinary, Gemini price analysis
│   ├── app.js                  # Express app, Helmet, CORS, rate limiting, global error handler
│   └── index.js                # Entrypoint (loads dotenv first, connects DB, starts jobs)
├── frontend/                   # Next.js 16 App Router storefront & dashboards
│   ├── next.config.ts          # Cloudinary remotePatterns + /api/v1/* reverse proxy
│   └── src/                    # app/, components/, config/, services/, types/, utils/
├── python_scripts/             # Chronological ML training & drop-chance predictor
├── tests/                      # Vitest + Supertest auth & security regression suite
└── .github/workflows/ci.yml    # Lint, Typecheck, Next.js build, syntax check & backend tests
```

---

## Local Development

### 1. Environment Variables
Create root `.env`:
```env
MONGODB_URL=
NODE_ENV=development
PORT=4000
CORS_ORIGIN=http://localhost:3000
ACCESS_TOKEN_SECRET=
ACCESS_TOKEN_EXPIRY=15m
REFRESH_TOKEN_SECRET=
REFRESH_TOKEN_EXPIRY=7d
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RESEND_API_KEY=
FRONTEND_URL=http://localhost:3000
GEMINI_API_KEY=
```

Create `frontend/.env.local`:
```env
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1
NEXT_PUBLIC_RAZORPAY_KEY_ID=
```

### 2. Install & Run
```bash
# Backend
npm install
npm run dev

# Frontend (in another terminal)
cd frontend
npm install
npm run dev
```

### 3. Run Automated Checks
```bash
# Backend security & API contract tests
npm test

# Frontend lint, typecheck & production build
cd frontend
npm run lint
npx tsc --noEmit
npm run build
```

---

## License

ISC
