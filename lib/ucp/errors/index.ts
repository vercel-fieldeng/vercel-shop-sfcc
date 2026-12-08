import { shopConfig } from "@/lib/config";

type NegotiationErrorCode =
  | "invalid_profile_url"
  | "profile_malformed"
  | "profile_unreachable"
  | "version_unsupported";

// The HTTP status UCP pairs with each negotiation error; over MCP it accompanies JSON-RPC error -32001.
const NEGOTIATION_STATUS: Record<NegotiationErrorCode, number> = {
  invalid_profile_url: 400,
  profile_malformed: 422,
  profile_unreachable: 424,
  version_unsupported: 422,
};

/** A failure answered as a JSON-RPC error with its HTTP status, as opposed to a business outcome inside a result. */
export class UcpRpcError extends Error {
  constructor(
    readonly rpcCode: number,
    message: string,
    readonly httpStatus: number,
    readonly data?: Record<string, number | string>,
  ) {
    super(message);
    this.name = "UcpRpcError";
  }
}

// `content` is for the calling agent's developer and never holds what an upstream answered.
export function negotiationError(code: NegotiationErrorCode, content: string): UcpRpcError {
  return new UcpRpcError(
    -32001,
    code === "version_unsupported" ? "Protocol version not supported" : "UCP discovery failed",
    NEGOTIATION_STATUS[code],
    { code, content, continue_url: shopConfig.site.url },
  );
}

export function invalidParams(message: string): UcpRpcError {
  return new UcpRpcError(-32602, message, 200);
}

// Tells the caller to come back: the storefront or SFCC cannot take the request now.
export function unavailable(
  message: string,
  retryAfterSeconds: number,
  httpStatus = 503,
): UcpRpcError {
  return new UcpRpcError(-32000, message, httpStatus, { retry_after: retryAfterSeconds });
}
