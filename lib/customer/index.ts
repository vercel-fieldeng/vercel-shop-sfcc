export const SIGN_IN_PATH = "/account/sign-in";
export const REGISTER_PATH = "/account/register";
export const SIGN_OUT_PATH = "/account/sign-out";
export const ACCOUNT_PATH = "/account";
export const PROFILE_PATH = "/account/profile";

const BASE = "http://storefront.invalid";

// Where to go after signing in. Only a path on this site is accepted, so a crafted link cannot send a shopper elsewhere.
export function toSafeReturnPath(value: unknown, fallback: string = ACCOUNT_PATH): string {
  if (typeof value !== "string" || !value.startsWith("/")) return fallback;
  // Browsers read `//host` and `/\host` as another site, and drop tabs and newlines before they do.
  if (value.startsWith("//") || value.includes("\\")) return fallback;
  if ([...value].some((character) => character.charCodeAt(0) < 0x20)) return fallback;
  try {
    const url = new URL(value, BASE);
    if (url.origin !== BASE) return fallback;
    const path = `${url.pathname}${url.search}${url.hash}`;
    // Parsing removes dot segments, which can leave a path that starts `//`: `/.//host` becomes `//host`. Check the path that is returned, not only the one that came in.
    if (path.startsWith("//") || path.includes("\\")) return fallback;
    if (new URL(path, BASE).origin !== BASE) return fallback;
    return path;
  } catch {
    return fallback;
  }
}

export function getSignInPath(returnTo: string = ACCOUNT_PATH): string {
  const next = toSafeReturnPath(returnTo);
  return next === ACCOUNT_PATH ? SIGN_IN_PATH : `${SIGN_IN_PATH}?next=${encodeURIComponent(next)}`;
}
