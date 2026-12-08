import type { CartErrorCode } from "@/lib/cart/types";

// What SFCC says of a coupon item that discounts nothing, as the cart error it stands for. `applied` and `adhoc` are the two statuses of a coupon that does discount the basket.
const COUPON_STATUS_ERRORS: Record<string, CartErrorCode> = {
  coupon_already_in_basket: "coupon_already_applied",
  coupon_code_already_in_basket: "coupon_already_applied",
  coupon_code_already_redeemed: "coupon_limit_reached",
  coupon_code_unknown: "coupon_invalid",
  coupon_disabled: "coupon_invalid",
  customer_redemption_limit_exceeded: "coupon_limit_reached",
  no_active_promotion: "coupon_expired",
  no_applicable_promotion: "coupon_not_applicable",
  redemption_limit_exceeded: "coupon_limit_reached",
  timeframe_redemption_limit_exceeded: "coupon_limit_reached",
};

// SFCC accepts a code that discounts nothing in the basket and says why in the coupon item's `statusCode`. Undefined when the coupon discounts the basket.
export function toSfccCouponStatusError(statusCode: string | undefined): CartErrorCode | undefined {
  if (statusCode === "applied" || statusCode === "adhoc") return undefined;
  return (statusCode && COUPON_STATUS_ERRORS[statusCode]) || "coupon_invalid";
}

// The last segment of a problem's `type`, as the cart error it stands for.
const PROBLEM_TYPE_ERRORS: Record<string, CartErrorCode> = {
  "basket-not-found": "missing_cart",
  "coupon-code-already-in-basket": "coupon_already_applied",
  "invalid-coupon-code": "coupon_invalid",
  "invalid-product-item": "item_unavailable",
  "product-item-not-available": "item_unavailable",
  "product-not-found": "item_unavailable",
};

// Why SFCC refused a cart change. A problem's `detail` is written in English for developers whatever the request's locale, so the reason is read from the stable `type`, then from the status and the change that was asked for.
export function toSfccCartError(
  problem: { status: number; type?: string },
  action: "add" | "applyCoupon" | "remove" | "removeCoupon" | "update",
): CartErrorCode {
  const known = problem.type ? PROBLEM_TYPE_ERRORS[problem.type] : undefined;
  if (known) return known;
  if (action === "applyCoupon" && problem.status === 400) return "coupon_invalid";
  if (action === "add") return problem.status === 404 ? "item_unavailable" : "refused";
  if (action === "update" || action === "remove") {
    // The basket is there, so what SFCC could not find is the line.
    if (problem.status === 404) return "line_not_found";
    if (action === "update" && problem.status === 400) return "quantity_refused";
  }
  return "refused";
}
