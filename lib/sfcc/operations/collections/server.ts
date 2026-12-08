import type { Collection, CollectionWithThumbnail } from "@/lib/collections/types";
import type { CommerceLocale } from "@/lib/config/types";
import { getSfccConfig, sfccScapiFetch } from "@/lib/sfcc/client/server";
import { getMarketLocale } from "@/lib/sfcc/market";
import { fetchCollectionProductsPage } from "@/lib/sfcc/operations/products/server";
import { toSfccCategoryImage, transformSfccCategory } from "@/lib/sfcc/transforms/collection";
import type { SfccCategory } from "@/lib/sfcc/types";

const ROOT_CATEGORY = "root";

function categoriesPath(id: string): string {
  const { organizationId } = getSfccConfig();
  return `/product/shopper-products/v1/organizations/${organizationId}/categories/${encodeURIComponent(id)}`;
}

export async function fetchCollection({
  handle,
  locale,
}: {
  handle: string;
  locale?: CommerceLocale;
}): Promise<Collection | undefined> {
  // The root holds the catalog together; it is not a collection shoppers browse.
  if (handle === ROOT_CATEGORY) return undefined;
  const category = await sfccScapiFetch<SfccCategory>(categoriesPath(handle), {
    locale: getMarketLocale(locale),
  });
  return category ? transformSfccCategory(category) : undefined;
}

async function fetchRootCategories({
  limit = 250,
  locale,
}: {
  limit?: number;
  locale?: CommerceLocale;
}): Promise<SfccCategory[]> {
  const root = await sfccScapiFetch<SfccCategory>(categoriesPath(ROOT_CATEGORY), {
    levels: "1",
    locale: getMarketLocale(locale),
  });
  return (root?.categories ?? []).slice(0, limit);
}

export async function fetchCollections(
  params: { limit?: number; locale?: CommerceLocale } = {},
): Promise<Collection[]> {
  return (await fetchRootCategories(params)).map(transformSfccCategory);
}

// A listing shows each category under its own thumbnail, or its image when it has no thumbnail: one category read for the whole listing. Only a category with neither borrows its first product's image, which costs a search for that category.
export async function fetchCollectionsListing(
  params: { limit?: number; locale?: CommerceLocale } = {},
): Promise<CollectionWithThumbnail[]> {
  const categories = await fetchRootCategories(params);
  return Promise.all(
    categories.map(async (category) => {
      const collection = transformSfccCategory(category);
      const thumbnail =
        toSfccCategoryImage(category.thumbnail, collection.title) ?? collection.image;
      if (thumbnail) return { ...collection, thumbnail, thumbnailProductId: null };
      const { products } = await fetchCollectionProductsPage({
        collection: collection.handle,
        limit: 1,
        locale: params.locale,
      });
      const first = products[0];
      return {
        ...collection,
        thumbnail: first?.featuredImage ?? null,
        thumbnailProductId: first?.id ?? null,
      };
    }),
  );
}
