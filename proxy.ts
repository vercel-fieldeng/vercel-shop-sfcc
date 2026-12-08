import { NextResponse, type NextRequest } from "next/server";

import { getAccountSignInPath } from "@/lib/customer/request";
import { getMarkdownRewritePath } from "@/lib/markdown/representation";
import { refreshShopperCookies, serializeShopperCookie } from "@/lib/sfcc/shopper/server";

export async function proxy(request: NextRequest): Promise<Response> {
  // Rendering cannot set cookies, so an expired shopper token is renewed here: the page reads the new one and the browser stores it.
  const renewed = await refreshShopperCookies(request.headers.get("cookie"));
  for (const cookie of renewed ?? []) {
    if (cookie.maxAge > 0) request.cookies.set(cookie.name, cookie.value);
    else request.cookies.delete(cookie.name);
  }
  const forwarded = renewed ? { request: { headers: request.headers } } : undefined;

  const signInPath = getAccountSignInPath(request.nextUrl, request.headers.get("cookie"));
  const markdownPath = getMarkdownRewritePath(request);
  const response = signInPath
    ? NextResponse.redirect(new URL(signInPath, request.url))
    : markdownPath
      ? NextResponse.rewrite(
          new URL(`${markdownPath}${request.nextUrl.search}`, request.url),
          forwarded,
        )
      : NextResponse.next(forwarded);
  for (const cookie of renewed ?? []) {
    response.headers.append("Set-Cookie", serializeShopperCookie(cookie));
  }
  return response;
}

// The proxy runs only for a request with one of its jobs, so an anonymous request for a static shell or a prefetch goes straight to the cache. Matchers are read at build time and take literals only: the cookie names are those in lib/sfcc/shopper/server.ts, and the first source repeats in the two entries that share it.
export const config = {
  matcher: [
    // Token renewal: the access token cookie has expired and the refresh token is still there. Only named static and metadata files, BotID's own request path, and the UCP routes are left out: an agent has no shopper session, and the handoff route reads the browser's for itself.
    {
      has: [{ key: "sfcc_rt", type: "cookie" }],
      missing: [{ key: "sfcc_at", type: "cookie" }],
      source:
        "/((?!149e9513-01fa-4fb0-aad4-566afd725d1b/|_next/static|_next/image|_next/data|_vercel|eve(?:/|$)|_eve_internal(?:/|$)|\\.well-known/ucp$|api/ucp/|apple-icon\\.png$|favicon\\.ico$|icon\\.svg$|icons/|llms\\.txt$|manifest\\.webmanifest$|og-default\\.png$|robots\\.txt$|sitemap\\.xml$|sitemap/).*)",
    },
    // Account pages, which redirect a visitor who is not signed in. Sign-in, registration, and sign-out are open to everyone.
    "/account",
    "/account/((?!(?:sign-in|register|sign-out)(?:[./]|$)).*)",
    // Markdown by URL: the `.md` mirror of a page.
    "/(.*)\\.md",
    // Markdown by negotiation: an Accept header that names it.
    {
      has: [{ key: "accept", type: "header", value: ".*text/markdown.*" }],
      source:
        "/((?!149e9513-01fa-4fb0-aad4-566afd725d1b/|_next/static|_next/image|_next/data|_vercel|eve(?:/|$)|_eve_internal(?:/|$)|\\.well-known/ucp$|api/ucp/|apple-icon\\.png$|favicon\\.ico$|icon\\.svg$|icons/|llms\\.txt$|manifest\\.webmanifest$|og-default\\.png$|robots\\.txt$|sitemap\\.xml$|sitemap/).*)",
    },
  ],
};
