import { cartError } from "@/lib/cart";
import type { CartAction } from "@/lib/cart/protocol";
import type { CartError } from "@/lib/cart/types";
import type { CommerceLocale } from "@/lib/config/types";
import { SfccRequestError } from "@/lib/sfcc/client/server";
import {
  addBasketItems,
  fetchBasket,
  removeBasketItem,
  updateBasketItem,
} from "@/lib/sfcc/operations/baskets/server";
import { setBasketCoupons } from "@/lib/sfcc/operations/coupons/server";
import type { SfccBasket } from "@/lib/sfcc/types";

async function requireBasket(
  token: string,
  basketId: string,
  locale: CommerceLocale | undefined,
): Promise<SfccBasket> {
  const basket = await fetchBasket(token, basketId, locale);
  if (!basket) throw new SfccRequestError("Basket not found", 404);
  return basket;
}

// Applies one cart change to the shopper's basket. The cart route and Shop Agent's cart tool both change the cart through here. The basket comes back in the locale named, or the storefront's configured one.
export async function applyCartAction(
  token: string,
  basketId: string,
  action: CartAction,
  locale?: CommerceLocale,
): Promise<{ basket: SfccBasket; errors: CartError[] }> {
  switch (action.action) {
    case "add":
      return { basket: await addBasketItems(token, basketId, action.items, locale), errors: [] };
    case "update": {
      let basket: SfccBasket | undefined;
      for (const line of action.lines) {
        if (line.quantity === 0) {
          basket = await removeBasketItem(token, basketId, line.lineId, locale);
        } else if (line.productId) {
          // A basket line cannot change its product. The new variant goes in before the old line comes out, so a refused add leaves the cart as it was.
          await addBasketItems(
            token,
            basketId,
            [{ productId: line.productId, quantity: line.quantity }],
            locale,
          );
          basket = await removeBasketItem(token, basketId, line.lineId, locale);
        } else {
          basket = await updateBasketItem(token, basketId, line.lineId, line.quantity, locale);
        }
      }
      return { basket: basket ?? (await requireBasket(token, basketId, locale)), errors: [] };
    }
    case "remove": {
      let basket: SfccBasket | undefined;
      for (const lineId of action.lineIds) {
        basket = await removeBasketItem(token, basketId, lineId, locale);
      }
      return { basket: basket ?? (await requireBasket(token, basketId, locale)), errors: [] };
    }
    case "applyCoupon": {
      const basket = await requireBasket(token, basketId, locale);
      const codes = (basket.couponItems ?? []).map((item) => item.code);
      const entered = action.code.trim().toUpperCase();
      if (codes.some((code) => code.toUpperCase() === entered)) {
        return { basket, errors: [cartError("coupon_already_applied")] };
      }
      return setBasketCoupons(token, basket, [...codes, action.code], locale);
    }
    case "removeCoupon": {
      const basket = await requireBasket(token, basketId, locale);
      const removed = action.code.trim().toUpperCase();
      const codes = (basket.couponItems ?? []).map((item) => item.code);
      return setBasketCoupons(
        token,
        basket,
        codes.filter((code) => code.toUpperCase() !== removed),
        locale,
      );
    }
  }
}
