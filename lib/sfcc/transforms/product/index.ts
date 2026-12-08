import { sanitizeHtml } from "@/lib/html/server";
import type { Image } from "@/lib/media/types";
import type { Money } from "@/lib/money/types";
import type {
  OptionValue,
  ProductCard,
  ProductDetails,
  ProductOption,
  ProductSelection,
  ProductVariant,
  SelectedOption,
} from "@/lib/product/types";
import type {
  SfccImage,
  SfccImageGroup,
  SfccPriceRange,
  SfccProduct,
  SfccProductSearchHit,
  SfccTieredPrice,
  SfccVariant,
} from "@/lib/sfcc/types";

const FALLBACK_IMAGE_SIZE = 800;

function formatAmount(amount: number): string {
  return amount.toFixed(2);
}

function toMoney(amount: number, currencyCode: string): Money {
  return {
    amount: formatAmount(amount),
    currencyCode,
  };
}

function transformSfccImage(image: SfccImage, fallbackAlt: string): Image {
  return {
    altText: image.alt || image.title || fallbackAlt,
    height: image.height || FALLBACK_IMAGE_SIZE,
    url: image.disBaseLink || image.link,
    width: image.width || FALLBACK_IMAGE_SIZE,
  };
}

function selectPreferredImageGroups(imageGroups: SfccImageGroup[] | undefined): SfccImageGroup[] {
  if (!imageGroups?.length) return [];
  const largeGroups = imageGroups.filter((group) => group.viewType === "large");
  return largeGroups.length > 0 ? largeGroups : imageGroups;
}

function extractGroupImages(
  imageGroups: SfccImageGroup[] | undefined,
  fallbackAlt: string,
): Image[] {
  const seen = new Set<string>();
  const images: Image[] = [];
  for (const group of selectPreferredImageGroups(imageGroups)) {
    for (const raw of group.images) {
      const url = raw.disBaseLink || raw.link;
      if (!url || seen.has(url)) continue;
      seen.add(url);
      images.push(transformSfccImage(raw, fallbackAlt));
    }
  }
  return images;
}

function extractColorImageMap(
  product: SfccProduct,
  variantImagesByColor?: ReadonlyMap<string, Image[]>,
): Map<string, Image[]> {
  const map = new Map<string, Image[]>();
  const fallbackAlt = product.name || product.id;

  for (const group of selectPreferredImageGroups(product.imageGroups)) {
    const colorAttr = group.variationAttributes?.find((attr) => attr.id === "color");
    const colorCode = colorAttr?.values?.[0]?.value;
    if (!colorCode) continue;
    const images = group.images.map((img) => transformSfccImage(img, fallbackAlt));
    if (images.length > 0) map.set(colorCode, images);
  }

  if (variantImagesByColor) {
    for (const [colorCode, images] of variantImagesByColor) {
      if (images.length > 0 && !map.has(colorCode)) {
        map.set(colorCode, images);
      }
    }
  }

  return map;
}

function buildAttributeLookup(product: SfccProduct) {
  const attrNames = new Map<string, string>();
  const valueNames = new Map<string, Map<string, string>>();

  for (const attr of product.variationAttributes ?? []) {
    const displayName = attr.name || attr.id;
    attrNames.set(attr.id, displayName);
    const valMap = new Map<string, string>();
    for (const val of attr.values ?? []) {
      valMap.set(val.value, val.name || val.value);
    }
    valueNames.set(attr.id, valMap);
  }

  return { attrNames, valueNames };
}

function toSelectedOptions(
  variationValues: Record<string, string> | undefined,
  product: SfccProduct,
  lookup: ReturnType<typeof buildAttributeLookup>,
): SelectedOption[] {
  if (!variationValues) return [];
  const selected: SelectedOption[] = [];
  for (const attr of product.variationAttributes ?? []) {
    const rawValue = variationValues[attr.id];
    if (rawValue === undefined) continue;
    const name = lookup.attrNames.get(attr.id) ?? attr.id;
    const value = lookup.valueNames.get(attr.id)?.get(rawValue) ?? rawValue;
    selected.push({ name, value });
  }
  return selected;
}

// A variant's option values by option ID, in the product's option order, so the URLs built from it read the same everywhere.
export function toSfccSelection(
  variationValues: Record<string, string> | undefined,
  product: SfccProduct,
): ProductSelection {
  const selection: ProductSelection = {};
  for (const attr of product.variationAttributes ?? []) {
    const value = variationValues?.[attr.id];
    if (value !== undefined) selection[attr.id] = value;
  }
  return selection;
}

