import { z } from "zod";

import type { UcpCapabilityName, UcpMessage } from "@/lib/ucp/types";

// UCP's buyer context. Only the three market hints are read; the rest pass through unread.
export const contextSchema = z.looseObject({
  address_country: z
    .string()
    .max(64)
    .optional()
    .describe("The buyer's country as an ISO 3166-1 alpha-2 code; it selects the market."),
  currency: z
    .string()
    .max(8)
    .optional()
    .describe("Preferred ISO 4217 currency, and the currency a price filter is in."),
  language: z.string().max(35).optional().describe("Preferred language as a BCP 47 tag."),
});

/** What a tool's handler answers: the response body without its `ucp` member, or the messages of an error response. */
export type UcpToolOutcome =
  | { body: Record<string, unknown> }
  | { continueUrl?: string; error: UcpMessage[] };

/** What a tool's handler is told beside its payload. */
export interface UcpToolContext {
  /** The capabilities negotiated with the calling platform. */
  active: ReadonlySet<UcpCapabilityName>;
  /** The `id` argument; empty for a tool that takes none. */
  id: string;
}
