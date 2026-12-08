"use server";

import { z } from "zod";

import { toSelectionData } from "@/lib/product";
import { getProduct } from "@/lib/product/server";
import type { QuickShopProduct } from "@/lib/product/types";

const QUICK_SHOP_INPUT = z.string().min(1).max(255);

// Purchase data loads on intent so catalog grids do not carry every product's variants. It holds all of them, so choosing options in the dialog needs no further request.
export async function loadQuickShopProductAction(handle: string): Promise<QuickShopProduct | null> {
  const parsed = QUICK_SHOP_INPUT.safeParse(handle);
  if (!parsed.success) return null;

  const product = await getProduct({ handle: parsed.data });
  if (!product) return null;

  return {
    ...toSelectionData(product),
    availableForSale: product.availableForSale,
    hasOptions: product.options.some((option) => option.values.length > 1),
    image: product.featuredImage?.url ?? null,
  };
}
