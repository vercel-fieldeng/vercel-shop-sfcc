import { z } from "zod";

import { askBusiness, askBusinessSchema } from "@/lib/ucp/ask/server";
import { cancelCart, cartSchema, createCart, getCart, updateCart } from "@/lib/ucp/cart/server";
import {
  getProductDetail,
  getProductSchema,
  lookupCatalog,
  lookupCatalogSchema,
  searchCatalog,
  searchCatalogSchema,
} from "@/lib/ucp/catalog/server";
import {
  cancelCheckout,
  completeCheckout,
  completeCheckoutSchema,
  createCheckout,
  createCheckoutSchema,
  getCheckout,
  updateCheckout,
  updateCheckoutSchema,
} from "@/lib/ucp/checkout/server";
import { invalidParams } from "@/lib/ucp/errors";
import type { UcpToolContext, UcpToolOutcome } from "@/lib/ucp/tools";
import type { UcpCapabilityName } from "@/lib/ucp/types";

// A sealed cart or checkout ID is a few hundred characters; nothing longer is one.
const MAX_ID_LENGTH = 4096;

const idSchema = z.string().min(1).max(MAX_ID_LENGTH);
// UCP asks for at least 128 bits in a key: a UUID, or 22 characters or more.
const idempotencyKeySchema = z.string().min(22).max(255);

/** One UCP operation as an MCP tool. Its input arrives under `payloadKey`, beside `meta` and, for an existing cart or checkout, `id`. */
export interface UcpTool {
  /** The capability a platform must share for the tool to run, and the one its responses declare. */
  capability: UcpCapabilityName;
  description: string;
  /** What `payloadKey` holds; absent for a tool that takes only an `id`. */
  input?: z.ZodType;
  name: string;
  /** The `$defs` entry of the capability's schema a successful response follows; absent when it is the schema itself. */
  output?: string;
  payloadKey?: "ask" | "cart" | "catalog" | "checkout";
  /** Validates the arguments, refusing invalid ones before any other work, and returns the call to make once negotiation allows it. */
  prepare: (
    args: Record<string, unknown>,
  ) => (active: UcpToolContext["active"]) => Promise<UcpToolOutcome>;
  /** True when the tool changes nothing. */
  readOnly: boolean;
  /** True when the tool acts on an existing cart or checkout, named by `id`. */
  requiresId: boolean;
  /** True when UCP has the call carry `meta["idempotency-key"]`. */
  requiresIdempotencyKey: boolean;
  title: string;
}

type ToolOptions = Pick<UcpTool, "capability" | "description" | "name" | "output" | "title"> &
  Partial<Pick<UcpTool, "readOnly" | "requiresId" | "requiresIdempotencyKey">>;

function firstIssue(error: z.ZodError, prefix: string): string {
  const [issue] = error.issues;
  const path = [prefix, ...(issue?.path ?? [])].join(".");
  return `Invalid ${path}: ${issue?.message ?? "the value is not accepted"}`;
}

// The `id` a tool acts on and, where UCP requires one, the idempotency key: both checked before anything else is done.
function readId(tool: ToolOptions, args: Record<string, unknown>): string {
  let id = "";
  if (tool.requiresId) {
    const parsed = idSchema.safeParse(args.id);
    if (!parsed.success) throw invalidParams(`${tool.name} takes the id of an earlier response.`);
    id = parsed.data;
  }
  if (tool.requiresIdempotencyKey) {
    const meta = z.looseObject({ "idempotency-key": idempotencyKeySchema }).safeParse(args.meta);
    if (!meta.success) {
      throw invalidParams(
        `${tool.name} takes meta["idempotency-key"]: a UUID or another key of 22 to 255 characters.`,
      );
    }
  }
  return id;
}

function flags(
  tool: ToolOptions,
): Pick<UcpTool, "readOnly" | "requiresId" | "requiresIdempotencyKey"> {
  return {
    readOnly: tool.readOnly ?? false,
    requiresId: tool.requiresId ?? false,
    requiresIdempotencyKey: tool.requiresIdempotencyKey ?? false,
  };
}

// A tool with a payload: its `zod` schema parses what arrives under `payloadKey`.
function defineTool<Schema extends z.ZodType>(
  tool: ToolOptions & {
    input: Schema;
    payloadKey: NonNullable<UcpTool["payloadKey"]>;
    run: (input: z.infer<Schema>, context: UcpToolContext) => Promise<UcpToolOutcome>;
  },
): UcpTool {
  const { run, ...definition } = tool;
  return {
    ...definition,
    ...flags(tool),
    prepare(args) {
      const id = readId(tool, args);
      const parsed = tool.input.safeParse(args[tool.payloadKey]);
      if (!parsed.success) throw invalidParams(firstIssue(parsed.error, tool.payloadKey));
      return (active) => run(parsed.data, { active, id });
    },
  };
}

// A tool that takes only the `id` of a cart or checkout.
function defineIdTool(
  tool: ToolOptions & { run: (context: UcpToolContext) => Promise<UcpToolOutcome> },
): UcpTool {
  const { run, ...definition } = { ...tool, requiresId: true };
  return {
    ...definition,
    ...flags(definition),
    prepare(args) {
      const id = readId(definition, args);
      return (active) => run({ active, id });
    },
  };
}

const CART = "dev.ucp.shopping.cart" as const;
const CHECKOUT = "dev.ucp.shopping.checkout" as const;

