import { execFile } from "child_process";
import fs from "fs";
import mongoose from "mongoose";
import path from "path";
import { fileURLToPath } from "url";
import { asyncHandler } from "../utils/AsyncHandler.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import Product from "../models/product.model.js";
import Alert from "../models/alert.model.js";
import { generatePriceAnalysis } from "../utils/priceAnalysis.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEIGHTS_PATH = path.join(
  __dirname,
  "../../python_scripts/price_drop_weights.json"
);
const AI_CACHE_TTL_MS = 60 * 60 * 1000;
const RECOMMENDATION_CACHE_TTL_MS = 2 * 60 * 1000;
const PERSISTED_RECOMMENDATION_TTL_MS = 6 * 60 * 60 * 1000;
const recommendationCache = new Map();
const recommendationRefreshInFlight = new Set();

let cachedModelWeights;

function loadExportedModelWeights() {
  if (cachedModelWeights !== undefined) {
    return cachedModelWeights;
  }

  try {
    if (fs.existsSync(WEIGHTS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(WEIGHTS_PATH, "utf8"));
      if (
        Array.isArray(parsed?.coef) &&
        parsed.coef.length === 5 &&
        typeof parsed?.intercept === "number"
      ) {
        cachedModelWeights = parsed;
        return cachedModelWeights;
      }
    }
  } catch {
    // Fall back gracefully if weights JSON is unavailable or malformed
  }

  cachedModelWeights = null;
  return null;
}

function clamp(value, minValue, maxValue) {
  return Math.max(minValue, Math.min(maxValue, value));
}

function percentDiff(currentValue, baseValue) {
  const base = Math.max(Math.abs(baseValue), 1.0);
  return ((currentValue - baseValue) / base) * 100.0;
}

export function predictDropProbabilityInJs(historyPrices = [], currentPrice) {
  const numericPrices = historyPrices
    .map((entry) => Number(typeof entry === "object" ? entry?.price : entry))
    .filter((value) => Number.isFinite(value));

  const effectiveCurrent = Number.isFinite(Number(currentPrice))
    ? Number(currentPrice)
    : numericPrices[numericPrices.length - 1] ?? 0;

  const historyWindow = numericPrices.length
    ? numericPrices.slice(-7)
    : [effectiveCurrent];

  const averagePrice =
    historyWindow.reduce((sum, val) => sum + val, 0) / historyWindow.length;
  const minPrice = Math.min(...historyWindow);
  const maxPrice = Math.max(...historyWindow);
  const trend =
    historyWindow.length >= 3
      ? historyWindow[historyWindow.length - 1] -
        historyWindow[historyWindow.length - 3]
      : 0;
  const variance =
    historyWindow.length >= 2
      ? historyWindow.reduce((sum, val) => sum + (val - averagePrice) ** 2, 0) /
        historyWindow.length
      : 0;
  const volatility = Math.sqrt(variance);

  const features = [
    percentDiff(effectiveCurrent, averagePrice),
    percentDiff(effectiveCurrent, minPrice),
    percentDiff(effectiveCurrent, maxPrice),
    trend,
    volatility,
  ];

  const weights = loadExportedModelWeights();
  if (weights) {
    const z = features.reduce(
      (acc, feat, idx) => acc + feat * weights.coef[idx],
      weights.intercept
    );
    const probability = (1 / (1 + Math.exp(-z))) * 100;
    return clamp(probability, 5, 95);
  }

  const [priceVsAverage, , , windowTrend, windowVolatility] = features;
  let score = 50.0;
  score -= 0.75 * priceVsAverage;
  score -= 0.3 * windowTrend;
  score += 0.15 * windowVolatility;

  return clamp(score, 5.0, 95.0);
}

// Optional Python ML bridge (falls back seamlessly to pure-JS predictor on environments without Python ML deps)
const runPythonScript = (scriptName, args = []) => {
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(__dirname, "../../python_scripts", scriptName);
    const pythonBin = process.env.PYTHON_BIN || "python3";

    const execute = (binary, allowRetry) => {
      execFile(
        binary,
        [scriptPath, ...args],
        { timeout: 8000 },
        (error, stdout, stderr) => {
          if (error) {
            if (allowRetry && binary === "python3") {
              return execute("python", false);
            }
            return reject(stderr || error.message);
          }
          try {
            resolve(JSON.parse(stdout));
          } catch {
            reject("Failed to parse Python script output");
          }
        }
      );
    };

    execute(pythonBin, true);
  });
};

