import { createHash, randomBytes } from "node:crypto";

import { shopConfig } from "@/lib/config";
import { SFCC_REQUIRED_ENV } from "@/lib/sfcc/env";
import type { SfccTokenResponse } from "@/lib/sfcc/types";

function requireEnv(name: (typeof SFCC_REQUIRED_ENV)[number]): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}. See .env.example.`);
  return value;
}

export function getSfccConfig() {
  const shortCode = requireEnv("SFCC_SHORTCODE");
  // Same URL the commerce SDK builds. A short code of `<host>/<label>` points it at a host other than Salesforce's; SFCC_API_ORIGIN replaces the URL whole, which Shopper APIs served locally over http need.
  const scapiBaseUrl =
    process.env.SFCC_API_ORIGIN?.replace(/\/+$/, "") ||
    `https://${shortCode}.api.commercecloud.salesforce.com`;

  return {
    clientId: requireEnv("SFCC_CLIENT_ID"),
    organizationId: requireEnv("SFCC_ORGANIZATIONID"),
    // Sign-in reads the code from SLAS's redirect instead of following it, so nothing has to be served here.
    redirectUri: process.env.SFCC_REDIRECT_URI || `${shopConfig.site.url}/callback`,
    scapiBaseUrl,
    // A private SLAS client has a secret and a public one has none. Which requests are made, and how they are signed, follows from that.
    secret: process.env.SFCC_SECRET || undefined,
    siteId: requireEnv("SFCC_SITEID"),
  };
}

// Expiry is on the monotonic clock: it measures time held, and wall-clock reads are barred while prerendering.
let cachedToken: { expiresAt: number; value: string } | null = null;
let inflightToken: Promise<string> | null = null;

type SfccConfig = ReturnType<typeof getSfccConfig>;

function slasUrl(config: SfccConfig, endpoint: "authorize" | "login" | "logout" | "token"): string {
  return `${config.scapiBaseUrl}/shopper/auth/v1/organizations/${config.organizationId}/oauth2/${endpoint}`;
}

