# My eCommerce

Full-stack e-commerce platform with a Next.js frontend, Node.js/Express backend, MongoDB data layer, Razorpay checkout, Cloudinary image handling, email notifications, and a price intelligence system powered by Python analytics and AI explanations.

## Overview

This repository contains three working parts:

- `src/` for the Express backend.
- `frontend/` for the Next.js App Router storefront and dashboard.
- `python_scripts/` for the price analytics bridge used by the recommendation system.

The project is complete as a shopping experience and is designed to feel like a real production product, not just a demo clone.

## What The App Does

- Product browsing with catalog, product detail, related products, filtering, sorting, and search.
- Cart, wishlist, checkout, orders, and user account flows.
- Admin panel for product, order, and user management.
- Cookie-based JWT authentication with automatic refresh handling on the frontend.
- Price tracking with history charts, drop probability, AI explanation, fair range, and email alerts.
- Background jobs for alert processing and rolling demo price updates.

## Feature Breakdown

### Storefront

- Home page with hero content, featured sections, and trust-oriented presentation.
- Product listing page with browse and discover flows.
- Product detail page with image gallery, quantity controls, stock handling, related products, and price insights.
- Cart flow with add, update, remove, and totals sync.
- Wishlist flow with dedicated page and quick toggle.
- Checkout flow with cash on delivery and Razorpay payment support.

### User Account

- Register and login.
- Profile view and update.
- Order history and order detail pages.

### Admin Area

- Product CRUD with image upload support.
- Order viewing and order status management.
- User listing and user deletion.

### Price Intelligence

- Historical price analysis stored in MongoDB.
- Python-based drop chance calculation.
- AI-generated explanation to interpret the recommendation.
- Email alerts when a target price is reached.

## Tech Stack

### Frontend

- Next.js 16 App Router
- React 19
- TypeScript
- Tailwind CSS 4
- Chart.js and react-chartjs-2
- Swiper
- EmailJS for the contact form

### Backend

- Node.js
- Express
- MongoDB and Mongoose
- JWT in httpOnly cookies
- bcrypt
- Razorpay
- Cloudinary
- Resend
- node-cron

### Python Analytics

- pandas
- numpy
- scikit-learn
- pymongo
- python-dotenv

## Project Structure

```text
My eCommerce/
|-- src/                        # Express backend
|   |-- controllers/
|   |-- db/
|   |-- middlewares/
|   |-- models/
|   |-- routes/
|   |-- services/
|   |-- utils/
|   |-- app.js
|   `-- index.js
|-- frontend/                   # Next.js frontend
|   |-- src/app/
|   |-- src/components/
|   |-- src/config/
|   |-- src/services/
|   |-- src/types/
|   `-- package.json
|-- python_scripts/             # Price analytics scripts
|-- products.json               # Seed product catalog data
|-- seed-products.js            # Catalog seeder
|-- seed.js                     # Price history seeder
|-- requirements.txt            # Python dependencies
`-- ReadMe.md
```

## Backend Architecture

The backend entrypoint is `src/index.js`, which connects to MongoDB, starts the schedulers, and then listens on the platform port.

The Express app in `src/app.js` mounts the following API groups:

- `/api/v1/users`
- `/api/v1/products`
- `/api/v1/cart`
- `/api/v1/orders`
- `/api/v1/payments`
- `/api/v1/admin`
- `/api/v1/wishlist`
- `/api/v1/price-tracking`

All API responses follow the same envelope shape:

```json
{
  "statuscode": 200,
  "data": {},
  "message": "Success message",
  "success": true
}
```

## Frontend Routes

Implemented routes:

- `/`
- `/about`
- `/contact`
- `/products`
- `/products/:id`
- `/cart`
- `/checkout`
- `/wishlist`
- `/login`
- `/register`
- `/dashboard/profile`
- `/dashboard/orders`
- `/dashboard/orders/:id`
- `/dashboard/admin`

## Price Tracking Flow

The price intelligence feature is the most important custom part of the project.

### Backend flow

1. The product page requests price history, drop chance, and AI analysis from `/api/v1/price-tracking`.
2. The controller reads the product and its price history from MongoDB.
3. A Python script calculates the drop probability using the stored history and fallback heuristics.
4. The Node controller combines that result with business logic to produce a recommendation.
5. AI analysis is generated and cached so the explanation can be reused on later visits.
6. Alerts are stored and checked by a scheduled job.

### Frontend flow

1. The product page prefetches price tracking data in the background.
2. TTL caching and in-flight deduplication reduce duplicate calls.
3. The insights panel opens with core recommendation data first.
4. AI explanation loads alongside or from cache when available.

This is why warm price-tracking requests are much faster than the first uncached request.

## API Map

### Users

- `POST /api/v1/users/register`
- `POST /api/v1/users/login`
- `POST /api/v1/users/logout`
- `POST /api/v1/users/refresh-token`
- `POST /api/v1/users/change-password`
- `GET /api/v1/users/me`
- `PATCH /api/v1/users/update-account`

### Products

- `GET /api/v1/products/all`
- `GET /api/v1/products/:id`
- `POST /api/v1/products/create`
- `PUT /api/v1/products/:id/update`
- `DELETE /api/v1/products/:id/delete`

### Cart

- `POST /api/v1/cart/add`
- `GET /api/v1/cart/:userId`
- `PUT /api/v1/cart/update/:productId`
- `DELETE /api/v1/cart/remove/:productId`

### Orders

- `POST /api/v1/orders/create`
- `GET /api/v1/orders/all`
- `GET /api/v1/orders/:orderId`
- `PUT /api/v1/orders/:orderId/pay`
- `PUT /api/v1/orders/:orderId/delivery-status`
- `DELETE /api/v1/orders/:orderId/cancel`

### Payments

- `POST /api/v1/payments/create-razorpay-order`
- `POST /api/v1/payments/verify-razorpay-payment`

### Wishlist

- `GET /api/v1/wishlist`
- `POST /api/v1/wishlist/add`
- `DELETE /api/v1/wishlist/remove`

### Admin

- `GET /api/v1/admin/users`
- `DELETE /api/v1/admin/users/:userId`
- `GET /api/v1/admin/orders`
- `GET /api/v1/admin/products`
- `POST /api/v1/admin/createProduct`
- `PUT /api/v1/admin/updateProduct/:productId`
- `DELETE /api/v1/admin/deleteProduct/:productId`

### Price Tracking

- `GET /api/v1/price-tracking/:productId/history`
- `GET /api/v1/price-tracking/:productId/drop-chance`
- `GET /api/v1/price-tracking/:productId/ai-analysis`
- `POST /api/v1/price-tracking/:productId/create-alert`
- `GET /api/v1/price-tracking/alerts/user?userEmail=`

## Environment Variables

Create a root `.env` file for the backend, and create `frontend/.env.local` for the frontend.

### Backend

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

### Frontend

```env
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1
NEXT_PUBLIC_RAZORPAY_KEY_ID=

