import { apiRequest } from "@/config/api";
import type { PriceHistory, PriceRecommendation } from "@/types/price-tracking";

export type PriceTrackingAIAnalysis = {
	verdict: string;
	dropProbability: number;
	mlReason: string;
	aiExplanation: string;
	aiConfidence: string;
	fairRange: { low: number; high: number };
	currentPrice: number;
};

type CacheEntry<T> = {
	value: T;
	fetchedAt: number;
};

const CORE_CACHE_TTL_MS = 10 * 60 * 1000;
const AI_CACHE_TTL_MS = 60 * 60 * 1000;

const recommendationCache = new Map<string, CacheEntry<PriceRecommendation>>();
const historyCache = new Map<string, CacheEntry<PriceHistory>>();
const aiCache = new Map<string, CacheEntry<PriceTrackingAIAnalysis>>();

const recommendationInflight = new Map<string, Promise<PriceRecommendation>>();
const historyInflight = new Map<string, Promise<PriceHistory>>();
const aiInflight = new Map<string, Promise<PriceTrackingAIAnalysis>>();

function getCachedValue<T>(cache: Map<string, CacheEntry<T>>, productId: string, ttlMs: number) {
	const cachedEntry = cache.get(productId);
	if (!cachedEntry) return null;

	if (Date.now() - cachedEntry.fetchedAt > ttlMs) {
		cache.delete(productId);
		return null;
	}

	return cachedEntry.value;
}

function setCachedValue<T>(cache: Map<string, CacheEntry<T>>, productId: string, value: T) {
	cache.set(productId, {
		value,
		fetchedAt: Date.now(),
	});
}

function getCachedRequest<T>(params: {
	productId: string;
	cache: Map<string, CacheEntry<T>>;
	inflight: Map<string, Promise<T>>;
	ttlMs: number;
	fetcher: () => Promise<T>;
}) {
	const cachedValue = getCachedValue(params.cache, params.productId, params.ttlMs);
	if (cachedValue) {
		return Promise.resolve(cachedValue);
	}

	const existingInflight = params.inflight.get(params.productId);
	if (existingInflight) {
		return existingInflight;
	}

	const request = params.fetcher()
		.then((value) => {
			setCachedValue(params.cache, params.productId, value);
			return value;
		})
		.finally(() => {
			params.inflight.delete(params.productId);
		});

	params.inflight.set(params.productId, request);
	return request;
}

export function getPriceRecommendation(productId: string): Promise<PriceRecommendation> {
	return getCachedRequest({
		productId,
		cache: recommendationCache,
	inflight: recommendationInflight,
		ttlMs: CORE_CACHE_TTL_MS,
		fetcher: () => apiRequest<PriceRecommendation>(`/price-tracking/${productId}/drop-chance`),
	});
}

export function getPriceHistory(productId: string): Promise<PriceHistory> {
	return getCachedRequest({
		productId,
		cache: historyCache,
		inflight: historyInflight,
		ttlMs: CORE_CACHE_TTL_MS,
		fetcher: () => apiRequest<PriceHistory>(`/price-tracking/${productId}/history`),
	});
}

export async function createPriceAlert(data: {
	productId: string;
	userEmail: string;
	targetPrice: number;
}): Promise<{ _id: string; productId: string; userEmail: string; targetPrice: number }> {
	return apiRequest(
		`/price-tracking/${data.productId}/create-alert`,
		{
			method: 'POST',
			body: {
				userEmail: data.userEmail,
				targetPrice: data.targetPrice,
			},
		}
	);
}

export function getAIAnalysis(productId: string): Promise<PriceTrackingAIAnalysis> {
	return getCachedRequest({
		productId,
		cache: aiCache,
		inflight: aiInflight,
		ttlMs: AI_CACHE_TTL_MS,
		fetcher: () => apiRequest<PriceTrackingAIAnalysis>(`/price-tracking/${productId}/ai-analysis`),
	});
}

export async function prefetchPriceTracking(productId: string) {
	const [recommendationResult, historyResult, aiResult] = await Promise.allSettled([
		getPriceRecommendation(productId),
		getPriceHistory(productId),
		getAIAnalysis(productId),
	]);

	return {
		recommendation: recommendationResult.status === "fulfilled" ? recommendationResult.value : null,
		history: historyResult.status === "fulfilled" ? historyResult.value : null,
		aiAnalysis: aiResult.status === "fulfilled" ? aiResult.value : null,
	};
}
