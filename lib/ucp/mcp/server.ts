import { z } from "zod";

import { shopConfig } from "@/lib/config";
import { SfccRequestError } from "@/lib/sfcc/client/server";
import { UCP_CAPABILITIES, UCP_PROFILE_PATH, UCP_VERSION } from "@/lib/ucp";
import { invalidParams, UcpRpcError, unavailable } from "@/lib/ucp/errors";
import { negotiateCapabilities } from "@/lib/ucp/negotiation/server";
import type { UcpToolOutcome } from "@/lib/ucp/tools";
import { UCP_TOOLS, type UcpTool } from "@/lib/ucp/tools/server";
import type { UcpCapabilityName, UcpEnvelope, UcpErrorResponse } from "@/lib/ucp/types";

// A request is one JSON-RPC message with a handful of identifiers and a query.
const MAX_BODY_BYTES = 64 * 1024;

// The MCP revisions this server speaks, newest first. A client that asks for another is offered the newest.
const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];

type RpcId = number | string | null;

const rpcMessageSchema = z.looseObject({
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  jsonrpc: z.literal("2.0"),
  method: z.string().max(100),
  params: z.unknown().optional(),
});

const toolCallSchema = z.looseObject({
  arguments: z.record(z.string(), z.unknown()).optional(),
  name: z.string().max(100),
});

const metaSchema = z.looseObject({
  "ucp-agent": z.looseObject({ profile: z.string() }).optional(),
});

function respond(body: unknown, status = 200): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    headers: {
      "Cache-Control": "no-store",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    status,
  });
}

function rpcResult(id: RpcId, result: unknown): Response {
  return respond({ id, jsonrpc: "2.0", result });
}

function rpcError(id: RpcId, error: UcpRpcError): Response {
  return respond(
    {
      error: {
        code: error.rpcCode,
        ...(error.data ? { data: error.data } : {}),
        message: error.message,
      },
      id,
      jsonrpc: "2.0",
    },
    error.httpStatus,
  );
}

// What went wrong as the JSON-RPC error UCP defines for it. SFCC's own text stays in the log.
function toRpcError(error: unknown): UcpRpcError {
  if (error instanceof UcpRpcError) return error;
  console.error("UCP request failed:", error instanceof Error ? error.message : "unknown error");
  if (error instanceof SfccRequestError && error.status === 429) {
    return unavailable("Rate limit exceeded", 30, 429);
  }
  if (
    error instanceof SfccRequestError ||
    (error instanceof Error && error.message.startsWith("SFCC "))
  ) {
    return unavailable("The commerce backend is unavailable", 5);
  }
  return new UcpRpcError(-32603, "Internal error", 500);
}

// The request body as text, read no further than the cap.
async function readBody(request: Request): Promise<string | undefined> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return undefined;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

// The `ucp` member of a response: the version served and, of the negotiated capabilities, the one this operation belongs to with the extensions negotiated for it. A checkout's also carries the payment handler registry, which UCP requires there even when it is empty.
function envelope(tool: UcpTool, active: ReadonlySet<UcpCapabilityName>): UcpEnvelope {
  const names = [
    tool.capability,
    ...[...active].filter((name) => UCP_CAPABILITIES[name].extends?.includes(tool.capability)),
  ];
  return {
    capabilities: Object.fromEntries(names.map((name) => [name, [{ version: UCP_VERSION }]])),
    ...(tool.capability === "dev.ucp.shopping.checkout" ? { payment_handlers: {} } : {}),
    version: UCP_VERSION,
  };
}

// What SFCC refused, for a tool that did not turn the refusal into a message of its own: a 404 is something that no longer exists, and a 400 or 409 a request the platform can change and send again. Anything else is not a business outcome.
function toRefusalOutcome(error: unknown): UcpToolOutcome {
  if (!(error instanceof SfccRequestError) || ![400, 404, 409].includes(error.status)) throw error;
  console.error("UCP request refused by SFCC:", error.message);
  return error.status === 404
    ? {
        continueUrl: shopConfig.site.url,
        error: [
          {
            code: "not_found",
            content: "What the request names was not found or has expired",
            severity: "unrecoverable",
            type: "error",
          },
        ],
      }
    : {
        continueUrl: shopConfig.site.url,
        error: [
          {
            code: "request_refused",
            content: "The store did not accept the request. Change it and send it again.",
            severity: "recoverable",
            type: "error",
          },
        ],
      };
}

function errorResponse(
  outcome: Extract<UcpToolOutcome, { error: unknown }>,
  ucp: UcpEnvelope,
): UcpErrorResponse {
  return {
    ...(outcome.continueUrl ? { continue_url: outcome.continueUrl } : {}),
    messages: outcome.error,
    ucp: { ...ucp, status: "error" },
  };
}

// UCP's MCP binding: the response payload goes in `structuredContent`, and again as text for a client that reads only `content`.
function toolResult(id: RpcId, structuredContent: object): Response {
  return rpcResult(id, {
    content: [{ text: JSON.stringify(structuredContent), type: "text" }],
    structuredContent,
  });
}

