import type { Image } from "@/lib/media/types";
import type {
  OptionGroupState,
  OptionValueSwatch,
  ProductDetails,
  ProductOption,
  ProductSelection,
  ProductSelectionData,
  ProductVariant,
} from "@/lib/product/types";

type SearchParams = Record<string, string | string[] | undefined> | URLSearchParams;

function readParam(searchParams: SearchParams, key: string): string | undefined {
  if (searchParams instanceof URLSearchParams) return searchParams.get(key) ?? undefined;
  const value = searchParams[key];
  return Array.isArray(value) ? value[0] : value;
}

// Reads `?color=yellow&size=xs`: one parameter per option ID, holding a value ID. Letter case is forgiven, a display name is accepted for its value, and anything the product does not offer is left out.
export function parseSelection(
  options: readonly ProductOption[],
  searchParams: SearchParams,
): ProductSelection {
  const selection: ProductSelection = {};
  for (const option of options) {
    const raw = readParam(searchParams, option.id)?.trim().toLowerCase();
    if (!raw) continue;
    const match =
      option.values.find((value) => value.id.toLowerCase() === raw) ??
      option.values.find((value) => value.name.toLowerCase() === raw);
    if (match) selection[option.id] = match.id;
  }
  return selection;
}

// The selection a product page shows: the URL's choices over the default variant's.
export function resolveSelection(
  product: Pick<ProductSelectionData, "defaultSelection" | "options">,
  searchParams: SearchParams,
): ProductSelection {
  return { ...product.defaultSelection, ...parseSelection(product.options, searchParams) };
}

function matchesSelection(
  variant: ProductVariant,
  selection: ProductSelection,
  options: readonly ProductOption[],
): boolean {
  return options.every((option) => variant.selection[option.id] === selection[option.id]);
}

// The variant with exactly this selection; none when the product lacks the combination.
export function findVariant(
  product: Pick<ProductSelectionData, "options" | "variants">,
  selection: ProductSelection,
): ProductVariant | undefined {
  return product.variants.find((variant) => matchesSelection(variant, selection, product.options));
}

// Choosing a value keeps the other choices when that combination exists. When it does not, the nearest variant with the value wins: one that keeps the options chosen before it, in stock ahead of sold out.
export function selectOption(
  product: Pick<ProductSelectionData, "options" | "variants">,
  selection: ProductSelection,
  optionId: string,
  valueId: string,
): ProductSelection {
  const next = { ...selection, [optionId]: valueId };
  if (findVariant(product, next)) return next;

  let candidates = product.variants.filter((variant) => variant.selection[optionId] === valueId);
  for (const option of product.options) {
    if (option.id === optionId) continue;
    const kept = candidates.filter(
      (variant) => variant.selection[option.id] === selection[option.id],
    );
    if (kept.length > 0) candidates = kept;
  }
  const fallback = candidates.find((variant) => variant.availableForSale) ?? candidates[0];
  return fallback ? { ...fallback.selection } : next;
}

// Each option's values as a picker shows them. A value exists when some variant has it together with the options chosen before it, and is available when one of those can be ordered; the last option therefore answers for the exact variant.
export function getOptionGroups(
  product: Pick<ProductSelectionData, "handle" | "options" | "variants">,
  selection: ProductSelection,
): OptionGroupState[] {
  return product.options.map((option, index) => {
    const earlier = product.options.slice(0, index);
    const reachable = product.variants.filter((variant) =>
      matchesSelection(variant, selection, earlier),
    );
    return {
      id: option.id,
      name: option.name,
      values: option.values.map((value) => {
        const variants = reachable.filter((variant) => variant.selection[option.id] === value.id);
        return {
          available: variants.some((variant) => variant.availableForSale),
          exists: variants.length > 0,
          href: buildProductUrl(
            product.handle,
            selectOption(product, selection, option.id, value.id),
          ),
          id: value.id,
          image: value.image,
          name: value.name,
          selected: selection[option.id] === value.id,
          swatch: value.swatch,
        };
      }),
    };
  });
}

