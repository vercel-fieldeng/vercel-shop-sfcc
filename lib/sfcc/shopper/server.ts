import { requestSfccLogin, requestSfccLogout, requestSfccToken } from "@/lib/sfcc/client/server";
import type { SfccTokenResponse } from "@/lib/sfcc/types";

const ACCESS_COOKIE = "sfcc_at";
const REFRESH_COOKIE = "sfcc_rt";
// The life SLAS gives a refresh token, for a token response that does not say: thirty days for a guest, ninety for a customer who signed in.
const GUEST_REFRESH_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
const REGISTERED_REFRESH_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;
// Drop the access token a minute early so it is never sent on the edge of expiry.
const EXPIRY_MARGIN_SECONDS = 60;

export interface ShopperCookie {
  /** Seconds to keep the cookie; 0 removes it. */
  maxAge: number;
  name: string;
  value: string;
}

export interface ShopperSession {
  accessToken: string;
  /** The cookies to store, when the tokens changed. */
  cookies: ShopperCookie[];
  /** The registered customer's ID. Absent for a guest. */
  customerId?: string;
  /** The ID SFCC files this shopper's baskets under: the customer's once signed in, otherwise the guest's. */
  shopperId?: string;
  /** The same cookies as `Set-Cookie` values, for a Route Handler's response. */
  setCookies: string[];
  /** The SLAS session ID, which a guest keeps when they sign in. */
  usid?: string;
}

function readCookie(header: string | null | undefined, name: string): string | undefined {
  if (!header) return undefined;
  const match = header.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match?.[1] ? decodeURIComponent(match[1]) : undefined;
}

// Token cookies are never readable by scripts and are sent only over HTTPS in production.
export function serializeShopperCookie({ maxAge, name, value }: ShopperCookie): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function claim(value: unknown, name: string): string | undefined {
  if (typeof value !== "string") return undefined;
  return value
    .split("::")
    .find((part) => part.startsWith(`${name}:`))
    ?.slice(name.length + 1);
}

// Reads who a token says it is without verifying it. That is enough to choose what to render: SFCC verifies the token on every request that returns or changes the shopper's data.
function readIdentity(
  accessToken: string,
): Pick<ShopperSession, "customerId" | "shopperId" | "usid"> {
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8"),
    );
    if (!payload || typeof payload !== "object") return {};
    // The `isb` claim carries the guest customer ID as `gcid` and, once signed in, the registered one as `rcid`.
    const customerId = "isb" in payload ? claim(payload.isb, "rcid") : undefined;
    const shopperId = customerId ?? ("isb" in payload ? claim(payload.isb, "gcid") : undefined);
    const usid = "sub" in payload ? claim(payload.sub, "usid") : undefined;
    return {
      ...(customerId ? { customerId } : {}),
      ...(shopperId ? { shopperId } : {}),
      ...(usid ? { usid } : {}),
    };
  } catch {
    return {};
  }
}

function toSession(accessToken: string, cookies: ShopperCookie[] = []): ShopperSession {
  return {
    accessToken,
    cookies,
    setCookies: cookies.map(serializeShopperCookie),
    ...readIdentity(accessToken),
  };
}

function fromTokens(tokens: SfccTokenResponse): ShopperSession {
  const accessMaxAge = Math.max((tokens.expires_in ?? 1800) - EXPIRY_MARGIN_SECONDS, 60);
  const refreshMaxAge = readIdentity(tokens.access_token).customerId
    ? REGISTERED_REFRESH_MAX_AGE_SECONDS
    : GUEST_REFRESH_MAX_AGE_SECONDS;
  return toSession(tokens.access_token, [
    { maxAge: accessMaxAge, name: ACCESS_COOKIE, value: tokens.access_token },
    ...(tokens.refresh_token
      ? [
          {
            maxAge: tokens.refresh_token_expires_in ?? refreshMaxAge,
            name: REFRESH_COOKIE,
            value: tokens.refresh_token,
          },
        ]
      : []),
  ]);
}

