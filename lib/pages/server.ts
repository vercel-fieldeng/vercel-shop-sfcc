import { cacheLife, cacheTag } from "next/cache";

import { CACHE_TAGS } from "@/lib/cache-tags";
import type { CommerceLocale } from "@/lib/config/types";
import type { ContentPage } from "@/lib/pages/types";
import { fetchPage, fetchPages } from "@/lib/sfcc/operations/content/server";

export async function getPage(params: {
  handle: string;
  locale?: CommerceLocale;
}): Promise<ContentPage | undefined> {
  "use cache: remote";
  cacheTag(CACHE_TAGS.pages, CACHE_TAGS.page(params.handle));

  const page = await fetchPage(params);
  // A page SFCC does not have yet is asked for again within minutes, so it shows once it exists.
  if (page) cacheLife("max");
  else cacheLife("minutes");
  return page;
}

export async function getPages(params: { locale?: CommerceLocale } = {}): Promise<ContentPage[]> {
  "use cache: remote";
  cacheTag(CACHE_TAGS.pages);

  // SFCC content does not vary by locale; the argument keeps a localized installation's cache key apart.
  const pages = await fetchPages(params);
  // An empty folder is asked for again within minutes, so its pages show once they exist.
  if (pages.length > 0) cacheLife("max");
  else cacheLife("minutes");
  return pages;
}
