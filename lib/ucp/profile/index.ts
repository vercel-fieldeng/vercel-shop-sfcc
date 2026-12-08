import {
  toStorefrontUrl,
  UCP_CAPABILITIES,
  UCP_MCP_PATH,
  UCP_SERVICES,
  UCP_SPEC_URL,
  UCP_VERSION,
} from "@/lib/ucp";

// The business profile UCP has a platform read first: the one version served, the MCP endpoint of each service, and the capabilities implemented. No payment handler is offered and nothing is signed, so the registry is empty and there are no keys.
export function getBusinessProfile() {
  const endpoint = toStorefrontUrl(UCP_MCP_PATH);
  return {
    ucp: {
      capabilities: Object.fromEntries(
        Object.entries(UCP_CAPABILITIES).map(([name, { extends: parents, schema, spec }]) => [
          name,
          [{ ...(parents ? { extends: parents } : {}), schema, spec, version: UCP_VERSION }],
        ]),
      ),
      payment_handlers: {},
      services: Object.fromEntries(
        Object.entries(UCP_SERVICES).map(([name, schema]) => [
          name,
          [{ endpoint, schema, spec: UCP_SPEC_URL, transport: "mcp", version: UCP_VERSION }],
        ]),
      ),
      version: UCP_VERSION,
    },
  };
}