async function callTool(id: RpcId, params: unknown): Promise<Response> {
  const call = toolCallSchema.safeParse(params);
  if (!call.success) throw invalidParams("tools/call takes a tool name and its arguments.");
  const tool = UCP_TOOLS.find((candidate) => candidate.name === call.data.name);
  if (!tool) throw invalidParams(`Unknown tool: ${call.data.name}`);

  const args = call.data.arguments ?? {};
  const parsedMeta = metaSchema.safeParse(args.meta ?? {});
  const run = tool.prepare(args);

  const active = await negotiateCapabilities(
    parsedMeta.success ? parsedMeta.data["ucp-agent"]?.profile : undefined,
  );
  if (!active.has(tool.capability)) {
    return toolResult(
      id,
      errorResponse(
        {
          continueUrl: shopConfig.site.url,
          error: [
            {
              code: "capabilities_incompatible",
              content: `The platform profile does not declare ${tool.capability} at version ${UCP_VERSION}, which ${tool.name} requires.`,
              severity: "unrecoverable",
              type: "error",
            },
          ],
        },
        { version: UCP_VERSION },
      ),
    );
  }

  const outcome = await run(active).catch(toRefusalOutcome);
  const ucp = envelope(tool, active);
  return toolResult(
    id,
    "error" in outcome ? errorResponse(outcome, ucp) : { ucp, ...outcome.body },
  );
}

// MCP validates `structuredContent` against a tool's output schema, and a response is either the operation's payload or UCP's error response, so the schema states what both share and names the UCP schema that defines the rest.
function outputSchema(tool: UcpTool) {
  return {
    description: `${UCP_CAPABILITIES[tool.capability].schema}${tool.output ? `#/$defs/${tool.output}` : ""}, or https://ucp.dev/${UCP_VERSION}/schemas/common/types/error_response.json when ucp.status is "error".`,
    properties: {
      ucp: {
        properties: { status: { enum: ["success", "error"] }, version: { const: UCP_VERSION } },
        required: ["version"],
        type: "object",
      },
    },
    required: ["ucp"],
    type: "object",
  };
}

// The arguments a tool takes: `meta` always, with the idempotency key where UCP requires one, then `id` and the payload as the tool has them.
function inputSchema(tool: UcpTool) {
  const agent = z.looseObject({
    profile: z.string().describe("The https URL of the calling platform's UCP profile."),
  });
  return z.toJSONSchema(
    z.object({
      meta: z
        .looseObject({
          ...(tool.requiresIdempotencyKey
            ? {
                "idempotency-key": z
                  .string()
                  .describe("A key unique to this operation, such as a UUID, for a safe retry."),
              }
            : {}),
          "ucp-agent": agent,
        })
        .describe("UCP request metadata, required on every call."),
      ...(tool.requiresId
        ? { id: z.string().describe("The id of the cart or checkout, from its latest response.") }
        : {}),
      ...(tool.input && tool.payloadKey ? { [tool.payloadKey]: tool.input } : {}),
    }),
    { io: "input" },
  );
}

function listTools() {
  return {
    tools: UCP_TOOLS.map((tool) => ({
      annotations: {
        destructiveHint: tool.name.startsWith("cancel_"),
        idempotentHint: tool.readOnly || tool.requiresId,
        openWorldHint: false,
        readOnlyHint: tool.readOnly,
      },
      description: tool.description,
      inputSchema: inputSchema(tool),
      name: tool.name,
      outputSchema: outputSchema(tool),
      title: tool.title,
    })),
  };
}

function initialize(params: unknown) {
  const requested = z.looseObject({ protocolVersion: z.string() }).safeParse(params);
  const version =
    requested.success && MCP_PROTOCOL_VERSIONS.includes(requested.data.protocolVersion)
      ? requested.data.protocolVersion
      : MCP_PROTOCOL_VERSIONS[0];
  return {
    capabilities: { tools: { listChanged: false } },
    instructions: `Universal Commerce Protocol ${UCP_VERSION} for ${shopConfig.site.name}. Every tools/call names the calling platform's profile URL in arguments.meta["ucp-agent"].profile; the business profile is at ${UCP_PROFILE_PATH}. Prices are integers in ISO 4217 minor units. A cart's or checkout's id is what gives access to it: keep the id from the latest response and share it with no one. Payment is always made by the buyer in a browser, at the checkout's continue_url.`,
    protocolVersion: version,
    serverInfo: { name: "ucp", title: shopConfig.site.name, version: UCP_VERSION },
  };
}

// One JSON-RPC message per POST, answered as JSON: MCP's streamable HTTP transport without a stream or a session, which no tool here needs.
export async function handleUcpMcpRequest(request: Request): Promise<Response> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")?.trim() ?? "")) {
    return rpcError(null, new UcpRpcError(-32600, "Send application/json", 415));
  }
  const body = await readBody(request);
  if (body === undefined) {
    return rpcError(null, new UcpRpcError(-32600, "The request is too large", 413));
  }

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return rpcError(null, new UcpRpcError(-32700, "Parse error", 400));
  }
  const message = rpcMessageSchema.safeParse(json);
  if (!message.success) {
    // A client's own response or a batch: neither is a request this server answers.
    return rpcError(null, new UcpRpcError(-32600, "Send one JSON-RPC 2.0 request", 400));
  }
  const { id, method, params } = message.data;
  if (id === undefined) return respond(undefined, 202);

  try {
    switch (method) {
      case "initialize":
        return rpcResult(id, initialize(params));
      case "ping":
        return rpcResult(id, {});
      case "tools/call":
        return await callTool(id, params);
      case "tools/list":
        return rpcResult(id, listTools());
      default:
        return rpcError(id, new UcpRpcError(-32601, `Method not found: ${method}`, 200));
    }
  } catch (error) {
    return rpcError(id, toRpcError(error));
  }
}
