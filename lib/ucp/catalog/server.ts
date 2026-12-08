import { z } from "zod";

import { EMPTY_FILTERS } from "@/lib/collections";
import type { BrowseFilters } from "@/lib/collections/types";
import type { CommerceLocale } from "@/lib/config/types";
import { buildProductUrl } from "@/lib/product";
import { getProduct, getSearchIndexProducts } from "@/lib/product/server";
import type { ProductDetails, ProductVariant } from "@/lib/product/types";
import { getMarketCurrency } from "@/lib/sfcc/market";
import { fetchProductsById, fetchSearchResultsPage } from "@/lib/sfcc/operations/products/server";
import { toStorefrontUrl } from "@/lib/ucp";
import {
  filterVariantsByPrice,
  type MinorPriceRange,
  pickFeaturedVariant,
  resolveSelection,
  toUcpProduct,
} from "@/lib/ucp/catalog";
import { invalidParams } from "@/lib/ucp/errors";
import { resolveUcpMarket } from "@/lib/ucp/market";
import { fromMinorUnits } from "@/lib/ucp/money";
import { contextSchema, type UcpToolOutcome } from "@/lib/ucp/tools";
import type { UcpMessage, UcpPagination, UcpProduct, UcpVariant } from "@/lib/ucp/types";

const DEFAULT_PAGE_SIZE = 10;
// One product read names at most 24 IDs, so a page of results or a lookup costs one read.
const MAX_PAGE_SIZE = 24;
const MAX_LOOKUP_IDS = 24;
// Product search reads no further than this offset.
const MAX_SEARCH_OFFSET = 10_000;
// A search result lists its featured variant and a few more; `get_product` narrows to the rest.
const MAX_SEARCH_VARIANTS = 10;
const MAX_ID_LENGTH = 100;

const amountSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const valuesSchema = z.array(z.string().trim().min(1).max(100)).max(20);

// UCP's search filters, with the storefront's own beside them: `available`, `color`, and `size` are the refinements its listing pages offer.
const filtersSchema = z.looseObject({
  available: z
    .boolean()
    .optional()
    .describe("true returns only products with a variant that can be ordered."),
  categories: valuesSchema
    .optional()
    .describe("Category IDs, as in a product's categories[].value. One category is applied."),
  color: valuesSchema.optional().describe("Color value IDs, as in a product's options."),
  price: z
    .strictObject({ max: amountSchema.optional(), min: amountSchema.optional() })
    .optional()
    .describe("A range in ISO 4217 minor units of context.currency."),
  size: valuesSchema.optional().describe("Size value IDs, as in a product's options."),
});

const KNOWN_FILTERS = new Set(["available", "categories", "color", "price", "size"]);

const sharedShape = {
  attribution: z.record(z.string(), z.unknown()).optional(),
  context: contextSchema.optional(),
  signals: z.record(z.string(), z.unknown()).optional(),
};

export const searchCatalogSchema = z.looseObject({
  ...sharedShape,
  filters: filtersSchema.optional(),
  pagination: z
    .looseObject({
      cursor: z.string().max(64).optional().describe("The cursor of the previous response."),
      limit: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe(`Page size; ${DEFAULT_PAGE_SIZE} by default and at most ${MAX_PAGE_SIZE}.`),
    })
    .optional(),
  query: z.string().max(256).optional().describe("Free-text search terms."),
});

export const lookupCatalogSchema = z.looseObject({
  ...sharedShape,
  filters: filtersSchema.optional(),
  ids: z
    .array(z.string().max(256))
    .min(1)
    .max(100)
    .describe(`Product IDs or variant IDs; at most ${MAX_LOOKUP_IDS} different ones.`),
});

const selectedOptionSchema = z.looseObject({
  id: z.string().max(100).optional(),
  label: z.string().max(100),
  name: z.string().max(100),
});

export const getProductSchema = z.looseObject({
  ...sharedShape,
  filters: filtersSchema.optional(),
  id: z.string().min(1).max(256).describe("A product ID or a variant ID."),
  preferences: z
    .array(z.string().max(100))
    .max(10)
    .optional()
    .describe("Option names, most important first; later ones are given up first."),
  selected: z
    .array(selectedOptionSchema)
    .max(10)
    .refine(
      (options) => new Set(options.map(({ name }) => name.toLowerCase())).size === options.length,
      "Each option name appears at most once.",
    )
    .optional()
    .describe("Option choices so far; the response lists the variants that have them."),
});

