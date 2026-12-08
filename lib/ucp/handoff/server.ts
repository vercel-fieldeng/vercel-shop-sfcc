import { CHECKOUT_PATH, MAX_LINE_QUANTITY } from "@/lib/cart";
import { readCartCookie, serializeCartCookie } from "@/lib/cart/cookie";
import { applyCartAction } from "@/lib/cart/mutate";
import type { CartAction } from "@/lib/cart/protocol";
import { shopConfig } from "@/lib/config";
import { SfccRequestError } from "@/lib/sfcc/client/server";
import { getMarketCurrency } from "@/lib/sfcc/market";
import { ensureBasket, fetchBasket } from "@/lib/sfcc/operations/baskets/server";
import { setBasketCoupons } from "@/lib/sfcc/operations/coupons/server";
import { getShopperSession, type ShopperSession } from "@/lib/sfcc/shopper/server";
import type { SfccBasket } from "@/lib/sfcc/types";
import { toStorefrontUrl, UCP_HANDOFF_CONFIRM_PATH, UCP_HANDOFF_PATH } from "@/lib/ucp";
import { openBasketSession } from "@/lib/ucp/basket/server";
import { open, seal, type SealedSession } from "@/lib/ucp/seal/server";

// A handoff link works for fifteen minutes. Every cart and checkout response carries a new one.
export const HANDOFF_SECONDS = 15 * 60;
export const HANDOFF_PARAM = "c";
// Holds a handoff the browser has yet to confirm, so its token is never in a page's URL.
export const HANDOFF_COOKIE = "ucp_handoff";

