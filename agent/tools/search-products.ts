import { defineTool } from "eve/tools";
import { z } from "zod";

import type { ProductCard } from "../../lib/product/types";
import { fetchProduct, fetchSearchIndexProducts } from "../../lib/sfcc/operations/products/server";
import { toCatalogCandidate } from "../lib/catalog";
import { getSessionCommerceLocale } from "../lib/locale";

const RESULT_LIMIT = 12;
// The most hits the search API returns in one page.
const SCAN_LIMIT = 200;

const searchStateSchema = z.object({
  available: z.literal(false).optional(),
  cursor: z.string(),
  maxPrice: z.number().optional(),
  query: z.string(),
});

type SearchState = z.infer<typeof searchStateSchema>;

// A search offset is only valid for the inputs that produced it, so the cursor carries them.
function encodeCursor(state: SearchState) {
  return Buffer.from(JSON.stringify(state)).toString("base64url");
}

function decodeCursor(token: string) {
  try {
    return searchStateSchema.parse(JSON.parse(Buffer.from(token, "base64url").toString()));
  } catch {
    return undefined;
  }
}

export default defineTool({
  description:
    "Search this store's catalog and return matching products to choose from. Render the chosen ones with present-products.",
  inputSchema: z.strictObject({
    cursor: z
      .string()
      .max(4000)
      .optional()
      .describe("The nextCursor from an earlier search-products result, to see more of it."),
    includeUnavailable: z
      .boolean()
      .optional()
      .describe("Include products that are not for sale right now, when sale-ready results miss."),
    maxPrice: z
      .number()
      .positive()
      .max(10_000_000)
      .optional()
      .describe(
        "The shopper's firm price cap in the store's currency, such as 80 for $80. Omit when they gave none.",
      ),
    query: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe("The shopper's request in their words, rewritten only for clarity."),
  }),
  execute: async (input, ctx) => {
    const locale = getSessionCommerceLocale(ctx);
    const saved = input.cursor ? decodeCursor(input.cursor) : undefined;
    if (input.cursor && !saved) return { error: "Search again without this cursor." };
    const query = saved?.query ?? input.query;
    const maxPrice = saved ? saved.maxPrice : input.maxPrice;
    try {
      const page = await fetchSearchIndexProducts({
        cursor: saved?.cursor,
        limit: SCAN_LIMIT,
        locale,
        query,
      });
      const offset = Number(page.pageInfo.startCursor ?? 0);
      // The search API filters by neither price nor availability, so a page of hits is filtered here.
      const scan = (includeUnavailable: boolean) => {
        const matches: { index: number; product: ProductCard }[] = [];
        for (const [index, product] of page.products.entries()) {
          if (!includeUnavailable && !product.availableForSale) continue;
          if (maxPrice !== undefined && Number(product.price.amount) > maxPrice) continue;
          matches.push({ index, product });
        }
        return matches;
      };
      let available = saved
        ? saved.available
        : input.includeUnavailable
          ? (false as const)
          : undefined;
      let matches = scan(available === false);
      // A miss among sale-ready products may still exist out of stock.
      if (!saved && available === undefined && !matches.length) {
        available = false;
        matches = scan(true);
      }
      const shown = matches.slice(0, RESULT_LIMIT);
      const last = shown.at(-1);
      const hasMore = matches.length > shown.length || page.pageInfo.hasNextPage;
      const details = await Promise.all(
        shown.map(({ product }) =>
          fetchProduct({ handle: product.handle, locale }).catch(() => undefined),
        ),
      );
      return {
        nextCursor:
          last && hasMore
            ? encodeCursor({ available, cursor: String(offset + last.index + 1), maxPrice, query })
            : null,
        products: shown.map(({ product }, index) => toCatalogCandidate(product, details[index])),
        ...(available === false ? { includedUnavailable: true } : {}),
      };
    } catch {
      return { error: "Catalog search is unavailable." };
    }
  },
});
