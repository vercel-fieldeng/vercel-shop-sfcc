import { isUcpEnabled } from "@/lib/ucp";
import { handleHandoffDecision, handleHandoffLink } from "@/lib/ucp/handoff/server";

// Where a UCP continue_url points: the cart an agent built is copied into the basket of whoever opens the link, and the browser goes on to the cart or the checkout. It is a navigation, not a BotID route; placing the order on the checkout page is.
export async function GET(request: Request): Promise<Response> {
  if (!isUcpEnabled()) return new Response(null, { status: 404 });
  return handleHandoffLink(request);
}

// Next.js would answer a HEAD by running GET, and a scanner's HEAD is not a visitor opening the link.
export function HEAD(): Response {
  return new Response(null, {
    headers: { Allow: "GET, POST", "Cache-Control": "no-store" },
    status: isUcpEnabled() ? 405 : 404,
  });
}

// The confirmation page's answer, for a browser whose cart already held other items.
export async function POST(request: Request): Promise<Response> {
  if (!isUcpEnabled()) return new Response(null, { status: 404 });
  return handleHandoffDecision(request);
}
