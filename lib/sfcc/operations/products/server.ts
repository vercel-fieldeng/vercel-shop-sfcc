import { EMPTY_FILTERS } from "@/lib/collections";
import type { BrowseFilters, SortValue } from "@/lib/collections/types";
import type { CommerceLocale } from "@/lib/config/types";
import type { Facets } from "@/lib/filters/types";
import type { PageInfo } from "@/lib/pagination/types";
import type { ProductCard, ProductDetails, ProductPage } from "@/lib/product/types";
import { getSfccConfig, sfccScapiFetch } from "@/lib/sfcc/client/server";
import { getMarketCurrency, getMarketLocale } from "@/lib/sfcc/market";
import type {
  CollectionProductsParams,
  CollectionProductsResult,
  SearchIndexProductsParams,
  SearchProductsResult,
} from "@/lib/sfcc/operations/products/types";
import { toSfccRefine, transformSfccRefinements } from "@/lib/sfcc/transforms/filters";
import {
  transformSfccProductCard,
  transformSfccProductDetails,
  transformSfccSearchHit,
} from "@/lib/sfcc/transforms/product";
import type {
  SfccProduct,
  SfccProductResult,
  SfccProductSearchResponse,
  SfccRefinement,
} from "@/lib/sfcc/types";

// The storefront's sort values, as the sorting option IDs the search API offers. Best matches is the API's own order, sent as no sort.
const SORT_OPTIONS: Partial<Record<SortValue, string>> = {
  "name-asc": "product-name-ascending",
  "name-desc": "product-name-descending",
  "price-asc": "price-low-to-high",
  "price-desc": "price-high-to-low",
};

// Product search caps a page at 200 hits.
const MAX_SEARCH_LIMIT = 200;

// A product read by ID answers with at most 24 products.
const MAX_PRODUCT_IDS = 24;

// What a product page or card shows. `allImages` adds an image group per color, which the gallery and swatches need; `perPricebook` adds each price book's price, which is how a markdown shows.
const PRODUCT_DISPLAY_PARAMS = {
  allImages: "true",
  expand: "availability,images,prices,variations",
  perPricebook: "true",
};

function productsPath(suffix = ""): string {
  const { organizationId } = getSfccConfig();
  return `/product/shopper-products/v1/organizations/${organizationId}/products${suffix}`;
}

// What a cart or order line shows of its product: the name, the variant's image, and its option labels. A cart line adds each price book's price, for the list price it compares against.
const LINE_PARAMS = {
  cart: { expand: "images,prices,variations", perPricebook: "true" },
  order: { expand: "images,variations" },
};

// The products named, read 24 at a time. One an ID does not name is left out.
async function fetchRawSfccProducts(
  ids: string[],
  params: Record<string, string | undefined>,
): Promise<Map<string, SfccProduct>> {
  const unique = [...new Set(ids)];
  const chunks: string[][] = [];
  for (let start = 0; start < unique.length; start += MAX_PRODUCT_IDS) {
    chunks.push(unique.slice(start, start + MAX_PRODUCT_IDS));
  }
  const results = await Promise.all(
    chunks.map((chunk) =>
      sfccScapiFetch<SfccProductResult>(productsPath(), { ...params, ids: chunk.join(",") }),
    ),
  );
  return new Map(results.flatMap((result) => (result?.data ?? []).map((item) => [item.id, item])));
}

// The products behind a cart's or an order's lines, by product ID. A cart's are priced in the currency named, which is its basket's.
export async function fetchSfccLineProducts(
  ids: string[],
  line: ({ currency?: string; type: "cart" } | { type: "order" }) & { locale?: CommerceLocale },
): Promise<Map<string, SfccProduct>> {
  const locale = getMarketLocale(line.locale);
  return fetchRawSfccProducts(
    ids,
    line.type === "cart"
      ? { ...LINE_PARAMS.cart, currency: line.currency, locale }
      : { ...LINE_PARAMS.order, locale },
  );
}

// Prices are in the market's currency, or the site's default currency when it names none; names and other display texts are in the market's locale.
async function fetchRawSfccProduct(
  id: string,
  locale: CommerceLocale | undefined,
): Promise<SfccProduct | undefined> {
  return sfccScapiFetch<SfccProduct>(productsPath(`/${encodeURIComponent(id)}`), {
    ...PRODUCT_DISPLAY_PARAMS,
    currency: getMarketCurrency(locale),
    locale: getMarketLocale(locale),
  });
}

