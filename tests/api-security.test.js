import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../src/app.js";
import { User } from "../src/models/user.model.js";
import { predictDropProbabilityInJs } from "../src/controllers/priceTracking.controller.js";
import { extractCloudinaryPublicId } from "../src/utils/Cloudinary.js";

const TEST_ACCESS_SECRET = "test-access-secret-storenova";
const TEST_REFRESH_SECRET = "test-refresh-secret-storenova";

function mockUserFindById(userDoc) {
  return vi.spyOn(User, "findById").mockReturnValue({
    select: vi.fn().mockResolvedValue(userDoc),
  });
}

describe("StoreNova API Auth, Error Handling & Security Contracts", () => {
  beforeEach(() => {
    process.env.ACCESS_TOKEN_SECRET = TEST_ACCESS_SECRET;
    process.env.REFRESH_TOKEN_SECRET = TEST_REFRESH_SECRET;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("GET /api/v1/health returns HTTP 200 with envelope shape", async () => {
    const res = await request(app).get("/api/v1/health");
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe("ok");
  });

  it("GET /api/v1/users/me returns HTTP 401 (never 500) when unauthenticated", async () => {
    const res = await request(app).get("/api/v1/users/me");
    expect(res.status).toBe(401);
    expect(res.body.statuscode).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.message.toLowerCase()).toContain("unauthorized");
  });

  it("GET /api/v1/users/me authenticates via httpOnly accessToken cookie (regression test for req.cookies typo)", async () => {
    const fakeUser = {
      _id: "65f1a2b3c4d5e6f7a8b9c0d1",
      fullname: "Demo Shopper",
      email: "demo@storenova.in",
      role: "user",
    };
    mockUserFindById(fakeUser);

    const token = jwt.sign({ _id: fakeUser._id }, TEST_ACCESS_SECRET, {
      expiresIn: "15m",
    });

    const res = await request(app)
      .get("/api/v1/users/me")
      .set("Cookie", [`accessToken=${token}`]);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.email).toBe("demo@storenova.in");
  });

  it("POST /api/v1/users/refresh-token returns HTTP 401 when refreshToken cookie is missing", async () => {
    const res = await request(app).post("/api/v1/users/refresh-token");
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it("PUT /api/v1/orders/:orderId/pay rejects non-admin users with HTTP 403 (closes free-order bypass)", async () => {
    const regularUser = {
      _id: "65f1a2b3c4d5e6f7a8b9c0d1",
      fullname: "Regular User",
      email: "user@example.com",
      role: "user",
    };
    mockUserFindById(regularUser);

    const token = jwt.sign({ _id: regularUser._id }, TEST_ACCESS_SECRET, {
      expiresIn: "15m",
    });

    const res = await request(app)
      .put("/api/v1/orders/65f1a2b3c4d5e6f7a8b9c0d2/pay")
      .set("Cookie", [`accessToken=${token}`]);

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it("POST /api/v1/orders/create rejects negative or non-integer quantities with HTTP 400", async () => {
    const regularUser = {
      _id: "65f1a2b3c4d5e6f7a8b9c0d1",
      fullname: "Regular User",
      email: "user@example.com",
      role: "user",
    };
    mockUserFindById(regularUser);

    const token = jwt.sign({ _id: regularUser._id }, TEST_ACCESS_SECRET, {
      expiresIn: "15m",
    });

    const res = await request(app)
      .post("/api/v1/orders/create")
      .set("Cookie", [`accessToken=${token}`])
      .send({
        orderItems: [{ product: "65f1a2b3c4d5e6f7a8b9c0d9", quantity: -3 }],
        shippingAddress: {
          address: "123 Main St",
          city: "Delhi",
          postalCode: "110001",
          country: "India",
        },
        paymentMethod: "cod",
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it("GET /api/v1/price-tracking/alerts/user requires authentication (prevents email enumeration)", async () => {
    const res = await request(app).get(
      "/api/v1/price-tracking/alerts/user?userEmail=victim@example.com"
    );
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it("GET /api/v1/products/:id returns HTTP 400 on invalid ObjectId instead of 500", async () => {
    const res = await request(app).get("/api/v1/products/not-a-valid-id");
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it("predictDropProbabilityInJs returns bounded probability in [5, 95]", () => {
    const prob = predictDropProbabilityInJs(
      [{ price: 25000 }, { price: 22000 }, { price: 18000 }, { price: 15000 }],
      14000
    );
    expect(Number.isFinite(prob)).toBe(true);
    expect(prob).toBeGreaterThanOrEqual(5);
    expect(prob).toBeLessThanOrEqual(95);
  });

  it("extractCloudinaryPublicId parses standard versioned Cloudinary URLs cleanly", () => {
    const url =
      "https://res.cloudinary.com/demo/image/upload/v1712345678/storenova/iphone-15.jpg";
    expect(extractCloudinaryPublicId(url)).toBe("storenova/iphone-15");
  });
});