type Filters = z.infer<typeof filtersSchema>;

// An SFCC product ID goes into a comma-separated parameter, so text with a comma, a space, or a control character names no product.
export function isProductId(id: string): boolean {
  return id.length <= MAX_ID_LENGTH && /^[^\s,\p{Cc}]+$/u.test(id);
}

// The currency a market's prices are in: the one configured for its country, or the SFCC site's default, which a cached one-product read reports.
async function getPresentmentCurrency(market: CommerceLocale): Promise<string | undefined> {
  const configured = getMarketCurrency(market);
  if (configured) return configured;
  const { products } = await getSearchIndexProducts({ limit: 1, locale: market });
  return products[0]?.price.currencyCode;
}

function filterMessage(code: string, content: string): UcpMessage {
  return { code, content, path: "$.filters", type: "warning" };
}

interface AppliedFilters {
  browse: BrowseFilters;
  messages: UcpMessage[];
  /** The price range in minor units of the market's currency, when the request's range applies. */
  price?: MinorPriceRange;
}

// The request's filters as the storefront's browse filters. A price range is in `context.currency`; the storefront converts no currencies, so a range in another currency than the market's is left out and the response says so.
async function applyFilters(
  filters: Filters | undefined,
  contextCurrency: string | undefined,
  market: CommerceLocale,
): Promise<AppliedFilters> {
  const messages: UcpMessage[] = [];
  const browse: BrowseFilters = { ...EMPTY_FILTERS };
  if (!filters) return { browse, messages };

  const ignored = Object.keys(filters).filter((key) => !KNOWN_FILTERS.has(key));
  if (ignored.length > 0) {
    messages.push(
      filterMessage(
        "filter_ignored",
        `These filters are not supported and were not applied: ${ignored.join(", ")}.`,
      ),
    );
  }

  const [category, ...otherCategories] = filters.categories ?? [];
  if (category) browse.category = category;
  if (otherCategories.length > 0) {
    messages.push(
      filterMessage(
        "filter_partially_applied",
        `One category is applied per request; results are in "${category}" only.`,
      ),
    );
  }
  browse.color = filters.color ?? [];
  browse.size = filters.size ?? [];
  browse.inStock = filters.available === true;

  const range = filters.price;
  if (!range || (range.min === undefined && range.max === undefined)) return { browse, messages };

  const currency = await getPresentmentCurrency(market);
  const asked = contextCurrency?.trim().toUpperCase();
  if (!currency || (asked && asked !== currency)) {
    messages.push(
      filterMessage(
        "price_filter_ignored",
        currency
          ? `The price filter is in ${asked} and prices here are in ${currency}; currencies are not converted, so it was not applied.`
          : "The price filter was not applied: this market's currency could not be determined.",
      ),
    );
    return { browse, messages };
  }
  if (!asked) {
    messages.push({
      code: "price_filter_currency_assumed",
      content: `context.currency was not given; the price filter was read as ${currency} minor units.`,
      path: "$.filters.price",
      type: "info",
    });
  }
  browse.price = {
    ...(range.max !== undefined ? { max: fromMinorUnits(range.max, currency) } : {}),
    ...(range.min !== undefined ? { min: fromMinorUnits(range.min, currency) } : {}),
  };
  return { browse, messages, price: range };
}

// Says so when the buyer asked for a currency the market does not price in.
function currencyMessages(
  contextCurrency: string | undefined,
  products: UcpProduct[],
): UcpMessage[] {
  const asked = contextCurrency?.trim().toUpperCase();
  const currency = products[0]?.price_range.min.currency;
  if (!asked || !currency || asked === currency) return [];
  return [
    {
      code: "currency_unavailable",
      content: `Prices are in ${currency}; ${asked} is not offered for this market.`,
      type: "info",
    },
  ];
}

function encodeCursor(offset: string): string {
  return Buffer.from(JSON.stringify({ o: Number(offset) })).toString("base64url");
}