export async function fetchProduct({
  handle,
  locale,
}: {
  handle: string;
  locale?: CommerceLocale;
}): Promise<ProductDetails | undefined> {
  const raw = await fetchRawSfccProduct(handle, locale);
  return raw ? transformSfccProductDetails(raw) : undefined;
}

// The products named, each under the ID it was asked by, for a caller that needs every variant's price and availability. A variant's ID answers with the variant's own record, whose `parentId` names the product it belongs to.
export async function fetchProductsById({
  ids,
  locale,
}: {
  ids: string[];
  locale?: CommerceLocale;
}): Promise<Map<string, ProductDetails>> {
  const products = await fetchRawSfccProducts(ids, {
    ...PRODUCT_DISPLAY_PARAMS,
    currency: getMarketCurrency(locale),
    locale: getMarketLocale(locale),
  });
  return new Map([...products].map(([id, raw]) => [id, transformSfccProductDetails(raw)]));
}

// The search API pages by offset; the storefront's cursor is that offset as a string.
function parseOffset(cursor: string | undefined): number {
  const offset = cursor === undefined ? 0 : Number(cursor);
  return Number.isSafeInteger(offset) && offset > 0 ? offset : 0;
}

interface ProductSearch extends ProductPage {
  currencyCode?: string;
  /** How many results can be ordered, when the response holds every result and so can tell. */
  orderableCount?: number;
  refinements: SfccRefinement[];
  total: number;
}

async function searchProducts(params: {
  collection?: string;
  cursor?: string;
  filters?: BrowseFilters;
  limit: number;
  locale?: CommerceLocale;
  query?: string;
  sort?: SortValue;
}): Promise<ProductSearch> {
  const { organizationId } = getSfccConfig();
  const offset = parseOffset(params.cursor);
  const limit = Math.min(Math.max(params.limit, 1), MAX_SEARCH_LIMIT);
  const sort = params.sort ? SORT_OPTIONS[params.sort] : undefined;
  const query = params.query?.trim() || undefined;

  const result = await sfccScapiFetch<SfccProductSearchResponse>(
    `/search/shopper-search/v1/organizations/${organizationId}/product-search`,
    {
      // Price refinements are given and applied in the same currency as the prices.
      currency: getMarketCurrency(params.locale),
      limit: String(limit),
      locale: getMarketLocale(params.locale),
      offset: String(offset),
      // Adds each price book's price to a hit, which is how a markdown shows on a card.
      perPricebook: "true",
      // A search term has at least one character; a listing with none sends no `q`.
      q: query,
      refine: toSfccRefine(params.filters ?? EMPTY_FILTERS, {
        collection: params.collection,
        hasQuery: query !== undefined,
      }),
      sort,
    },
  );

  const hits = result?.hits ?? [];
  const total = result?.total ?? hits.length;
  const end = offset + hits.length;
  const pageInfo: PageInfo = {
    endCursor: hits.length > 0 ? String(end) : null,
    hasNextPage: end < total,
    hasPreviousPage: offset > 0,
    startCursor: hits.length > 0 ? String(offset) : null,
  };
  const holdsEveryResult =
    offset === 0 && hits.length === total && hits.every((hit) => hit.orderable !== undefined);
  return {
    currencyCode: hits[0]?.currency,
    ...(holdsEveryResult ? { orderableCount: hits.filter((hit) => hit.orderable).length } : {}),
    pageInfo,
    products: hits.map(transformSfccSearchHit),
    refinements: result?.refinements ?? [],
    total,
  };
}

interface ProductSearchScope {
  collection?: string;
  filters: BrowseFilters;
  locale?: CommerceLocale;
  query?: string;
}

// The search API counts every refinement but stock. The count is the total when the search is already narrowed to orderable products, and is counted from the hits when the response holds every result. Only results that run past one page take a second search, narrowed to orderable products.
async function fetchInStockCount(
  search: ProductSearchScope,
  result: ProductSearch,
): Promise<number> {
  if (search.filters.inStock) return result.total;
  if (result.orderableCount !== undefined) return result.orderableCount;
  const narrowed = await searchProducts({
    ...search,
    filters: { ...search.filters, inStock: true },
    limit: 1,
  });
  return narrowed.total;
}

