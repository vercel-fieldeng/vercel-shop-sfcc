import { shopConfig } from "@/lib/config";
import { getSignInPath, REGISTER_PATH, SIGN_IN_PATH, SIGN_OUT_PATH } from "@/lib/customer";
import { readCustomerId } from "@/lib/sfcc/shopper/server";

const OPEN_PATHS = new Set([REGISTER_PATH, SIGN_IN_PATH, SIGN_OUT_PATH]);

// For the proxy: where a request for an account page goes when no customer is signed in. The proxy knows the path that was asked for, so sign-in can return to it.
export function getAccountSignInPath(
  url: { pathname: string; search: string },
  cookieHeader: string | null,
): string | undefined {
  if (!shopConfig.auth.isEnabled) return undefined;
  const { pathname } = url;
  if (pathname !== "/account" && !pathname.startsWith("/account/")) return undefined;
  if (OPEN_PATHS.has(pathname) || readCustomerId(cookieHeader)) return undefined;
  return getSignInPath(`${pathname}${url.search}`);
}
