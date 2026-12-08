import { shopConfig } from "@/lib/config";
import type { ShopConfig } from "@/lib/config/types";
import type { UcpCapabilityName } from "@/lib/ucp/types";

// The one UCP release the storefront serves. Its schemas are the ones published under this date on ucp.dev.
export const UCP_VERSION = "2026-08-25";

export const UCP_PROFILE_PATH = "/.well-known/ucp";
export const UCP_MCP_PATH = "/api/ucp/mcp";
// Where a continue_url points: the route that hands an agent's basket to the buyer's browser.
export const UCP_HANDOFF_PATH = "/api/ucp/handoff";
// The page that asks before an agent's basket replaces the cart or the account session a browser already has.
export const UCP_HANDOFF_CONFIRM_PATH = "/checkout/handoff";

const UCP_PUBLISHED = `https://ucp.dev/${UCP_VERSION}`;

export const UCP_SPEC_URL = `${UCP_PUBLISHED}/specification/overview`;

// Every capability the storefront implements, with where its release documents it. A capability is listed here only once its tools are registered in lib/ucp/tools/server.ts.
export const UCP_CAPABILITIES: Record<
  UcpCapabilityName,
  { extends?: UcpCapabilityName[]; schema: string; spec: string }
> = {
  "dev.ucp.common.ask": {
    schema: `${UCP_PUBLISHED}/schemas/common/ask.json`,
    spec: `${UCP_PUBLISHED}/specification/common/ask`,
  },
  "dev.ucp.shopping.cart": {
    schema: `${UCP_PUBLISHED}/schemas/shopping/cart.json`,
    spec: `${UCP_PUBLISHED}/specification/shopping/cart`,
  },
  "dev.ucp.shopping.catalog.lookup": {
    schema: `${UCP_PUBLISHED}/schemas/shopping/catalog_lookup.json`,
    spec: `${UCP_PUBLISHED}/specification/shopping/catalog/lookup`,
  },
  "dev.ucp.shopping.catalog.search": {
    schema: `${UCP_PUBLISHED}/schemas/shopping/catalog_search.json`,
    spec: `${UCP_PUBLISHED}/specification/shopping/catalog/search`,
  },
  "dev.ucp.shopping.checkout": {
    schema: `${UCP_PUBLISHED}/schemas/shopping/checkout.json`,
    spec: `${UCP_PUBLISHED}/specification/shopping/checkout`,
  },
  "dev.ucp.shopping.discount": {
    extends: ["dev.ucp.shopping.cart", "dev.ucp.shopping.checkout"],
    schema: `${UCP_PUBLISHED}/schemas/shopping/discount.json`,
    spec: `${UCP_PUBLISHED}/specification/shopping/extensions/discount`,
  },
};

// The services the capabilities belong to, each bound to MCP at the one endpoint.
export const UCP_SERVICES = {
  "dev.ucp.common": `${UCP_PUBLISHED}/services/common/mcp.openrpc.json`,
  "dev.ucp.shopping": `${UCP_PUBLISHED}/services/shopping/mcp.openrpc.json`,
};

export function isUcpEnabled(): boolean {
  const { ucp }: ShopConfig = shopConfig;
  return ucp.isEnabled;
}

// Where Markdown and llms.txt point agents, and undefined while the endpoint is off, so nothing advertises it.
export function getUcpProfileUrl(): string | undefined {
  return isUcpEnabled() ? toStorefrontUrl(UCP_PROFILE_PATH) : undefined;
}

// An absolute URL on the storefront's public origin, which is where UCP responses and the profile point.
export function toStorefrontUrl(path: string): string {
  return new URL(path, shopConfig.site.url).toString();
}
