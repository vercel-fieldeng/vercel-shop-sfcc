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
  setBuyerEmail,
  sharedRequestShape,
} from "@/lib/ucp/basket/server";
import { invalidParams } from "@/lib/ucp/errors";
import { mintContinueUrl } from "@/lib/ucp/handoff/server";
import { getStoreLinks } from "@/lib/ucp/links/server";
import { resolveUcpMarket } from "@/lib/ucp/market";
import { seal } from "@/lib/ucp/seal/server";
import type { UcpToolContext, UcpToolOutcome } from "@/lib/ucp/tools";
import type { UcpMessage } from "@/lib/ucp/types";

// A sealed cart ID is a few hundred characters; nothing longer is one.
const MAX_ID_LENGTH = 4096;

const checkoutShape = {
  ...sharedRequestShape,
  fulfillment: z.unknown().optional(),
  payment: z.unknown().optional(),
};

export const createCheckoutSchema = z.looseObject({
  ...checkoutShape,
  cart_id: z
    .string()
    .min(1)
    .max(MAX_ID_LENGTH)
    .optional()
    .describe("A cart's ID. The checkout is that cart: its lines and codes are used as they are."),
  line_items: lineItemsSchema.optional(),
});

export const updateCheckoutSchema = z.looseObject({
  ...checkoutShape,
  line_items: lineItemsSchema,
});

// `complete_checkout` reads nothing it is sent: no payment is taken through this endpoint.
export const completeCheckoutSchema = z.looseObject({}).optional();

type CheckoutInput = z.infer<typeof updateCheckoutSchema>;

function notFound(what: "Cart" | "Checkout"): UcpToolOutcome {
  return {
    continueUrl: shopConfig.site.url,
    error: [
      {
        code: "not_found",
        content: `${what} not found or has expired`,
        severity: "unrecoverable",
        type: "error",
      },
    ],
  };
}

function hasDiscounts({ active }: UcpToolContext): boolean {
  return active.has("dev.ucp.shopping.discount");
}

// What a request sent that this endpoint does not take: an address or shipping option, a payment instrument, or codes without the discount extension. Each is left out and named.
function ignoredInput(
  input: Pick<CheckoutInput, "discounts" | "fulfillment" | "payment">,
  context: UcpToolContext,
): UcpMessage[] {
  const messages: UcpMessage[] = [];
  if (input.fulfillment !== undefined) {
    messages.push({
      code: "fulfillment_not_supported",
      content:
        "The shipping address and method were not applied: the buyer chooses them on the storefront.",
      type: "warning",
    });
  }
  if (input.payment !== undefined) {
    messages.push({
      code: "payment_not_supported",
      content:
        "The payment was not read: this store declares no payment handler and takes payment on the storefront.",
      type: "warning",
    });
  }
  if (!hasDiscounts(context) && input.discounts?.codes?.length) {
    messages.push({
      code: "discounts_not_negotiated",
      content:
        "Discount codes were not applied: the platform profile does not declare dev.ucp.shopping.discount.",
      type: "warning",
    });
  }
  return messages;
}

interface CheckoutView {
  /** The buyer details this request set, echoed back. They are never read from the basket. */
  buyer?: { email: string };
  messages?: UcpMessage[];
  status?: "canceled";
}

// The checkout response. A checkout with lines always asks for the buyer: shipping and payment are entered on the storefront, so its status is `requires_escalation` with a link that opens the basket in the buyer's browser. One without lines is `incomplete` until the platform adds some.
async function toCheckout(
  session: BasketSession,
  context: UcpToolContext,
  { buyer, messages = [], status: terminal }: CheckoutView = {},
): Promise<UcpToolOutcome> {
  const { basket } = session;
  const lines = toUcpLineItems(basket);
  const status = terminal ?? (lines.length > 0 ? "requires_escalation" : "incomplete");
  const state: UcpMessage[] =
    status === "requires_escalation"
      ? [
          {
            code: "buyer_handoff_required",
            content:
              "The buyer enters shipping and payment on the storefront. Open continue_url in the buyer's browser to finish the order; the link works for 15 minutes and every response carries a new one.",
            severity: "requires_buyer_input",
            type: "error",
          },
        ]
      : status === "incomplete"
        ? [
            {
              code: "line_items_required",
              content: "The checkout has no items. Send line_items with update_checkout.",
              path: "$.line_items",
              severity: "recoverable",
              type: "error",
            },
          ]
        : [];
  const all = [
    ...messages,
    ...(hasDiscounts(context) && !terminal ? couponStateMessages(basket) : []),
    ...state,
  ];
  return {
    body: {
      ...(buyer ? { buyer } : {}),
      ...(terminal ? {} : { continue_url: mintContinueUrl(session.sealed, "checkout") }),
      currency: basket.currency || "USD",
      ...(hasDiscounts(context) ? { discounts: toUcpDiscounts(basket) } : {}),
      ...(terminal ? {} : { expires_at: new Date(session.sealed.e * 1000).toISOString() }),
      id: session.id,
      line_items: lines,
      links: await getStoreLinks(session.market),
      ...(all.length > 0 ? { messages: all } : {}),
      status,
      totals: toUcpTotals(basket, lines),
    },
  };
}

