import { CART_CHECK_LEVEL } from "@/lib/botid";
import { isBotRequest } from "@/lib/botid/server";
import { cartError } from "@/lib/cart";
import { toCart } from "@/lib/cart/basket";
import { clearCartCookie, readCartCookie, serializeCartCookie } from "@/lib/cart/cookie";
import { applyCartAction } from "@/lib/cart/mutate";
import {
  type CartAction,
  cartActionSchema,
  type CartFailureResponse,
  type CartGetResponse,
  type CartMutationResponse,
} from "@/lib/cart/protocol";
import type { CartError, CartErrorCode } from "@/lib/cart/types";
import { shopConfig } from "@/lib/config";
import { SfccRequestError } from "@/lib/sfcc/client/server";
import { getMarketCurrency } from "@/lib/sfcc/market";
import { ensureBasket, fetchShopperBasket } from "@/lib/sfcc/operations/baskets/server";
import { getShopperSession, type ShopperSession } from "@/lib/sfcc/shopper/server";
import { toSfccCartError } from "@/lib/sfcc/transforms/cart-error";
import type { SfccBasket } from "@/lib/sfcc/types";

// The cart UI's client store speaks this protocol, defined in lib/cart/protocol.ts: GET returns the cart, POST applies one change and returns the cart with any errors. An error names its reason by code; the cart UI shows its own message for the code.

function json(
  body: CartFailureResponse | CartGetResponse | CartMutationResponse,
  setCookies: string[] = [],
  status = 200,
): Response {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Content-Type": "application/json",
  });
  for (const cookie of setCookies) headers.append("Set-Cookie", cookie);
  return new Response(JSON.stringify(body), { headers, status });
}

function failure(code: CartErrorCode, status = 400): Response {
  return json({ error: cartError(code) }, [], status);
}

export async function GET(request: Request): Promise<Response> {
  const cookieHeader = request.headers.get("cookie");
  const basketId = readCartCookie(cookieHeader);
  if (!basketId) return json({ cart: null });

  const session = await getShopperSession(cookieHeader);
  if (!session) return json({ cart: null });

  const basket = await fetchShopperBasket(session, basketId);
  const setCookies = [...session.setCookies];
  if (basket && basket.basketId !== basketId) setCookies.push(serializeCartCookie(basket.basketId));
  return json({ cart: basket ? await toCart(basket) : null }, setCookies);
}

// Applies the change to the basket the cart cookie names, without reading it first. A cart cookie can outlive its basket: after an order, the nightly reset, or a sign-in on another device. SFCC then answers 404, and the change goes to the basket saved on a customer's account, or for an add to the shopper's one open basket or a new one. Undefined when there is no basket to change.
async function applyToShopperBasket(
  session: ShopperSession,
  cookieBasketId: string | undefined,
  action: CartAction,
): Promise<{ basket: SfccBasket; errors: CartError[] } | undefined> {
  if (cookieBasketId) {
    try {
      return await applyCartAction(session.accessToken, cookieBasketId, action);
    } catch (error) {
      if (!(error instanceof SfccRequestError) || error.status !== 404) throw error;
      const current = await fetchShopperBasket(session, cookieBasketId);
      // The basket is still there, so what SFCC could not find is the line.
      if (current?.basketId === cookieBasketId) throw error;
      if (current) return applyCartAction(session.accessToken, current.basketId, action);
    }
  }
  if (action.action !== "add") return undefined;
  // SFCC allows a shopper one open basket, so a shopper whose cookie is gone gets the basket they already have.
  const basket = await ensureBasket(session, getMarketCurrency(shopConfig.localization));
  return applyCartAction(session.accessToken, basket.basketId, action);
}

export async function POST(request: Request): Promise<Response> {
  // A form on another site can post here, and a cross-site post arrives without the shopper's cookies: the route would start a new guest and overwrite the session the shopper had. Only the storefront's own pages change a cart.
  if (
    request.headers.get("origin") !== new URL(request.url).origin ||
    request.headers.get("sec-fetch-site") === "cross-site"
  ) {
    return failure("invalid_cart_request", 403);
  }

  const cookieHeader = request.headers.get("cookie");
  const cookieBasketId = readCartCookie(cookieHeader);

  let action: CartAction;
  try {
    const parsed = cartActionSchema.safeParse(await request.json());
    if (!parsed.success) {
      return failure("invalid_cart_request");
    }
    action = parsed.data;
  } catch {
    return failure("invalid_cart_request");
  }

  if (!cookieBasketId && action.action !== "add") {
    return failure("missing_cart");
  }

  // Checked before a guest token or a basket is created. A cart stays usable while BotID is down; the firewall's rate limit still applies.
  if (
    await isBotRequest("a cart change", { checkLevel: CART_CHECK_LEVEL, whenUnchecked: "allow" })
  ) {
    return failure("cart_mutation_failed", 403);
  }

  const session = await getShopperSession(cookieHeader, { create: true });
  const setCookies = [...session.setCookies];

  try {
    const result = await applyToShopperBasket(session, cookieBasketId, action);
    if (!result) return json({ cart: null, errors: [] }, [...setCookies, clearCartCookie()]);
    if (result.basket.basketId !== cookieBasketId) {
      setCookies.push(serializeCartCookie(result.basket.basketId));
    }
    return json({ cart: await toCart(result.basket), errors: result.errors }, setCookies);
  } catch (error) {
    if (error instanceof SfccRequestError && error.status < 500) {
      // SFCC refused the change, such as a sold-out variant. Its problem `type` names the reason; its `detail` is English for developers and is not passed on. The cart is read again because a change of several lines can be refused part-way.
      const basket = cookieBasketId
        ? await fetchShopperBasket(session, cookieBasketId).catch(() => undefined)
        : undefined;
      return json(
        {
          cart: basket ? await toCart(basket) : null,
          errors: [cartError(toSfccCartError(error, action.action))],
        },
        setCookies,
      );
    }
    console.error("Cart mutation failed", error);
    return failure("cart_mutation_failed", 500);
  }
}
