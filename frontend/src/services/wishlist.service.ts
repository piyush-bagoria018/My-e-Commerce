import { apiRequest } from "@/config/api";
import type { Product } from "@/types/product";

export type Wishlist = {
  _id: string;
  userId: string;
  products: Product[];
  createdAt?: string;
  updatedAt?: string;
};

const WISHLIST_CACHE_TTL_MS = 30 * 1000;

let wishlistCache: { value: Wishlist; fetchedAt: number } | null = null;
let inflightWishlistRequest: Promise<Wishlist> | null = null;

export const clearWishlistCache = () => {
  wishlistCache = null;
  inflightWishlistRequest = null;
};

export async function getWishlist(): Promise<Wishlist> {
  const now = Date.now();

  if (wishlistCache && now - wishlistCache.fetchedAt < WISHLIST_CACHE_TTL_MS) {
    return wishlistCache.value;
  }

  if (inflightWishlistRequest) {
    return inflightWishlistRequest;
  }

  inflightWishlistRequest = apiRequest<Wishlist>("/wishlist")
    .then((wishlist) => {
      wishlistCache = {
        value: wishlist,
        fetchedAt: Date.now(),
      };
      return wishlist;
    })
    .finally(() => {
      inflightWishlistRequest = null;
    });

  return inflightWishlistRequest;
}

export async function addToWishlist(productId: string): Promise<Wishlist> {
  const wishlist = await apiRequest<Wishlist>("/wishlist/add", {
    method: "POST",
    body: { productId },
  });
  clearWishlistCache();
  return wishlist;
}

export async function removeFromWishlist(productId: string): Promise<Wishlist> {
  const wishlist = await apiRequest<Wishlist>("/wishlist/remove", {
    method: "DELETE",
    body: { productId },
  });
  clearWishlistCache();
  return wishlist;
}
