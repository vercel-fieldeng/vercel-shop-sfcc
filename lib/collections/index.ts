import type {
  BrowseFilters,
  BrowseParams,
  BrowseState,
  Collection,
  FilterKey,
  PriceFilter,
  SortValue,
} from "@/lib/collections/types";
import { shopConfig } from "@/lib/config";
import { summarizeText } from "@/lib/content";

export const PRODUCTS_PER_PAGE = 40;

export function describeCollection(collection: Collection): string {
  return (
    summarizeText(collection.seo.description) ||
    summarizeText(collection.description) ||
    `Shop ${collection.title} at ${shopConfig.site.name}: browse products, compare prices, and check availability.`
  );
}

// `sort` values a browse URL can carry; "best-matches" is the search API's own order and is left out of the URL.
export const SORT_VALUES = [
  "best-matches",
  "name-asc",
  "name-desc",
  "price-asc",
  "price-desc",
] as const;

export const DEFAULT_SORT: SortValue = "best-matches";

// Search sorts the same ways a collection does.
export const SEARCH_SORT_EXCLUDE: SortValue[] = [];

// The query parameters a browse URL owns, in the order a canonical URL lists them. Any other parameter, such as a search term, passes through untouched.
export const BROWSE_PARAMS = ["category", "color", "size", "price", "instock", "sort"] as const;

// `,` separates the values of one parameter, and `|` separates them again in the search API's `refine`, so a value holding either cannot be carried.
function parseList(value: string | null): string[] {
  if (!value) return [];
  const values = value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item && !item.includes("|"));
  return [...new Set(values)];
}

function parseBound(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const bound = Number(value);
  return Number.isFinite(bound) && bound >= 0 ? bound : undefined;
}

// `50-100`, `50-` (and up), or `-100` (up to).
function parsePrice(value: string | null): PriceFilter | undefined {
  const match = /^(\d+(?:\.\d+)?)?-(\d+(?:\.\d+)?)?$/.exec(value?.trim() ?? "");
  if (!match) return undefined;
  const min = parseBound(match[1]);
  const max = parseBound(match[2]);
  if (min === undefined && max === undefined) return undefined;
  return { ...(max !== undefined ? { max } : {}), ...(min !== undefined ? { min } : {}) };
}

function serializePrice(price: PriceFilter): string {
  return `${price.min ?? ""}-${price.max ?? ""}`;
}

function isSortValue(value: string | null): value is SortValue {
  return SORT_VALUES.some((candidate) => candidate === value);
}

export const EMPTY_FILTERS: BrowseFilters = { color: [], inStock: false, size: [] };

export function parseBrowseParams(search: string | URLSearchParams): BrowseParams {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  const category = params.get("category")?.trim();
  const price = parsePrice(params.get("price"));
  const sort = params.get("sort");
  return {
    filters: {
      ...(category && !category.includes("|") ? { category } : {}),
      color: parseList(params.get("color")),
      inStock: params.get("instock") === "1",
      ...(price ? { price } : {}),
      size: parseList(params.get("size")),
    },
    sort: isSortValue(sort) ? sort : DEFAULT_SORT,
  };
}

// The query string of a browse state, written over `base`: parameters of `base` a browse URL does not own are kept. Commas stay literal, so a URL reads `color=black,blue`.
export function serializeBrowseParams(
  { filters, sort }: BrowseParams,
  base?: URLSearchParams,
): string {
  const params = new URLSearchParams(base);
  for (const key of BROWSE_PARAMS) params.delete(key);
  if (filters.category) params.set("category", filters.category);
  if (filters.color.length > 0) params.set("color", filters.color.join(","));
  if (filters.size.length > 0) params.set("size", filters.size.join(","));
  if (filters.price) params.set("price", serializePrice(filters.price));
  if (filters.inStock) params.set("instock", "1");
  if (sort !== DEFAULT_SORT) params.set("sort", sort);
  return params.toString().replaceAll("%2C", ",");
}

// The canonical query string of a browse state; empty for the unfiltered default view.
export function getBrowseSearch(params: BrowseParams): string {
  return serializeBrowseParams(params);
}

export function resolveBrowseParams(search: string | URLSearchParams): BrowseState {
  const params = parseBrowseParams(search);
  return { ...params, dataSearch: getBrowseSearch(params) };
}

export function isFilterValueActive(
  filters: BrowseFilters,
  key: FilterKey,
  value: string,
): boolean {
  switch (key) {
    case "category":
      return filters.category === value;
    case "color":
    case "size":
      return filters[key].includes(value);
    case "instock":
      return filters.inStock;
  }
}

// Color and size hold every selected value; a category replaces the one before it.
export function toggleFilterValue(
  filters: BrowseFilters,
  key: FilterKey,
  value: string,
): BrowseFilters {
  switch (key) {
    case "category": {
      const { category, ...rest } = filters;
      return category === value ? rest : { ...rest, category: value };
    }
    case "color":
    case "size": {
      const values = filters[key];
      return {
        ...filters,
        [key]: values.includes(value)
          ? values.filter((current) => current !== value)
          : [...values, value],
      };
    }
    case "instock":
      return { ...filters, inStock: !filters.inStock };
  }
}

export function setPriceFilter(
  filters: BrowseFilters,
  price: PriceFilter | undefined,
): BrowseFilters {
  const { price: _current, ...rest } = filters;
  return price && (price.min !== undefined || price.max !== undefined) ? { ...rest, price } : rest;
}

export function countActiveFilters(filters: BrowseFilters): number {
  return (
    (filters.category ? 1 : 0) +
    filters.color.length +
    filters.size.length +
    (filters.price ? 1 : 0) +
    (filters.inStock ? 1 : 0)
  );
}
