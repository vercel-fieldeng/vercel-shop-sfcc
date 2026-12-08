"use server";

import { z } from "zod";

import type { PredictiveSearchResult } from "@/lib/search/types";
import { fetchSearchIndexProducts } from "@/lib/sfcc/operations/products/server";

const PREDICTIVE_INPUT = z.string().trim().min(1).max(200);
const PREDICTIVE_LIMIT = 3;

// Suggested queries need a search-suggestions API; product matches are what the backend offers.
export async function predictiveSearchAction(query: string): Promise<PredictiveSearchResult> {
  const parsed = PREDICTIVE_INPUT.safeParse(query);
  if (!parsed.success) return { products: [], queries: [] };

  const { products } = await fetchSearchIndexProducts({
    limit: PREDICTIVE_LIMIT,
    query: parsed.data,
  });
  return {
    products: products.map((product) => ({
      featuredImage: product.featuredImage,
      handle: product.handle,
      id: product.id,
      price: product.price,
      title: product.title,
    })),
    queries: [],
  };
}