// Every tool the endpoint serves. `tools/list`, the business profile's capabilities, and what llms.txt names all follow from this list and UCP_CAPABILITIES.
export const UCP_TOOLS: readonly UcpTool[] = [
  defineTool({
    capability: "dev.ucp.shopping.catalog.search",
    description:
      "Search the store's catalog by free text, filters, or both. Returns products with prices in ISO 4217 minor units, availability, and up to 10 variants each, featured variant first. Page with pagination.cursor.",
    input: searchCatalogSchema,
    name: "search_catalog",
    output: "search_response",
    payloadKey: "catalog",
    readOnly: true,
    run: searchCatalog,
    title: "Search the catalog",
  }),
  defineTool({
    capability: "dev.ucp.shopping.catalog.lookup",
    description:
      "Look up products by product ID or variant ID, up to 24 at once. Each product comes back once with the variants the identifiers resolved to; identifiers that name nothing are listed in messages.",
    input: lookupCatalogSchema,
    name: "lookup_catalog",
    output: "lookup_response",
    payloadKey: "catalog",
    readOnly: true,
    run: lookupCatalog,
    title: "Look up products",
  }),
  defineTool({
    capability: "dev.ucp.shopping.catalog.lookup",
    description:
      "Get one product by product ID or variant ID, with its options, which option values exist and can be ordered, and the variants that match the selected options. Pass selected to narrow to a color or size.",
    input: getProductSchema,
    name: "get_product",
    output: "get_product_response",
    payloadKey: "catalog",
    readOnly: true,
    run: getProductDetail,
    title: "Get a product",
  }),
  defineTool({
    capability: "dev.ucp.common.ask",
    description:
      "Ask about the store's policies and help pages, such as shipping, returns, and sizing. Returns passages quoted from the store's own pages with links to them. It reads only and changes nothing.",
    input: askBusinessSchema,
    name: "ask_business",
    output: "ask_response",
    payloadKey: "ask",
    readOnly: true,
    run: askBusiness,
    title: "Ask the store",
  }),
  defineTool({
    capability: CART,
    description:
      "Create a cart from variant IDs and quantities, with discount codes in discounts.codes. context selects the market, and the cart keeps that market's currency. Returns the cart with its id, lines, and totals in minor units; keep the id from the latest response, since holding it is what gives access to the cart.",
    input: cartSchema,
    name: "create_cart",
    payloadKey: "cart",
    run: createCart,
    title: "Create a cart",
  }),
  defineIdTool({
    capability: CART,
    description: "Get a cart by its id, with its current lines, discounts, and totals.",
    name: "get_cart",
    readOnly: true,
    run: getCart,
    title: "Get a cart",
  }),
  defineTool({
    capability: CART,
    description:
      "Replace a cart's contents. Send every line the cart should hold and, in discounts.codes, every code it should carry: lines and codes left out are removed. A line or code the store refuses is named in messages and the rest still applies.",
    input: cartSchema,
    name: "update_cart",
    payloadKey: "cart",
    requiresId: true,
    run: updateCart,
    title: "Replace a cart",
  }),
  defineIdTool({
    capability: CART,
    description:
      "Cancel a cart. Returns the cart as it was; its id stops working. Takes meta.idempotency-key.",
    name: "cancel_cart",
    requiresIdempotencyKey: true,
    run: cancelCart,
    title: "Cancel a cart",
  }),
  defineTool({
    capability: CHECKOUT,
    description:
      "Start a checkout from a cart's id in cart_id, or from line_items. The response's status is requires_escalation: payment is always made by the buyer in a browser. Give the buyer continue_url, which works for 15 minutes and copies these items and codes into the buyer's own cart on the storefront's checkout. buyer.email is accepted and not kept; the buyer enters it there. The checkout stays requires_escalation whether or not the buyer orders: this endpoint reports no orders.",
    input: createCheckoutSchema,
    name: "create_checkout",
    payloadKey: "checkout",
    run: createCheckout,
    title: "Start a checkout",
  }),
  defineIdTool({
    capability: CHECKOUT,
    description:
      "Get a checkout by its id, with its current lines and totals and a new continue_url for the buyer.",
    name: "get_checkout",
    readOnly: true,
    run: getCheckout,
    title: "Get a checkout",
  }),
  defineTool({
    capability: CHECKOUT,
    description:
      "Replace a checkout's contents: every line it should hold and the codes in discounts.codes. The buyer's email, shipping address, shipping method, and payment are not taken here; the buyer enters them in the browser.",
    input: updateCheckoutSchema,
    name: "update_checkout",
    payloadKey: "checkout",
    requiresId: true,
    run: updateCheckout,
    title: "Replace a checkout",
  }),
  defineTool({
    capability: CHECKOUT,
    description:
      "Never places an order: this store takes no payment from agents. It returns the checkout with status requires_escalation and a continue_url for the buyer to pay in a browser. Takes meta.idempotency-key.",
    input: completeCheckoutSchema,
    name: "complete_checkout",
    payloadKey: "checkout",
    requiresId: true,
    requiresIdempotencyKey: true,
    run: completeCheckout,
    title: "Complete a checkout",
  }),
  defineIdTool({
    capability: CHECKOUT,
    description:
      "Cancel a checkout. Its basket is deleted, so its id, its continue_url, and a cart it was started from stop working. A cart the buyer already opened from a link is their own and is not affected. Takes meta.idempotency-key.",
    name: "cancel_checkout",
    requiresIdempotencyKey: true,
    run: cancelCheckout,
    title: "Cancel a checkout",
  }),
];