// The URL that copies a basket's lines and codes into the cart of whoever opens it, landing on the cart or the checkout. Its token is sealed for this purpose alone: it is not a cart or checkout ID, and neither of those opens the link. It names the basket and its guest so the server can read the basket; no response ever carries that guest's tokens.
export function mintContinueUrl(session: SealedSession, landing: "cart" | "checkout"): string {
  const expiresAt = Math.min(Math.floor(Date.now() / 1000) + HANDOFF_SECONDS, session.e);
  const { o: _origin, ...guest } = session;
  const token = seal("handoff", { ...guest, e: expiresAt, t: landing });
  return toStorefrontUrl(`${UCP_HANDOFF_PATH}?${HANDOFF_PARAM}=${token}`);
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

/** What a handoff copies: the agent's cart as it is when the link is opened. */
interface AgentCart {
  codes: string[];
  landing: string;
  /** Quantity by variant ID. */
  lines: Map<string, number>;
}

// The lines and codes of the basket behind a handoff token, read on the server as the guest the basket belongs to. Only product IDs, quantities, and codes leave this function: the buyer's email and anything else on the basket stay with the agent's guest. Undefined when the link has expired, was altered, or its basket is gone.
async function readAgentCart(token: string | undefined): Promise<AgentCart | undefined> {
  if (!token) return undefined;
  try {
    const session = await openBasketSession("handoff", token);
    if (!session) return undefined;
    const lines = new Map<string, number>();
    for (const item of session.basket.productItems ?? []) {
      // A bonus line is a promotion's to give; added as a product it would be charged for.
      if (item.bonusProductLineItem) continue;
      lines.set(
        item.productId,
        Math.min((lines.get(item.productId) ?? 0) + item.quantity, MAX_LINE_QUANTITY),
      );
    }
    return {
      codes: (session.basket.couponItems ?? []).map((item) => item.code),
      landing: session.sealed.t === "cart" ? "/cart" : CHECKOUT_PATH,
      lines,
    };
  } catch (error) {
    console.error(
      "UCP handoff could not be read:",
      error instanceof Error ? error.message : "unknown error",
    );
    return undefined;
  }
}

interface LineChange {
  action: CartAction;
  /** The variant an `add` puts in. */
  added?: string;
}

// The cart changes that make a basket's lines the wanted ones, each its own request so that one SFCC refuses leaves the others to apply. A basket that already holds them needs none, which is what keeps a second opening from adding the quantities again.
function lineChanges(basket: SfccBasket, wanted: Map<string, number>): LineChange[] {
  const kept = new Set<string>();
  const updates: LineChange[] = [];
  const removals: LineChange[] = [];
  for (const item of basket.productItems ?? []) {
    if (item.bonusProductLineItem) continue;
    const quantity = wanted.get(item.productId);
    if (quantity === undefined || kept.has(item.productId)) {
      removals.push({ action: { action: "remove", lineIds: [item.itemId] } });
      continue;
    }
    kept.add(item.productId);
    if (item.quantity !== quantity) {
      updates.push({ action: { action: "update", lines: [{ lineId: item.itemId, quantity }] } });
    }
  }
  const additions = [...wanted]
    .filter(([productId]) => !kept.has(productId))
    .map(([productId, quantity]): LineChange => ({
      action: { action: "add", items: [{ productId, quantity }] },
      added: productId,
    }));
  return [...additions, ...updates, ...removals];
}

function hasSameCodes(basket: SfccBasket, codes: string[]): boolean {
  const normalize = (code: string) => code.trim().toUpperCase();
  const present = new Set((basket.couponItems ?? []).map((item) => normalize(item.code)));
  const wanted = new Set(codes.map(normalize));
  return present.size === wanted.size && [...wanted].every((code) => present.has(code));
}

// Makes the opener's basket hold the agent's lines and codes, through the storefront's cart writer. A line or code SFCC refuses for this shopper, such as a variant that sold out or a code that expired, is left out and the rest still applies.
async function copyCart(token: string, own: SfccBasket, agent: AgentCart): Promise<void> {
  let basket = own;
  const wanted = new Map(agent.lines);
  // A second pass sets right what another request of the same browser changed meanwhile. A refused variant is not asked for again.
  for (let pass = 0; pass < 2; pass += 1) {
    const changes = lineChanges(basket, wanted);
    if (changes.length === 0) break;
    let stale = false;
    for (const { action, added } of changes) {
      try {
        basket = (await applyCartAction(token, basket.basketId, action)).basket;
      } catch (error) {
        // Only what SFCC states it will not do is a line to leave out; a token or an outage it stumbles on stops the copy, and the page asks so the shopper can try again.
        if (!(error instanceof SfccRequestError) || ![400, 404, 409].includes(error.status)) {
          throw error;
        }
        if (added) wanted.delete(added);
        else stale = true;
      }
    }
    // A line SFCC no longer finds was changed elsewhere, so the next pass starts from the basket as it is.
    if (stale) basket = (await fetchBasket(token, basket.basketId)) ?? basket;
  }
  if (!hasSameCodes(basket, agent.codes)) await setBasketCoupons(token, basket, agent.codes);
}

// The opener's own basket: the one their cart cookie names, or else the open basket SFCC has for them, or else a new one in the currency of the market they shop in. SFCC allows a shopper one open basket.
async function fetchOpenerBasket(
  session: ShopperSession,
  cookieHeader: string | null,
): Promise<SfccBasket> {
  const basketId = readCartCookie(cookieHeader);
  const named = basketId ? await fetchBasket(session.accessToken, basketId) : undefined;
  return named ?? ensureBasket(session, getMarketCurrency(shopConfig.localization));
}

// Copies the agent's cart into the basket of whoever sent the request, as the shopper they already are or as a new guest. A basket that holds other items is left alone unless `replace` says the shopper agreed, and `asked` says so. The cookies are the opener's own session and basket, never the agent's guest's. An agent's cart without lines changes nothing.
async function takeCart(
  cookieHeader: string | null,
  agent: AgentCart,
  { replace }: { replace: boolean },
): Promise<{ asked: boolean; setCookies: string[] }> {
  if (agent.lines.size === 0) return { asked: false, setCookies: [] };
  const session = await getShopperSession(cookieHeader, { create: true });
  const own = await fetchOpenerBasket(session, cookieHeader);
  const setCookies = [...session.setCookies, serializeCartCookie(own.basketId)];
  const holdsIt = lineChanges(own, agent.lines).length === 0 && hasSameCodes(own, agent.codes);
  if (holdsIt) return { asked: false, setCookies };
  if (!replace && (own.productItems?.length ?? 0) > 0) return { asked: true, setCookies };
  await copyCart(session.accessToken, own, agent);
  return { asked: false, setCookies };
}

// Whether a browser is loading the link as a page of its own. An image, frame, or script on another site is sent without the visitor's cookies, so it would read as a new visitor and the cookies of its new guest would replace the visitor's session; a prefetch is not the visitor opening anything. A client that sends no fetch metadata is taken at its word.
function isPageNavigation(headers: Headers): boolean {
  if (headers.get("sec-purpose") || headers.get("purpose") === "prefetch") return false;
  const mode = headers.get("sec-fetch-mode");
  const destination = headers.get("sec-fetch-dest");
  return (!mode || mode === "navigate") && (!destination || destination === "document");
}

function logFailure(error: unknown): void {
  console.error(
    "UCP handoff could not be copied:",
    error instanceof Error ? error.message : "unknown error",
  );
}

// `GET continue_url`: copies the agent's cart into the opener's own basket and lands on the cart or the checkout, which read that basket as they read any shopper's. The opener keeps the session they have, guest or signed-in, and one without a session becomes a new guest; every opening is a separate cart. A basket that already holds other items is not touched: the browser goes to the confirmation page, with the token in a short-lived cookie instead of the page's URL. A link that no longer works goes to the same page, which says so, and sets nothing.
export async function handleHandoffLink(request: Request): Promise<Response> {
  if (!isPageNavigation(request.headers)) {
    return new Response(null, { headers: REDIRECT_HEADERS, status: 403 });
  }
  const token = new URL(request.url).searchParams.get(HANDOFF_PARAM) ?? undefined;
  const cookieHeader = request.headers.get("cookie");
  const clearPending = readPendingCookie(cookieHeader) ? [pendingCookie("", 0)] : [];
  const agent = await readAgentCart(token);
  if (!agent || !token) return redirectTo(UCP_HANDOFF_CONFIRM_PATH, clearPending);
  try {
    const taken = await takeCart(cookieHeader, agent, { replace: false });
    return taken.asked
      ? redirectTo(UCP_HANDOFF_CONFIRM_PATH, [
          ...taken.setCookies,
          pendingCookie(token, HANDOFF_SECONDS),
        ])
      : redirectTo(agent.landing, [...taken.setCookies, ...clearPending]);
  } catch (error) {
    // The opener's basket could not be read or filled, so the page asks and its answer tries again.
    logFailure(error);
    return redirectTo(UCP_HANDOFF_CONFIRM_PATH, [pendingCookie(token, HANDOFF_SECONDS)]);
  }
}

// The confirmation page's form: `open` makes the shopper's basket hold the agent's lines and codes in place of its own, and anything else keeps what the browser has. The shopper stays who they are either way.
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

  const agent = await readAgentCart(readPendingCookie(cookieHeader));
  if (!agent) return redirectTo(UCP_HANDOFF_CONFIRM_PATH, [pendingCookie("", 0)]);
  try {
    const taken = await takeCart(cookieHeader, agent, { replace: true });
    return redirectTo(agent.landing, [...taken.setCookies, pendingCookie("", 0)]);
  } catch (error) {
    // The link keeps waiting in its cookie, so the page asks again.
    logFailure(error);
    return redirectTo(UCP_HANDOFF_CONFIRM_PATH);
  }
}

/** What the confirmation page shows. */
export type HandoffPrompt = "expired" | "replace";

// What the confirmation page asks, from the request's cookies: nothing pending or a token that no longer opens is an expired link.
export function getHandoffPrompt(cookieHeader: string | null): HandoffPrompt {
  return open("handoff", readPendingCookie(cookieHeader)) ? "replace" : "expired";
}
