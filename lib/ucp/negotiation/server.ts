import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import type { Transform } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

import { z } from "zod";

import { UCP_CAPABILITIES, UCP_VERSION } from "@/lib/ucp";
import { negotiationError, unavailable, UcpRpcError } from "@/lib/ucp/errors";
import type { UcpCapabilityName } from "@/lib/ucp/types";

// A profile is a small manifest; UCP asks for a bound no lower than 128 KiB.
const MAX_PROFILE_BYTES = 256 * 1024;
const MAX_PROFILE_URL_LENGTH = 2048;
const FETCH_TIMEOUT_MS = 4000;
// How long a fetched profile, or a failure to fetch one, is kept: the origin's max-age, never under UCP's 60 second floor.
const MIN_TTL_MS = 60_000;
const MAX_TTL_MS = 60 * 60_000;
// The discovery footprint stays fixed however many profile URLs callers name.
const MAX_CACHED_PROFILES = 200;
const MAX_CONCURRENT_FETCHES = 8;

// The special-purpose address registries of RFC 6890 and its updates, plus multicast: loopback, private, link-local with the cloud metadata address, carrier NAT, documentation, and reserved ranges.
const SPECIAL_USE = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  SPECIAL_USE.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  // An IPv4-mapped address is checked against the IPv4 list, so it has no entry here. The translation prefixes reach IPv4 hosts too and are refused whole.
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const) {
  SPECIAL_USE.addSubnet(network, prefix, "ipv6");
}

export function isSpecialUseAddress(address: string): boolean {
  const family = isIP(address);
  // Text that is not an address cannot be connected to safely.
  if (family === 0) return true;
  return SPECIAL_USE.check(address, family === 6 ? "ipv6" : "ipv4");
}

class SpecialUseAddressError extends Error {}

// Resolves the host and refuses it when any of its addresses is special-use. The connection is made to the addresses checked here, so a second DNS answer cannot swap in another.
const lookupPublicAddress: LookupFunction = (hostname, options, callback) => {
  dnsLookup(
    hostname,
    { all: true, family: options.family, hints: options.hints },
    (error, found) => {
      const addresses: LookupAddress[] = found ?? [];
      if (error || addresses.length === 0) {
        callback(error ?? new Error("The host has no address"), "", 0);
        return;
      }
      if (addresses.some(({ address }) => isSpecialUseAddress(address))) {
        callback(new SpecialUseAddressError(), "", 0);
        return;
      }
      const [first] = addresses;
      if (options.all) callback(null, addresses);
      else if (first) callback(null, first.address, first.family);
    },
  );
};

// The URL a platform names as its profile, when it is one UCP lets a business dereference: absolute, https, no credentials, the default port, and no special-use address literal.
function parseProfileUrl(profile: string): URL {
  if (profile.length > MAX_PROFILE_URL_LENGTH || !URL.canParse(profile)) {
    throw negotiationError("invalid_profile_url", "The platform profile URL is not a valid URL.");
  }
  const url = new URL(profile);
  if (url.protocol !== "https:") {
    throw negotiationError("invalid_profile_url", "The platform profile URL must use https.");
  }
  if (url.username || url.password || url.port) {
    throw negotiationError(
      "invalid_profile_url",
      "The platform profile URL must not carry credentials or a port.",
    );
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) !== 0 && isSpecialUseAddress(host)) {
    throw negotiationError(
      "invalid_profile_url",
      "The platform profile URL resolves to a special-use address.",
    );
  }
  url.hash = "";
  return url;
}

// The stream that undoes a response's content encoding: null when there is none to undo, undefined for one that is not accepted.
function toDecoder(encoding: string | undefined): Transform | null | undefined {
  switch (encoding?.trim().toLowerCase()) {
    case undefined:
    case "":
    case "identity":
      return null;
    case "br":
      return createBrotliDecompress();
    case "deflate":
      return createInflate();
    case "gzip":
      return createGunzip();
    default:
      return undefined;
  }
}

interface FetchedDocument {
  body: string;
  cacheControl: string | undefined;
}

