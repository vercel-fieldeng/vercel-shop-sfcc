import type { ToolContext } from "eve/tools";

import { cartErrorMessage } from "../../lib/cart";
import { toCart } from "../../lib/cart/basket";
import { applyCartAction } from "../../lib/cart/mutate";
import type { CartAction } from "../../lib/cart/protocol";
import type { CommerceLocale } from "../../lib/config/types";
import { SfccRequestError } from "../../lib/sfcc/client/server";
import { fetchBasket } from "../../lib/sfcc/operations/baskets/server";
import { toSfccCartError } from "../../lib/sfcc/transforms/cart-error";
import { getSessionCommerceLocale } from "./locale";

// A basket answers only to the shopper who owns it, so the cart travels as its basket ID with that shopper's access token, and is read in the session's market.
export interface SessionCart {
  basketId: string;
  locale: CommerceLocale;
  token: string;
}

// `warnings` are cart error codes: the change was made, with something the shopper should hear. The panel shows its own message for each.
type CartMutationResult = { cartUpdated: true; warnings: string[] } | { error: string };

export function getSessionCartId(ctx: ToolContext): SessionCart | undefined {
  const attributes = ctx.session.auth.current?.attributes;
  const cartId = attributes?.cartId;
  const token = attributes?.shopperToken;
  if (typeof cartId !== "string" || typeof token !== "string") return undefined;
  return { basketId: cartId, locale: getSessionCommerceLocale(ctx), token };
}

export async function getCart(cart: SessionCart | undefined) {
  if (!cart) return undefined;
  const basket = await fetchBasket(cart.token, cart.basketId, cart.locale);
  return basket ? toCart(basket, cart.locale) : undefined;
}

export async function mutateCart(
  cart: SessionCart | undefined,
  action: CartAction,
): Promise<CartMutationResult> {
  if (!cart) return { error: "Open the storefront to change your cart." };
  try {
    // The action is one the cart route accepts, applied the way the route applies it.
    const { errors } = await applyCartAction(cart.token, cart.basketId, action, cart.locale);
    // A code SFCC keeps on the cart although it discounts nothing there is a change made, with a warning.
    const refused = errors.filter((error) => error.code !== "coupon_not_applicable");
    if (refused.length) return { error: refused.map((error) => error.message).join("; ") };
    return { cartUpdated: true, warnings: errors.map((error) => error.code) };
  } catch (error) {
    // The shopper's token expired mid-conversation; the next message carries a fresh one.
    if (error instanceof SfccRequestError && error.status === 401)
      return { error: "Cart is unavailable. Refresh the storefront." };
    // SFCC refused the change, such as a sold-out variant; its problem `type` names the reason.
    if (error instanceof SfccRequestError && error.status < 500)
      return { error: cartErrorMessage(toSfccCartError(error, action.action)) };
    return {
      error:
        "Cart change could not be confirmed. Inspect the cart before requesting another change; it may already have succeeded.",
    };
  }
}
