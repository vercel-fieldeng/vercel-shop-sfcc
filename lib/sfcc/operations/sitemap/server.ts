import { fetchCollections } from "@/lib/sfcc/operations/collections/server";
import { fetchPages } from "@/lib/sfcc/operations/content/server";
import { fetchProductCount, fetchSearchIndexProducts } from "@/lib/sfcc/operations/products/server";
import type { SitemapResource, SitemapType } from "@/lib/sitemap/types";

// One sitemap shard per search page, at the search API's largest page size.
const PRODUCTS_PER_SHARD = 200;

// Search hits, categories, and content assets carry no modified date, so entries go out without a lastmod.
function toResource(handle: string): SitemapResource {
  return { handle, updatedAt: "" };
}

export async function fetchSitemapPagesCount(type: SitemapType): Promise<number> {
  if (type === "PRODUCT") {
    return Math.ceil((await fetchProductCount()) / PRODUCTS_PER_SHARD);
  }
  if (type === "COLLECTION") return (await fetchCollections()).length > 0 ? 1 : 0;
  return (await fetchPages()).length > 0 ? 1 : 0;
}

export async function fetchSitemapPage(
  type: SitemapType,
  page: number,
): Promise<{ items: SitemapResource[] }> {
  if (type === "PRODUCT") {
    const { products } = await fetchSearchIndexProducts({
      cursor: String((page - 1) * PRODUCTS_PER_SHARD),
      limit: PRODUCTS_PER_SHARD,
    });
    return { items: products.map((product) => toResource(product.handle)) };
  }
  if (type === "COLLECTION" && page === 1) {
    return { items: (await fetchCollections()).map((collection) => toResource(collection.handle)) };
  }
  if (type === "PAGE" && page === 1) {
    return { items: (await fetchPages()).map((contentPage) => toResource(contentPage.handle)) };
  }
  return { items: [] };
}
