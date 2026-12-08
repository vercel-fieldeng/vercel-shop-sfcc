import type { Money } from "@/lib/money/types";
import type { UcpPrice } from "@/lib/ucp/types";

// ISO 4217 minor unit exponents that are not 2. `Intl` is not used: its currency data rounds several currencies differently from ISO 4217.
const MINOR_UNIT_EXPONENTS: Readonly<Record<string, number>> = {
  BHD: 3,
  BIF: 0,
  CLF: 4,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  IQD: 3,
  ISK: 0,
  JOD: 3,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  PYG: 0,
  RWF: 0,
  TND: 3,
  UGX: 0,
  UYI: 0,
  UYW: 4,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
};

export function getMinorUnitExponent(currencyCode: string): number {
  return MINOR_UNIT_EXPONENTS[currencyCode.toUpperCase()] ?? 2;
}

// A decimal amount such as "129.90" as an integer count of the currency's minor unit: 12990 for USD, 130 for JPY, 129900 for KWD. Digits beyond the exponent round half away from zero. The arithmetic is on the digits, so no binary fraction is involved. Undefined for text that is not a plain decimal or a result past the safe integer range.
export function toMinorUnits(amount: string, currencyCode: string): number | undefined {
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  if (!match) return undefined;
  const [, sign, whole = "0", fraction = ""] = match;
  const exponent = getMinorUnitExponent(currencyCode);
  const kept = fraction.slice(0, exponent).padEnd(exponent, "0");
  let units = BigInt(`${whole}${kept}`);
  if ((fraction.codePointAt(exponent) ?? 48) >= 53) units += BigInt(1);
  if (units > BigInt(Number.MAX_SAFE_INTEGER)) return undefined;
  const value = Number(units);
  return sign && value !== 0 ? -value : value;
}

// The reverse, for a bound SFCC takes as a decimal: 12990 USD minor units is 129.9.
export function fromMinorUnits(amount: number, currencyCode: string): number {
  return amount / 10 ** getMinorUnitExponent(currencyCode);
}

// Undefined when the amount is not one a UCP price can carry: not a decimal, or negative.
export function toUcpPrice(money: Money): UcpPrice | undefined {
  const amount = toMinorUnits(money.amount, money.currencyCode);
  if (amount === undefined || amount < 0) return undefined;
  return { amount, currency: money.currencyCode.toUpperCase() };
}