// The shopper behind a request: a guest, or a customer who signed in. A cart belongs to this shopper, so the same shopper must present the same identity each time.
export async function getShopperSession(
  cookieHeader: string | null | undefined,
  options: { create: true },
): Promise<ShopperSession>;
export async function getShopperSession(
  cookieHeader: string | null | undefined,
  options?: { create?: boolean },
): Promise<ShopperSession | undefined>;
export async function getShopperSession(
  cookieHeader: string | null | undefined,
  options: { create?: boolean } = {},
): Promise<ShopperSession | undefined> {
  const accessToken = readCookie(cookieHeader, ACCESS_COOKIE);
  if (accessToken) return toSession(accessToken);

  const refreshToken = readCookie(cookieHeader, REFRESH_COOKIE);
  if (refreshToken) {
    const refreshed = await requestSfccToken(refreshToken);
    if (refreshed) return fromTokens(refreshed);
  }

  if (!options.create) return undefined;
  const created = await requestSfccToken();
  if (!created) throw new Error("SFCC SLAS auth returned no token");
  return fromTokens(created);
}

// The session a refresh token keeps open, with a new access token and the cookies that hold both, for a caller that carries the refresh token somewhere other than the shopper's cookies. Undefined when SFCC no longer accepts the token.
export async function resumeShopperSession(
  refreshToken: string,
): Promise<ShopperSession | undefined> {
  const refreshed = await requestSfccToken(refreshToken);
  return refreshed ? fromTokens(refreshed) : undefined;
}

// The registered customer a request's access token names, without a network call.
export function readCustomerId(cookieHeader: string | null | undefined): string | undefined {
  const accessToken = readCookie(cookieHeader, ACCESS_COOKIE);
  return accessToken ? readIdentity(accessToken).customerId : undefined;
}

// For the proxy: the cookies that replace an expired access token, or remove a refresh token SFCC no longer accepts. Undefined when there is nothing to change.
export async function refreshShopperCookies(
  cookieHeader: string | null | undefined,
): Promise<ShopperCookie[] | undefined> {
  if (readCookie(cookieHeader, ACCESS_COOKIE)) return undefined;
  const refreshToken = readCookie(cookieHeader, REFRESH_COOKIE);
  if (!refreshToken) return undefined;
  try {
    const refreshed = await requestSfccToken(refreshToken);
    return refreshed
      ? fromTokens(refreshed).cookies
      : [{ maxAge: 0, name: REFRESH_COOKIE, value: "" }];
  } catch {
    // SFCC could not be reached; the request goes on as it came.
    return undefined;
  }
}

// Signs a customer in. A guest's session ID goes with the login, which is how SFCC knows whose basket to transfer afterwards. Returns undefined when the login or password is refused.
export async function signInShopper(
  cookieHeader: string | null | undefined,
  credentials: { login: string; password: string },
): Promise<ShopperSession | undefined> {
  const current = await getShopperSession(cookieHeader).catch(() => undefined);
  const guestUsid = current && !current.customerId ? current.usid : undefined;
  const tokens = await requestSfccLogin(credentials, guestUsid);
  return tokens ? fromTokens(tokens) : undefined;
}

// Ends a signed-in customer's session with SFCC and returns the cookies that remove the shopper's tokens from the browser. A guest's tokens are only forgotten: SLAS's logout is not for guests.
export async function signOutShopper(
  cookieHeader: string | null | undefined,
): Promise<Pick<ShopperSession, "cookies" | "setCookies">> {
  let accessToken = readCookie(cookieHeader, ACCESS_COOKIE);
  let refreshToken = readCookie(cookieHeader, REFRESH_COOKIE);
  // The browser forgets the tokens whether or not SFCC can be told.
  try {
    if (!accessToken && refreshToken) {
      // Logging out takes an access token, so an expired one is renewed first.
      const renewed = await requestSfccToken(refreshToken);
      accessToken = renewed?.access_token;
      refreshToken = renewed?.refresh_token;
    }
    if (accessToken && refreshToken && readIdentity(accessToken).customerId) {
      await requestSfccLogout(accessToken, refreshToken);
    }
  } catch {
    // The session ends on its own when its refresh token expires.
  }
  const cookies = [
    { maxAge: 0, name: ACCESS_COOKIE, value: "" },
    { maxAge: 0, name: REFRESH_COOKIE, value: "" },
  ];
  return { cookies, setCookies: cookies.map(serializeShopperCookie) };
}
