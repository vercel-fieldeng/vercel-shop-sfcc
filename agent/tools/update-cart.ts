import { defineTool } from "eve/tools";
import { z } from "zod";

import { fetchProduct } from "../../lib/sfcc/operations/products/server";
import { getCart, getSessionCartId, mutateCart, type SessionCart } from "../lib/cart";
import { productHandleSchema, productOptionsSchema } from "../lib/catalog";

const lineIdSchema = z
  .string()
  .regex(/^[^\s]+$/)
  .max(255);

const discountCodeSchema = z.string().trim().min(1).max(255);

const changeSchema = z.discriminatedUnion("action", [
  z
    .strictObject({
      action: z.literal("add"),
      quantity: z.number().int().min(1).max(99).default(1),
      variantId: productHandleSchema,
    })
    .describe(
      "Add a variant ID that get-product-details shows as available and matching the requested options.",
    ),
  z
    .strictObject({
      action: z.literal("set-quantity"),
      lineId: lineIdSchema,
      quantity: z.number().int().min(0).max(99),
    })
    .describe("Set a cart line's quantity; 0 removes the line."),
  z
    .strictObject({
      action: z.literal("change-options"),
      lineId: lineIdSchema,
      options: productOptionsSchema,
    })
    .describe("Change a cart line's options, such as its size or color, keeping its quantity."),
  z
    .strictObject({ action: z.literal("apply-discount"), code: discountCodeSchema })
    .describe(
      "Apply a discount code the shopper typed. Never guess, suggest, or try codes the shopper did not give.",
    ),
  z
    .strictObject({ action: z.literal("remove-discount"), code: discountCodeSchema })
    .describe("Remove a discount code from the cart."),
]);

type CartChange = z.infer<typeof changeSchema>;

async function changeLineOptions(
  cartId: SessionCart,
  { lineId, options }: Extract<CartChange, { action: "change-options" }>,
) {
  const line = (await getCart(cartId))?.lines.find((candidate) => candidate.id === lineId);
  if (!line) return { error: "This line is not in the current cart." };

  const selection = new Map(line.options.map((option) => [option.name.toLowerCase(), option]));
  for (const option of options) selection.set(option.name.toLowerCase(), option);
  const product = await fetchProduct({ handle: line.productHandle });
  if (!product) return { error: "This product is no longer available." };
  const productOptions = product.options.map((option) => ({
    name: option.name,
    values: option.values.map((value) => value.name),
  }));
  const optionNames = new Set(productOptions.map((option) => option.name.toLowerCase()));
  if (!options.length || options.some((option) => !optionNames.has(option.name.toLowerCase())))
    return { error: "Name options this product has.", options: productOptions };

  const variant = product.variants.find((candidate) =>
    candidate.selectedOptions.every(
      (option) =>
        selection.get(option.name.toLowerCase())?.value.toLowerCase() ===
        option.value.toLowerCase(),
    ),
  );
  if (!variant) return { error: "No variant has those options.", options: productOptions };
  if (variant.id === line.productId) return { error: "This line already has those options." };
  if (!variant.availableForSale) return { error: "That option is sold out." };

  return mutateCart(cartId, {
    action: "update",
    lines: [{ lineId, productId: variant.id, quantity: line.quantity }],
  });
}

async function changeDiscountCodes(cartId: SessionCart, apply: boolean, code: string) {
  const cart = await getCart(cartId);
  if (!cart) return { error: "Cart is unavailable. Refresh the storefront." };
  const normalized = code.toUpperCase();
  const present = cart.coupons.some((coupon) => coupon.code.toUpperCase() === normalized);
  if (apply && present) return { error: "That code is already on the cart." };
  if (!apply && !present) return { error: "That code is not on the cart." };
  // A valid code can discount nothing in this cart; the result then carries the `coupon_not_applicable` warning, which the shopper should hear rather than assume a saving.
  return mutateCart(cartId, {
    action: apply ? "applyCoupon" : "removeCoupon",
    code: normalized,
  });
}

export default defineTool({
  description:
    "Change the shopper's cart, one change per call, only when they ask. Read get-cart before changing an existing line or discount code. Never retry an uncertain change.",
  inputSchema: z.strictObject({ change: changeSchema }),
  execute: async ({ change }, ctx) => {
    const cartId = getSessionCartId(ctx);
    if (!cartId) return { error: "Open the storefront to change your cart." };
    switch (change.action) {
      case "add":
        return mutateCart(cartId, {
          action: "add",
          items: [{ productId: change.variantId, quantity: change.quantity }],
        });
      case "set-quantity": {
        const cart = await getCart(cartId);
        if (!cart?.lines.some((line) => line.id === change.lineId))
          return { error: "This line is not in the current cart." };
        return mutateCart(cartId, {
          action: "update",
          lines: [{ lineId: change.lineId, quantity: change.quantity }],
        });
      }
      case "change-options":
        return changeLineOptions(cartId, change);
      case "apply-discount":
        return changeDiscountCodes(cartId, true, change.code);
      case "remove-discount":
        return changeDiscountCodes(cartId, false, change.code);
    }
  },
});