// One GET with no redirect following, a deadline for the whole exchange, and a cap on the body.
function fetchProfileDocument(url: URL): Promise<FetchedDocument> {
  return new Promise((resolve, reject) => {
    const request = httpsRequest(
      url,
      {
        agent: false,
        headers: {
          Accept: "application/json",
          "Accept-Encoding": "identity",
          "User-Agent": "ucp-business-profile-fetch",
        },
        lookup: lookupPublicAddress,
        method: "GET",
      },
      (response) => {
        const fail = (error: UcpRpcError) => {
          response.destroy();
          reject(error);
        };
        const status = response.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          fail(
            negotiationError(
              "profile_unreachable",
              "The platform profile URL answered with a redirect, which is not followed.",
            ),
          );
          return;
        }
        if (status < 200 || status >= 300) {
          fail(
            negotiationError(
              "profile_unreachable",
              `The platform profile URL answered with status ${status}.`,
            ),
          );
          return;
        }
        const contentType = response.headers["content-type"] ?? "";
        if (!/^application\/(?:[\w.-]+\+)?json(?:\s*;|$)/i.test(contentType.trim())) {
          fail(
            negotiationError(
              "profile_malformed",
              "The platform profile is not served as application/json.",
            ),
          );
          return;
        }
        // The request asks for no encoding; a server that compresses anyway is decoded, under the same cap.
        const decoder = toDecoder(response.headers["content-encoding"]);
        if (decoder === undefined) {
          fail(
            negotiationError(
              "profile_malformed",
              "The platform profile is served in an encoding that is not accepted.",
            ),
          );
          return;
        }
        const body = decoder ? response.pipe(decoder) : response;

        const chunks: Buffer[] = [];
        let size = 0;
        body.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_PROFILE_BYTES) {
            body.destroy();
            fail(negotiationError("profile_malformed", "The platform profile is too large."));
            return;
          }
          chunks.push(chunk);
        });
        body.on("end", () => {
          const cacheControl = response.headers["cache-control"];
          resolve({ body: Buffer.concat(chunks).toString("utf8"), cacheControl });
        });
        if (decoder) {
          decoder.on("error", () => {
            fail(
              negotiationError("profile_malformed", "The platform profile could not be decoded."),
            );
          });
        }
        response.on("error", () => {
          reject(
            negotiationError("profile_unreachable", "The platform profile could not be read."),
          );
        });
      },
    );
    request.setTimeout(FETCH_TIMEOUT_MS);
    const deadline = setTimeout(() => request.destroy(new Error("timeout")), FETCH_TIMEOUT_MS);
    request.on("timeout", () => request.destroy(new Error("timeout")));
    request.on("close", () => clearTimeout(deadline));
    request.on("error", (error: NodeJS.ErrnoException) => {
      if (error instanceof SpecialUseAddressError) {
        reject(
          negotiationError(
            "invalid_profile_url",
            "The platform profile URL resolves to a special-use address.",
          ),
        );
      } else if (error.code === "ENOTFOUND" || error.code === "EAI_AGAIN") {
        reject(
          negotiationError("invalid_profile_url", "The platform profile host does not resolve."),
        );
      } else {
        reject(
          negotiationError(
            "profile_unreachable",
            error.message === "timeout"
              ? "The platform profile did not arrive in time."
              : "The platform profile could not be fetched.",
          ),
        );
      }
    });
    request.end();
  });
}

const versionSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const nameSchema = z
  .string()
  .regex(/^[a-z](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9_-]*[a-z0-9_])?)+$/);
const entityShape = {
  config: z.record(z.string(), z.unknown()).optional(),
  id: z.string().optional(),
  schema: z.string().optional(),
  spec: z.string().optional(),
  version: versionSchema,
};

// UCP's platform profile schema (profile.json, platform_schema): the registries that must be present even when empty, and what each kind of entry must declare. Members it does not define are let through.
const platformProfileSchema = z.looseObject({
  keys: z.array(z.looseObject({ kid: z.string(), kty: z.string() })).optional(),
  ucp: z.looseObject({
    capabilities: z
      .record(
        nameSchema,
        z.array(
          z.looseObject({
            ...entityShape,
            extends: z.union([nameSchema, z.array(nameSchema).min(1)]).optional(),
            schema: z.string(),
            spec: z.string(),
          }),
        ),
      )
      .optional(),
    payment_handlers: z.record(
      nameSchema,
      z.array(
        z.looseObject({ ...entityShape, id: z.string(), schema: z.string(), spec: z.string() }),
      ),
    ),
    services: z.record(
      nameSchema,
      z.array(
        z
          .looseObject({
            ...entityShape,
            endpoint: z.string().optional(),
            spec: z.string(),
            transport: z.enum(["a2a", "embedded", "mcp", "rest"]),
          })
          .refine((service) => service.transport === "a2a" || service.schema !== undefined),
      ),
    ),
    version: versionSchema,
  }),
});

/** What negotiation needs of a platform profile: its protocol version and the versions it declares per capability. */
interface PlatformProfile {
  capabilities: Record<string, string[]>;
  version: string;
}