async function toFacets(search: ProductSearchScope, result: ProductSearch): Promise<Facets> {
  return transformSfccRefinements(result.refinements, {
    activeFilters: search.filters,
    collection: search.collection,
    currencyCode: result.currencyCode,
    inStockCount: await fetchInStockCount(search, result),
  });
}

// One page of products without facets, for fixed grids, Load more, and typeahead.
export async function fetchSearchIndexProducts(
  params: SearchIndexProductsParams,
): Promise<ProductPage> {
  const { pageInfo, products } = await searchProducts({
    cursor: params.cursor,
    filters: params.filters,
    limit: params.limit ?? 50,
    locale: params.locale,
    query: params.query,
    sort: params.sort,
  });
  return { pageInfo, products };
}

// One page of a search with how many products match, and no facets: for a caller that pages through results without filter controls.
export async function fetchSearchResultsPage(
  params: SearchIndexProductsParams,
): Promise<ProductPage & { total: number }> {
  const { pageInfo, products, total } = await searchProducts({
    cursor: params.cursor,
    filters: params.filters,
    limit: params.limit ?? 50,
    locale: params.locale,
    query: params.query,
    sort: params.sort,
  });
  return { pageInfo, products, total };
}

// A search view: one search answers with the page of products, the facets, and the total.
export async function fetchSearchProducts(
  params: SearchIndexProductsParams,
): Promise<SearchProductsResult> {
  const search = {
    filters: params.filters ?? EMPTY_FILTERS,
    locale: params.locale,
    query: params.query,
  };
  const result = await searchProducts({
    ...search,
    cursor: params.cursor,
    limit: params.limit ?? 50,
    sort: params.sort,
  });
  return {
    facets: await toFacets(search, result),
    pageInfo: result.pageInfo,
    products: result.products,
    total: result.total,
  };
}

// How many products the catalog holds.
export async function fetchProductCount(params: { locale?: CommerceLocale } = {}): Promise<number> {
  const { total } = await searchProducts({ limit: 1, locale: params.locale });
  return total;
}

// One page of a collection without its facets, for Load more and thumbnails.
export async function fetchCollectionProductsPage(
  params: CollectionProductsParams,
): Promise<ProductPage> {
  const { pageInfo, products } = await searchProducts({
    collection: params.collection,
    cursor: params.cursor,
    filters: params.filters,
    limit: params.limit ?? 50,
    locale: params.locale,
    sort: params.sort,
  });
  return { pageInfo, products };
}

// A collection view: one search answers with the page of products and the facets.
export async function fetchCollectionProducts(
  params: CollectionProductsParams,
): Promise<CollectionProductsResult> {
  const search = {
    collection: params.collection,
    filters: params.filters ?? EMPTY_FILTERS,
    locale: params.locale,
  };
  const result = await searchProducts({
    ...search,
    cursor: params.cursor,
    limit: params.limit ?? 50,
    sort: params.sort,
  });
  return {
    facets: await toFacets(search, result),
    pageInfo: result.pageInfo,
    products: result.products,
  };
}

// The product names the products to show alongside it; those are then read together for their cards.
export async function fetchProductRecommendations({
  handle,
  limit = 4,
  locale,
}: {
  handle: string;
  limit?: number;
  locale?: CommerceLocale;
}): Promise<ProductCard[]> {
  const product = await sfccScapiFetch<SfccProduct>(
    productsPath(`/${encodeURIComponent(handle)}`),
    { expand: "recommendations", locale: getMarketLocale(locale) },
  );
  const ids = [
    ...new Set(
      (product?.recommendations ?? []).flatMap(({ recommendedItemId }) =>
        recommendedItemId && recommendedItemId !== handle ? [recommendedItemId] : [],
      ),
    ),
  ].slice(0, Math.min(limit, MAX_PRODUCT_IDS));
  if (ids.length === 0) return [];

  const products = await fetchRawSfccProducts(ids, {
    ...PRODUCT_DISPLAY_PARAMS,
    currency: getMarketCurrency(locale),
    locale: getMarketLocale(locale),
  });
  return ids.flatMap((id) => {
    const recommended = products.get(id);
    return recommended ? [transformSfccProductCard(recommended)] : [];
  });
}
