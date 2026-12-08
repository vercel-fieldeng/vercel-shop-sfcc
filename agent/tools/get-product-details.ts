import { defineTool } from "eve/tools";
import { z } from "zod";

import { toAgentProductDetails } from "../../lib/agent/products";
import { fetchProduct } from "../../lib/sfcc/operations/products/server";
import { productHandleSchema, toModelProductDetails } from "../lib/catalog";
import { getSessionCommerceLocale } from "../lib/locale";

export default defineTool({
  description:
    "Get details for a specific product, such as its description, options, and variant availability when the variant list is complete.",
  inputSchema: z.strictObject({
    handle: productHandleSchema,
    showOptions: z
      .boolean()
      .default(false)
      .describe(
        "Show the shopper this product's option picker. Only when they want to choose options themselves, not to answer a question or before adding a variant you chose.",
      ),
  }),
  execute: async ({ handle }, ctx) => {
    const product = await fetchProduct({ handle, locale: getSessionCommerceLocale(ctx) });
    return product ? { product: toAgentProductDetails(product) } : { error: "Product not found." };
  },
  toModelOutput: toModelProductDetails,
});
