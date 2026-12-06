import { GoogleGenerativeAI } from "@google/generative-ai";

let geminiClient = null;
const PRICE_ANALYSIS_CACHE_TTL = 3600000;
const priceAnalysisCache = new Map();

function getGeminiClient() {
  if (geminiClient) return geminiClient;
  const geminiApiKey = process.env.GEMINI_API_KEY;
  if (!geminiApiKey) return null;
  geminiClient = new GoogleGenerativeAI(geminiApiKey);
  return geminiClient;
}

function buildFallbackExplanation({ verdict, currentPrice, averagePrice }) {
  if (verdict === "Buy Now") {
    return `Price is below average at Rs ${Math.round(currentPrice)}; good entry point based on recent history.`;
  }
  if (verdict === "Good Time") {
    return `Price is near its average (${Math.round(averagePrice)}), so this is a reasonable time to buy.`;
  }
  if (verdict === "Wait") {
    return "Price still has room to dip based on trend; waiting may give a better deal.";
  }
  return "Current price is not attractive versus recent history; wait for a better drop.";
}

export async function generatePriceAnalysis(data) {
  try {
    const {
      productId,
      productName,
      currentPrice,
      averagePrice,
      lowestPrice,
      highestPrice,
      dropProbability,
      verdict,
      recentPrices = [],
    } = data;

    if (productId) {
      const cachedEntry = priceAnalysisCache.get(productId);
      if (
        cachedEntry &&
        Date.now() - cachedEntry.timestamp < PRICE_ANALYSIS_CACHE_TTL
      ) {
        return cachedEntry.result;
      }
    }

    const priceChange =
      recentPrices.length >= 2
        ? recentPrices[recentPrices.length - 1] - recentPrices[0]
        : 0;
    const percentChange = averagePrice ? (priceChange / averagePrice) * 100 : 0;
    const trend =
      priceChange > 0 ? "rising" : priceChange < 0 ? "falling" : "stable";

    const client = getGeminiClient();
    if (!client) {
      throw new Error("GEMINI_API_KEY is missing");
    }

    const analysisContext = `
Product: ${productName}
Current Price: Rs ${currentPrice}
Average Price (90-day): Rs ${averagePrice}
Lowest Price: Rs ${lowestPrice}
Highest Price: Rs ${highestPrice}
Price Trend (last 7 days): ${trend} (${percentChange > 0 ? "+" : ""}${percentChange.toFixed(1)}%)
ML Drop Probability: ${dropProbability}%
ML Verdict: ${verdict}
Savings vs Average: Rs ${(averagePrice - currentPrice).toFixed(0)}
Savings vs Low: Rs ${(lowestPrice - currentPrice).toFixed(0)}
`;

    const prompt = `You are a shopping assistant analyzing product prices. Based on the following data, provide a short, actionable one-sentence explanation of why the user should buy now, wait, or not buy. Be specific about prices and timing. Use an informal, conversational tone.

${analysisContext}

Respond with ONLY a single sentence (no more than 20 words) explaining the buying recommendation. Do not use markdown, bullets, or extra lines.

STRICT RULES:
- Never say "highest price ever" or "lowest price ever"
- Never say "all-time high" or "all-time low"
- Always say "90-day high" or "90-day low" instead
- Never mention specific month names unless provided in data
- Keep response under 20 words
- Be factual, not dramatic`;

    const model = client.getGenerativeModel({
      model: "gemini-2.5-flash",
    });
    const result = await model.generateContent(prompt);
    const response = result.response;
    const explanation = (response.text() || "").replace(/\s+/g, " ").trim();

    if (!explanation) {
      throw new Error("Gemini returned empty explanation");
    }

    const freshResult = {
      success: true,
      explanation,
      confidence: "high",
    };

    if (productId) {
      priceAnalysisCache.set(productId, {
        result: freshResult,
        timestamp: Date.now(),
      });
    }

    return freshResult;
  } catch (error) {
    console.error("[AI ANALYSIS] Error generating analysis:", error.message);

    return {
      success: false,
      explanation: buildFallbackExplanation(data),
      confidence: "low",
      error: error.message,
    };
  }
}
