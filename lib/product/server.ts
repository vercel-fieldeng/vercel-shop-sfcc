import { cacheLife, cacheTag } from "next/cache";

import { CACHE_TAGS } from "@/lib/cache-tags";
import type { CommerceLocale } from "@/lib/config/types";
import type { ProductCard, ProductDetails, ProductPage } from "@/lib/product/types";
import {
  fetchProduct,
  fetchProductRecommendations,
  fetchSearchIndexProducts,
} from "@/lib/sfcc/operations/products/server";
import type { SearchIndexProductsParams } from "@/lib/sfcc/operations/products/types";

// Only valid inside a cache directive scope.
export function tagProducts(products: Array<{ id: string }>): void {
  for (const product of products) {
    cacheTag(CACHE_TAGS.product(product.id));
  }
}

export async function getProduct(params: {
  handle: string;
  locale?: CommerceLocale;
}): Promise<ProductDetails | undefined> {
  "use cache: remote";
  cacheTag(CACHE_TAGS.products, CACHE_TAGS.product(params.handle));

  const product = await fetchProduct(params);
  // A product SFCC does not have yet is asked for again within minutes, so it shows once it exists.
  if (product) {
    cacheLife("max");
    tagProducts([product]);
  } else {
    cacheLife("minutes");
  }
  return product;
}

// Paginated browse reads stay uncached in lib/collections/server.ts; this serves fixed grids only.
export async function getSearchIndexProducts(
  params: SearchIndexProductsParams,
): Promise<ProductPage> {
  "use cache: remote";
  cacheLife("max");
  cacheTag(CACHE_TAGS.products, CACHE_TAGS.productsIndex);

  const result = await fetchSearchIndexProducts(params);
  tagProducts(result.products);
  return result;
}

export async function getProductRecommendations(params: {
  handle: string;
  locale?: CommerceLocale;
}): Promise<ProductCard[]> {
  "use cache: remote";
  cacheLife("max");
  cacheTag(CACHE_TAGS.products, CACHE_TAGS.recommendations(params.handle));

  const products = await fetchProductRecommendations({
    handle: params.handle,
    locale: params.locale,
  });
  tagProducts(products);
  return products;
}
