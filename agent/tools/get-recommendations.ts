import { defineTool } from "eve/tools";
import { z } from "zod";

import { toAgentProduct } from "../../lib/agent/products";
import { fetchProductRecommendations } from "../../lib/sfcc/operations/products/server";
import { productHandleSchema, toModelProducts } from "../lib/catalog";
import { getSessionCommerceLocale } from "../lib/locale";

export default defineTool({
  description: "Show products recommended alongside a product, by its handle.",
  inputSchema: z.strictObject({ handle: productHandleSchema }),
  execute: async ({ handle }, ctx) => ({
    products: (
      await fetchProductRecommendations({
        handle,
        limit: 12,
        locale: getSessionCommerceLocale(ctx),
      })
    ).map(toAgentProduct),
  }),
  toModelOutput: toModelProducts,
});
