import { isUcpEnabled } from "@/lib/ucp";
import { handleHandoffDecision, handleHandoffLink } from "@/lib/ucp/handoff/server";

// Where a UCP continue_url points: the buyer's browser takes over the basket an agent built and goes on to the cart or the checkout. It is a navigation, not a BotID route; placing the order on the checkout page is.
export async function GET(request: Request): Promise<Response> {
  if (!isUcpEnabled()) return new Response(null, { status: 404 });
  return handleHandoffLink(request);
}

// The confirmation page's answer, for a browser that already had a cart or an account session.
export async function POST(request: Request): Promise<Response> {
  if (!isUcpEnabled()) return new Response(null, { status: 404 });
  return handleHandoffDecision(request);
}