NEXT_PUBLIC_EMAILJS_SERVICE_ID=
NEXT_PUBLIC_EMAILJS_TEMPLATE_ID=
NEXT_PUBLIC_EMAILJS_PUBLIC_KEY=
```

## Local Development

### Install backend dependencies

```bash
npm install
```

### Install frontend dependencies

```bash
cd frontend
npm install
cd ..
```

### Install Python dependencies

```bash
pip install -r requirements.txt
```

### Run backend

```bash
npm run dev
```

### Run frontend

```bash
cd frontend
npm run dev
```

Local URLs:

- Frontend: `http://localhost:3000`
- Backend: `http://localhost:4000`

## Seed And Data Commands

- `npm run seed:products` upserts catalog entries from `products.json`.
- `npm run seed` seeds price history for existing products.
- `python python_scripts/train_price_model.py` trains the ML model and writes `python_scripts/price_drop_model.pkl`.

## Available Scripts

### Root

- `npm run dev`
- `npm run seed`
- `npm run seed:products`

### Frontend

- `npm run dev`
- `npm run build`
- `npm run start`
- `npm run lint`

## Background Jobs

The backend starts two schedulers from `src/index.js`:

- Alert scheduler: runs every hour and checks whether any stored alert has reached its target price.
- Price update scheduler: runs every 6 hours and updates demo product prices while keeping price history rolling.

## Security And Access

- Authentication uses httpOnly access and refresh tokens.
- The frontend API client sends credentials and refreshes auth automatically when needed.
- Admin routes are protected by JWT and admin-role checks.

## Deployment Notes

The repository is currently structured for separate frontend and backend deployment.

- Frontend can be deployed as a standalone Next.js app.
- Backend runs from the repository root with `node src/index.js`.
- For managed platform deployments, the backend should listen on the injected port instead of forcing a fixed port.
- Keep `CORS_ORIGIN` pointed at the deployed frontend URL.
- Keep `NEXT_PUBLIC_API_BASE_URL` pointed at the deployed backend API.
- Price intelligence requires the Python dependencies listed in `requirements.txt` and a valid `GEMINI_API_KEY`.

## Current Status

- The storefront, auth, cart, wishlist, checkout, orders, and admin flows are complete.
- The price intelligence pipeline is integrated end to end.
- The frontend uses cached and prefetched requests to reduce duplicate price-tracking calls.
- No automated test suite is configured in the repository scripts.

## Continuous Integration (CI)

A basic GitHub Actions workflow has been added at `.github/workflows/ci.yml`.

What it runs:
- Installs dependencies for the `frontend` folder
- Runs `npm run lint`
- Runs TypeScript checks with `npx tsc --noEmit`
- Runs `npm run build` (a smoke build for Next.js)

This workflow is triggered on `pull_request` and on `push` to `main`.

How to add a status badge to this README:

1. Replace `<OWNER>` and `<REPO>` in the URL below with your GitHub user/org and repository name.

```markdown
![CI](https://github.com/<OWNER>/<REPO>/actions/workflows/ci.yml/badge.svg)
```

2. Commit the README change and push — GitHub will render the badge once the repo exists on GitHub and the workflow has run at least once.

Branch protection (recommended): enable a rule for `main` requiring the `CI` workflow to pass before merging. This ensures CD (Vercel/DigitalOcean) only deploys code that passed CI.

## Contributing

1. Create a feature branch.
2. Make focused changes.
3. Open a pull request with testing notes.

## License

ISC