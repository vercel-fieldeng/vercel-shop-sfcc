import { cacheLife, cacheTag } from "next/cache";

import { CACHE_TAGS } from "@/lib/cache-tags";
import type { CommerceLocale } from "@/lib/config/types";
import type { ShopPolicy } from "@/lib/policies/types";
import { fetchShopPolicies } from "@/lib/sfcc/operations/content/server";

export async function getShopPolicies(
  params: { locale?: CommerceLocale } = {},
): Promise<ShopPolicy[]> {
  "use cache: remote";
  cacheTag(CACHE_TAGS.policies);

  // SFCC content does not vary by locale; the argument keeps a localized installation's cache key apart.
  const policies = await fetchShopPolicies(params);
  // An empty folder is asked for again within minutes, so its policies show once they exist.
  if (policies.length > 0) cacheLife("max");
  else cacheLife("minutes");
  return policies;
}

export async function getShopPolicy({
  handle,
  locale,
}: {
  handle: string;
  locale?: CommerceLocale;
}): Promise<ShopPolicy | undefined> {
  const policies = await getShopPolicies({ locale });
  return policies.find((policy) => policy.handle === handle);
}
