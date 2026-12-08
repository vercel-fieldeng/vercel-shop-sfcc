import { shopConfig } from "@/lib/config";
import type { CommerceLocale, ShopConfig } from "@/lib/config/types";

// The currency to ask SFCC for when a market shops in one other than the site's default. Undefined leaves the request as it is, and SFCC answers in its default currency.
export function getMarketCurrency(locale?: CommerceLocale): string | undefined {
  const localization: ShopConfig["localization"] = shopConfig.localization;
  return locale ? localization.currencies?.[locale.country] : undefined;
}

// The market's locale as SFCC writes a locale ID, `fr-CA`: the one named, or the storefront's configured one. SFCC answers in it wherever the instance has that text, and in its default locale's otherwise.
export function getMarketLocale(locale: CommerceLocale = shopConfig.localization): string {
  return `${locale.language.toLowerCase()}-${locale.country.toUpperCase()}`;
}

// Names the market's locale on a Shopper API path, for the requests that take their parameters in the path.
export function withMarketLocale(path: string, locale?: CommerceLocale): string {
  return `${path}${path.includes("?") ? "&" : "?"}locale=${getMarketLocale(locale)}`;
}
