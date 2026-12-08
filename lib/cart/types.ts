import type { Image } from "@/lib/media/types";
import type { Money } from "@/lib/money/types";
import type { ProductSelection, SelectedOption } from "@/lib/product/types";

/** One line of an SFCC basket, with what the cart shows for it. */
export interface CartLine {
  /** The basket item ID; names the line in an update or removal. */
  id: string;
  image: Image | null;
  /** What one unit lists for, when that is above `unitPrice`. */
  listPrice: Money | null;
  /** The variant's option values with their display names. */
  options: SelectedOption[];
  /** The master product's ID, which is its product page's handle. */
  productHandle: string;
  /** The SFCC product ID of the variant in the line. */
  productId: string;
  quantity: number;
  /** The variant's option value IDs, as a product URL carries them. */
  selection: ProductSelection;
  /** The line before coupon discounts. */
  subtotal: Money;
  title: string;
  /** The line after its own discounts and its share of the order's. */
  total: Money;
  unitPrice: Money;
}

export interface CartCoupon {
  /** False when the code is on the basket but discounts nothing in it. */
  applied: boolean;
  code: string;
  /** What SFCC calls the discount, in the locale the basket was read in; null when the code discounts nothing. */
  label: string | null;
}

/** An SFCC basket as the cart shows it. Totals are for products only; shipping and tax are settled at checkout. */
export interface Cart {
  coupons: CartCoupon[];
  currencyCode: string;
  /** The basket ID; empty when the shopper has no basket yet. */
  id: string;
  lines: CartLine[];
  /** Products after product discounts. */
  subtotal: Money;
  /** Products after every discount. */
  total: Money;
  totalQuantity: number;
}

/** What the layout hands the cart provider: the shopper's cart at render time, or none. */
export interface CartSeedData {
  cart: Cart | null;
}

/** Why a cart change was refused. The cart route derives it from SFCC's problem `type` or coupon `statusCode`. */
export type CartErrorCode =
  | "cart_mutation_failed"
  | "coupon_already_applied"
  | "coupon_expired"
  | "coupon_invalid"
  | "coupon_limit_reached"
  | "coupon_not_applicable"
  | "invalid_cart_request"
  | "item_unavailable"
  | "line_not_found"
  | "missing_cart"
  | "network"
  | "quantity_refused"
  | "refused";

export interface CartError {
  /** A `CartErrorCode`. The cart UI shows its own message for the code, and a general one for a code it does not know. */
  code: string;
  /** The reason in English, for logs and Shop Agent. Shoppers are shown the message for `code` instead. */
  message: string;
}

/** What an added line shows until the server answers with the real one. */
export interface CartLinePreview {
  image: Image | null;
  listPrice?: Money | null;
  options: SelectedOption[];
  productHandle: string;
  selection: ProductSelection;
  title: string;
  unitPrice: Money;
}

export interface CartErrors {
  /** Refused changes that belong to no line on screen, such as an add. */
  cart: CartError[];
  /** Refused coupon codes. */
  coupons: CartError[];
  /** Refused quantity changes and removals, by line ID. */
  lines: ReadonlyMap<string, CartError[]>;
  /** When a request last failed to reach the server or the server failed; null when none has. */
  networkAt: number | null;
}

export interface CartPending {
  /** Coupon codes being applied or removed. */
  coupons: ReadonlySet<string>;
  /** IDs of lines with a change in flight, including lines not yet confirmed. */
  lines: ReadonlySet<string>;
  /** True while any change is in flight, when the totals shown may be stale. */
  totals: boolean;
}

export interface CartState {
  /** The cart with every change in flight already applied. Never null: an empty cart when the shopper has none. */
  cart: Cart;
  errors: CartErrors;
  /** True until the cart the page was rendered with arrives. */
  loading: boolean;
  pending: CartPending;
  /** True while the cart is being read again from the server. */
  revalidating: boolean;
}

export type CartMutationResult = { ok: true } | { errors: CartError[]; ok: false };

export interface CartActions {
  /** Adds a variant. With a preview the line shows at once; without one it shows when the server answers. */
  addItem: (item: {
    preview?: CartLinePreview;
    productId: string;
    quantity: number;
  }) => Promise<CartMutationResult>;
  applyCoupon: (code: string) => Promise<CartMutationResult>;
  /** Reads the cart again from the server, after something else changed it. */
  refresh: () => Promise<void>;
  removeCoupon: (code: string) => Promise<CartMutationResult>;
  removeLine: (lineId: string) => Promise<CartMutationResult>;
  /** Sets a line's quantity; 0 removes the line. */
  setLineQuantity: (lineId: string, quantity: number) => Promise<CartMutationResult>;
}
