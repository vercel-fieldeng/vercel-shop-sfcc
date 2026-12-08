import type { BrowseFilters, SortValue } from "@/lib/collections/types";
import type { CommerceLocale } from "@/lib/config/types";
import type { Facets } from "@/lib/filters/types";
import type { ProductPage } from "@/lib/product/types";

export type SearchIndexProductsParams = {
  cursor?: string;
  filters?: BrowseFilters;
  limit?: number;
  locale?: CommerceLocale;
  query?: string;
  sort?: SortValue;
};

export type CollectionProductsParams = {
  collection: string;
  cursor?: string;
  filters?: BrowseFilters;
  limit?: number;
  locale?: CommerceLocale;
  sort?: SortValue;
};

export interface CollectionProductsResult extends ProductPage {
  facets: Facets;
}

export interface SearchProductsResult extends ProductPage {
  facets: Facets;
  total: number;
}