// The search offset a cursor carries. A cursor this endpoint did not issue is refused.
function decodeCursor(cursor: string | undefined): string | undefined {
  if (cursor === undefined) return undefined;
  try {
    const decoded: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const parsed = z
      .strictObject({ o: z.number().int().min(0).max(MAX_SEARCH_OFFSET) })
      .safeParse(decoded);
    if (parsed.success) return String(parsed.data.o);
  } catch {
    // Not a cursor.
  }
  throw invalidParams("pagination.cursor is not a cursor this endpoint issued.");
}

interface ReadProducts {
  /** A variant's ID to the ID of the product it belongs to. */
  owners: Map<string, string>;
  products: Map<string, ProductDetails>;
}

// The products the IDs name, each with every variant. An ID may be a variant's; its product is then read too, so a lookup costs at most two reads.
async function readProducts(ids: string[], market: CommerceLocale): Promise<ReadProducts> {
  const owners = new Map<string, string>();
  const products = new Map<string, ProductDetails>();
  if (ids.length === 0) return { owners, products };

  for (const [id, product] of await fetchProductsById({ ids, locale: market })) {
    if (product.parentId) owners.set(id, product.parentId);
    else products.set(id, product);
  }
  const missing = [...new Set(owners.values())].filter((id) => !products.has(id));
  if (missing.length > 0) {
    for (const [id, product] of await fetchProductsById({ ids: missing, locale: market })) {
      if (!product.parentId) products.set(id, product);
    }
  }
  return { owners, products };
}

function matchesProductFilters(product: ProductDetails, filters: Filters | undefined): boolean {
  const categories = filters?.categories ?? [];
  return (
    categories.length === 0 || (!!product.category && categories.includes(product.category.id))
  );
}

// The variants of a product that pass the request's filters, for lookups, which filter after the identifier resolves.
function filterVariants(
  product: ProductDetails,
  filters: Filters | undefined,
  price: MinorPriceRange | undefined,
): ProductVariant[] {
  if (!matchesProductFilters(product, filters)) return [];
  const priced = filterVariantsByPrice(product.variants, price);
  return filters?.available ? priced.filter((variant) => variant.availableForSale) : priced;
}

// Lookup filters do not go to SFCC, so only the ones a product read can answer apply.
function lookupFilterMessages(filters: Filters | undefined): UcpMessage[] {
  const unsupported = ["color", "size"].filter((key) => filters?.[key] !== undefined);
  return unsupported.length > 0
    ? [
        filterMessage(
          "filter_ignored",
          `These filters apply to search only and were not applied: ${unsupported.join(", ")}.`,
        ),
      ]
    : [];
}

function withMessages(messages: UcpMessage[]): { messages?: UcpMessage[] } {
  return messages.length > 0 ? { messages } : {};
}

