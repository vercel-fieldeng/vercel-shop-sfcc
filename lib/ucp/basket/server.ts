import { z } from "zod";

import { cartErrorMessage, isCartErrorCode, MAX_LINE_QUANTITY } from "@/lib/cart";
import { applyCartAction } from "@/lib/cart/mutate";
import type { CartAction } from "@/lib/cart/protocol";
import type { CommerceLocale } from "@/lib/config/types";
import type { ProductDetails } from "@/lib/product/types";
import { SfccRequestError } from "@/lib/sfcc/client/server";
import { getMarketCurrency } from "@/lib/sfcc/market";
import {
  deleteBasket,
  ensureBasket,
  fetchBasket,
  setBasketCustomerEmail,
} from "@/lib/sfcc/operations/baskets/server";
import { setBasketCoupons } from "@/lib/sfcc/operations/coupons/server";
import { fetchProductsById } from "@/lib/sfcc/operations/products/server";
import { toSfccCartError } from "@/lib/sfcc/transforms/cart-error";
import type { SfccBasket } from "@/lib/sfcc/types";
import { discountCodeMessage, lineMessage } from "@/lib/ucp/basket";
import { isProductId } from "@/lib/ucp/catalog/server";
import { open, seal, type SealedSession, type SealPurpose } from "@/lib/ucp/seal/server";
import {
  createGuestSession,
  forgetGuestSession,
  resumeGuestSession,
} from "@/lib/ucp/session/server";
import { contextSchema } from "@/lib/ucp/tools";
import type { UcpContext, UcpMessage } from "@/lib/ucp/types";

// What one cart can hold. Each new line is one SFCC request, so the cap also bounds what a single call costs.
export const MAX_CART_LINES = 25;
export const MAX_DISCOUNT_CODES = 5;
const MAX_PRODUCT_ID_LENGTH = 100;

const lineItemSchema = z.looseObject({
  id: z
    .string()
    .max(255)
    .optional()
    .describe("The line's ID from an earlier response, to change that line."),
  item: z.looseObject({
    id: z
      .string()
      .trim()
      .min(1)
      .max(MAX_PRODUCT_ID_LENGTH)
      .describe("A variant ID from the catalog tools."),
    quantity_unit: z.looseObject({ scale: z.number().optional(), unit: z.string() }).optional(),
  }),
  quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
});

export const lineItemsSchema = z
  .array(lineItemSchema)
  .max(MAX_CART_LINES)
  .refine(
    (lines) => new Set(lines.map((line) => line.item.id)).size === lines.length,
    "Each item appears in at most one line; set its quantity instead.",
  )
  .describe(
    `Every line the cart should hold, at most ${MAX_CART_LINES}, each a variant ID and a quantity of 1 to ${MAX_LINE_QUANTITY}.`,
  );

export const discountsSchema = z
  .looseObject({
    codes: z
      .array(z.string().trim().min(1).max(64))
      .max(MAX_DISCOUNT_CODES)
      .optional()
      .describe("Every discount code the cart should carry; an empty list removes them all."),
  })
  .optional();

export const buyerSchema = z
  .looseObject({
    email: z.string().trim().max(200).optional().describe("The buyer's email address."),
  })
  .optional();

// What cart and checkout requests share beyond their lines. Signals and attribution are accepted and not read.
export const sharedRequestShape = {
  attribution: z.record(z.string(), z.unknown()).optional(),
  buyer: buyerSchema,
  context: contextSchema.optional(),
  discounts: discountsSchema,
  signals: z.record(z.string(), z.unknown()).optional(),
};

export type RequestedLine = z.infer<typeof lineItemSchema>;

/** A basket with the SLAS guest it belongs to, as one request works on it. */
export interface BasketSession {
  accessToken: string;
  basket: SfccBasket;
  /** The sealed ID to answer with: the one the request named, or a new one when the session it carries changed. */
  id: string;
  /** The nonce the ID was sealed under, while the ID is the one the request named. */
  nonce?: Buffer;
  market: CommerceLocale;
  sealed: SealedSession;
}

/** Thrown when the basket a request works on is gone, so the tool answers `not_found`. */
export class BasketGoneError extends Error {}

