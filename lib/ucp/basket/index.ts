import { cartErrorMessage } from "@/lib/cart";
import type { CartErrorCode } from "@/lib/cart/types";
import { toSfccCouponStatusError } from "@/lib/sfcc/transforms/cart-error";
import type { SfccBasket, SfccBasketItem, SfccPriceAdjustment } from "@/lib/sfcc/types";
import { toMinorUnits } from "@/lib/ucp/money";
import type {
  UcpAppliedDiscount,
  UcpDiscounts,
  UcpLineItem,
  UcpMessage,
  UcpTotal,
} from "@/lib/ucp/types";

// UCP's codes for a discount code that was not applied, by the storefront's reason. The two without a UCP code keep a name of their own.
const DISCOUNT_MESSAGE_CODES: Partial<Record<CartErrorCode, string>> = {
  coupon_already_applied: "discount_code_already_applied",
  coupon_expired: "discount_code_expired",
  coupon_invalid: "discount_code_invalid",
  coupon_limit_reached: "discount_code_limit_reached",
  coupon_not_applicable: "discount_code_not_applicable",
};

// A basket figure, which SFCC gives as a decimal, in minor units.
function minor(amount: number | undefined, currency: string): number {
  return toMinorUnits((amount ?? 0).toFixed(6), currency) ?? 0;
}

// Why a discount code does nothing for the cart, as the warning UCP has a platform show the buyer.
export function discountCodeMessage(
  code: string,
  reason: CartErrorCode,
  path?: string,
): UcpMessage {
  return {
    code: DISCOUNT_MESSAGE_CODES[reason] ?? "discount_code_invalid",
    content: `${code}: ${cartErrorMessage(reason)}`,
    ...(path ? { path } : {}),
    type: "warning",
  };
}

// Why a line could not be added or changed. The platform can act on it, so it is recoverable.
export function lineMessage(code: string, content: string, path?: string): UcpMessage {
  return { code, content, ...(path ? { path } : {}), severity: "recoverable", type: "error" };
}

function lineDiscount(item: SfccBasketItem, currency: string): number {
  const before = minor(item.price, currency);
  const after =
    item.priceAfterItemDiscount === undefined
      ? before +
        (item.priceAdjustments ?? []).reduce(
          (sum, adjustment) => sum + minor(adjustment.price, currency),
          0,
        )
      : minor(item.priceAfterItemDiscount, currency);
  return Math.min(after - before, 0);
}

// The basket's lines. A line's ID is its basket item ID and its item's ID is the variant's product ID, the one the catalog tools return. Its totals carry the discounts on the line itself; an order discount stays in the cart's totals.
export function toUcpLineItems(basket: SfccBasket): UcpLineItem[] {
  const currency = basket.currency || "USD";
  return (basket.productItems ?? []).map((item) => {
    const subtotal = minor(item.price, currency);
    const discount = lineDiscount(item, currency);
    return {
      id: item.itemId,
      item: {
        id: item.productId,
        price: minor(item.basePrice ?? (item.price ?? 0) / Math.max(item.quantity, 1), currency),
        title: item.productName || item.productId,
      },
      quantity: item.quantity,
      totals: [
        { amount: subtotal, type: "subtotal" },
        ...(discount < 0 ? [{ amount: discount, type: "items_discount" }] : []),
        { amount: subtotal + discount, type: "total" },
      ],
    };
  });
}

// The basket's own figures as UCP totals: one subtotal, one total, and between them what the difference is made of, so the entries before the total add up to it. Shipping and tax appear once SFCC has an order total, which it computes when the basket has a shipping method; until then the total is for products.
export function toUcpTotals(basket: SfccBasket, lines: UcpLineItem[]): UcpTotal[] {
  const currency = basket.currency || "USD";
  const sum = (type: string) =>
    lines.reduce(
      (total, line) => total + (line.totals.find((entry) => entry.type === type)?.amount ?? 0),
      0,
    );
  const subtotal = sum("subtotal");
  const itemsDiscount = sum("items_discount");
  const products = minor(basket.productTotal ?? basket.productSubTotal, currency);
  const orderDiscount = products - subtotal - itemsDiscount;

  const totals: UcpTotal[] = [{ amount: subtotal, display_text: "Subtotal", type: "subtotal" }];
  if (itemsDiscount < 0) {
    totals.push({ amount: itemsDiscount, display_text: "Item discounts", type: "items_discount" });
  }
  if (orderDiscount < 0) {
    totals.push({ amount: orderDiscount, display_text: "Discount", type: "discount" });
  } else if (orderDiscount > 0) {
    totals.push({ amount: orderDiscount, display_text: "Adjustment", type: "adjustment" });
  }

  const order = basket.orderTotal === undefined ? undefined : minor(basket.orderTotal, currency);
  const shipping = minor(basket.shippingTotal, currency);
  const tax = order === undefined ? 0 : order - products - shipping;
  if (order === undefined || tax < 0) {
    totals.push({ amount: products, display_text: "Total before shipping and tax", type: "total" });
    return totals;
  }
  totals.push({ amount: shipping, display_text: "Shipping", type: "fulfillment" });
  if (tax > 0) totals.push({ amount: tax, display_text: "Tax", type: "tax" });
  totals.push({ amount: order, display_text: "Total", type: "total" });
  return totals;
}

// The codes on the basket and what each discount takes off. A coupon's discount is a price adjustment on the order or on the lines it applies to; one made up of line adjustments alone says which lines.
export function toUcpDiscounts(basket: SfccBasket): UcpDiscounts {
  const currency = basket.currency || "USD";
  const applied = new Map<string, UcpAppliedDiscount & { onOrder: boolean }>();
  const add = (adjustment: SfccPriceAdjustment, lineIndex?: number) => {
    const amount = -minor(adjustment.price, currency);
    if (amount <= 0) return;
    const key = adjustment.couponCode ?? adjustment.promotionId ?? adjustment.itemText ?? "";
    const entry = applied.get(key) ?? {
      allocations: [],
      amount: 0,
      ...(adjustment.couponCode ? { code: adjustment.couponCode } : { automatic: true }),
      onOrder: false,
      title: adjustment.itemText || adjustment.couponCode || "Discount",
    };
    applied.set(key, entry);
    entry.amount += amount;
    if (lineIndex === undefined) entry.onOrder = true;
    else entry.allocations?.push({ amount, path: `$.line_items[${lineIndex}]` });
  };
  (basket.productItems ?? []).forEach((item, index) => {
    for (const adjustment of item.priceAdjustments ?? []) add(adjustment, index);
  });
  for (const adjustment of basket.orderPriceAdjustments ?? []) add(adjustment);

  return {
    applied: [...applied.values()].map(({ allocations, onOrder, ...discount }) => ({
      ...discount,
      ...(!onOrder && allocations?.length ? { allocations } : {}),
    })),
    codes: (basket.couponItems ?? []).map((item) => item.code),
  };
}

// A code SFCC keeps on the basket while it discounts nothing there, each with the reason its `statusCode` names.
export function couponStateMessages(basket: SfccBasket): UcpMessage[] {
  return (basket.couponItems ?? []).flatMap((item, index): UcpMessage[] => {
    const reason = toSfccCouponStatusError(item.statusCode);
    return reason ? [discountCodeMessage(item.code, reason, `$.discounts.codes[${index}]`)] : [];
  });
}
