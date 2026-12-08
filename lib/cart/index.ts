import type { CartError, CartErrorCode } from "@/lib/cart/types";

export const CART_API_PATH = "/api/cart";
export const CHECKOUT_PATH = "/checkout";

export const MAX_LINE_QUANTITY = 99;

// What a shopper reads for each reason a cart change is refused. SFCC's own error text is written for developers and is not shown.
const CART_ERROR_MESSAGES: Record<CartErrorCode, string> = {
  cart_mutation_failed: "We couldn't update your cart. Please try again.",
  coupon_already_applied: "That code is already applied to your cart.",
  coupon_expired: "That code has expired.",
  coupon_invalid: "That code isn't valid or has expired. Check it and try again.",
  coupon_limit_reached: "That code has reached its redemption limit.",
  coupon_not_applicable: "That code doesn't apply to the items in your cart.",
  invalid_cart_request: "That change isn't one this store accepts.",
  item_unavailable: "That item is no longer available.",
  line_not_found: "That item is no longer in your cart.",
  missing_cart: "Your cart is empty. Add an item first.",
  network: "We couldn't update your cart. Please try again.",
  quantity_refused: "That quantity isn't available.",
  refused: "We couldn't make that change to your cart.",
};

export function isCartErrorCode(code: string): code is CartErrorCode {
  return Object.hasOwn(CART_ERROR_MESSAGES, code);
}

// The message for an error's code; a code this storefront does not know reads as a general refusal.
export function cartErrorMessage(code: string): string {
  return CART_ERROR_MESSAGES[isCartErrorCode(code) ? code : "refused"];
}

export function cartError(code: CartErrorCode): CartError {
  return { code, message: CART_ERROR_MESSAGES[code] };
}

// A whole quantity within bounds; anything unreadable becomes the fallback.
export function sanitizeQuantity(
  value: string | number,
  { fallback, max = MAX_LINE_QUANTITY, min = 0 }: { fallback: number; max?: number; min?: number },
): number {
  const quantity = typeof value === "number" ? value : Number.parseInt(value.trim(), 10);
  if (!Number.isFinite(quantity)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(quantity)));
}
