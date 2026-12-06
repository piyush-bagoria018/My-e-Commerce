# Engineering Decisions & Architecture Notes — StoreNova

This document records the key architectural decisions, bugs diagnosed in production, and trade-offs made while hardening StoreNova.

## 1. First-Party Cookie Proxy (Solving Cross-Site Auto-Logout)
- **Problem:** Hosting the storefront on `vercel.app` and Express API on `herokuapp.com` makes auth cookies cross-site (third-party). Modern browsers (Safari ITP, Brave, Chrome Incognito) block third-party cookies even with `SameSite=None; Secure`, causing session loss on page refresh.
- **Decision:** Added a Next.js `rewrites()` reverse proxy in `frontend/next.config.ts` mapping `/api/v1/:path*` to the backend origin, and routed deployed browser requests to relative `/api/v1`.
- **Result:** All `httpOnly` access and refresh cookies are issued and sent strictly as **first-party** cookies on the storefront origin. Combined with `app.set("trust proxy", 1)` behind Heroku, sessions persist cleanly across hard refreshes.

## 2. Single-Flight Refresh Lock & Token Reuse Detection
- **Problem:** When an access token expires and a page mounts 3 concurrent protected fetches (`users/me`, `wishlist`, `cart`), naive interceptors fire 3 simultaneous `POST /users/refresh-token` calls. Because refresh tokens rotate on each use, the 2nd and 3rd calls fail and clear the user session.
- **Decision:** Implemented a shared `inflightRefreshPromise` singleton in `frontend/src/config/api.ts` so parallel 401 responses await a single refresh call before retrying. On the server (`user.controller.js`), reuse of an already-rotated refresh token triggers immediate revocation (`$unset: { refreshToken: 1 }`).

## 3. Atomic Inventory Reservation & Payment Security
- **Problem:** Naive `if (product.stock >= qty) { product.stock -= qty; await product.save(); }` suffers from a check-then-act (TOCTOU) overselling race condition under concurrent checkouts. Additionally, exposing a user-accessible `PUT /orders/:id/pay` endpoint allows bypassing payment verification.
- **Decision:**
  - Replaced check-then-act with MongoDB's atomic conditional update: `Product.findOneAndUpdate({ _id, stock: { $gte: qty } }, { $inc: { stock: -qty } })` plus automatic rollback if any subsequent item in a multi-item order fails.
  - Restricted `PUT /orders/:id/pay` to `verifyAdmin` only; online orders transition to `paid` strictly after server-side Razorpay HMAC-SHA256 verification using `crypto.timingSafeEqual` and integer-rounded paise (`Math.round(totalPrice * 100)`).

## 4. Eliminating Time-Series Leakage & Cold Python Spawns in Price Intelligence
- **Problem:** Random `train_test_split` on historical price series leaks future prices into the training set, inflating validation accuracy. Spawning a fresh Python interpreter + MongoDB client per HTTP request also adds 800ms–2s cold-start overhead and runtime fragility on PaaS containers.
- **Decision:**
  - Updated `python_scripts/train_price_model.py` to use a **chronological 80/20 split** with `class_weight="balanced"` and precision/recall/F1/ROC-AUC reporting.
  - Exported the trained Logistic Regression coefficients (`price_drop_weights.json`) so Node.js can evaluate the sigmoid in **<2ms** without spawning a child process, while retaining safe fallback scoring if weights or Python are absent.
  - Layered 3 caches (in-memory 2m, MongoDB 6h recommendation cache, MongoDB 1h Gemini explanation TTL) so repeat product visits avoid redundant LLM calls.
