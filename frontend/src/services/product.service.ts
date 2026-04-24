import { apiRequest } from "@/config/api";
import type { Product } from "@/types/product";

const PRODUCTS_CACHE_TTL_MS = 60 * 1000;

let productsCache: { value: Product[]; fetchedAt: number } | null = null;
let inflightProductsRequest: Promise<Product[]> | null = null;

export async function getAllProducts(): Promise<Product[]> {
	const now = Date.now();

	if (productsCache && now - productsCache.fetchedAt < PRODUCTS_CACHE_TTL_MS) {
		return productsCache.value;
	}

	if (inflightProductsRequest) {
		return inflightProductsRequest;
	}

	inflightProductsRequest = apiRequest<Product[]>("/products/all")
		.then((products) => {
			productsCache = {
				value: products,
				fetchedAt: Date.now(),
			};
			return products;
		})
		.finally(() => {
			inflightProductsRequest = null;
		});

	return inflightProductsRequest;
}

export async function getProductById(productId: string): Promise<Product> {
	return apiRequest<Product>(`/products/${productId}`);
}