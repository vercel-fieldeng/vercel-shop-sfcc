import { defineTool } from "eve/tools";
import { z } from "zod";

import { fetchProduct } from "../../lib/sfcc/operations/products/server";
import {
  matchingProducts,
  productHandleSchema,
  productOptionsSchema,
  toModelProducts,
} from "../lib/catalog";
import { getSessionCommerceLocale } from "../lib/locale";

export default defineTool({
  description:
    "Render chosen products by their exact handles from search-products. Filter only by product options explicitly requested by the shopper; otherwise use []. Never infer preferences from featured variants. Other authored product tools already render their results.",
  inputSchema: z.strictObject({
    handles: z.array(productHandleSchema).max(12),
    options: productOptionsSchema,
  }),
  execute: async ({ handles, options }, ctx) => {
    const locale = getSessionCommerceLocale(ctx);
    const products = await Promise.all(
      [...new Set(handles)].map((handle) => fetchProduct({ handle, locale })),
    );
    return {
      products: matchingProducts(
        products.flatMap((product) => (product ? [product] : [])),
        options,
      ),
    };
  },
  toModelOutput: toModelProducts,
});
