import type { SfccBasket, SfccPriceAdjustment } from "@/lib/sfcc/types";

export interface SfccDiscountSummary {
  /** What the code takes off the products, as a positive amount. */
  amount: number;
  code: string;
}

// What the basket's or order's products cost before any discount.
export function getSfccMerchandiseTotal(basket: Pick<SfccBasket, "productItems">): number {
  return (basket.productItems ?? []).reduce((sum, item) => sum + (item.price ?? 0), 0);
}

// One entry per coupon code that discounts something, adding its order adjustment to its adjustments on each line.
export function summarizeSfccDiscounts(
  basket: Pick<SfccBasket, "orderPriceAdjustments" | "productItems">,
): SfccDiscountSummary[] {
  const adjustments: SfccPriceAdjustment[] = [
    ...(basket.productItems ?? []).flatMap((item) => item.priceAdjustments ?? []),
    ...(basket.orderPriceAdjustments ?? []),
  ];
  const totals = new Map<string, number>();
  for (const adjustment of adjustments) {
    const code = adjustment.couponCode ?? adjustment.itemText ?? adjustment.promotionId ?? "";
    totals.set(code, (totals.get(code) ?? 0) - (adjustment.price ?? 0));
  }
  return [...totals].filter(([, amount]) => amount > 0).map(([code, amount]) => ({ amount, code }));
}
