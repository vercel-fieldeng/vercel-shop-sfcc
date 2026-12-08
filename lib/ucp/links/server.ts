import type { CommerceLocale } from "@/lib/config/types";
import { getPages } from "@/lib/pages/server";
import { getShopPolicies } from "@/lib/policies/server";
import { toStorefrontUrl } from "@/lib/ucp";
import type { UcpLink } from "@/lib/ucp/types";

// UCP's well-known link types, told from a document's ID; anything else is a page.
export function toLinkType(path: string): string {
  const handle = path.toLowerCase();
  if (handle.includes("shipping")) return "shipping_policy";
  if (handle.includes("return") || handle.includes("refund")) return "refund_policy";
  if (handle.includes("privacy")) return "privacy_policy";
  if (handle.includes("terms")) return "terms_of_service";
  if (handle.includes("faq")) return "faq";
  return "page";
}

// The links a checkout shows the buyer: every policy the store publishes and its FAQ page, from the same documents `ask_business` quotes. Empty when the content cannot be read; a checkout is still answered.
export async function getStoreLinks(locale: CommerceLocale): Promise<UcpLink[]> {
  const [policies, pages] = await Promise.all([
    getShopPolicies({ locale }).catch(() => []),
    getPages({ locale }).catch(() => []),
  ]);
  return [
    ...policies.map(({ handle, title }) => ({ path: `/policies/${handle}`, title })),
    ...pages.map(({ handle, title }) => ({ path: `/pages/${handle}`, title })),
  ].flatMap(({ path, title }): UcpLink[] => {
    const type = toLinkType(path);
    return type === "page" ? [] : [{ title, type, url: toStorefrontUrl(path) }];
  });
}