// A refusal SFCC states with certainty: the request was understood and not applied.
function isRefusal(error: unknown): error is SfccRequestError {
  return error instanceof SfccRequestError && [400, 404, 409].includes(error.status);
}

// The guest's token no longer works, or the basket is not this guest's: either way the cart is gone.
function isGone(error: unknown): boolean {
  return (
    error instanceof SfccRequestError &&
    (error.status === 401 || error.status === 403 || error.type === "basket-not-found")
  );
}

// Runs one basket change. A refusal becomes its reason; a basket that is gone ends the request; anything else, such as a failure part-way, is thrown without a second attempt, because the change may or may not have been applied.
async function attempt(
  session: BasketSession,
  action: CartAction,
): Promise<{ basket: SfccBasket } | { refusal: SfccRequestError }> {
  try {
    const { basket } = await applyCartAction(
      session.accessToken,
      session.basket.basketId,
      action,
      session.market,
    );
    return { basket };
  } catch (error) {
    if (isGone(error)) {
      forgetGuestSession(session.sealed.r);
      throw new BasketGoneError();
    }
    if (!isRefusal(error)) throw error;
    return { refusal: error };
  }
}

// The lines a request asks for that the catalog can sell, and why each of the others cannot be added, from a product read made before any basket is touched. A product with variants is refused: UCP has a line's item ID be the variant's, and choosing a size or color for the buyer is not the storefront's to do.
export async function screenLines(
  lines: RequestedLine[],
  market: CommerceLocale,
): Promise<{ accepted: RequestedLine[]; messages: UcpMessage[] }> {
  const accepted: RequestedLine[] = [];
  const messages: UcpMessage[] = [];
  const ids = lines.map((line) => line.item.id).filter(isProductId);
  const products =
    ids.length > 0
      ? await fetchProductsById({ ids, locale: market })
      : new Map<string, ProductDetails>();

  for (const line of lines) {
    const { id, quantity_unit: unit } = line.item;
    const product = products.get(id);
    const own = product?.variants.find((variant) => variant.id === id);
    if (unit && (unit.unit !== "C62" || (unit.scale ?? 0) !== 0)) {
      messages.push(
        lineMessage("quantity_unit_mismatch", `${id} is sold by the item; give a whole count.`),
      );
    } else if (!product) {
      messages.push(lineMessage("not_found", `${id} is not a product in this store's catalog.`));
    } else if (!own && !product.parentId) {
      messages.push(
        lineMessage(
          "variant_required",
          `${id} is a product with several variants. Name one of its variant IDs, from get_product.`,
        ),
      );
    } else if (own && !own.availableForSale) {
      messages.push(lineMessage("out_of_stock", `${id} is out of stock.`));
    } else {
      accepted.push(line);
    }
  }
  return { accepted, messages };
}

function refusalMessage(refusal: SfccRequestError, action: CartAction, itemId: string): UcpMessage {
  const reason = toSfccCartError(refusal, action.action);
  return lineMessage(reason, `${itemId}: ${cartErrorMessage(reason)}`);
}

