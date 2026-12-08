/** The kinds of resource the sitemap lists in shards. */
export type SitemapType = "COLLECTION" | "PAGE" | "PRODUCT";

export interface SitemapResource {
  handle: string;
  pathname?: string;
  updatedAt: string;
}
