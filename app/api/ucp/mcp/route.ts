import { isUcpEnabled } from "@/lib/ucp";
import { handleUcpMcpRequest } from "@/lib/ucp/mcp/server";

// The UCP endpoint for outside agents, over MCP. Its callers are programs, so it is not a BotID route; lib/ucp bounds what one request can ask for.
export async function POST(request: Request): Promise<Response> {
  if (!isUcpEnabled()) return new Response(null, { status: 404 });
  return handleUcpMcpRequest(request);
}

// MCP lets a client open a stream with GET; this server offers none.
export function GET(): Response {
  return new Response(null, {
    headers: { Allow: "POST", "Cache-Control": "no-store" },
    status: isUcpEnabled() ? 405 : 404,
  });
}