export async function searchCatalog(
  input: z.infer<typeof searchCatalogSchema>,
): Promise<UcpToolOutcome> {
  const query = input.query?.trim() || undefined;
  const hasFilter =
    input.filters !== undefined && Object.keys(input.filters).some((key) => KNOWN_FILTERS.has(key));
  if (!query && !hasFilter) {
    throw invalidParams("Give catalog.query, catalog.filters, or both.");
  }

  const market = resolveUcpMarket(input.context);
  const cursor = decodeCursor(input.pagination?.cursor);
  const limit = Math.min(input.pagination?.limit ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  const applied = await applyFilters(input.filters, input.context?.currency, market);

  const page = await fetchSearchResultsPage({
    cursor,
    filters: applied.browse,
    limit,
    locale: market,
    query,
  });
  const ids = page.products.map((product) => product.id);
  const { owners, products: details } = await readProducts(ids, market);

  const seen = new Set<string>();
  const products = ids.flatMap((id): UcpProduct[] => {
    const product = details.get(owners.get(id) ?? id);
    if (!product || seen.has(product.id)) return [];
    seen.add(product.id);
    const featured = pickFeaturedVariant(product.variants);
    const listed = featured
      ? [featured, ...product.variants.filter((variant) => variant !== featured)]
      : [];
    const mapped = toUcpProduct(product, listed.slice(0, MAX_SEARCH_VARIANTS));
    return mapped ? [mapped] : [];
  });

  const { endCursor, hasNextPage } = page.pageInfo;
  const hasNext = hasNextPage && endCursor !== null && Number(endCursor) <= MAX_SEARCH_OFFSET;
  const pagination: UcpPagination = {
    ...(hasNext ? { cursor: encodeCursor(endCursor) } : {}),
    has_next_page: hasNext,
    total_count: page.total,
  };
  return {
    body: {
      ...withMessages([
        ...applied.messages,
        ...currencyMessages(input.context?.currency, products),
      ]),
      pagination,
      products,
    },
  };
}

export async function lookupCatalog(
  input: z.infer<typeof lookupCatalogSchema>,
): Promise<UcpToolOutcome> {
  const ids = [...new Set(input.ids.map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) throw invalidParams("catalog.ids names no identifier.");
  if (ids.length > MAX_LOOKUP_IDS) {
    throw invalidParams(`catalog.ids takes at most ${MAX_LOOKUP_IDS} different identifiers.`);
  }

  const market = resolveUcpMarket(input.context);
  const { messages, price } = await applyFilters(input.filters, input.context?.currency, market);
  const { owners, products: details } = await readProducts(ids.filter(isProductId), market);

  // Each product once, with the variants the identifiers resolved to and which identifiers those were.
  const matched = new Map<string, Map<string, NonNullable<UcpVariant["inputs"]>>>();
  const notFound: string[] = [];
  for (const id of ids) {
    const product = details.get(owners.get(id) ?? id);
    const variants = product ? filterVariants(product, input.filters, price) : [];
    const variant = owners.has(id)
      ? variants.find((candidate) => candidate.id === id)
      : pickFeaturedVariant(variants);
    if (!product) notFound.push(id);
    if (!product || !variant) continue;

    const inputs = matched.get(product.id) ?? new Map<string, NonNullable<UcpVariant["inputs"]>>();
    matched.set(product.id, inputs);
    inputs.set(variant.id, [
      ...(inputs.get(variant.id) ?? []),
      { id, match: variant.id === id ? "exact" : "featured" },
    ]);
  }

  const products = [...matched].flatMap(([productId, inputs]): UcpProduct[] => {
    const product = details.get(productId);
    if (!product) return [];
    const listed = product.variants.filter((variant) => inputs.has(variant.id));
    const mapped = toUcpProduct(product, listed, { inputs });
    return mapped ? [mapped] : [];
  });

  return {
    body: {
      ...withMessages([
        ...messages,
        ...lookupFilterMessages(input.filters),
        ...currencyMessages(input.context?.currency, products),
        ...notFound.map((id): UcpMessage => ({ code: "not_found", content: id, type: "info" })),
      ]),
      products,
    },
  };
}

export async function getProductDetail(
  input: z.infer<typeof getProductSchema>,
): Promise<UcpToolOutcome> {
  const id = input.id.trim();
  const market = resolveUcpMarket(input.context);
  const notFound: UcpToolOutcome = {
    error: [
      {
        code: "not_found",
        content: `Product not found: ${id.slice(0, MAX_ID_LENGTH)}`,
        severity: "unrecoverable",
        type: "error",
      },
    ],
  };
  if (!isProductId(id)) return notFound;

  // The cached read a product page renders from. A variant's ID answers with the variant's record, which names its product; that product is the one returned.
  const named = await getProduct({ handle: id, locale: market });
  const product = named?.parentId
    ? await getProduct({ handle: named.parentId, locale: market })
    : named;
  if (!product) return notFound;
  const variantId = named?.parentId ? id : undefined;

  const { messages, price } = await applyFilters(input.filters, input.context?.currency, market);
  const candidates = filterVariants(product, input.filters, price);
  const resolved = resolveSelection(
    product,
    { preferences: input.preferences, selected: input.selected, variantId },
    candidates,
  );
  const mapped = resolved
    ? toUcpProduct(product, resolved.variants, { selection: resolved.selection })
    : undefined;
  if (!mapped) {
    return {
      continueUrl: toStorefrontUrl(buildProductUrl(product.handle)),
      error: [
        {
          code: "no_matching_variants",
          content: "No variant of this product passes the filters.",
          severity: "recoverable",
          type: "error",
        },
      ],
    };
  }

  return {
    body: {
      ...withMessages([
        ...messages,
        ...lookupFilterMessages(input.filters),
        ...currencyMessages(input.context?.currency, [mapped]),
      ]),
      product: mapped,
    },
  };
}