// Makes the basket's lines the ones asked for, through the storefront's cart writer: new variants go in, changed quantities are set, a line named by ID whose variant changed is swapped, and lines no longer listed come out. Each change is its own request, so a refused one is reported by name and the rest still apply. `screened` says the lines already passed `screenLines`.
export async function replaceLines(
  session: BasketSession,
  lines: RequestedLine[],
  { screened = false }: { screened?: boolean } = {},
): Promise<UcpMessage[]> {
  const current = session.basket.productItems ?? [];
  const claimed = new Set<string>();
  const messages: UcpMessage[] = [];
  const changes: Array<{ action: CartAction; itemId: string }> = [];
  const unmatched: RequestedLine[] = [];

  for (const line of lines) {
    const named = line.id
      ? current.find((item) => item.itemId === line.id && !claimed.has(item.itemId))
      : undefined;
    if (!named) {
      unmatched.push(line);
      continue;
    }
    claimed.add(named.itemId);
    if (named.productId !== line.item.id) {
      changes.push({
        action: {
          action: "update",
          lines: [{ lineId: named.itemId, productId: line.item.id, quantity: line.quantity }],
        },
        itemId: line.item.id,
      });
    } else if (named.quantity !== line.quantity) {
      changes.push({
        action: { action: "update", lines: [{ lineId: named.itemId, quantity: line.quantity }] },
        itemId: line.item.id,
      });
    }
  }

  const additions: RequestedLine[] = [];
  for (const line of unmatched) {
    const existing = current.find(
      (item) => item.productId === line.item.id && !claimed.has(item.itemId),
    );
    if (!existing) {
      additions.push(line);
      continue;
    }
    claimed.add(existing.itemId);
    if (existing.quantity !== line.quantity) {
      changes.push({
        action: { action: "update", lines: [{ lineId: existing.itemId, quantity: line.quantity }] },
        itemId: line.item.id,
      });
    }
  }

  // Only a variant that is new to the basket is checked against the catalog; a line already there is SFCC's to keep.
  const swapped = lines.filter((line) =>
    changes.some(
      ({ action }) => action.action === "update" && action.lines[0]?.productId === line.item.id,
    ),
  );
  const added = [...additions, ...swapped];
  const checked = screened
    ? { accepted: added, messages: [] }
    : await screenLines(added, session.market);
  messages.push(...checked.messages);
  const sellable = new Set(checked.accepted.map((line) => line.item.id));

  const ordered: Array<{ action: CartAction; itemId: string }> = [
    ...additions
      .filter((line) => sellable.has(line.item.id))
      .map((line) => ({
        action: {
          action: "add" as const,
          items: [{ productId: line.item.id, quantity: line.quantity }],
        },
        itemId: line.item.id,
      })),
    ...changes.filter(
      ({ action }) =>
        action.action !== "update" ||
        !action.lines[0]?.productId ||
        sellable.has(action.lines[0].productId),
    ),
    ...current
      .filter((item) => !claimed.has(item.itemId))
      .map((item) => ({
        action: { action: "remove" as const, lineIds: [item.itemId] },
        itemId: item.productId,
      })),
  ];

  let refused = false;
  for (const { action, itemId } of ordered) {
    const result = await attempt(session, action);
    if ("basket" in result) {
      session.basket = result.basket;
    } else {
      refused = true;
      messages.push(refusalMessage(result.refusal, action, itemId));
    }
  }
  // A swap adds before it removes, so a refused one can leave the basket other than the last answer said.
  if (refused) await reloadBasket(session);
  return messages;
}

// Makes the basket's coupons the codes asked for, one new code per request so that a refused code is reported by name. A code SFCC keeps without discounting anything is reported from the basket by `couponStateMessages`.
export async function replaceCodes(session: BasketSession, codes: string[]): Promise<UcpMessage[]> {
  const messages: UcpMessage[] = [];
  const normalize = (code: string) => code.trim().toUpperCase();
  const wanted = [...new Map(codes.map((code) => [normalize(code), code])).values()];
  const run = async (list: string[]) => {
    try {
      return await setBasketCoupons(session.accessToken, session.basket, list, session.market);
    } catch (error) {
      if (isGone(error)) {
        forgetGuestSession(session.sealed.r);
        throw new BasketGoneError();
      }
      throw error;
    }
  };

  const present = () => (session.basket.couponItems ?? []).map((item) => item.code);
  const kept = present().filter((code) =>
    wanted.some((want) => normalize(want) === normalize(code)),
  );
  if (kept.length !== present().length) session.basket = (await run(kept)).basket;

  for (const code of wanted) {
    if (present().some((existing) => normalize(existing) === normalize(code))) continue;
    const { basket, errors } = await run([...present(), code]);
    session.basket = basket;
    const stillAbsent = !present().some((existing) => normalize(existing) === normalize(code));
    const [refusal] = errors;
    if (stillAbsent && refusal) {
      messages.push(
        discountCodeMessage(code, isCartErrorCode(refusal.code) ? refusal.code : "coupon_invalid"),
      );
    }
  }
  return messages;
}

