import type { ToolModelOutput } from "eve/tools";
import { z } from "zod";

import { toAgentProduct } from "../../lib/agent/products";
import type { AgentProduct, AgentProductDetails } from "../../lib/agent/products/types";
import { formatPrice } from "../../lib/money";
import { isMarkedDown } from "../../lib/product";
import type { ProductCard, ProductDetails } from "../../lib/product/types";

function toModelProduct({ available, compareAtPrice, handle, price, title, vendor }: AgentProduct) {
  return { available, compareAtPrice, handle, price, title, vendor };
}

export function toModelProducts(
  output: { error: string } | { products: AgentProduct[] },
): ToolModelOutput {
  if (!("products" in output)) return { type: "json", value: output };
  return { type: "json", value: { products: output.products.map(toModelProduct) } };
}

export function toModelProductDetails(
  output: { error: string } | { product: AgentProductDetails },
): ToolModelOutput {
  if (!("product" in output)) return { type: "json", value: output };
  const { description, options, variants } = output.product;
  const variantsComplete = output.product.variantsComplete === true && Boolean(variants?.length);
  return {
    type: "json",
    value: {
      product: {
        ...toModelProduct(output.product),
        description,
        options: options.map((option) => ({
          name: option.name,
          values: option.values.map((value) => value.name),
        })),
        variantsComplete,
        ...(variantsComplete && variants
          ? {
              variants: variants.map(({ available, compareAtPrice, id, price, title }) => ({
                available,
                compareAtPrice,
                id,
                price,
                title,
              })),
            }
          : {}),
      },
    },
  };
}

export const productHandleSchema = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/)
  .max(255);

export const productOptionsSchema = z
  .array(
    z.strictObject({
      name: z
        .string()
        .max(100)
        .describe("A product option the shopper explicitly requested, such as Color or Size."),
      value: z
        .string()
        .max(100)
        .describe(
          "The product's own value for what the shopper asked, as results list it, such as LG for large; never a default variant value.",
        ),
    }),
  )
  .max(10)
  .default([])
  .describe(
    "Only product-option constraints explicitly requested by the shopper. Use [] when none were requested. Never include country, language, locale, or currency: the storefront applies commerce context automatically.",
  );

// Keeps the products that offer every option value the shopper asked for, whatever the letter case.
export function matchingProducts(
  products: ProductDetails[],
  options: { name: string; value: string }[],
) {
  return products
    .filter((product) =>
      options.every((option) =>
        product.options.some(
          ({ name, values }) =>
            name.toLowerCase() === option.name.toLowerCase() &&
            values.some((value) => value.name.toLowerCase() === option.value.toLowerCase()),
        ),
      ),
    )
    .slice(0, 12)
    .map(toAgentProduct);
}

// A search hit carries no options, so they come from the product when it could be read.
export function toCatalogCandidate(product: ProductCard, details: ProductDetails | undefined) {
  const { compareAtPrice, price } = product;
  return {
    available: product.availableForSale,
    compareAtPrice:
      compareAtPrice && isMarkedDown(price.amount, compareAtPrice.amount)
        ? formatPrice(compareAtPrice)
        : null,
    handle: product.handle,
    options: (details?.options ?? []).map((option) => ({
      name: option.name,
      values: option.values.map((value) => value.name),
    })),
    price: formatPrice(price),
    title: product.title,
  };
}
