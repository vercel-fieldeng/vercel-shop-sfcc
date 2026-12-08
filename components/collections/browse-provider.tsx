"use client";

import { useRouter, useSearchParams } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useOptimistic,
  useTransition,
} from "react";

import {
  countActiveFilters,
  getBrowseSearch,
  parseBrowseParams,
  serializeBrowseParams,
  setPriceFilter,
  toggleFilterValue,
} from "@/lib/collections";
import type {
  BrowseFilters,
  BrowseParams,
  FilterKey,
  PriceFilter,
  SortValue,
} from "@/lib/collections/types";

interface BrowseContextValue extends BrowseParams {
  /** The link to another browse state, for controls that also work as plain links. */
  hrefFor: (params: BrowseParams) => string;
  /** True from a filter or sort change until its results render. */
  isPending: boolean;
  /** The canonical query string of the current filters and sort. */
  search: string;
  setFilters: (filters: BrowseFilters) => void;
  setPrice: (price: PriceFilter | undefined) => void;
  setSort: (sort: SortValue) => void;
  toggleFilter: (key: FilterKey, value: string) => void;
}

const BrowseContext = createContext<BrowseContextValue | null>(null);

export function useBrowse(): BrowseContextValue {
  const context = useContext(BrowseContext);
  if (!context) throw new Error("useBrowse must be used within BrowseProvider");
  return context;
}

interface BrowseProviderProps {
  children: ReactNode;
  /** The page being browsed, such as `/collections/mens` or `/search`. */
  path: string;
}

// The URL is the browse state. A change shows at once and navigates in a transition, so controls answer before the results do.
export function BrowseProvider({ children, path }: BrowseProviderProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlSearch = searchParams.toString();
  const urlParams = useMemo(() => parseBrowseParams(urlSearch), [urlSearch]);
  const [params, setOptimisticParams] = useOptimistic(urlParams);
  const [isPending, startTransition] = useTransition();

  const hrefFor = (next: BrowseParams) => {
    const query = serializeBrowseParams(next, new URLSearchParams(urlSearch));
    return query ? `${path}?${query}` : path;
  };
  const navigate = (next: BrowseParams) => {
    startTransition(() => {
      setOptimisticParams(next);
      router.push(hrefFor(next), { scroll: false });
    });
  };
  const setFilters = (filters: BrowseFilters) => navigate({ ...params, filters });

  return (
    <BrowseContext.Provider
      value={{
        ...params,
        hrefFor,
        isPending,
        search: getBrowseSearch(params),
        setFilters,
        setPrice: (price) => setFilters(setPriceFilter(params.filters, price)),
        setSort: (sort) => navigate({ ...params, sort }),
        toggleFilter: (key, value) => setFilters(toggleFilterValue(params.filters, key, value)),
      }}
    >
      {children}
    </BrowseContext.Provider>
  );
}

export function ActiveFilterCountBadge() {
  const activeCount = countActiveFilters(useBrowse().filters);
  if (activeCount === 0) return null;
  return (
    <span className="flex size-5 items-center justify-center rounded-full bg-foreground text-xs text-background">
      {activeCount}
    </span>
  );
}
