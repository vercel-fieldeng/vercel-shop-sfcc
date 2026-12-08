import { readCartCookie, serializeCartCookie } from "@/lib/cart/cookie";
import { shopConfig } from "@/lib/config";
import { getMarketCurrency } from "@/lib/sfcc/market";
import { ensureBasket, fetchBasket } from "@/lib/sfcc/operations/baskets/server";
import { getShopperSession } from "@/lib/sfcc/shopper/server";

// Shop Agent's cart tools need a cart, and the shopper it belongs to, before the first line is added.
export async function POST(request: Request) {
  if (!shopConfig.agent.isEnabled) return new Response(null, { status: 404 });
  if (
    request.headers.get("origin") !== new URL(request.url).origin ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return new Response(null, { status: 403 });

  try {
    const cookieHeader = request.headers.get("cookie");
    const session = await getShopperSession(cookieHeader, { create: true });
    const basketId = readCartCookie(cookieHeader);
    const existing = basketId ? await fetchBasket(session.accessToken, basketId) : undefined;
    const basket =
      existing ?? (await ensureBasket(session, getMarketCurrency(shopConfig.localization)));

    const response = new Response(null, {
      headers: { "Cache-Control": "private, no-store" },
      status: 204,
    });
    response.headers.append("Set-Cookie", serializeCartCookie(basket.basketId));
    for (const cookie of session.setCookies) response.headers.append("Set-Cookie", cookie);
    return response;
  } catch {
    return Response.json(
      { error: "Could not prepare your cart. Please try again." },
      { status: 503 },
    );
  }
}
