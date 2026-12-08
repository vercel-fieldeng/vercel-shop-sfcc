import { createHash } from "node:crypto";

import { isUcpEnabled } from "@/lib/ucp";
import { getBusinessProfile } from "@/lib/ucp/profile";

// UCP has a profile served without redirects, cacheable by shared caches for at least a minute, and with a validator.
export function GET(): Response {
  if (!isUcpEnabled()) return new Response(null, { status: 404 });

  const body = JSON.stringify(getBusinessProfile());
  return new Response(body, {
    headers: {
      "Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
      "Content-Type": "application/json",
      ETag: `"${createHash("sha256").update(body).digest("base64url").slice(0, 27)}"`,
    },
  });
}
