/** The UCP capabilities the storefront implements. */
export type UcpCapabilityName =
  | "dev.ucp.common.ask"
  | "dev.ucp.shopping.cart"
  | "dev.ucp.shopping.catalog.lookup"
  | "dev.ucp.shopping.catalog.search"
  | "dev.ucp.shopping.checkout"
  | "dev.ucp.shopping.discount";

/** The `ucp` member every response carries: the version the request was processed at and the capabilities active for it. A checkout's also carries the payment handler registry, which is empty here. */
export interface UcpEnvelope {
  capabilities?: Record<string, Array<{ version: string }>>;
  payment_handlers?: Record<string, never>;
  status?: "error" | "success";
  version: string;
}

export type UcpMessage =
  | {
      code: string;
      content: string;
      path?: string;
      severity: "recoverable" | "requires_buyer_input" | "requires_buyer_review" | "unrecoverable";
      type: "error";
    }
  | { code: string; content: string; path?: string; type: "info" | "warning" };

/** What a tool answers when no resource can be returned. */
export interface UcpErrorResponse {
  continue_url?: string;
  messages: UcpMessage[];
  ucp: UcpEnvelope & { status: "error" };
}

/** An amount in the currency's ISO 4217 minor unit. */
export interface UcpPrice {
  amount: number;
  currency: string;
}

export interface UcpPriceRange {
  max: UcpPrice;
  min: UcpPrice;
}

export interface UcpDescription {
  html?: string;
  plain: string;
}

export interface UcpMedia {
  alt_text?: string;
  height?: number;
  type: "image";
  url: string;
  width?: number;
}

export interface UcpSelectedOption {
  id?: string;
  label: string;
  name: string;
}

export interface UcpOptionValue {
  available?: boolean;
  exists?: boolean;
  id: string;
  label: string;
}

export interface UcpProductOption {
  name: string;
  values: UcpOptionValue[];
}

export interface UcpVariant {
  availability: { available: boolean; status: "in_stock" | "out_of_stock" };
  description: UcpDescription;
  id: string;
  /** Lookup responses only: the request identifiers that resolved to this variant. */
  inputs?: Array<{ id: string; match: "exact" | "featured" }>;
  list_price?: UcpPrice;
  media?: UcpMedia[];
  options?: UcpSelectedOption[];
  price: UcpPrice;
  title: string;
  url: string;
}

export interface UcpProduct {
  categories?: Array<{ taxonomy: "merchant"; value: string }>;
  description: UcpDescription;
  handle: string;
  id: string;
  list_price_range?: UcpPriceRange;
  media?: UcpMedia[];
  options?: UcpProductOption[];
  price_range: UcpPriceRange;
  rating?: { count: number; scale_max: number; value: number };
  /** `get_product` only: the selections the returned variants and the option signals are relative to. */
  selected?: UcpSelectedOption[];
  title: string;
  url: string;
  variants: UcpVariant[];
}

export interface UcpPagination {
  cursor?: string;
  has_next_page: boolean;
  total_count?: number;
}

export interface UcpLink {
  title: string;
  type: string;
  url: string;
}

/** The buyer hints a request may carry. Every field is optional and provisional. */
export interface UcpContext {
  address_country?: string;
  currency?: string;
  language?: string;
}

/** One entry of a cost breakdown, in minor units. Discounts are negative. */
export interface UcpTotal {
  amount: number;
  display_text?: string;
  type: string;
}

export interface UcpLineItem {
  /** The SFCC basket item ID. */
  id: string;
  item: {
    /** The SFCC product ID of the variant in the line. */
    id: string;
    /** What one unit costs, in minor units. */
    price: number;
    title: string;
  };
  quantity: number;
  totals: UcpTotal[];
}

export interface UcpAppliedDiscount {
  allocations?: Array<{ amount: number; path: string }>;
  /** What the discount takes off, as a positive amount in minor units. */
  amount: number;
  automatic?: boolean;
  code?: string;
  title: string;
}

export interface UcpDiscounts {
  applied: UcpAppliedDiscount[];
  codes: string[];
}