const buildLiveGraphData = (priceHistory = [], currentPrice) => {
  const graphData = priceHistory.map((entry) => ({
    date: entry.date,
    price: entry.price,
  }));

  const normalizedCurrentPrice = Number(currentPrice);
  if (!Number.isFinite(normalizedCurrentPrice)) {
    return graphData;
  }

  const lastPoint = graphData[graphData.length - 1];
  const nowIso = new Date().toISOString();

  if (!lastPoint) {
    return [{ date: nowIso, price: normalizedCurrentPrice }];
  }

  const lastPointDate = new Date(lastPoint.date);
  const isSameCalendarDay =
    !Number.isNaN(lastPointDate.getTime()) &&
    lastPointDate.toDateString() === new Date().toDateString();

  if (lastPoint.price !== normalizedCurrentPrice || !isSameCalendarDay) {
    graphData.push({
      date: nowIso,
      price: normalizedCurrentPrice,
    });
  }

  return graphData;
};

const buildHistoryResultFromProduct = (product) => {
  const normalizedHistory = (product.priceHistory || [])
    .map((entry) => ({
      date: entry?.date ? new Date(entry.date).toISOString() : null,
      price: Number(entry?.price),
    }))
    .filter((entry) => entry.date && Number.isFinite(entry.price));

  if (!normalizedHistory.length) {
    return null;
  }

  const prices = normalizedHistory.map((entry) => entry.price);
  const highestPrice = Math.max(...prices);
  const lowestPrice = Math.min(...prices);
  const averagePrice =
    prices.reduce((sum, value) => sum + value, 0) / prices.length;

  return {
    history: normalizedHistory,
    highest_price: highestPrice,
    lowest_price: lowestPrice,
    average_price: averagePrice,
    current_price: Number(
      product.price ?? normalizedHistory[normalizedHistory.length - 1].price
    ),
  };
};

const getCachedRecommendation = (productId) => {
  const cached = recommendationCache.get(productId);
  if (!cached) return null;

  if (Date.now() - cached.timestamp > RECOMMENDATION_CACHE_TTL_MS) {
    recommendationCache.delete(productId);
    return null;
  }

  return cached.value;
};

const setCachedRecommendation = (productId, recommendation) => {
  recommendationCache.set(productId, {
    value: recommendation,
    timestamp: Date.now(),
  });
};

const buildRecommendationFromInputs = ({
  dropProbability,
  currentPrice,
  averagePrice,
  minPrice,
  maxPrice,
  historyWindowDays,
}) => {
  const safeDropProbability = Number.isFinite(dropProbability)
    ? clamp(dropProbability, 5, 95)
    : 50;

  const percentBelowAverage = averagePrice
    ? ((averagePrice - currentPrice) / averagePrice) * 100
    : 0;

  let verdict;
  let reason;
  let confidence;

  if (safeDropProbability > 60 && percentBelowAverage > 5) {
    verdict = "Buy Now";
    reason = `Price is ${percentBelowAverage.toFixed(1)}% below ${historyWindowDays}-day average with ${safeDropProbability.toFixed(0)}% drop probability`;
    confidence = "high";
  } else if (safeDropProbability > 40 && percentBelowAverage > 0) {
    verdict = "Good Time";
    reason = `Moderate drop probability (${safeDropProbability.toFixed(0)}%) and price near average`;
    confidence = "medium";
  } else if (safeDropProbability > 20) {
    verdict = "Wait";
    reason = `Lower drop probability (${safeDropProbability.toFixed(0)}%). Check again soon`;
    confidence = "low";
  } else {
    verdict = "Not Ideal";
    reason = `Low drop probability (${safeDropProbability.toFixed(0)}%). Price may stay steady`;
    confidence = "low";
  }

  const roundedDropProbability = Math.round(safeDropProbability);

  return {
    verdict,
    reason,
    mlReason: `${roundedDropProbability}% drop probability`,
    confidence,
    dropProbability: roundedDropProbability,
    fairRange: {
      low: Math.floor(minPrice),
      high: Math.ceil(maxPrice),
    },
    currentPrice: Math.round(currentPrice),
  };
};

