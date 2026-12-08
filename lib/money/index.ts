import { shopConfig } from "@/lib/config";
import type { Money } from "@/lib/money/types";

const formatters = new Map<string, Intl.NumberFormat>();

function getFormatter(currencyCode: string, locale: string): Intl.NumberFormat {
  const key = `${locale}:${currencyCode}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, { currency: currencyCode, style: "currency" });
    formatters.set(key, formatter);
  }
  return formatter;
}

export function formatCurrencySymbol(
  currencyCode: string,
  locale: string = shopConfig.localization.locale,
): string {
  return (
    getFormatter(currencyCode, locale)
      .formatToParts(0)
      .find((part) => part.type === "currency")?.value ?? currencyCode
  );
}

export function formatPrice(money: Money, locale: string = shopConfig.localization.locale): string {
  return getFormatter(money.currencyCode, locale).format(Number(money.amount));
}
