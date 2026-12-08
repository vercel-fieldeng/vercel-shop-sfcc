import type { CommerceLocale } from "@/lib/config/types";
import type { ContentPage } from "@/lib/pages/types";
import type { ShopPolicy } from "@/lib/policies/types";
import { getSfccConfig, sfccScapiFetch } from "@/lib/sfcc/client/server";
import { getMarketLocale } from "@/lib/sfcc/market";
import { transformSfccPage, transformSfccPolicy } from "@/lib/sfcc/transforms/content";
import type {
  SfccContentAsset,
  SfccContentResult,
  SfccContentSearchResult,
} from "@/lib/sfcc/types";

// The content library folders the storefront reads: one for policies, one for standalone pages.
const POLICIES_FOLDER = "policies";
const PAGES_FOLDER = "pages";

// Content search caps a page at 200 assets, and a read by ID at 50.
const SEARCH_PAGE_SIZE = 200;
const READ_BATCH_SIZE = 50;

function experiencePath(suffix: string): string {
  const { organizationId } = getSfccConfig();
  return `/experience/shopper-experience/v1/organizations/${organizationId}${suffix}`;
}

// An asset does not name its folder, so a folder is listed by searching within it.
async function fetchContentFolderIds(folderId: string, locale: string): Promise<string[]> {
  const ids: string[] = [];
  for (;;) {
    const result = await sfccScapiFetch<SfccContentSearchResult>(
      experiencePath("/content-search"),
      {
        limit: String(SEARCH_PAGE_SIZE),
        locale,
        offset: String(ids.length),
        refine: `fdid=${folderId}`,
      },
    );
    const hits = result?.hits ?? [];
    ids.push(...hits.map((hit) => hit.id));
    if (hits.length === 0 || ids.length >= (result?.total ?? 0)) return ids;
  }
}

// A folder's assets in the order the search lists them, in the market's locale. Each is then read by ID, which is the read that carries an asset's custom attributes, its body among them.
async function fetchContentFolder(
  folderId: string,
  market: CommerceLocale | undefined,
): Promise<SfccContentAsset[]> {
  const locale = getMarketLocale(market);
  const ids = await fetchContentFolderIds(folderId, locale);
  const assets = new Map<string, SfccContentAsset>();
  for (let start = 0; start < ids.length; start += READ_BATCH_SIZE) {
    const result = await sfccScapiFetch<SfccContentResult>(experiencePath("/contents"), {
      ids: ids.slice(start, start + READ_BATCH_SIZE).join(","),
      locale,
    });
    for (const asset of result?.data ?? []) assets.set(asset.id, asset);
  }
  return ids.flatMap((id) => assets.get(id) ?? []);
}

export async function fetchShopPolicies({
  locale,
}: {
  locale?: CommerceLocale;
} = {}): Promise<ShopPolicy[]> {
  return (await fetchContentFolder(POLICIES_FOLDER, locale)).map(transformSfccPolicy);
}

export async function fetchPages({
  locale,
}: {
  locale?: CommerceLocale;
} = {}): Promise<ContentPage[]> {
  return (await fetchContentFolder(PAGES_FOLDER, locale)).map(transformSfccPage);
}

// Read through the folder rather than by ID, so an asset filed elsewhere, such as a policy, is not also served as a page.
export async function fetchPage({
  handle,
  locale,
}: {
  handle: string;
  locale?: CommerceLocale;
}): Promise<ContentPage | undefined> {
  return (await fetchPages({ locale })).find((page) => page.handle === handle);
}