// Sets the email the order is confirmed to, so the storefront's checkout opens with it filled in. Text that is not an address is reported and not sent.
export async function setBuyerEmail(
  session: BasketSession,
  email: string | undefined,
): Promise<UcpMessage[]> {
  if (!email) return [];
  if (!z.email().safeParse(email).success) {
    return [
      {
        code: "invalid_email",
        content: "buyer.email is not an email address.",
        path: "$.buyer.email",
        severity: "recoverable",
        type: "error",
      },
    ];
  }
  try {
    session.basket = await setBasketCustomerEmail(
      session.accessToken,
      session.basket.basketId,
      email,
      session.market,
    );
    return [];
  } catch (error) {
    if (isGone(error)) {
      forgetGuestSession(session.sealed.r);
      throw new BasketGoneError();
    }
    if (!isRefusal(error)) throw error;
    return [
      {
        code: "invalid_email",
        content: "The store did not accept buyer.email.",
        path: "$.buyer.email",
        severity: "recoverable",
        type: "error",
      },
    ];
  }
}

async function reloadBasket(session: BasketSession): Promise<void> {
  const basket = await fetchBasket(session.accessToken, session.basket.basketId, session.market);
  if (!basket) throw new BasketGoneError();
  session.basket = basket;
}

// A new SLAS guest with a new basket in the market's currency, sealed as the given kind of ID. A basket keeps the currency it is created in, so the market is resolved here and never again.
export async function createBasketSession(
  purpose: SealPurpose,
  market: CommerceLocale,
  origin?: SealedSession["o"],
): Promise<BasketSession> {
  const guest = await createGuestSession();
  const currency = getMarketCurrency(market);
  const basket = await ensureBasket({ accessToken: guest.accessToken }, currency, market);
  const sealed: SealedSession = {
    b: basket.basketId,
    ...(currency ? { c: currency } : {}),
    e: guest.expiresAt,
    m: [market.country, market.language],
    ...(origin ? { o: origin } : {}),
    r: guest.refreshToken,
  };
  return { accessToken: guest.accessToken, basket, id: seal(purpose, sealed), market, sealed };
}

// The basket an ID stands for, read as the guest it belongs to. Undefined when the ID does not open, the guest's session has ended, or the basket is gone: ordered, canceled, or expired.
export async function openBasketSession(
  purpose: SealPurpose,
  id: string,
): Promise<BasketSession | undefined> {
  const opened = open(purpose, id);
  if (!opened) return undefined;
  const { session: sealed } = opened;
  const guest = await resumeGuestSession(sealed.r);
  if (!guest) return undefined;
  const market: CommerceLocale = { country: sealed.m[0], language: sealed.m[1] };

  let basket: SfccBasket | undefined;
  try {
    basket = await fetchBasket(guest.accessToken, sealed.b, market);
  } catch (error) {
    if (!isGone(error)) throw error;
    forgetGuestSession(sealed.r);
  }
  if (!basket) return undefined;

  // SLAS keeps a private client's refresh token as it is. Were it ever replaced, the ID is sealed again around the new one, and the caller goes on with the ID in the response.
  const current = guest.refreshToken === sealed.r ? sealed : { ...sealed, r: guest.refreshToken };
  return {
    accessToken: guest.accessToken,
    basket,
    id: current === sealed ? id : seal(purpose, current),
    market,
    ...(current === sealed ? { nonce: opened.nonce } : {}),
    sealed: current,
  };
}

// Deletes the basket. The ID then names nothing, which is as far as an ID with no record behind it can be withdrawn.
export async function deleteBasketSession(session: BasketSession): Promise<void> {
  try {
    await deleteBasket(session.accessToken, session.basket.basketId);
  } catch (error) {
    if (isGone(error) || (error instanceof SfccRequestError && error.status === 404)) {
      throw new BasketGoneError();
    }
    throw error;
  }
}

// Says so when the buyer asked for a currency the cart is not in.
export function currencyMessages(
  context: UcpContext | undefined,
  basket: SfccBasket,
): UcpMessage[] {
  const asked = context?.currency?.trim().toUpperCase();
  if (!asked || !basket.currency || asked === basket.currency.toUpperCase()) return [];
  return [
    {
      code: "currency_unavailable",
      content: `This cart is in ${basket.currency}; ${asked} is not offered for this market.`,
      type: "info",
    },
  ];
}
