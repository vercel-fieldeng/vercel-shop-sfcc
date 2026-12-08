import { cartError } from "@/lib/cart";
import type { CartError } from "@/lib/cart/types";
import type { CommerceLocale } from "@/lib/config/types";
import { SfccRequestError } from "@/lib/sfcc/client/server";
import { addBasketCoupon, removeBasketCoupon } from "@/lib/sfcc/operations/baskets/server";
import { toSfccCartError, toSfccCouponStatusError } from "@/lib/sfcc/transforms/cart-error";
import type { SfccBasket } from "@/lib/sfcc/types";

// SFCC matches coupon codes without regard to case.
function normalize(code: string): string {
  return code.trim().toUpperCase();
}

// Makes the basket's coupons the given codes: codes no longer listed come out, new ones go in. A code SFCC refuses is reported by the reason its problem `type` names and leaves the rest of the change in place. A code SFCC accepts but that discounts nothing stays on the basket, as SFCC keeps it for when the basket qualifies, and is reported by its `statusCode`.
export async function setBasketCoupons(
  token: string,
  current: SfccBasket,
  codes: string[],
  locale?: CommerceLocale,
): Promise<{ basket: SfccBasket; errors: CartError[] }> {
  let basket = current;
  const errors: CartError[] = [];
  const wanted = new Set(codes.map(normalize));

  for (const item of current.couponItems ?? []) {
    if (wanted.has(normalize(item.code))) continue;
    basket = await removeBasketCoupon(token, basket.basketId, item.couponItemId, locale);
  }

  const present = new Set((current.couponItems ?? []).map((item) => normalize(item.code)));
  for (const code of codes) {
    const normalized = normalize(code);
    if (!normalized || present.has(normalized)) continue;
    present.add(normalized);
    try {
      basket = await addBasketCoupon(token, basket.basketId, normalized, locale);
    } catch (error) {
      if (!(error instanceof SfccRequestError) || error.status !== 400) throw error;
      errors.push(cartError(toSfccCartError(error, "applyCoupon")));
      continue;
    }
    const added = (basket.couponItems ?? []).find((item) => normalize(item.code) === normalized);
    const status = added ? toSfccCouponStatusError(added.statusCode) : undefined;
    if (status) errors.push(cartError(status));
  }

  return { basket, errors };
}
