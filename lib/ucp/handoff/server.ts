import { CHECKOUT_PATH } from "@/lib/cart";
import { readCartCookie, serializeCartCookie } from "@/lib/cart/cookie";
import { fetchBasket } from "@/lib/sfcc/operations/baskets/server";
import {
  getShopperSession,
  readCustomerId,
  resumeShopperSession,
  signOutShopper,
} from "@/lib/sfcc/shopper/server";
import { toStorefrontUrl, UCP_HANDOFF_CONFIRM_PATH, UCP_HANDOFF_PATH } from "@/lib/ucp";
import { open, seal, type SealedSession } from "@/lib/ucp/seal/server";

// A handoff link works for fifteen minutes. Every cart and checkout response carries a new one.
export const HANDOFF_SECONDS = 15 * 60;
export const HANDOFF_PARAM = "c";
// Holds a handoff the browser has yet to confirm, so its token is never in a page's URL.
export const HANDOFF_COOKIE = "ucp_handoff";

// The URL that opens a basket in the buyer's browser, landing on the cart or the checkout. Its token is sealed for this purpose alone: it is not a cart or checkout ID, and neither of those opens the link.
export function mintContinueUrl(session: SealedSession, landing: "cart" | "checkout"): string {
  const expiresAt = Math.min(Math.floor(Date.now() / 1000) + HANDOFF_SECONDS, session.e);
  const { o: _origin, ...guest } = session;
  const token = seal("handoff", { ...guest, e: expiresAt, t: landing });
  return toStorefrontUrl(`${UCP_HANDOFF_PATH}?${HANDOFF_PARAM}=${token}`);
}

// The basket and guest a handoff token carries. Undefined once it has expired or for anything that is not one.
export function openHandoff(token: string | undefined): SealedSession | undefined {
  return open("handoff", token)?.session;
}

const REDIRECT_HEADERS = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

function secureAttribute(): string {
  return process.env.NODE_ENV === "production" ? "; Secure" : "";
}

function pendingCookie(token: string, maxAge: number): string {
  return `${HANDOFF_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureAttribute()}`;
}

function readPendingCookie(cookieHeader: string | null): string | undefined {
  return new RegExp(`(?:^|;\\s*)${HANDOFF_COOKIE}=([\\w-]+)`).exec(cookieHeader ?? "")?.[1];
}

// A redirect that carries no referrer and is never stored, with the cookies to set.
function redirectTo(path: string, setCookies: string[] = []): Response {
  const response = new Response(null, {
    headers: { ...REDIRECT_HEADERS, Location: path },
    status: 303,
  });
  for (const cookie of setCookies) response.headers.append("Set-Cookie", cookie);
  return response;
}

/** A handoff that can still be taken: the basket is there and its guest's session works. */
interface ReadyHandoff {
  basketId: string;
  landing: string;
  /** The `Set-Cookie` values that make the browser the basket's guest. */
  setCookies: string[];
}

// The guest's tokens and basket behind a handoff token, checked with SFCC. Undefined when the link has expired, was altered, or its basket is gone: ordered, canceled, or already taken into an account.
async function readyHandoff(token: string | undefined): Promise<ReadyHandoff | undefined> {
  const handoff = openHandoff(token);
  if (!handoff) return undefined;
  try {
    const session = await resumeShopperSession(handoff.r);
    if (!session || session.customerId) return undefined;
    const basket = await fetchBasket(session.accessToken, handoff.b);
    if (!basket) return undefined;
    return {
      basketId: basket.basketId,
      landing: handoff.t === "cart" ? "/cart" : CHECKOUT_PATH,
      setCookies: [...session.setCookies, serializeCartCookie(basket.basketId)],
    };
  } catch (error) {
    console.error(
      "UCP handoff could not be read:",
      error instanceof Error ? error.message : "unknown error",
    );
    return undefined;
  }
}

// Whether the browser already shops as someone: a signed-in customer, or a guest whose own cart has something in it. Either is asked before the agent's basket replaces what they have.
async function hasSomethingToLose(cookieHeader: string | null, basketId: string): Promise<boolean> {
  const ownBasketId = readCartCookie(cookieHeader);
  try {
    const session = await getShopperSession(cookieHeader);
    if (!session) return false;
    if (session.customerId) return true;
    if (!ownBasketId || ownBasketId === basketId) return false;
    const own = await fetchBasket(session.accessToken, ownBasketId);
    return (own?.productItems?.length ?? 0) > 0;
  } catch {
    // The browser's own session cannot be read, so it is asked rather than replaced.
    return true;
  }
}

// `GET continue_url`: makes the browser the guest the agent's basket belongs to and lands on the cart or the checkout, which then read that basket as they read any shopper's. A browser with a cart of its own or a signed-in customer is sent to the confirmation page first, with the token in a short-lived cookie instead of the page's URL. A link that no longer works goes to the same page, which says so, and sets nothing.
export async function handleHandoffLink(request: Request): Promise<Response> {
  const token = new URL(request.url).searchParams.get(HANDOFF_PARAM) ?? undefined;
  const cookieHeader = request.headers.get("cookie");
  const ready = await readyHandoff(token);
  if (!ready || !token) {
    return redirectTo(
      UCP_HANDOFF_CONFIRM_PATH,
      readPendingCookie(cookieHeader) ? [pendingCookie("", 0)] : [],
    );
  }
  if (await hasSomethingToLose(cookieHeader, ready.basketId)) {
    return redirectTo(UCP_HANDOFF_CONFIRM_PATH, [pendingCookie(token, HANDOFF_SECONDS)]);
  }
  return redirectTo(ready.landing, [...ready.setCookies, pendingCookie("", 0)]);
}

// The confirmation page's form: `open` takes the agent's basket, ending a signed-in customer's session in this browser first, and anything else keeps what the browser has.
export async function handleHandoffDecision(request: Request): Promise<Response> {
  // The confirmation page sends no referrer, so its form posts with `Origin: null`; the browser's own account of where the request came from decides, and the origin only for a browser that gives none.
  const fetchSite = request.headers.get("sec-fetch-site");
  const sameOrigin = fetchSite
    ? fetchSite === "same-origin"
    : request.headers.get("origin") === new URL(request.url).origin;
  if (!sameOrigin) return new Response(null, { status: 403 });
  const cookieHeader = request.headers.get("cookie");
  const decision = (await request.formData().catch(() => undefined))?.get("decision");
  if (decision !== "open") return redirectTo("/cart", [pendingCookie("", 0)]);

  const ready = await readyHandoff(readPendingCookie(cookieHeader));
  if (!ready) return redirectTo(UCP_HANDOFF_CONFIRM_PATH, [pendingCookie("", 0)]);
  // A customer's session is ended with SFCC as sign-out ends it; the guest's cookies then replace it.
  if (readCustomerId(cookieHeader)) await signOutShopper(cookieHeader);
  return redirectTo(ready.landing, [...ready.setCookies, pendingCookie("", 0)]);
}

/** What the confirmation page shows. */
export type HandoffPrompt = "expired" | "guest" | "signed-in";

// What the confirmation page asks, from the request's cookies: nothing pending or a token that no longer opens is an expired link.
export function getHandoffPrompt(cookieHeader: string | null): HandoffPrompt {
  if (!openHandoff(readPendingCookie(cookieHeader))) return "expired";
  return readCustomerId(cookieHeader) ? "signed-in" : "guest";
}
