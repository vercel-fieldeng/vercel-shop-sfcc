import { shopConfig } from "../../lib/config";
import type { CommerceLocale } from "../../lib/config/types";

interface SessionCaller {
  session: { auth: { current: { attributes: Readonly<Record<string, unknown>> } | null } };
}

// The market a session shops in. This storefront has one locale; a localized installation reads the shopper's from the caller's auth attributes.
export function getSessionCommerceLocale(_ctx: SessionCaller): CommerceLocale {
  return shopConfig.localization;
}
