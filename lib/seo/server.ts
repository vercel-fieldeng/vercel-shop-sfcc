import { cacheLife, cacheTag } from "next/cache";

import { CACHE_TAGS } from "@/lib/cache-tags";
import { fetchSitemapPage, fetchSitemapPagesCount } from "@/lib/sfcc/operations/sitemap/server";
import type { SitemapResource, SitemapType } from "@/lib/sitemap/types";

function sitemapCacheTags(type: SitemapType): string[] {
  if (type === "COLLECTION") return [CACHE_TAGS.collections, CACHE_TAGS.collectionsIndex];
  return type === "PAGE" ? [CACHE_TAGS.pages] : [CACHE_TAGS.products, CACHE_TAGS.productsIndex];
}

function tagSitemapResources(type: SitemapType, resources: SitemapResource[]): void {
  if (type === "PAGE") return;
  const tag = type === "COLLECTION" ? CACHE_TAGS.collection : CACHE_TAGS.product;
  for (const resource of resources) {
    cacheTag(tag(resource.handle));
  }
}

export async function getSitemapPagesCount(type: SitemapType): Promise<number> {
  "use cache: remote";
  cacheLife("max");
  cacheTag(...sitemapCacheTags(type));

  return fetchSitemapPagesCount(type);
}

export async function getSitemapPage(
  type: SitemapType,
  page: number,
): Promise<{ items: SitemapResource[] }> {
  "use cache: remote";
  cacheLife("max");
  cacheTag(...sitemapCacheTags(type));

  const result = await fetchSitemapPage(type, page);
  tagSitemapResources(type, result.items);
  return result;
}
