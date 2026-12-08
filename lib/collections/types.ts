import type { SORT_VALUES } from "@/lib/collections";
import type { Facets } from "@/lib/filters/types";
import type { Image } from "@/lib/media/types";
import type { ProductPage } from "@/lib/product/types";
import type { SEO } from "@/lib/seo/types";

export interface PriceFilter {
  max?: number;
  min?: number;
}

// The filters a browse URL carries, by the query parameter each one travels in.
export interface BrowseFilters {
  /** `category`: one category ID. Inside a collection the category is the collection's own. */
  category?: string;
  /** `color`: color values, comma-separated. */
  color: string[];
  /** `instock=1`: only products with something to order. */
  inStock: boolean;
  /** `price`: `min-max`, either bound optional. */
  price?: PriceFilter;
  /** `size`: size values, comma-separated. */
  size: string[];
}

/** The query parameter a listed filter value toggles. Price is a range, set through its own control. */
export type FilterKey = "category" | "color" | "instock" | "size";

export interface BrowseParams {
  filters: BrowseFilters;
  sort: SortValue;
}

export interface BrowseState extends BrowseParams {
  /** The canonical query string of this state, which the results it produced are labeled with. */
  dataSearch: string;
}

// A collection page and the search page run the same product search, scoped differently.
export type BrowseSource =
  | { collection: string; type: "collection" }
  | { query?: string; type: "search" };

export interface BrowseResults extends ProductPage {
  dataSearch: string;
  facets: Facets;
  source: BrowseSource;
  total?: number;
}

export interface Collection {
  description: string;
  handle: string;
  id?: string;
  image?: Image | null;
  path: string;
  seo: SEO;
  title: string;
  updatedAt?: string;
}

export interface CollectionWithThumbnail extends Collection {
  thumbnail: Image | null;
  thumbnailProductId: string | null;
}

export type SortValue = (typeof SORT_VALUES)[number];
