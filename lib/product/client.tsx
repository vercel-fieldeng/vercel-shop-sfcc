"use client";

import { createContext, type ReactNode, useContext, useState } from "react";

import { findVariant, getOptionGroups, selectOption } from "@/lib/product";

import type {
  OptionGroupState,
  ProductSelection,
  ProductSelectionData,
  ProductVariant,
  RecentlyViewedProduct,
} from "./types";

interface ProductSelectionContextValue {
  /** Each option's values with their selected, existing, and available states. */
  options: OptionGroupState[];
  product: ProductSelectionData;
  /** Chooses a value. When the product lacks that combination, the selection moves to the nearest variant that has the value. */
  select: (optionId: string, valueId: string) => void;
  /** The variant the selection names; none when the product lacks the combination. */
  selectedVariant: ProductVariant | undefined;
  selection: ProductSelection;
}

const ProductSelectionContext = createContext<ProductSelectionContextValue | null>(null);

interface ProductSelectionProviderProps {
  children: ReactNode;
  /** Where the picker starts. A new value, such as after a navigation, replaces the current selection. */
  initialSelection: ProductSelection;
  onSelect?: (selection: ProductSelection, variant: ProductVariant | undefined) => void;
  product: ProductSelectionData;
}

function selectionKey(handle: string, selection: ProductSelection): string {
  return JSON.stringify([handle, Object.entries(selection).sort()]);
}

// Holds a variant picker's selection. Every variant is already here, so a choice resolves in the browser without a request.
export function ProductSelectionProvider({
  children,
  initialSelection,
  onSelect,
  product,
}: ProductSelectionProviderProps) {
  const seedKey = selectionKey(product.handle, initialSelection);
  const [state, setState] = useState({ seedKey, selection: initialSelection });
  if (state.seedKey !== seedKey) setState({ seedKey, selection: initialSelection });
  const selection = state.seedKey === seedKey ? state.selection : initialSelection;

  const select = (optionId: string, valueId: string) => {
    const next = selectOption(product, selection, optionId, valueId);
    setState({ seedKey, selection: next });
    onSelect?.(next, findVariant(product, next));
  };

  return (
    <ProductSelectionContext.Provider
      value={{
        options: getOptionGroups(product, selection),
        product,
        select,
        selectedVariant: findVariant(product, selection),
        selection,
      }}
    >
      {children}
    </ProductSelectionContext.Provider>
  );
}

export function useProductSelection(): ProductSelectionContextValue {
  const context = useContext(ProductSelectionContext);
  if (!context) {
    throw new Error("useProductSelection must be used within ProductSelectionProvider");
  }
  return context;
}

const RECENTLY_VIEWED_KEY = "template-recently-viewed-v1";
const RECENTLY_VIEWED_LIMIT = 4;

function readRecentlyViewedProducts(): RecentlyViewedProduct[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(RECENTLY_VIEWED_KEY) ?? "null");
    return Array.isArray(stored)
      ? (stored as RecentlyViewedProduct[]).slice(0, RECENTLY_VIEWED_LIMIT)
      : [];
  } catch {
    return [];
  }
}

export function recordRecentlyViewedProduct(product: RecentlyViewedProduct): void {
  try {
    const previous = readRecentlyViewedProducts().filter((item) => item.handle !== product.handle);
    localStorage.setItem(
      RECENTLY_VIEWED_KEY,
      JSON.stringify([product, ...previous].slice(0, RECENTLY_VIEWED_LIMIT)),
    );
  } catch {
    /* The overlay still works without browser storage. */
  }
}

// Re-read on each open: the overlay outlives navigation, so a product page may have recorded a view since last time.
export function useRecentlyViewedProducts(open: boolean): RecentlyViewedProduct[] {
  const [state, setState] = useState({ open: false, products: [] as RecentlyViewedProduct[] });
  if (state.open !== open) {
    setState({ open, products: open ? readRecentlyViewedProducts() : [] });
  }
  return state.products;
}
