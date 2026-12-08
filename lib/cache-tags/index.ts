// Cached reads and the revalidation route both build tags here, so a revalidation always names a tag reads set.
export const CACHE_TAGS = {
  collection: (handleOrId: string) => `collection-${handleOrId}`,
  collections: "collections",
  collectionsIndex: "collections-index",
  page: (handle: string) => `page-${handle}`,
  pages: "pages",
  policies: "policies",
  product: (handleOrId: string) => `product-${handleOrId}`,
  products: "products",
  productsIndex: "products-index",
  recommendations: (handle: string) => `recommendations-${handle}`,
} as const;
