import { z } from "zod";

import { MAX_LINE_QUANTITY } from "@/lib/cart";
import type { Cart, CartError } from "@/lib/cart/types";

// The cart route's protocol. `GET /api/cart` answers `{ cart }`. `POST /api/cart` takes one change as JSON and answers `{ cart, errors }`: the cart after the change, and why any part of it was refused.

const productIdSchema = z.string().trim().min(1).max(255);
const lineIdSchema = z.string().trim().min(1).max(255);
const couponCodeSchema = z.string().trim().min(1).max(255);

export const cartActionSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("add"),
    items: z
      .array(
        z.strictObject({
          productId: productIdSchema,
          quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
        }),
      )
      .min(1)
      .max(50),
  }),
  z.strictObject({
    action: z.literal("update"),
    lines: z
      .array(
        z.strictObject({
          lineId: lineIdSchema,
          /** Swaps the line's variant, keeping its place in the request's quantity. */
          productId: productIdSchema.optional(),
          /** 0 removes the line. */
          quantity: z.number().int().min(0).max(MAX_LINE_QUANTITY),
        }),
      )
      .min(1)
      .max(50),
  }),
  z.strictObject({
    action: z.literal("remove"),
    lineIds: z.array(lineIdSchema).min(1).max(50),
  }),
  z.strictObject({ action: z.literal("applyCoupon"), code: couponCodeSchema }),
  z.strictObject({ action: z.literal("removeCoupon"), code: couponCodeSchema }),
]);

export type CartAction = z.infer<typeof cartActionSchema>;

export interface CartGetResponse {
  cart: Cart | null;
}

export interface CartMutationResponse {
  /** The cart after the change; null when the shopper has no basket. */
  cart: Cart | null;
  /** Empty when the whole change applied. */
  errors: CartError[];
}

/** The body of a 4xx or 5xx answer: the request was malformed, or the change could not be attempted. */
export interface CartFailureResponse {
  error: CartError;
}
