import type { BrowseFilters, FilterKey } from "@/lib/collections/types";
import type { Facets, Filter, FilterValue, PriceRange } from "@/lib/filters/types";
import type { SfccRefinement, SfccRefinementValue } from "@/lib/sfcc/types";

const CATEGORY_REFINEMENT = "cgid";
// The top of the category tree. Every product in the site's catalog is under it.
const ROOT_CATEGORY = "root";
const ORDERABLE_REFINEMENT = "orderable_only";
const PRICE_REFINEMENT = "price";

// Refinements on a product option, and the browse URL parameter that carries each.
const OPTION_REFINEMENTS = [
  { attributeId: "c_refinementColor", option: "color" },
  { attributeId: "c_size", option: "size" },
] as const;

// The color keywords every browser paints, so a color value is shown as a swatch only when it names one.
const CSS_COLOR_NAMES: ReadonlySet<string> = new Set(
  (
    "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown " +
    "burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan " +
    "darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid " +
    "darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet " +
    "deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro " +
    "ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki " +
    "lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow " +
    "lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray " +
    "lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine " +
    "mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise " +
    "mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab " +
    "orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru " +
    "pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown " +
    "seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan " +
    "teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
  ).split(" "),
);

// A slug such as `sky-blue` names the keyword `skyblue`.
function toCssColor(slug: string | undefined): string | undefined {
  const name = slug?.toLowerCase().replace(/[^a-z]/g, "");
  return name && CSS_COLOR_NAMES.has(name) ? name : undefined;
}

// The upper end of a price range that has none: above any price.
const MAX_PRICE_BOUND = "1000000000";

// A bound the search API reads: a plain decimal, to the cent.
function toPriceBound(value: number | null | undefined): string | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1e9) {
    return undefined;
  }
  return String(Number(value.toFixed(2)));
}

// The browse filters as `refine` values. Color and size take every selected value; category and price take one. Inside a collection the category is the collection's own.
// SFCC searches nothing unless a request says where to look, and answers one that names no phrase and no category with a total of 0. A listing of every product names the root category.
export function toSfccRefine(
  filters: BrowseFilters,
  { collection, hasQuery }: { collection?: string; hasQuery: boolean },
): string[] | undefined {
  const refine: string[] = [];

  const category = collection ?? filters.category ?? (hasQuery ? undefined : ROOT_CATEGORY);
  if (category) refine.push(`${CATEGORY_REFINEMENT}=${category}`);

  for (const { attributeId, option } of OPTION_REFINEMENTS) {
    // `|` separates values, so a value holding one cannot be sent.
    const values = filters[option].filter((value) => value && !value.includes("|"));
    if (values.length > 0) refine.push(`${attributeId}=${[...new Set(values)].join("|")}`);
  }

  const min = toPriceBound(filters.price?.min);
  const max = toPriceBound(filters.price?.max);
  if (min !== undefined || max !== undefined) {
    // The search API documents a range with both ends, so a missing one is filled in.
    refine.push(`${PRICE_REFINEMENT}=(${min ?? "0"}..${max ?? MAX_PRICE_BOUND})`);
  }

  if (filters.inStock) refine.push(`${ORDERABLE_REFINEMENT}=true`);

  return refine.length > 0 ? refine : undefined;
}

function toFilterValue(attributeId: string, value: SfccRefinementValue): FilterValue {
  return {
    count: value.hitCount ?? 0,
    id: `${attributeId}.${value.value}`,
    label: value.label || value.value,
    value: value.value,
  };
}

function toOptionFilter(
  refinement: SfccRefinement,
  option: Extract<FilterKey, "color" | "size">,
): Filter {
  const values = (refinement.values ?? []).map((value) => {
    const filterValue = toFilterValue(refinement.attributeId, value);
    const color = option === "color" ? toCssColor(value.presentationId ?? value.value) : undefined;
    return color ? { ...filterValue, swatch: { color } } : filterValue;
  });
  // Swatches carry no label, so one color without a keyword turns the whole list to text.
  const isSwatch = option === "color" && values.every((value) => value.swatch);

  return {
    id: refinement.attributeId,
    label: refinement.label || option,
    paramKey: option,
    presentation: isSwatch ? "swatch" : "text",
    type: "list",
    values: isSwatch ? values : values.map(({ swatch: _swatch, ...value }) => value),
  };
}

// The category refinement lets one value through, so a selected category is the only one listed until it is cleared.
function toCategoryFilter(refinement: SfccRefinement, activeCategory: string | undefined): Filter {
  const values = (refinement.values ?? []).map((value) =>
    toFilterValue(refinement.attributeId, value),
  );
  const selected = values.filter((value) => value.value === activeCategory);

  return {
    id: refinement.attributeId,
    label: refinement.label || "Category",
    paramKey: "category",
    presentation: "text",
    type: "list",
    values: selected.length > 0 ? selected : values,
  };
}

// Price buckets look like `(50..99.99)`; the range control spans the lowest to the highest one offered.
function toPriceRange(refinement: SfccRefinement | undefined, currencyCode?: string): PriceRange {
  const bounds = (refinement?.values ?? []).flatMap((value) => {
    const match = /^\((\d+(?:\.\d+)?)?\.\.(\d+(?:\.\d+)?)?\)$/.exec(value.value);
    return match ? [match[1], match[2]].flatMap((bound) => (bound ? [Number(bound)] : [])) : [];
  });
  return {
    ...(currencyCode ? { currencyCode } : {}),
    ...(bounds.length > 0 ? { max: Math.max(...bounds), min: Math.min(...bounds) } : {}),
  };
}

export interface TransformSfccRefinementsOptions {
  activeFilters?: BrowseFilters;
  /** The collection being browsed, which already fixes the category. */
  collection?: string;
  currencyCode?: string;
  /** How many of the current results have something in stock. */
  inStockCount?: number;
}

export function transformSfccRefinements(
  refinements: SfccRefinement[],
  options: TransformSfccRefinementsOptions = {},
): Facets {
  const { activeFilters, collection, currencyCode, inStockCount } = options;
  const filters: Filter[] = [];

  const category = refinements.find((refinement) => refinement.attributeId === CATEGORY_REFINEMENT);
  if (category && !collection) filters.push(toCategoryFilter(category, activeFilters?.category));

  for (const { attributeId, option } of OPTION_REFINEMENTS) {
    const refinement = refinements.find((candidate) => candidate.attributeId === attributeId);
    if (refinement) filters.push(toOptionFilter(refinement, option));
  }

  if (inStockCount !== undefined) {
    filters.push({
      id: ORDERABLE_REFINEMENT,
      label: "Availability",
      paramKey: "instock",
      presentation: "text",
      type: "boolean",
      values: [
        {
          count: inStockCount,
          id: `${ORDERABLE_REFINEMENT}.true`,
          label: "In stock",
          value: "1",
        },
      ],
    });
  }

  const price = refinements.find((refinement) => refinement.attributeId === PRICE_REFINEMENT);
  const hasPriceFilter = activeFilters?.price !== undefined;

  return {
    filters: filters.filter((filter) => filter.values.length > 0),
    // An applied range that leaves nothing still needs its control, to be changed or cleared.
    priceRange: price || hasPriceFilter ? toPriceRange(price, currencyCode) : undefined,
  };
}
