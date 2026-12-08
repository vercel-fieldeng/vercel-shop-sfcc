import { shopConfig } from "@/lib/config";
import type { CommerceLocale } from "@/lib/config/types";
import { getMarketCurrency } from "@/lib/sfcc/market";
import type { UcpContext } from "@/lib/ucp/types";

// The markets a UCP request can be answered in, the first being the default. This storefront has one; a localized installation lists each country and language it sells in.
export const UCP_MARKETS: readonly CommerceLocale[] = [
  { country: shopConfig.localization.country, language: shopConfig.localization.language },
];

// `fr-CA` as its language and, when it names one, its region. Undefined for text that is not a language tag.
function parseLanguageTag(
  tag: string | undefined,
): { language: string; region?: string } | undefined {
  if (!tag) return undefined;
  try {
    const { language, region } = new Intl.Locale(tag);
    return { language: language.toUpperCase(), region: region?.toUpperCase() };
  } catch {
    return undefined;
  }
}

// The market a request's context selects. The country decides: `address_country`, else the region of `language`, else the country that shops in `currency`, else the default. The language is the one asked for when that country has it, and the country's first otherwise. Every hint is optional and an unsupported one falls back; the response's prices name the currency that resulted.
export function resolveUcpMarket(
  context: UcpContext | undefined,
  markets: readonly CommerceLocale[] = UCP_MARKETS,
): CommerceLocale {
  const fallback = markets[0] ?? shopConfig.localization;
  const country = context?.address_country?.trim().toUpperCase();
  const tag = parseLanguageTag(context?.language);
  const currency = context?.currency?.trim().toUpperCase();

  const inCountries = (code: string | undefined) =>
    code ? markets.filter((market) => market.country === code) : [];
  const byCountry = inCountries(country);
  const byRegion = byCountry.length > 0 ? byCountry : inCountries(tag?.region);
  const byCurrency =
    byRegion.length > 0 || !currency
      ? byRegion
      : markets.filter((market) => getMarketCurrency(market) === currency);
  const candidates = byCurrency.length > 0 ? byCurrency : inCountries(fallback.country);

  return (
    (tag && candidates.find((market) => market.language === tag.language)) ??
    candidates[0] ??
    fallback
  );
}