function basicAuth(user: string, password: string): string {
  return `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
}

function pkce(): { challenge: string; verifier: string } {
  const verifier = randomBytes(32).toString("base64url");
  return { challenge: createHash("sha256").update(verifier).digest("base64url"), verifier };
}

// The token endpoint. A private client signs the request with its secret; a public client has none and is known by the `client_id` in the grant. Returns undefined when SLAS refuses the grant.
async function requestSlasToken(
  config: SfccConfig,
  grant: Record<string, string>,
): Promise<SfccTokenResponse | undefined> {
  const response = await fetch(slasUrl(config, "token"), {
    body: new URLSearchParams(config.secret ? grant : { ...grant, client_id: config.clientId }),
    cache: "no-store",
    headers: {
      ...(config.secret ? { Authorization: basicAuth(config.clientId, config.secret) } : {}),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    method: "POST",
  });

  // SLAS answers a spent authorization code with a 400. A refresh token it no longer honors is a 400 or a 401; either way the shopper starts over, as in Salesforce's own storefronts.
  const refused =
    grant.grant_type === "refresh_token"
      ? response.status === 400 || response.status === 401
      : grant.grant_type !== "client_credentials" && response.status === 400;
  if (refused) return undefined;
  if (!response.ok) {
    throw new Error(`SFCC SLAS auth failed (${response.status}): ${await response.text()}`);
  }

  const data = (await response.json()) as SfccTokenResponse;
  if (!data.access_token) {
    throw new Error("SFCC SLAS auth response did not include access_token");
  }
  return data;
}

// A new guest for a public client, which cannot use the `client_credentials` grant: SLAS issues an authorization code for a guest, and the code is exchanged with the PKCE verifier.
async function requestPublicGuestToken(config: SfccConfig): Promise<SfccTokenResponse> {
  const { challenge, verifier } = pkce();
  const url = new URL(slasUrl(config, "authorize"));
  url.search = new URLSearchParams({
    channel_id: config.siteId,
    client_id: config.clientId,
    code_challenge: challenge,
    hint: "guest",
    redirect_uri: config.redirectUri,
    response_type: "code",
  }).toString();
  // SLAS answers with a redirect that carries the code; it is read here, never followed.
  const authorize = await fetch(url, { cache: "no-store", redirect: "manual" });
  const location = authorize.headers.get("location");
  const redirected = location ? new URL(location, config.redirectUri).searchParams : undefined;
  const code = redirected?.get("code");
  if (!code) {
    throw new Error(
      `SFCC SLAS guest authorization failed (${authorize.status}). A public client needs SFCC_REDIRECT_URI to be a redirect URI registered on it.`,
    );
  }
  const usid = redirected?.get("usid");
  const tokens = await requestSlasToken(config, {
    channel_id: config.siteId,
    code,
    code_verifier: verifier,
    grant_type: "authorization_code_pkce",
    redirect_uri: config.redirectUri,
    ...(usid ? { usid } : {}),
  });
  if (!tokens) throw new Error("SFCC SLAS refused the authorization code it issued");
  return tokens;
}

// A new guest, or with a refresh token the same shopper as before. Returns undefined when the refresh token is refused.
export async function requestSfccToken(
  refreshToken?: string,
): Promise<SfccTokenResponse | undefined> {
  const config = getSfccConfig();
  if (refreshToken) {
    // SLAS requires the channel on every token request; the client ID goes with a refresh as in Salesforce's SDK.
    return requestSlasToken(config, {
      channel_id: config.siteId,
      client_id: config.clientId,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });
  }
  if (!config.secret) return requestPublicGuestToken(config);
  return requestSlasToken(config, { channel_id: config.siteId, grant_type: "client_credentials" });
}

// The `error` code of a SLAS error response. It names the kind of failure and never carries what the shopper typed.
async function readOauthError(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
      return body.error;
    }
  } catch {
    // Not an OAuth error document; the status is all there is.
  }
  return "no error code";
}

// A registered customer's tokens, by SLAS's login for a first-party client, private or public. Returns undefined when the login or password is refused.
// The password goes to SLAS as Basic credentials and nowhere else: it is not stored, logged, or put in an error.
export async function requestSfccLogin(
  credentials: { login: string; password: string },
  // The guest's session ID, so the customer keeps the session and SFCC can find the guest's basket.
  usid?: string,
): Promise<SfccTokenResponse | undefined> {
  const config = getSfccConfig();
  const { challenge, verifier } = pkce();
  const shared = {
    channel_id: config.siteId,
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
  };

  const login = await fetch(slasUrl(config, "login"), {
    body: new URLSearchParams({
      ...shared,
      code_challenge: challenge,
      ...(usid ? { usid } : {}),
    }),
    cache: "no-store",
    headers: {
      Authorization: basicAuth(credentials.login, credentials.password),
      "Content-Type": "application/x-www-form-urlencoded",
      // A private client with strict client authentication is refused without its own credentials here.
      ...(config.secret
        ? {
            "x-slas-client-auth": Buffer.from(`${config.clientId}:${config.secret}`).toString(
              "base64",
            ),
          }
        : {}),
    },
    method: "POST",
    // SLAS answers with a redirect that carries the code; it is read here, never followed.
    redirect: "manual",
  });
  if (login.status === 401) {
    // The client's credentials went with the request, so what SLAS refused is the shopper's. Its error code is logged in case the client itself is misconfigured.
    console.warn(`SFCC SLAS refused a login (${await readOauthError(login)})`);
    return undefined;
  }
  const location = login.status === 303 ? login.headers.get("location") : null;
  const redirected = location ? new URL(location, config.redirectUri).searchParams : undefined;
  const code = redirected?.get("code");
  if (!code) throw new Error(`SFCC SLAS login failed (${login.status})`);

  const sessionId = redirected?.get("usid") ?? usid;
  const tokens = await requestSlasToken(config, {
    ...shared,
    code,
    code_verifier: verifier,
    grant_type: "authorization_code_pkce",
    ...(sessionId ? { usid: sessionId } : {}),
  });
  if (!tokens) throw new Error("SFCC SLAS refused the authorization code it issued");
  return tokens;
}

// Ends a registered customer's session: its refresh tokens stop working. An access token already issued works until it expires. SLAS takes this call for customers who signed in, never for guests.
export async function requestSfccLogout(accessToken: string, refreshToken: string): Promise<void> {
  const config = getSfccConfig();
  const url = new URL(slasUrl(config, "logout"));
  url.searchParams.set("channel_id", config.siteId);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("refresh_token", refreshToken);
  const response = await fetch(url, {
    cache: "no-store",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error(`SFCC SLAS logout failed (${response.status})`);
}

async function requestSfccAccessToken(): Promise<string> {
  const data = await requestSfccToken();
  if (!data) throw new Error("SFCC SLAS auth returned no token");

  const ttlMs = Math.max(60, (data.expires_in ?? 1800) - 60) * 1000;
  cachedToken = { expiresAt: performance.now() + ttlMs, value: data.access_token };
  return data.access_token;
}

// A guest token for catalog reads, shared by every request this instance serves.
export async function getSfccAccessToken(): Promise<string> {
  if (cachedToken && performance.now() < cachedToken.expiresAt) return cachedToken.value;
  if (!inflightToken) {
    inflightToken = requestSfccAccessToken().finally(() => {
      inflightToken = null;
    });
  }
  return inflightToken;
}

type SearchParamValue = string | string[] | undefined;

async function scapiRequest(
  path: string,
  searchParams: Record<string, SearchParamValue> | undefined,
  token: string,
): Promise<Response> {
  const config = getSfccConfig();
  const url = new URL(`${config.scapiBaseUrl}${path}`);
  url.searchParams.set("siteId", config.siteId);
  for (const [key, value] of Object.entries(searchParams ?? {})) {
    if (Array.isArray(value)) {
      for (const item of value) url.searchParams.append(key, item);
    } else if (value !== undefined) {
      url.searchParams.set(key, value);
    }
  }
  return fetch(url, { cache: "no-store", headers: { Authorization: `Bearer ${token}` } });
}

// Returns undefined for a 404 so callers can tell "no such record" from a failure.
export async function sfccScapiFetch<T>(
  path: string,
  searchParams?: Record<string, SearchParamValue>,
): Promise<T | undefined> {
  let response = await scapiRequest(path, searchParams, await getSfccAccessToken());
  if (response.status === 401) {
    // The token was revoked or the signing key rotated before our copy expired.
    cachedToken = null;
    response = await scapiRequest(path, searchParams, await getSfccAccessToken());
  }

  if (response.status === 404) return undefined;
  if (!response.ok) {
    throw new Error(`SFCC SCAPI ${path} failed (${response.status}): ${await response.text()}`);
  }
  return (await response.json()) as T;
}

export class SfccRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly detail?: string,
    /** The last segment of the problem's `type`, such as `customer-not-found`. */
    readonly type?: string,
    readonly title?: string,
  ) {
    super(message);
    this.name = "SfccRequestError";
  }
}

// A request as one shopper: baskets, orders, and the customer record belong to the shopper the token names.
export async function sfccShopperRequest(
  token: string,
  method: "DELETE" | "GET" | "PATCH" | "POST" | "PUT",
  path: string,
  body?: unknown,
): Promise<Response> {
  const config = getSfccConfig();
  const url = new URL(`${config.scapiBaseUrl}${path}`);
  url.searchParams.set("siteId", config.siteId);

  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  // SFCC refuses a POST, PUT, or PATCH that names no content type, even one without a body.
  if (method === "PATCH" || method === "POST" || method === "PUT") {
    headers["Content-Type"] = "application/json";
  }
  const response = await fetch(url, {
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
    headers,
    method,
  });

  if (!response.ok) {
    const text = await response.text();
    let detail: string | undefined;
    let title: string | undefined;
    let type: string | undefined;
    try {
      const problem: unknown = JSON.parse(text);
      if (problem && typeof problem === "object") {
        if ("detail" in problem && typeof problem.detail === "string") detail = problem.detail;
        if ("title" in problem && typeof problem.title === "string") title = problem.title;
        if ("type" in problem && typeof problem.type === "string") {
          type = problem.type.split("/").at(-1);
        }
      }
    } catch {
      // Not a problem document; the status is all there is.
    }
    throw new SfccRequestError(
      `SFCC ${method} ${path.split("?")[0]} failed (${response.status})`,
      response.status,
      detail,
      type,
      title,
    );
  }
  return response;
}

// The same request, for the endpoints that answer with a document or, as a 204, with none.
export async function sfccShopperFetchOptional<T>(
  token: string,
  method: "DELETE" | "GET" | "PATCH" | "POST" | "PUT",
  path: string,
  body?: unknown,
): Promise<T | undefined> {
  const response = await sfccShopperRequest(token, method, path, body);
  const text = response.status === 204 ? "" : await response.text();
  return text ? (JSON.parse(text) as T) : undefined;
}

// The same request, for the endpoints that always answer with a document.
export async function sfccShopperFetch<T>(
  token: string,
  method: "DELETE" | "GET" | "PATCH" | "POST" | "PUT",
  path: string,
  body?: unknown,
): Promise<T> {
  const document = await sfccShopperFetchOptional<T>(token, method, path, body);
  if (document === undefined) {
    throw new Error(`SFCC ${method} ${path.split("?")[0]} answered without a document`);
  }
  return document;
}
