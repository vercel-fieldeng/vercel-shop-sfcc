import { createHash } from "node:crypto";

import { requestSfccToken } from "@/lib/sfcc/client/server";

// A guest's refresh token lasts thirty days on SLAS, for a token response that does not say.
const GUEST_REFRESH_SECONDS = 30 * 24 * 60 * 60;
// An access token is dropped two minutes early, so a request of several basket calls never ends on an expired one.
const EXPIRY_MARGIN_SECONDS = 120;
const MAX_CACHED_SESSIONS = 500;

/** The SLAS guest a UCP cart belongs to. */
export interface GuestSession {
  accessToken: string;
  /** When the refresh token stops working, in seconds since the epoch. */
  expiresAt: number;
  refreshToken: string;
}

// Access tokens by a digest of the refresh token they came from, so a cart's calls within half an hour share one. It holds no cart: an instance without the entry asks SLAS again. Expiry is on the monotonic clock.
const accessTokens = new Map<string, { accessToken: string; expiresAt: number }>();

function cacheKey(refreshToken: string): string {
  return createHash("sha256").update(refreshToken).digest("base64url");
}

function remember(refreshToken: string, accessToken: string, expiresIn: number | undefined): void {
  const key = cacheKey(refreshToken);
  accessTokens.delete(key);
  accessTokens.set(key, {
    accessToken,
    expiresAt: performance.now() + Math.max((expiresIn ?? 1800) - EXPIRY_MARGIN_SECONDS, 0) * 1000,
  });
  if (accessTokens.size > MAX_CACHED_SESSIONS) {
    const oldest = accessTokens.keys().next();
    if (!oldest.done) accessTokens.delete(oldest.value);
  }
}

// Drops a guest's cached access token, once SFCC has refused it.
export function forgetGuestSession(refreshToken: string): void {
  accessTokens.delete(cacheKey(refreshToken));
}

// A new SLAS guest, for one cart. SFCC allows a shopper one open basket, and each cart has its own guest.
export async function createGuestSession(): Promise<GuestSession> {
  const tokens = await requestSfccToken();
  if (!tokens?.refresh_token) throw new Error("SFCC SLAS auth returned no refresh token");
  remember(tokens.refresh_token, tokens.access_token, tokens.expires_in);
  return {
    accessToken: tokens.access_token,
    expiresAt:
      Math.floor(Date.now() / 1000) + (tokens.refresh_token_expires_in ?? GUEST_REFRESH_SECONDS),
    refreshToken: tokens.refresh_token,
  };
}

// An access token for the guest a refresh token names, and the refresh token to keep. SLAS does not regenerate a private client's refresh token, so it is normally the one given; a different one is returned for the caller to seal. Undefined when SLAS no longer accepts the token.
export async function resumeGuestSession(
  refreshToken: string,
): Promise<Pick<GuestSession, "accessToken" | "refreshToken"> | undefined> {
  const cached = accessTokens.get(cacheKey(refreshToken));
  if (cached && performance.now() < cached.expiresAt) {
    return { accessToken: cached.accessToken, refreshToken };
  }
  const tokens = await requestSfccToken(refreshToken);
  if (!tokens) return undefined;
  const kept = tokens.refresh_token || refreshToken;
  remember(kept, tokens.access_token, tokens.expires_in);
  return { accessToken: tokens.access_token, refreshToken: kept };
}