function parsePlatformProfile(body: string): PlatformProfile {
  let document: unknown;
  try {
    document = JSON.parse(body);
  } catch {
    throw negotiationError("profile_malformed", "The platform profile is not valid JSON.");
  }
  const parsed = platformProfileSchema.safeParse(document);
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    throw negotiationError(
      "profile_malformed",
      `The platform profile violates the UCP profile schema at ${issue?.path.join(".") || "its root"}.`,
    );
  }
  return {
    capabilities: Object.fromEntries(
      Object.entries(parsed.data.ucp.capabilities ?? {}).map(([name, entries]) => [
        name,
        entries.map((entry) => entry.version),
      ]),
    ),
    version: parsed.data.ucp.version,
  };
}

function toTtlMs(cacheControl: string | undefined): number {
  const maxAge = /(?:^|,)\s*max-age=(\d+)/i.exec(cacheControl ?? "");
  const seconds = maxAge ? Number(maxAge[1]) : 0;
  return Math.min(Math.max(seconds * 1000, MIN_TTL_MS), MAX_TTL_MS);
}

type CachedProfile = { expiresAt: number } & (
  | { error: UcpRpcError }
  | { profile: PlatformProfile }
);

// Insertion order is recency: an entry read or written moves to the end, and the oldest is dropped at the cap. Expiry is on the monotonic clock.
const profileCache = new Map<string, CachedProfile>();
const inflight = new Map<string, Promise<PlatformProfile>>();

function remember(key: string, entry: CachedProfile): void {
  profileCache.delete(key);
  profileCache.set(key, entry);
  if (profileCache.size > MAX_CACHED_PROFILES) {
    const oldest = profileCache.keys().next();
    if (!oldest.done) profileCache.delete(oldest.value);
  }
}

async function loadPlatformProfile(url: URL): Promise<PlatformProfile> {
  const key = url.toString();
  try {
    const { body, cacheControl } = await fetchProfileDocument(url);
    const profile = parsePlatformProfile(body);
    remember(key, { expiresAt: performance.now() + toTtlMs(cacheControl), profile });
    return profile;
  } catch (error) {
    // A failure is kept for the floor too, so a URL that keeps failing is not fetched on every request.
    if (error instanceof UcpRpcError) {
      remember(key, { error, expiresAt: performance.now() + MIN_TTL_MS });
    }
    throw error;
  } finally {
    inflight.delete(key);
  }
}

async function getPlatformProfile(profileUrl: string): Promise<PlatformProfile> {
  const url = parseProfileUrl(profileUrl);
  const key = url.toString();

  const cached = profileCache.get(key);
  if (cached && performance.now() < cached.expiresAt) {
    remember(key, cached);
    if ("error" in cached) throw cached.error;
    return cached.profile;
  }

  const pending = inflight.get(key);
  if (pending) return pending;
  if (inflight.size >= MAX_CONCURRENT_FETCHES) {
    throw unavailable("Platform profile discovery is busy", 1);
  }
  const loading = loadPlatformProfile(url);
  inflight.set(key, loading);
  return loading;
}

// UCP's intersection algorithm over the capabilities the storefront implements: a capability is active when the platform declares it at the version served, and an extension only while one of its parents is.
function intersect(platform: PlatformProfile): Set<UcpCapabilityName> {
  const active = new Set<UcpCapabilityName>();
  for (const name of Object.keys(UCP_CAPABILITIES) as UcpCapabilityName[]) {
    if (platform.capabilities[name]?.includes(UCP_VERSION)) active.add(name);
  }
  for (let pruned = true; pruned;) {
    pruned = false;
    for (const name of active) {
      const parents = UCP_CAPABILITIES[name].extends;
      if (parents && !parents.some((parent) => active.has(parent))) {
        active.delete(name);
        pruned = true;
      }
    }
  }
  return active;
}

// The capabilities a request may use, from the platform profile it names. Throws the negotiation error UCP defines when the profile cannot be used; an empty or insufficient set is the caller's to report, as a business outcome.
export async function negotiateCapabilities(
  profileUrl: string | undefined,
): Promise<Set<UcpCapabilityName>> {
  if (!profileUrl) {
    throw negotiationError(
      "invalid_profile_url",
      'Name your platform profile URL in meta["ucp-agent"].profile.',
    );
  }
  const platform = await getPlatformProfile(profileUrl);
  if (platform.version !== UCP_VERSION) {
    throw negotiationError(
      "version_unsupported",
      `Protocol version ${platform.version} is not supported. This business supports version ${UCP_VERSION}.`,
    );
  }
  return intersect(platform);
}