const getPersistedRecommendation = (product) => {
  const cachedAnalysis = product.aiCache?.analysis;
  const updatedAtValue = product.aiCache?.cachedAt || product.updatedAt;

  if (
    !updatedAtValue ||
    !cachedAnalysis?.verdict ||
    !Number.isFinite(cachedAnalysis?.dropProbability)
  ) {
    return null;
  }

  const recommendationUpdatedAt = new Date(updatedAtValue).getTime();
  if (!Number.isFinite(recommendationUpdatedAt)) {
    return null;
  }

  const recommendation = {
    verdict: cachedAnalysis.verdict,
    reason:
      cachedAnalysis.mlReason ||
      `${cachedAnalysis.dropProbability}% drop probability`,
    mlReason:
      cachedAnalysis.mlReason ||
      `${cachedAnalysis.dropProbability}% drop probability`,
    confidence: product.aiCache?.confidence || "medium",
    dropProbability: cachedAnalysis.dropProbability,
    fairRange: {
      low: cachedAnalysis.fairRange?.low,
      high: cachedAnalysis.fairRange?.high,
    },
    currentPrice: cachedAnalysis.currentPrice,
  };

  return {
    recommendation,
    isFresh:
      Date.now() - recommendationUpdatedAt < PERSISTED_RECOMMENDATION_TTL_MS,
  };
};

const persistRecommendationToProduct = async (product, recommendation) => {
  const previousCache = product.aiCache || {};

  const nextAiCache = {
    explanation: previousCache.explanation || "",
    confidence:
      previousCache.confidence || recommendation.confidence || "medium",
    cachedAt: previousCache.cachedAt || null,
    analysis: {
      verdict: recommendation.verdict,
      dropProbability: recommendation.dropProbability,
      mlReason: recommendation.mlReason || recommendation.reason,
      fairRange: {
        low: recommendation.fairRange?.low,
        high: recommendation.fairRange?.high,
      },
      currentPrice: recommendation.currentPrice,
    },
  };

  await Product.findByIdAndUpdate(product._id, {
    $set: { aiCache: nextAiCache },
  });
};

const computeRecommendationFromProduct = async (productId, product) => {
  const historyResult = buildHistoryResultFromProduct(product);
  if (!historyResult?.history || historyResult.history.length === 0) {
    throw new ApiError(400, "Insufficient price history for recommendation");
  }

  const currentPrice = Number(
    product.price ??
      historyResult.history[historyResult.history.length - 1].price
  );

  let dropProbability;
  const exportedWeights = loadExportedModelWeights();

  if (exportedWeights || historyResult.history.length < 2) {
    dropProbability = predictDropProbabilityInJs(
      historyResult.history,
      currentPrice
    );
  } else {
    try {
      const dropChanceResult = await runPythonScript(
        "check_price_drop_chance.py",
        [productId]
      );
      const parsed = parseFloat(dropChanceResult?.drop_chance);
      dropProbability = Number.isFinite(parsed)
        ? parsed
        : predictDropProbabilityInJs(historyResult.history, currentPrice);
    } catch {
      dropProbability = predictDropProbabilityInJs(
        historyResult.history,
        currentPrice
      );
    }
  }

  return buildRecommendationFromInputs({
    dropProbability,
    currentPrice,
    averagePrice: historyResult.average_price,
    minPrice: historyResult.lowest_price,
    maxPrice: historyResult.highest_price,
    historyWindowDays: Math.min(90, historyResult.history.length),
  });
};

const refreshRecommendationInBackground = (productId) => {
  if (recommendationRefreshInFlight.has(productId)) {
    return;
  }

  recommendationRefreshInFlight.add(productId);

  setImmediate(async () => {
    try {
      const product = await Product.findById(productId).select(
        "price priceHistory aiCache updatedAt"
      );
      if (!product) {
        return;
      }

      const recommendation = await computeRecommendationFromProduct(
        productId,
        product
      );
      setCachedRecommendation(productId, recommendation);
      await persistRecommendationToProduct(product, recommendation);
    } catch (error) {
      console.error(
        "[PRICE TRACKING] Background recommendation refresh failed:",
        error.message || error
      );
    } finally {
      recommendationRefreshInFlight.delete(productId);
    }
  });
};

