import type { FilterKey } from "@/lib/collections/types";
import type { OptionValueSwatch } from "@/lib/product/types";

export type FilterPresentation = "image" | "swatch" | "text";

export type FilterType = "boolean" | "list" | "price";

export interface FilterValue {
  count: number;
  id: string;
  label: string;
  swatch?: OptionValueSwatch;
  value: string;
}

export interface Facets {
  filters: Filter[];
  priceRange?: PriceRange;
}

export interface Filter {
  id: string;
  label: string;
  paramKey: FilterKey;
  presentation?: FilterPresentation;
  type: FilterType;
  values: FilterValue[];
}

export interface PriceRange {
  currencyCode?: string;
  max?: number;
  min?: number;
}

export interface ActiveFilterBadge {
  filterLabel: string;
  label: string;
  paramKey: FilterKey;
  value: string;
}