// SFCC does not say which price book is the list price book. The highest single-unit price among the books an item is in is taken as its list price, the convention of Salesforce's reference storefront, so no price book ID is named here.
export function getSfccListPrice(tieredPrices: SfccTieredPrice[] | undefined): number | undefined {
  const prices = (tieredPrices ?? []).flatMap(({ price, quantity }) =>
    typeof price === "number" && (quantity ?? 1) <= 1 ? [price] : [],
  );
  return prices.length > 0 ? Math.max(...prices) : undefined;
}

// The same convention for a master product, whose price books each give a range over its variants.
function getSfccListPriceFromRanges(priceRanges: SfccPriceRange[] | undefined): number | undefined {
  const prices = (priceRanges ?? []).flatMap(({ minPrice }) =>
    typeof minPrice === "number" ? [minPrice] : [],
  );
  return prices.length > 0 ? Math.max(...prices) : undefined;
}

// A list price above the selling price marks a markdown.
function toCompareAtAmount(listPrice: number | undefined, price: number): number | undefined {
  return listPrice !== undefined && listPrice > price ? listPrice : undefined;
}

function formatDescriptionHtml(product: SfccProduct): string {
  const raw = product.longDescription || product.shortDescription || "";
  if (!raw.trim()) return "";
  if (/<[a-z][\s\S]*>/i.test(raw)) {
    return sanitizeHtml(raw);
  }
  if (raw.includes("|")) {
    const items = raw
      .split("|")
      .map((part) => part.trim())
      .filter(Boolean);
    if (items.length > 1) {
      const listHtml = `<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>`;
      return sanitizeHtml(listHtml);
    }
  }
  return sanitizeHtml(`<p>${raw}</p>`);
}

function toCompareAtPrice(
  tieredPrices: SfccTieredPrice[] | undefined,
  priceAmount: number,
  currencyCode: string,
): Money | undefined {
  const compareAtAmount = toCompareAtAmount(getSfccListPrice(tieredPrices), priceAmount);
  return compareAtAmount !== undefined ? toMoney(compareAtAmount, currencyCode) : undefined;
}

function transformSfccVariant(
  variant: SfccVariant,
  product: SfccProduct,
  lookup: ReturnType<typeof buildAttributeLookup>,
  colorImages: Map<string, Image[]>,
  fallbackImage: Image | null,
  currencyCode: string,
): ProductVariant {
  const priceAmount = variant.price ?? product.price ?? 0;
  const selectedOptions = toSelectedOptions(variant.variationValues, product, lookup);
  const colorCode = variant.variationValues?.color;
  const image = (colorCode ? colorImages.get(colorCode)?.[0] : undefined) ?? fallbackImage;
  const title =
    selectedOptions.length > 0
      ? selectedOptions.map((opt) => opt.value).join(" / ")
      : product.name || variant.productId;

  return {
    availableForSale: Boolean(variant.orderable),
    compareAtPrice: toCompareAtPrice(variant.tieredPrices, priceAmount, currencyCode),
    id: variant.productId,
    image,
    price: toMoney(priceAmount, currencyCode),
    selectedOptions,
    selection: toSfccSelection(variant.variationValues, product),
    title,
  };
}

export function extractSfccVariantImages(product: SfccProduct): Image[] {
  return extractGroupImages(product.imageGroups, product.name || product.id);
}

