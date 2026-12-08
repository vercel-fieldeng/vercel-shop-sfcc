import { clearCartCookie } from "@/lib/cart/cookie";
import { signOutShopper } from "@/lib/sfcc/shopper/server";

// Signing out is a form post that ends in a full navigation, so the cart UI starts again as a new guest with no cart.
export async function POST(request: Request): Promise<Response> {
  if (
    request.headers.get("origin") !== new URL(request.url).origin ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return new Response(null, { status: 403 });

  const expired = await signOutShopper(request.headers.get("cookie"));
  const response = new Response(null, {
    headers: { "Cache-Control": "private, no-store", Location: "/" },
    status: 303,
  });
  for (const cookie of expired.setCookies) response.headers.append("Set-Cookie", cookie);
  response.headers.append("Set-Cookie", clearCartCookie());
  return response;
}
