import { z } from "zod";

import { shopConfig } from "@/lib/config";
import { couponStateMessages, toUcpDiscounts, toUcpLineItems, toUcpTotals } from "@/lib/ucp/basket";
import {
  BasketGoneError,
  type BasketSession,
  createBasketSession,
  currencyMessages,
  deleteBasketSession,
  lineItemsSchema,
  openBasketSession,
  replaceCodes,
  replaceLines,
  screenLines,
  sharedRequestShape,
} from "@/lib/ucp/basket/server";
import { mintContinueUrl } from "@/lib/ucp/handoff/server";
import { resolveUcpMarket } from "@/lib/ucp/market";
import type { UcpToolContext, UcpToolOutcome } from "@/lib/ucp/tools";
import type { UcpMessage } from "@/lib/ucp/types";

export const cartSchema = z.looseObject({ ...sharedRequestShape, line_items: lineItemsSchema });

type CartInput = z.infer<typeof cartSchema>;

const NOT_FOUND: UcpToolOutcome = {
  continueUrl: shopConfig.site.url,
  error: [
    {
      code: "not_found",
      content: "Cart not found or has expired",
      severity: "unrecoverable",
      type: "error",
    },
  ],
};

function hasDiscounts({ active }: UcpToolContext): boolean {
  return active.has("dev.ucp.shopping.discount");
}

// Codes sent by a platform that did not negotiate the discount extension are not applied, and the response says so.
function ignoredCodes(input: CartInput, context: UcpToolContext): UcpMessage[] {
  if (hasDiscounts(context) || !input.discounts?.codes?.length) return [];
  return [
    {
      code: "discounts_not_negotiated",
      content:
        "Discount codes were not applied: the platform profile does not declare dev.ucp.shopping.discount.",
      type: "warning",
    },
  ];
}

// The cart response: the basket's lines and totals in minor units, the discount extension's object when it was negotiated, a link that opens the cart in the buyer's browser, and when the ID stops working.
function toCart(
  session: BasketSession,
  context: UcpToolContext,
  messages: UcpMessage[],
  { live = true }: { live?: boolean } = {},
): UcpToolOutcome {
  const { basket } = session;
  const lines = toUcpLineItems(basket);
  const all = [...messages, ...(hasDiscounts(context) ? couponStateMessages(basket) : [])];
  return {
    body: {
      ...(live ? { continue_url: mintContinueUrl(session.sealed, "cart") } : {}),
      currency: basket.currency || "USD",
      ...(hasDiscounts(context) ? { discounts: toUcpDiscounts(basket) } : {}),
      ...(live ? { expires_at: new Date(session.sealed.e * 1000).toISOString() } : {}),
      id: session.id,
      line_items: lines,
      ...(all.length > 0 ? { messages: all } : {}),
      totals: toUcpTotals(basket, lines),
    },
  };
}

// Creates a cart: a new SLAS guest and its basket, in the currency of the market `context` selects. When lines were asked for and the catalog can sell none of them, no guest and no basket are created and the answer says why.
export async function createCart(
  input: CartInput,
  context: UcpToolContext,
): Promise<UcpToolOutcome> {
  const market = resolveUcpMarket(input.context);
  const screened = await screenLines(input.line_items, market);
  if (input.line_items.length > 0 && screened.accepted.length === 0) {
    return { continueUrl: shopConfig.site.url, error: screened.messages };
  }

  const session = await createBasketSession("cart", market);
  try {
    const messages = [
      ...screened.messages,
      ...(await replaceLines(session, screened.accepted, { screened: true })),
      ...(hasDiscounts(context) && input.discounts?.codes
        ? await replaceCodes(session, input.discounts.codes)
        : []),
      ...ignoredCodes(input, context),
      ...currencyMessages(input.context, session.basket),
    ];
    return toCart(session, context, messages);
  } catch (error) {
    if (error instanceof BasketGoneError) return NOT_FOUND;
    throw error;
  }
}

export async function getCart(context: UcpToolContext): Promise<UcpToolOutcome> {
  const session = await openBasketSession("cart", context.id);
  return session ? toCart(session, context, []) : NOT_FOUND;
}

// Replaces the cart: its lines become the ones sent, and its codes too when `discounts.codes` is sent. The cart keeps its market and currency whatever `context` says.
export async function updateCart(
  input: CartInput,
  context: UcpToolContext,
): Promise<UcpToolOutcome> {
  const session = await openBasketSession("cart", context.id);
  if (!session) return NOT_FOUND;
  try {
    const messages = [
      ...(await replaceLines(session, input.line_items)),
      ...(hasDiscounts(context) && input.discounts?.codes
        ? await replaceCodes(session, input.discounts.codes)
        : []),
      ...ignoredCodes(input, context),
      ...currencyMessages(input.context, session.basket),
    ];
    return toCart(session, context, messages);
  } catch (error) {
    if (error instanceof BasketGoneError) return NOT_FOUND;
    throw error;
  }
}

// Deletes the cart's basket and answers with the cart as it was. The ID names nothing afterwards.
export async function cancelCart(context: UcpToolContext): Promise<UcpToolOutcome> {
  const session = await openBasketSession("cart", context.id);
  if (!session) return NOT_FOUND;
  try {
    await deleteBasketSession(session);
  } catch (error) {
    if (error instanceof BasketGoneError) return NOT_FOUND;
    throw error;
  }
  return toCart(session, context, [], { live: false });
}