// The email a request set on the basket, to echo, once SFCC has taken it.
function acceptedBuyer(email: string | undefined, messages: UcpMessage[]): CheckoutView["buyer"] {
  return email && !messages.some((message) => message.code === "invalid_email")
    ? { email }
    : undefined;
}

// Starts a checkout. From `cart_id` it is the cart's own basket: the cart's lines and codes are used and the request's are not, and the same cart always gives the same checkout ID. From line items it is a new guest and basket, as `create_cart` makes.
export async function createCheckout(
  input: z.infer<typeof createCheckoutSchema>,
  context: UcpToolContext,
): Promise<UcpToolOutcome> {
  try {
    if (input.cart_id) {
      const cart = await openBasketSession("cart", input.cart_id);
      if (!cart) return notFound("Cart");
      const sealed = { ...cart.sealed, o: "cart" as const };
      const session = { ...cart, id: seal("checkout", sealed, cart.nonce), sealed };
      const messages = [
        ...(await setBuyerEmail(session, input.buyer?.email)),
        ...ignoredInput({ fulfillment: input.fulfillment, payment: input.payment }, context),
        ...(input.line_items?.length || input.discounts?.codes
          ? [
              {
                code: "cart_contents_used",
                content:
                  "The checkout holds the cart's items and codes; the ones in this request were not read.",
                type: "info" as const,
              },
            ]
          : []),
      ];
      return await toCheckout(session, context, {
        buyer: acceptedBuyer(input.buyer?.email, messages),
        messages,
      });
    }

    const lines = input.line_items ?? [];
    if (lines.length === 0) {
      throw invalidParams("Give checkout.line_items with at least one item, or checkout.cart_id.");
    }
    const market = resolveUcpMarket(input.context);
    const screened = await screenLines(lines, market);
    if (screened.accepted.length === 0) {
      return { continueUrl: shopConfig.site.url, error: screened.messages };
    }
    const session = await createBasketSession("checkout", market, "lines");
    const messages = [
      ...screened.messages,
      ...(await replaceLines(session, screened.accepted, { screened: true })),
      ...(hasDiscounts(context) && input.discounts?.codes
        ? await replaceCodes(session, input.discounts.codes)
        : []),
      ...(await setBuyerEmail(session, input.buyer?.email)),
      ...ignoredInput(input, context),
      ...currencyMessages(input.context, session.basket),
    ];
    return await toCheckout(session, context, {
      buyer: acceptedBuyer(input.buyer?.email, messages),
      messages,
    });
  } catch (error) {
    if (error instanceof BasketGoneError) return notFound("Checkout");
    throw error;
  }
}

export async function getCheckout(context: UcpToolContext): Promise<UcpToolOutcome> {
  const session = await openBasketSession("checkout", context.id);
  return session ? toCheckout(session, context) : notFound("Checkout");
}

// Replaces the checkout: its lines become the ones sent, its codes too when `discounts.codes` is sent, and `buyer.email` is set on the basket so the storefront's checkout opens with it. A checkout made from a cart shares the cart's basket, so the cart shows the same change.
export async function updateCheckout(
  input: CheckoutInput,
  context: UcpToolContext,
): Promise<UcpToolOutcome> {
  const session = await openBasketSession("checkout", context.id);
  if (!session) return notFound("Checkout");
  try {
    const messages = [
      ...(await replaceLines(session, input.line_items)),
      ...(hasDiscounts(context) && input.discounts?.codes
        ? await replaceCodes(session, input.discounts.codes)
        : []),
      ...(await setBuyerEmail(session, input.buyer?.email)),
      ...ignoredInput(input, context),
    ];
    return await toCheckout(session, context, {
      buyer: acceptedBuyer(input.buyer?.email, messages),
      messages,
    });
  } catch (error) {
    if (error instanceof BasketGoneError) return notFound("Checkout");
    throw error;
  }
}

// Never places an order. It answers as `get_checkout` does: the buyer finishes on the storefront.
export async function completeCheckout(
  _input: unknown,
  context: UcpToolContext,
): Promise<UcpToolOutcome> {
  return getCheckout(context);
}

// Cancels the checkout by deleting its basket, and answers with the checkout as it was, `canceled`. A cart the checkout was made from is that basket, so it is gone too.
export async function cancelCheckout(context: UcpToolContext): Promise<UcpToolOutcome> {
  const session = await openBasketSession("checkout", context.id);
  if (!session) return notFound("Checkout");
  try {
    await deleteBasketSession(session);
  } catch (error) {
    if (error instanceof BasketGoneError) return notFound("Checkout");
    throw error;
  }
  return toCheckout(session, context, { status: "canceled" });
}
