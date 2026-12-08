// The cart cookie holds the shopper's SFCC basket ID and nothing else. A basket answers only to the shopper whose token cookies travel with it, so the ID alone opens nothing.
export const CART_COOKIE = "sfcc_basket";

export const CART_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export function readCartCookie(cookieHeader: string | null | undefined): string | undefined {
  for (const part of cookieHeader?.split(";") ?? []) {
    const separator = part.indexOf("=");
    if (separator === -1 || part.slice(0, separator).trim() !== CART_COOKIE) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim()) || undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function secureAttribute(): string {
  return process.env.NODE_ENV === "production" ? "; Secure" : "";
}

// A `Set-Cookie` value that stores the basket ID.
export function serializeCartCookie(basketId: string): string {
  return `${CART_COOKIE}=${encodeURIComponent(basketId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${CART_COOKIE_MAX_AGE_SECONDS}${secureAttribute()}`;
}

// A `Set-Cookie` value that removes the cookie, once its basket is gone.
export function clearCartCookie(): string {
  return `${CART_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureAttribute()}`;
}
