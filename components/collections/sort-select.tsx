"use client";

import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { DEFAULT_SORT, SORT_VALUES } from "@/lib/collections";
import type { SortValue } from "@/lib/collections/types";

import { useBrowse } from "./browse-provider";

const SORT_LABELS: Record<SortValue, string> = {
  "best-matches": "Best Matches",
  "name-asc": "Name: A-Z",
  "name-desc": "Name: Z-A",
  "price-asc": "Price: Low to High",
  "price-desc": "Price: High to Low",
};

export function CollectionsSortSelect({ exclude = [] }: { exclude?: SortValue[] } = {}) {
  const { isPending, setSort, sort } = useBrowse();
  const options = SORT_VALUES.filter((value) => !exclude.includes(value));
  return (
    <Select
      value={sort}
      onValueChange={(value) => setSort(value ?? DEFAULT_SORT)}
      disabled={isPending}
    >
      <SelectTrigger className="border-0 shadow-none bg-transparent px-0">
        <span>Sort</span>
      </SelectTrigger>
      <SelectContent>
        {options.map((value) => (
          <SelectItem key={value} value={value}>
            {SORT_LABELS[value]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
