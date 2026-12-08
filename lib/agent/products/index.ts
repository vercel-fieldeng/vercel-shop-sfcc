import type { Money } from "@/lib/money/types";
import { buildProductUrl, isMarkedDown } from "@/lib/product";
import type {
  OptionGroupState,
  ProductCard,
  ProductDetails,
  ProductSelection,
  ProductVariant,
} from "@/lib/product/types";

import type {
  AgentProduct,
  AgentProductDetails,
  AgentVariant,
  CompleteAgentProductDetails,
} from "./types";

/** The chosen value of each option, by option name; the agent's tools speak in the names shoppers use. */
export type AgentSelection = Record<string, string>;

function toDiscountPrice(price: Money, compareAtPrice: Money | undefined): Money | null {
  return compareAtPrice && isMarkedDown(price.amount, compareAtPrice.amount)
    ? compareAtPrice
    : null;
}

export function toAgentProduct(product: ProductCard): AgentProduct {
  return {
    available: product.availableForSale,
    compareAtPrice: toDiscountPrice(product.price, product.compareAtPrice),
    handle: product.handle,
    image: product.featuredImage?.url ?? null,
    price: product.price,
    title: product.title,
    vendor: product.vendor ?? null,
  };
}

function toAgentVariant(variant: ProductVariant): AgentVariant {
  return {
    available: variant.availableForSale,
    compareAtPrice: toDiscountPrice(variant.price, variant.compareAtPrice),
    id: variant.id,
    options: variant.selectedOptions.map((option) => ({
      name: option.name,
      value: option.value,
    })),
    price: variant.price,
    title: variant.title,
  };
}

export function toAgentProductDetails(product: ProductDetails): AgentProductDetails {
  // The product carries every variant, so the list is complete whenever it holds one.
  const variants = product.variants;
  const variantsComplete = variants.length > 0;
  return {
    ...toAgentProduct(product),
    description: product.description,
    images: product.images.map((image) => image.url),
    options: product.options.map((option) => ({
      id: option.id,
      name: option.name,
      values: option.values.map((value) => ({
        id: value.id,
        name: value.name,
        ...(value.image ? { image: value.image } : {}),
        ...(value.swatch ? { swatch: value.swatch } : {}),
      })),
    })),
    variantsComplete,
    ...(variantsComplete ? { variants: variants.map(toAgentVariant) } : {}),
  };
}

export function findAgentVariant(
  product: CompleteAgentProductDetails,
  selected: AgentSelection,
): AgentVariant | undefined {
  return product.variants.find((variant) =>
    variant.options.every((option) => selected[option.name] === option.value),
  );
}

function toSelection(variant: AgentVariant | undefined): AgentSelection {
  return Object.fromEntries((variant?.options ?? []).map((option) => [option.name, option.value]));
}

export function defaultAgentSelection(product: CompleteAgentProductDetails): AgentSelection {
  return toSelection(product.variants.find((variant) => variant.available) ?? product.variants[0]);
}

export function selectAgentOption(
  product: CompleteAgentProductDetails,
  selected: AgentSelection,
  name: string,
  value: string,
): AgentSelection {
  const next = { ...selected, [name]: value };
  if (findAgentVariant(product, next)) return next;
  let matches = product.variants.filter((variant) =>
    variant.options.some((option) => option.name === name && option.value === value),
  );
  for (const option of product.options) {
    if (option.name === name || selected[option.name] === undefined) continue;
    const preserved = matches.filter((variant) =>
      variant.options.some(
        (entry) => entry.name === option.name && entry.value === selected[option.name],
      ),
    );
    if (preserved.length) matches = preserved;
  }
  const fallback = matches.find((variant) => variant.available) ?? matches[0];
  return fallback ? toSelection(fallback) : next;
}

// The agent's selection by option name, as the option and value IDs a product URL and a cart line carry.
export function toProductSelection(
  product: Pick<AgentProductDetails, "options">,
  selected: AgentSelection,
): ProductSelection {
  const selection: ProductSelection = {};
  for (const option of product.options) {
    const value = option.values.find((candidate) => candidate.name === selected[option.name]);
    if (value) selection[option.id] = value.id;
  }
  return selection;
}

export function toAgentOptionGroups(
  product: CompleteAgentProductDetails,
  selected: AgentSelection,
): OptionGroupState[] {
  return product.options.map((option) => ({
    id: option.name,
    name: option.name,
    values: option.values.map((value) => {
      const candidate = selectAgentOption(product, selected, option.name, value.name);
      const variant = findAgentVariant(product, candidate);
      return {
        available: variant?.available ?? false,
        exists: Boolean(variant),
        href: buildProductUrl(product.handle, toProductSelection(product, candidate)),
        id: value.name,
        image: value.image,
        name: value.name,
        selected: selected[option.name] === value.name,
        swatch: value.swatch,
      };
    }),
  }));
}