// Get price history, graph data, and stats
export const getPriceHistory = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  if (!mongoose.isValidObjectId(productId)) {
    throw new ApiError(400, "Invalid product ID");
  }

  const product = await Product.findById(productId).select(
    "price priceHistory"
  );
  if (!product) {
    throw new ApiError(404, "Product not found");
  }

  const result = buildHistoryResultFromProduct(product);
  if (!result) {
    throw new ApiError(400, "Price history not found for this product");
  }

  result.graphData = buildLiveGraphData(product.priceHistory, product.price);
  result.currentPrice = Number(product.price);

  res
    .status(200)
    .json(new ApiResponse(200, result, "Price history fetched successfully"));
});

// Check price drop chances and build unified recommendation
export const checkPriceDropChance = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  if (!mongoose.isValidObjectId(productId)) {
    throw new ApiError(400, "Invalid product ID");
  }

  const cachedRecommendation = getCachedRecommendation(productId);
  if (cachedRecommendation) {
    return res
      .status(200)
      .json(
        new ApiResponse(
          200,
          cachedRecommendation,
          "Recommendation generated (cache hit)"
        )
      );
  }

  const product = await Product.findById(productId).select(
    "price priceHistory aiCache updatedAt"
  );
  if (!product) {
    throw new ApiError(404, "Product not found");
  }

  const persistedRecommendation = getPersistedRecommendation(product);
  if (persistedRecommendation?.recommendation) {
    setCachedRecommendation(productId, persistedRecommendation.recommendation);

    if (!persistedRecommendation.isFresh) {
      refreshRecommendationInBackground(productId);
      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            persistedRecommendation.recommendation,
            "Recommendation generated (stale cache served, refresh started)"
          )
        );
    }

    return res
      .status(200)
      .json(
        new ApiResponse(
          200,
          persistedRecommendation.recommendation,
          "Recommendation generated (db cache hit)"
        )
      );
  }

  const recommendation = await computeRecommendationFromProduct(
    productId,
    product
  );

  setCachedRecommendation(productId, recommendation);
  await persistRecommendationToProduct(product, recommendation);

  res
    .status(200)
    .json(new ApiResponse(200, recommendation, "Recommendation generated"));
});

// Create price alert
export const createAlert = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  const { userEmail, targetPrice } = req.body || {};

  if (!mongoose.isValidObjectId(productId)) {
    throw new ApiError(400, "Invalid product ID");
  }

  const normalizedEmail =
    typeof userEmail === "string" ? userEmail.trim().toLowerCase() : "";
  const numericTarget = Number(targetPrice);

  if (!normalizedEmail || !Number.isFinite(numericTarget)) {
    throw new ApiError(400, "Email and target price are required");
  }

  if (numericTarget <= 0) {
    throw new ApiError(400, "Target price must be greater than 0");
  }

  const product = await Product.findById(productId).select("price");
  if (!product) {
    throw new ApiError(404, "Product not found");
  }

  if (numericTarget >= Number(product.price)) {
    throw new ApiError(
      400,
      "Target price must be lower than the current product price"
    );
  }

  const existingActiveAlert = await Alert.findOne({
    productId,
    userEmail: normalizedEmail,
    notified: false,
  });
  if (existingActiveAlert) {
    throw new ApiError(
      409,
      "An active alert already exists for this product and email"
    );
  }

  const alert = await Alert.create({
    productId,
    userEmail: normalizedEmail,
    targetPrice: numericTarget,
  });

  res
    .status(201)
    .json(new ApiResponse(201, alert, "Price alert created successfully"));
});

// Get authenticated user's alerts
export const getUserAlerts = asyncHandler(async (req, res) => {
  const requestedEmail =
    typeof req.query?.userEmail === "string" && req.query.userEmail.trim()
      ? req.query.userEmail.trim().toLowerCase()
      : req.user?.email?.toLowerCase();

  if (!requestedEmail) {
    throw new ApiError(400, "Email is required");
  }

  if (
    req.user?.role !== "admin" &&
    req.user?.email?.toLowerCase() !== requestedEmail
  ) {
    throw new ApiError(403, "Access denied");
  }

  const alerts = await Alert.find({ userEmail: requestedEmail }).populate(
    "productId",
    "name price"
  );
  res
    .status(200)
    .json(new ApiResponse(200, alerts, "User alerts fetched successfully"));
});