export function transformSfccProductDetails(
  product: SfccProduct,
  variantImagesByColor?: ReadonlyMap<string, Image[]>,
): ProductDetails {
  const currencyCode = product.currency || "USD";
  const title = product.name || product.id;
  const lookup = buildAttributeLookup(product);
  const colorImages = extractColorImageMap(product, variantImagesByColor);
  const baseImages = extractGroupImages(product.imageGroups, title);

  const allImages: Image[] = [];
  const seenUrls = new Set<string>();
  for (const image of baseImages) {
    if (seenUrls.has(image.url)) continue;
    seenUrls.add(image.url);
    allImages.push(image);
  }
  for (const images of colorImages.values()) {
    for (const image of images) {
      if (seenUrls.has(image.url)) continue;
      seenUrls.add(image.url);
      allImages.push(image);
    }
  }

  const featuredImage = allImages[0] ?? null;
  const rawVariants = product.variants ?? [];

  // A product without options is its own single variant.
  const variants: ProductVariant[] =
    rawVariants.length > 0
      ? rawVariants.map((variant) =>
          transformSfccVariant(variant, product, lookup, colorImages, featuredImage, currencyCode),
        )
      : [
          {
            availableForSale: Boolean(product.inventory?.orderable ?? true),
            compareAtPrice: toCompareAtPrice(
              product.tieredPrices,
              product.price ?? 0,
              currencyCode,
            ),
            id: product.id,
            image: featuredImage,
            price: toMoney(product.price ?? 0, currencyCode),
            selectedOptions: [],
            selection: {},
            title,
          },
        ];

  const defaultVariant = variants.find((variant) => variant.availableForSale) ?? variants[0];

  const options: ProductOption[] = (product.variationAttributes ?? []).map((attr) => {
    const values: OptionValue[] = (attr.values ?? []).map((val) => {
      const colorImage = attr.id === "color" ? colorImages.get(val.value)?.[0] : undefined;
      const imageUrl =
        colorImage?.url ??
        variants.find((variant) => variant.selection[attr.id] === val.value)?.image?.url;
      return {
        id: val.value,
        image: imageUrl,
        name: val.name || val.value,
        swatch: attr.id === "color" && imageUrl ? { image: imageUrl } : undefined,
      };
    });

    return {
      id: attr.id,
      name: attr.name || attr.id,
      values,
    };
  });

  const prices = variants.map((variant) => Number(variant.price.amount));
  const minPrice = prices.length > 0 ? Math.min(...prices) : (product.price ?? 0);
  const maxPrice = prices.length > 0 ? Math.max(...prices) : (product.priceMax ?? minPrice);
  const compareAtAmounts = variants
    .map((variant) => (variant.compareAtPrice ? Number(variant.compareAtPrice.amount) : undefined))
    .filter((amount): amount is number => amount !== undefined);
  const compareAtPriceRange =
    compareAtAmounts.length > 0
      ? {
          maxVariantPrice: toMoney(Math.max(...compareAtAmounts), currencyCode),
          minVariantPrice: toMoney(Math.min(...compareAtAmounts), currencyCode),
        }
      : undefined;

  const hasUniformPricing =
    minPrice === maxPrice &&
    (!compareAtPriceRange ||
      compareAtPriceRange.minVariantPrice.amount === compareAtPriceRange.maxVariantPrice.amount);

  const availableForSale = variants.some((variant) => variant.availableForSale);
  const allVariantsInStock = variants.every((variant) => variant.availableForSale);

  const description = product.shortDescription || product.pageDescription || "";

  return {
    allVariantsInStock,
    availableForSale,
    category: product.primaryCategoryId
      ? {
          ancestors: [],
          id: product.primaryCategoryId,
          name: product.primaryCategoryId,
        }
      : null,
    compareAtPrice: compareAtPriceRange?.minVariantPrice,
    compareAtPriceRange,
    currencyCode,
    defaultSelection: defaultVariant?.selection ?? {},
    defaultVariant,
    description,
    descriptionHtml: formatDescriptionHtml(product),
    ...(typeof product.c_rating === "number"
      ? { rating: { count: product.c_reviewCount ?? 0, value: product.c_rating } }
      : {}),
    featuredImage,
    handle: product.id,
    hasUniformPricing,
    id: product.id,
    images: allImages,
    maxPrice: toMoney(maxPrice, currencyCode),
    options,
    ...(product.master && product.master.masterId !== product.id
      ? { parentId: product.master.masterId }
      : {}),
    price: toMoney(minPrice, currencyCode),
    priceRange: {
      maxVariantPrice: toMoney(maxPrice, currencyCode),
      minVariantPrice: toMoney(minPrice, currencyCode),
    },
    seo: {
      description: product.pageDescription || description,
      title: product.pageTitle || title,
    },
    title,
    updatedAt: typeof product.validFrom === "string" ? product.validFrom : "",
    variants,
    vendor: product.brand || undefined,
    videos: [],
  };
}

export function transformSfccProductCard(product: SfccProduct): ProductCard {
  const details = transformSfccProductDetails(product);
  return {
    availableForSale: details.availableForSale,
    compareAtPrice: details.compareAtPrice,
    defaultSelection: details.defaultSelection,
    featuredImage: details.featuredImage,
    handle: details.handle,
    id: details.id,
    maxPrice: details.maxPrice,
    price: details.price,
    title: details.title,
    vendor: details.vendor,
  };
}

// Search hits carry what a grid card shows, so browse pages need no product read per card.
export function transformSfccSearchHit(hit: SfccProductSearchHit): ProductCard {
  const currencyCode = hit.currency || "USD";
  const title = hit.productName || hit.productId;
  const price = hit.price ?? 0;
  // A master hit carries a price range per price book; any other hit carries its own price in each.
  const compareAtAmount = toCompareAtAmount(
    getSfccListPriceFromRanges(hit.priceRanges) ?? getSfccListPrice(hit.tieredPrices),
    price,
  );
  return {
    availableForSale: hit.orderable ?? true,
    compareAtPrice:
      compareAtAmount !== undefined ? toMoney(compareAtAmount, currencyCode) : undefined,
    featuredImage: hit.image ? transformSfccImage(hit.image, title) : null,
    handle: hit.productId,
    id: hit.productId,
    maxPrice: toMoney(hit.priceMax ?? price, currencyCode),
    price: toMoney(price, currencyCode),
    title,
  };
}
