import { defineTool } from "eve/tools";
import { z } from "zod";

import { toAgentProduct } from "../../lib/agent/products";
import type { SortValue } from "../../lib/collections/types";
import { fetchCollections } from "../../lib/sfcc/operations/collections/server";
import { fetchCollectionProductsPage } from "../../lib/sfcc/operations/products/server";
import { productHandleSchema, toModelProducts } from "../lib/catalog";
import { getSessionCommerceLocale } from "../lib/locale";

export default defineTool({
  description:
    "List this store's collections, or browse the products in one collection by its handle.",
  inputSchema: z.strictObject({
    collection: productHandleSchema
      .optional()
      .describe("A collection handle from an earlier listing or page context. Omit to list them."),
    sort: z
      .enum(["best-matches", "price-asc", "price-desc"] as const satisfies readonly SortValue[])
      .default("best-matches"),
  }),
  execute: async ({ collection, sort }, ctx) => {
    if (!collection)
      return {
        collections: (await fetchCollections()).map(({ description, handle, title }) => ({
          description: description.slice(0, 160),
          handle,
          title,
        })),
      };
    const { products } = await fetchCollectionProductsPage({
      collection,
      limit: 12,
      locale: getSessionCommerceLocale(ctx),
      sort,
    });
    if (!products.length)
      return { error: "No products found for this collection handle. List collections first." };
    return { products: products.map(toAgentProduct) };
  },
  toModelOutput: (output) =>
    "collections" in output ? { type: "json", value: output } : toModelProducts(output),
});