// Get AI-powered price analysis explanation
export const getAIAnalysis = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  if (!mongoose.isValidObjectId(productId)) {
    throw new ApiError(400, "Invalid product ID");
  }

  const product = await Product.findById(productId).select(
    "name price priceHistory aiCache updatedAt"
  );
  if (!product) {
    throw new ApiError(404, "Product not found");
  }

  const cachedAt = product.aiCache?.cachedAt
    ? new Date(product.aiCache.cachedAt).getTime()
    : null;
  const cachedAnalysis = product.aiCache?.analysis;
  const hasFreshCache = cachedAt && Date.now() - cachedAt < AI_CACHE_TTL_MS;
  const hasCachedExplanation = Boolean(
    product.aiCache?.explanation && product.aiCache.explanation.trim()
  );

  if (
    hasFreshCache &&
    cachedAnalysis &&
    cachedAnalysis.verdict &&
    Number.isFinite(cachedAnalysis.dropProbability) &&
    hasCachedExplanation
  ) {
    const analysis = {
      verdict: cachedAnalysis.verdict,
      dropProbability: cachedAnalysis.dropProbability,
      mlReason: cachedAnalysis.mlReason,
      aiExplanation: product.aiCache.explanation,
      aiConfidence: product.aiCache.confidence,
      fairRange: {
        low: cachedAnalysis.fairRange?.low,
        high: cachedAnalysis.fairRange?.high,
      },
      currentPrice: cachedAnalysis.currentPrice,
    };

    setCachedRecommendation(productId, {
      verdict: analysis.verdict,
      reason:
        analysis.aiExplanation || `${analysis.dropProbability}% drop probability`,
      confidence: analysis.aiConfidence || "medium",
      dropProbability: analysis.dropProbability,
      fairRange: analysis.fairRange,
      currentPrice: analysis.currentPrice,
    });

    return res
      .status(200)
      .json(new ApiResponse(200, analysis, "AI analysis fetched from cache"));
  }

  const historyResult = buildHistoryResultFromProduct(product);
  if (!historyResult?.history || historyResult.history.length === 0) {
    throw new ApiError(400, "Insufficient price history for AI analysis");
  }

  let recommendation = getPersistedRecommendation(product)?.recommendation;
  if (!recommendation) {
    recommendation = await computeRecommendationFromProduct(productId, product);
    setCachedRecommendation(productId, recommendation);
    await persistRecommendationToProduct(product, recommendation);
  }

  const dropProbability = recommendation.dropProbability;
  const currentPrice = recommendation.currentPrice;
  const averagePrice = historyResult.average_price;
  const minPrice = historyResult.lowest_price;
  const maxPrice = historyResult.highest_price;
  const recentPrices = historyResult.history.slice(-7).map((h) => h.price);
  const verdict = recommendation.verdict;

  const aiAnalysis = await generatePriceAnalysis({
    productId,
    productName: product.name,
    currentPrice,
    averagePrice,
    lowestPrice: minPrice,
    highestPrice: maxPrice,
    dropProbability,
    verdict,
    recentPrices,
  });

  const analysis = {
    verdict,
    dropProbability,
    mlReason: recommendation.mlReason || `${dropProbability}% drop probability`,
    aiExplanation:
      aiAnalysis.explanation || "Unable to generate AI analysis at this time.",
    aiConfidence: aiAnalysis.confidence,
    fairRange: {
      low: recommendation.fairRange?.low ?? Math.floor(minPrice),
      high: recommendation.fairRange?.high ?? Math.ceil(maxPrice),
    },
    currentPrice,
  };

  setCachedRecommendation(productId, {
    verdict: analysis.verdict,
    reason: recommendation.reason || analysis.mlReason,
    mlReason: analysis.mlReason,
    confidence: analysis.aiConfidence || "medium",
    dropProbability: analysis.dropProbability,
    fairRange: analysis.fairRange,
    currentPrice: analysis.currentPrice,
  });

  await Product.findByIdAndUpdate(product._id, {
    $set: {
      aiCache: {
        explanation: analysis.aiExplanation,
        confidence: analysis.aiConfidence,
        cachedAt: new Date(),
        analysis: {
          verdict: analysis.verdict,
          dropProbability: analysis.dropProbability,
          mlReason: analysis.mlReason,
          fairRange: analysis.fairRange,
          currentPrice: analysis.currentPrice,
        },
      },
    },
  });

  res
    .status(200)
    .json(new ApiResponse(200, analysis, "AI analysis generated successfully"));
});
