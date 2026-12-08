import { defineTool } from "eve/tools";
import { z } from "zod";

import { getCart, getSessionCartId } from "../lib/cart";

export default defineTool({
  description:
    "Read a minimal summary of the current cart before changing a line or discount code. Not needed after a successful change; the confirmation already shows the cart.",
  inputSchema: z.strictObject({}),
  execute: async (_input, ctx) => {
    const cart = await getCart(getSessionCartId(ctx));
    if (!cart) return { error: "Cart is unavailable. Refresh the storefront." };
    return {
      discountCodes: cart.coupons.map((coupon) => coupon.code),
      empty: cart.lines.length === 0,
      lines: cart.lines.map((line) => ({
        lineId: line.id,
        options: line.options.map((option) => option.value).join(" / "),
        productTitle: line.title,
        quantity: line.quantity,
        variantId: line.productId,
      })),
      totalQuantity: cart.totalQuantity,
    };
  },
});