// The picker in a static shell, before the URL's selection is known: every value offered, none chosen.
export function toStaticOptionGroups(
  product: Pick<ProductSelectionData, "handle" | "options">,
): OptionGroupState[] {
  return product.options.map((option) => ({
    id: option.id,
    name: option.name,
    values: option.values.map((value) => ({
      available: true,
      exists: true,
      href: buildProductUrl(product.handle, { [option.id]: value.id }),
      id: value.id,
      image: value.image,
      name: value.name,
      selected: false,
      swatch: value.swatch,
    })),
  }));
}

export function toSelectionData(product: ProductDetails): ProductSelectionData {
  return {
    defaultSelection: product.defaultSelection,
    handle: product.handle,
    options: product.options,
    title: product.title,
    variants: product.variants,
  };
}

// `/products/{handle}?color=yellow&size=xs`. Parameters of `base` that are not the selection's pass through.
export function buildProductUrl(
  handle: string,
  selection: ProductSelection = {},
  base?: URLSearchParams,
): string {
  const params = new URLSearchParams(base);
  for (const [optionId, valueId] of Object.entries(selection)) params.set(optionId, valueId);
  const query = params.toString();
  return query ? `/products/${handle}?${query}` : `/products/${handle}`;
}

export function isColorOption(option: {
  name: string;
  values: ReadonlyArray<{ swatch?: OptionValueSwatch }>;
}): boolean {
  return (
    option.values.some((value) => value.swatch?.color || value.swatch?.image) ||
    option.name.toLowerCase().includes("color")
  );
}

// Only a compare-at price above the selling price is a markdown.
export function isMarkedDown(
  amount: string,
  compareAtAmount: string | undefined,
): compareAtAmount is string {
  return compareAtAmount !== undefined && Number(compareAtAmount) > Number(amount);
}

// A markdown under 0.5% rounds to 0, which would render a "0% OFF" badge.
export function getDiscountPercent(
  amount: string,
  compareAtAmount: string | undefined,
): number | null {
  if (!isMarkedDown(amount, compareAtAmount)) return null;
  const compareAt = Number(compareAtAmount);
  const percent = Math.round(((compareAt - Number(amount)) / compareAt) * 100);
  return percent >= 1 ? percent : null;
}

function findColorOption(options: ProductOption[]): ProductOption | undefined {
  return options.find(isColorOption);
}

// Only color partitions the gallery; other option axes share imagery.
export function hasColorImagePartitioning(options: ProductOption[]): boolean {
  const color = findColorOption(options);
  if (!color || color.values.length <= 1) return false;
  return color.values.filter((value) => value.image).length > 1;
}

export function getSharedImages(images: Image[], options: ProductOption[]): Image[] {
  const color = findColorOption(options);
  if (!color) return images;
  const colorUrls = new Set(
    color.values.map((value) => value.image).filter((url): url is string => Boolean(url)),
  );
  if (colorUrls.size === 0) return images;
  const shared = images.filter((image) => !colorUrls.has(image.url));
  return shared.length > 0 ? shared : images;
}

export function getSelectedColor(
  product: Pick<ProductDetails, "images" | "options" | "title">,
  selection: ProductSelection,
): { image: Image; selection: ProductSelection } | undefined {
  const color = findColorOption(product.options);
  if (!color) return undefined;
  const value = color.values.find((candidate) => candidate.id === selection[color.id]);
  if (!value?.image) return undefined;
  return {
    image: product.images.find((image) => image.url === value.image) ?? {
      altText: product.title,
      height: 0,
      url: value.image,
      width: 0,
    },
    selection: { [color.id]: value.id },
  };
}

export function getSelectedColorImage(
  product: Pick<ProductDetails, "images" | "options" | "title">,
  selection: ProductSelection,
): Image | undefined {
  return getSelectedColor(product, selection)?.image;
}
