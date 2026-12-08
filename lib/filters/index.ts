import { isFilterValueActive } from "@/lib/collections";
import type { BrowseFilters } from "@/lib/collections/types";
import type { ActiveFilterBadge, Filter } from "@/lib/filters/types";

export function getActiveFilterBadges(
  filters: Filter[],
  activeFilters: BrowseFilters,
): ActiveFilterBadge[] {
  const badges: ActiveFilterBadge[] = [];

  for (const filter of filters) {
    for (const value of filter.values) {
      if (!isFilterValueActive(activeFilters, filter.paramKey, value.value)) continue;
      badges.push({
        filterLabel: filter.label,
        label: value.label,
        paramKey: filter.paramKey,
        value: value.value,
      });
    }
  }

  return badges;
}
