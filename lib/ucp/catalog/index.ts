import { buildProductUrl } from "@/lib/product";
import type {
  ProductDetails,
  ProductOption,
  ProductSelection,
  ProductVariant,
} from "@/lib/product/types";
import { htmlToPlainText } from "@/lib/sfcc/transforms/content";
import { toStorefrontUrl } from "@/lib/ucp";
import { toUcpPrice } from "@/lib/ucp/money";
import type {
  UcpPrice,
  UcpProduct,
  UcpProductOption,
  UcpSelectedOption,
  UcpVariant,
} from "@/lib/ucp/types";

// A product in a list carries its featured image; `get_product` carries the gallery.
const MAX_DETAIL_MEDIA = 10;

/** A price range in the currency's minor units; either bound may be open. */
export interface MinorPriceRange {
  max?: number;
  min?: number;
}

/** An option choice as a request names it: the option by display name, the value by its ID or its label. */
export interface RequestedOption {
  id?: string;
  label: string;
  name: string;
}

function sameText(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function matches(variant: ProductVariant, selection: ProductSelection): boolean {
  return Object.entries(selection).every(([optionId, valueId]) => {
    return variant.selection[optionId] === valueId;
  });
}

function isWithin(price: UcpPrice, range: MinorPriceRange | undefined): boolean {
  return (
    !range ||
    ((range.min === undefined || price.amount >= range.min) &&
      (range.max === undefined || price.amount <= range.max))
  );
}

// The variants whose price is inside the range, in their own order.
export function filterVariantsByPrice(
  variants: ProductVariant[],
  range: MinorPriceRange | undefined,
): ProductVariant[] {
  if (!range) return variants;
  return variants.filter((variant) => {
    const price = toUcpPrice(variant.price);
    return price !== undefined && isWithin(price, range);
  });
}

// The variant shown first: the first that can be ordered, or the first when none can.
export function pickFeaturedVariant(variants: ProductVariant[]): ProductVariant | undefined {
  return variants.find((variant) => variant.availableForSale) ?? variants[0];
}

function toSelectedOptions(product: ProductDetails, selection: ProductSelection) {
  return product.options.flatMap((option): UcpSelectedOption[] => {
    const valueId = selection[option.id];
    const value = option.values.find((candidate) => candidate.id === valueId);
    return value ? [{ id: value.id, label: value.name, name: option.name }] : [];
  });
}

// The choices of a request the product can honor, by option ID. A choice naming an option or a value the product lacks is left out.
function toSelection(product: ProductDetails, requested: RequestedOption[]): ProductSelection {
  const selection: ProductSelection = {};
  for (const choice of requested) {
    const option = product.options.find(
      (candidate) => sameText(candidate.name, choice.name) || sameText(candidate.id, choice.name),
    );
    const value =
      (choice.id && option?.values.find((candidate) => candidate.id === choice.id)) ||
      option?.values.find(
        (candidate) =>
          sameText(candidate.name, choice.label) || sameText(candidate.id, choice.label),
      );
    if (option && value) selection[option.id] = value.id;
  }
  return selection;
}

// The order choices are given up in when no variant has them all: options the request did not rank go first, last option first, then the ranked ones from the end of `preferences`.
function relaxationOrder(product: ProductDetails, preferences: string[]): string[] {
  const rank = (option: ProductOption) =>
    preferences.findIndex((name) => sameText(name, option.name) || sameText(name, option.id));
  const ranked = product.options
    .filter((option) => rank(option) >= 0)
    .sort((a, b) => rank(b) - rank(a));
  const unranked = product.options.filter((option) => rank(option) < 0).toReversed();
  return [...unranked, ...ranked].map((option) => option.id);
}

/** The variants a `get_product` response lists and the selections they all share. */
export interface ResolvedSelection {
  selection: ProductSelection;
  variants: ProductVariant[];
}

// UCP's option selection for one product. A variant ID fixes the selection to that variant's own. Requested choices are kept while some variant has them all and given up one at a time otherwise. With neither, the selection is the featured variant's. The first variant returned is the featured one.
export function resolveSelection(
  product: ProductDetails,
  request: { preferences?: string[]; selected?: RequestedOption[]; variantId?: string },
  candidates: ProductVariant[] = product.variants,
): ResolvedSelection | undefined {
  const exact = request.variantId
    ? candidates.find((variant) => variant.id === request.variantId)
    : undefined;
  if (request.variantId && !exact) return undefined;

  let selection: ProductSelection;
  if (exact) {
    selection = exact.selection;
  } else if (request.selected && request.selected.length > 0) {
    selection = toSelection(product, request.selected);
    for (const optionId of relaxationOrder(product, request.preferences ?? [])) {
      if (candidates.some((variant) => matches(variant, selection))) break;
      const { [optionId]: _dropped, ...kept } = selection;
      selection = kept;
    }
  } else {
    selection = pickFeaturedVariant(candidates)?.selection ?? {};
  }

  const matching = candidates.filter((variant) => matches(variant, selection));
  const featured = exact ?? pickFeaturedVariant(matching);
  if (!featured) return undefined;
  return {
    selection,
    variants: [featured, ...matching.filter((variant) => variant !== featured)],
  };
}

// Each option's values with UCP's signals: a value exists when a variant has it together with the other selections, and is available when one of those can be ordered.
function toDetailOptions(product: ProductDetails, selection: ProductSelection): UcpProductOption[] {
  return product.options.flatMap((option): UcpProductOption[] => {
    const { [option.id]: _own, ...others } = selection;
    const reachable = product.variants.filter((variant) => matches(variant, others));
    const values = option.values.map((value) => {
      const withValue = reachable.filter((variant) => variant.selection[option.id] === value.id);
      return {
        available: withValue.some((variant) => variant.availableForSale),
        exists: withValue.length > 0,
        id: value.id,
        label: value.name,
      };
    });
    return values.length > 0 ? [{ name: option.name, values }] : [];
  });
}

function toOptions(product: ProductDetails): UcpProductOption[] {
  return product.options.flatMap((option): UcpProductOption[] =>
    option.values.length > 0
      ? [
          {
            name: option.name,
            values: option.values.map((value) => ({ id: value.id, label: value.name })),
          },
        ]
      : [],
  );
}

// SFCC says of a variant only whether it can be ordered, so the status is `in_stock` for one that can and `out_of_stock` for one that cannot.
function toVariant(
  product: ProductDetails,
  variant: ProductVariant,
  inputs: UcpVariant["inputs"],
  isDetail: boolean,
): UcpVariant | undefined {
  const price = toUcpPrice(variant.price);
  if (!price) return undefined;
  const listPrice = variant.compareAtPrice ? toUcpPrice(variant.compareAtPrice) : undefined;
  const options = toSelectedOptions(product, variant.selection);
  return {
    availability: {
      available: variant.availableForSale,
      status: variant.availableForSale ? "in_stock" : "out_of_stock",
    },
    description: { plain: product.description || product.title },
    id: variant.id,
    ...(inputs ? { inputs } : {}),
    ...(listPrice ? { list_price: listPrice } : {}),
    ...(isDetail && variant.image
      ? {
          media: [
            {
              alt_text: variant.image.altText,
              height: variant.image.height,
              type: "image" as const,
              url: variant.image.url,
              width: variant.image.width,
            },
          ],
        }
      : {}),
    ...(options.length > 0 ? { options } : {}),
    price,
    title: variant.title,
    url: toStorefrontUrl(buildProductUrl(product.handle, variant.selection)),
  };
}

// A storefront product as a UCP product listing the variants given, first one featured. Undefined when it has no variant with a price UCP can carry.
export function toUcpProduct(
  product: ProductDetails,
  listed: ProductVariant[],
  detail: {
    inputs?: ReadonlyMap<string, NonNullable<UcpVariant["inputs"]>>;
    selection?: ProductSelection;
  } = {},
): UcpProduct | undefined {
  // Search and lookup list products, so each is kept short; `get_product` answers in full.
  const isDetail = detail.selection !== undefined;
  const variants = listed.flatMap((variant) => {
    return toVariant(product, variant, detail.inputs?.get(variant.id), isDetail) ?? [];
  });
  const min = toUcpPrice(product.priceRange.minVariantPrice);
  const max = toUcpPrice(product.priceRange.maxVariantPrice);
  if (variants.length === 0 || !min || !max) return undefined;

  const listMin = product.compareAtPriceRange
    ? toUcpPrice(product.compareAtPriceRange.minVariantPrice)
    : undefined;
  const listMax = product.compareAtPriceRange
    ? toUcpPrice(product.compareAtPriceRange.maxVariantPrice)
    : undefined;
  const options = detail.selection
    ? toDetailOptions(product, detail.selection)
    : toOptions(product);
  const selected = detail.selection ? toSelectedOptions(product, detail.selection) : [];

  return {
    ...(product.category
      ? { categories: [{ taxonomy: "merchant", value: product.category.id }] }
      : {}),
    // In full, the product page's description as HTML and as its text; in a list, the short description.
    description: isDetail
      ? {
          ...(product.descriptionHtml ? { html: product.descriptionHtml } : {}),
          plain: htmlToPlainText(product.descriptionHtml) || product.description || product.title,
        }
      : { plain: product.description || product.title },
    handle: product.handle,
    id: product.id,
    ...(listMin && listMax ? { list_price_range: { max: listMax, min: listMin } } : {}),
    ...(product.images.length > 0
      ? {
          media: product.images.slice(0, isDetail ? MAX_DETAIL_MEDIA : 1).map((image) => ({
            alt_text: image.altText,
            height: image.height,
            type: "image" as const,
            url: image.url,
            width: image.width,
          })),
        }
      : {}),
    ...(options.length > 0 ? { options } : {}),
    price_range: { max, min },
    ...(product.rating
      ? { rating: { count: product.rating.count, scale_max: 5, value: product.rating.value } }
      : {}),
    ...(detail.selection && selected.length > 0 ? { selected } : {}),
    title: product.title,
    url: toStorefrontUrl(buildProductUrl(product.handle)),
    variants,
  };
}
