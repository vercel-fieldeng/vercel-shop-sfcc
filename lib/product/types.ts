import type { Image, Video } from "@/lib/media/types";
import type { Money } from "@/lib/money/types";
import type { PageInfo } from "@/lib/pagination/types";
import type { SEO } from "@/lib/seo/types";

/** The chosen value ID of each option, by option ID: `{ color: "yellow", size: "xs" }`. Product URLs carry it as query parameters. */
export type ProductSelection = Record<string, string>;

interface OptionValueState {
  /** Something with this value, and the options chosen before it, can be ordered. */
  available: boolean;
  /** The product has a variant with this value and the options chosen before it. */
  exists: boolean;
  href: string;
  id: string;
  image?: string;
  name: string;
  selected: boolean;
  swatch?: OptionValueSwatch;
}

export interface OptionGroupState {
  id: string;
  name: string;
  values: OptionValueState[];
}

export interface ProductCard {
  availableForSale: boolean;
  compareAtPrice?: Money;
  /** The variant the card links to, when the product was read with its variants. */
  defaultSelection?: ProductSelection;
  featuredImage: Image | null;
  handle: string;
  id: string;
  maxPrice: Money;
  price: Money;
  title: string;
  vendor?: string;
}

/** What a variant picker needs on the client: the options, every variant, and where to start. */
export interface ProductSelectionData {
  defaultSelection: ProductSelection;
  handle: string;
  options: ProductOption[];
  title: string;
  variants: ProductVariant[];
}

export interface QuickShopProduct extends ProductSelectionData {
  availableForSale: boolean;
  hasOptions: boolean;
  image: string | null;
}

export interface RecentlyViewedProduct {
  featuredImage: Image | null;
  handle: string;
  id: string;
  price: Money;
  title: string;
}

export interface ProductPage {
  pageInfo: PageInfo;
  products: ProductCard[];
}

export interface ProductDetails extends ProductCard {
  allVariantsInStock: boolean;
  category?: Category | null;
  compareAtPriceRange?: {
    maxVariantPrice: Money;
    minVariantPrice: Money;
  };
  currencyCode: string;
  defaultSelection: ProductSelection;
  /** The first variant that can be ordered, or the first variant when none can. */
  defaultVariant?: ProductVariant;
  description: string;
  descriptionHtml: string;
  hasUniformPricing: boolean;
  images: Image[];
  options: ProductOption[];
  /** The ID of the product this record is a variant of, when it was read by a variant's ID. */
  parentId?: string;
  priceRange: {
    maxVariantPrice: Money;
    minVariantPrice: Money;
  };
  /** Present when the commerce backend rates the product. */
  rating?: ProductRating;
  seo: SEO;
  updatedAt: string;
  /** Every variant of the product; one entry, the product itself, when it has no options. */
  variants: ProductVariant[];
  videos: Video[];
}

export interface ProductRating {
  count: number;
  /** Out of five. */
  value: number;
}

export interface ProductVariant {
  availableForSale: boolean;
  compareAtPrice?: Money;
  /** The SFCC product ID a basket line is added with. */
  id: string;
  image: Image | null;
  price: Money;
  /** The variant's option values with their display names, in option order. */
  selectedOptions: SelectedOption[];
  /** The option value IDs that identify the variant. */
  selection: ProductSelection;
  title: string;
}

export interface ProductOption {
  /** The SFCC variation attribute ID, such as `color`; the query parameter a product URL carries the option in. */
  id: string;
  name: string;
  values: OptionValue[];
}

export interface OptionValueSwatch {
  color?: string;
  image?: string;
}

export interface OptionValue {
  /** The SFCC variation value, such as `yellow`. */
  id: string;
  image?: string;
  name: string;
  swatch?: OptionValueSwatch;
}

export interface SelectedOption {
  name: string;
  value: string;
}

export interface Category {
  ancestors: Category[];
  id: string;
  name: string;
}
