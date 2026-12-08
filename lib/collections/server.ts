import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";

import { CACHE_TAGS } from "@/lib/cache-tags";
import { describeCollection, PRODUCTS_PER_PAGE, resolveBrowseParams } from "@/lib/collections";
import type {
  BrowseResults,
  BrowseState,
  Collection,
  CollectionWithThumbnail,
} from "@/lib/collections/types";
import { shopConfig } from "@/lib/config";
import type { CommerceLocale } from "@/lib/config/types";
import { tagProducts } from "@/lib/product/server";
import { buildAlternates, buildOpenGraph, MISSING_RECORD_METADATA } from "@/lib/seo";
import {
  fetchCollection,
  fetchCollections,
  fetchCollectionsListing,
} from "@/lib/sfcc/operations/collections/server";
import {
  fetchCollectionProducts,
  fetchSearchProducts,
} from "@/lib/sfcc/operations/products/server";

// /collections/all is a local virtual collection: every product, with no category behind it.
export const ALL_PRODUCTS_HANDLE = "all";

// A category's ID is its handle, so one tag covers both.
function tagCollections(collections: Array<{ handle: string }>): void {
  for (const collection of collections) {
    cacheTag(CACHE_TAGS.collection(collection.handle));
  }
}

export async function getCollections(
  params: { limit?: number; locale?: CommerceLocale } = {},
): Promise<Collection[]> {
  "use cache: remote";
  cacheTag(CACHE_TAGS.collections, CACHE_TAGS.collectionsIndex);

  const collections = await fetchCollections(params);
  // No categories means the catalog root was not there to read; it is asked for again within minutes.
  if (collections.length > 0) cacheLife("max");
  else cacheLife("minutes");
  tagCollections(collections);
  return collections;
}

export async function getCollection(params: {
  handle: string;
  locale?: CommerceLocale;
}): Promise<Collection | undefined> {
  "use cache: remote";
  cacheTag(CACHE_TAGS.collections, CACHE_TAGS.collection(params.handle));

  const collection = await fetchCollection(params);
  // A category SFCC does not have yet is asked for again within minutes, so it shows once it exists.
  if (collection) {
    cacheLife("max");
    tagCollections([collection]);
  } else {
    cacheLife("minutes");
  }
  return collection;
}

export async function getCollectionsListing(
  params: { limit?: number; locale?: CommerceLocale } = {},
): Promise<CollectionWithThumbnail[]> {
  "use cache: remote";
  cacheTag(CACHE_TAGS.collections, CACHE_TAGS.collectionsIndex);

  const collections = await fetchCollectionsListing(params);
  if (collections.length > 0) cacheLife("max");
  else cacheLife("minutes");
  tagCollections(collections);
  // A category with no image of its own shows a product's, so that product's updates must refresh the listing.
  tagProducts(
    collections.flatMap((collection) =>
      collection.thumbnailProductId ? [{ id: collection.thumbnailProductId }] : [],
    ),
  );
  return collections;
}

export async function readBrowseState(
  searchParamsPromise: Promise<Record<string, string | string[] | undefined>>,
): Promise<BrowseState> {
  return resolveBrowseParams(recordToSearchParams(await searchParamsPromise));
}

function recordToSearchParams(
  record: Record<string, string | string[] | undefined>,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(record)) {
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else if (value !== undefined) {
      params.set(key, value);
    }
  }
  return params;
}

// The default view, unfiltered and in its default sort. It refreshes when its collection or the product index is revalidated, and Load more's product dedupe absorbs offset drift.
export async function getCollectionResults(params: {
  handle: string;
  locale?: CommerceLocale;
}): Promise<BrowseResults> {
  "use cache: remote";
  cacheLife("max");
  cacheTag(CACHE_TAGS.collections, CACHE_TAGS.collection(params.handle), CACHE_TAGS.productsIndex);

  const { facets, pageInfo, products } = await fetchCollectionProducts({
    collection: params.handle,
    limit: PRODUCTS_PER_PAGE,
    locale: params.locale,
  });
  tagProducts(products);
  return {
    dataSearch: "",
    facets,
    pageInfo,
    products,
    source: { collection: params.handle, type: "collection" },
  };
}

export async function getAllProductsResults(
  params: { locale?: CommerceLocale } = {},
): Promise<BrowseResults> {
  "use cache: remote";
  cacheLife("max");
  cacheTag(CACHE_TAGS.productsIndex);

  const { facets, pageInfo, products, total } = await fetchSearchProducts({
    limit: PRODUCTS_PER_PAGE,
    locale: params.locale,
  });
  tagProducts(products);
  return { dataSearch: "", facets, pageInfo, products, source: { type: "search" }, total };
}

// Filtered and sorted views stay live; a cache entry per combination would rarely be reused.
export async function fetchCollectionResults({
  handle,
  statePromise,
}: {
  handle: string;
  statePromise: Promise<BrowseState>;
}): Promise<BrowseResults> {
  const { dataSearch, filters, sort } = await statePromise;
  const { facets, pageInfo, products } = await fetchCollectionProducts({
    collection: handle,
    filters,
    limit: PRODUCTS_PER_PAGE,
    sort,
  });
  return {
    dataSearch,
    facets,
    pageInfo,
    products,
    source: { collection: handle, type: "collection" },
  };
}

export async function getAllProductsCollection(): Promise<Collection> {
  const title = "Products";
  const description = "";
  return {
    description,
    handle: ALL_PRODUCTS_HANDLE,
    image: null,
    path: `/collections/${ALL_PRODUCTS_HANDLE}`,
    seo: {
      description: `Browse every product at ${shopConfig.site.name}: compare prices and check availability.`,
      title,
    },
    title,
  };
}

function browseMetadata(
  handle: string,
  title: string,
  description: string,
  image?: Collection["image"],
): Metadata {
  const url = `/collections/${handle}`;
  return {
    alternates: buildAlternates({ pathname: url }),
    description,
    openGraph: buildOpenGraph({
      description,
      ...(image ? { images: [{ alt: image.altText, url: image.url }] } : {}),
      title,
      type: "website",
      url,
    }),
    title,
    twitter: {
      card: "summary_large_image",
      description,
      images: [image?.url ?? "/og-default.png"],
      title,
    },
  };
}

export async function getCollectionMetadata(handle: string): Promise<Metadata> {
  const collection = await getCollection({ handle });
  if (!collection) return MISSING_RECORD_METADATA;
  return browseMetadata(
    collection.handle,
    collection.seo.title,
    describeCollection(collection),
    collection.image,
  );
}

export async function getAllProductsMetadata(): Promise<Metadata> {
  return browseMetadata(
    ALL_PRODUCTS_HANDLE,
    "Products",
    describeCollection(await getAllProductsCollection()),
  );
}
