import { headers } from "next/headers";
import { cache } from "react";

import { toCart } from "@/lib/cart/basket";
import { readCartCookie } from "@/lib/cart/cookie";
import type { Cart, CartSeedData } from "@/lib/cart/types";
import { fetchShopperBasket } from "@/lib/sfcc/operations/baskets/server";
import { getShopperSession } from "@/lib/sfcc/shopper/server";

async function getCookieHeader(): Promise<string | undefined> {
  return (await headers()).get("cookie") ?? undefined;
}

// The cart's ID is its SFCC basket ID, kept in the cart cookie.
export async function getCartIdFromCookie(): Promise<string | undefined> {
  return readCartCookie(await getCookieHeader());
}

async function getCartData(cartId: string | undefined): Promise<CartSeedData> {
  // No cart cookie means no cart; answer without asking the commerce backend.
  if (!cartId) return { cart: null };
  // Rendering cannot set cookies, so an expired token is refreshed for this read only; the proxy and the cart route store the new one.
  const session = await getShopperSession(await getCookieHeader());
  if (!session) return { cart: null };
  const basket = await fetchShopperBasket(session, cartId);
  return { cart: basket ? await toCart(basket) : null };
}

// Carts are never put in the Next.js data cache — layout and page share only this per-request promise.
export const seedCartData = cache(async (): Promise<CartSeedData> => {
  return getCartData(await getCartIdFromCookie());
});

export async function getCart(): Promise<Cart | undefined> {
  const { cart } = await seedCartData();
  return cart ?? undefined;
}
