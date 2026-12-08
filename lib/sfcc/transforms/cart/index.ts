import type { Cart, CartLine } from "@/lib/cart/types";
import type { Money } from "@/lib/money/types";
import { getSfccListPrice, toSfccSelection } from "@/lib/sfcc/transforms/product";
import type { SfccBasket, SfccBasketItem, SfccProduct } from "@/lib/sfcc/types";

function money(amount: number, currencyCode: string): Money {
  return { amount: amount.toFixed(2), currencyCode };
}

function toLine(
  item: SfccBasketItem,
  product: SfccProduct | undefined,
  currencyCode: string,
): CartLine {
  const title = product?.name || item.productName || item.productId;
  const unitPrice = item.basePrice ?? (item.price ?? 0) / Math.max(item.quantity, 1);
  const subtotal = item.price ?? unitPrice * item.quantity;
  // A line's total carries its own discounts and its share of the order's.
  const total = item.priceAfterOrderDiscount ?? item.priceAfterItemDiscount ?? subtotal;
  const listPrice = getSfccListPrice(product?.tieredPrices);
  const rawImage = product?.imageGroups?.find((group) => group.images.length > 0)?.images[0];

  const options = (product?.variationAttributes ?? []).flatMap((attribute) => {
    const value = product?.variationValues?.[attribute.id];
    if (value === undefined) return [];
    const label = attribute.values?.find((candidate) => candidate.value === value)?.name;
    return [{ name: attribute.name || attribute.id, value: label || value }];
  });

  return {
    id: item.itemId,
    image: rawImage
      ? {
          altText: rawImage.alt || title,
          height: rawImage.height ?? 0,
          url: rawImage.disBaseLink || rawImage.link,
          width: rawImage.width ?? 0,
        }
      : null,
    listPrice:
      listPrice !== undefined && listPrice > unitPrice ? money(listPrice, currencyCode) : null,
    options,
    productHandle: product?.master?.masterId ?? product?.id ?? item.productId,
    productId: item.productId,
    quantity: item.quantity,
    selection: product ? toSfccSelection(product.variationValues, product) : {},
    subtotal: money(subtotal, currencyCode),
    title,
    total: money(total, currencyCode),
    unitPrice: money(unitPrice, currencyCode),
  };
}

// Totals shown in the cart are for products only, after discounts; shipping and tax are settled at checkout.
export function transformSfccBasket(
  basket: SfccBasket,
  products: ReadonlyMap<string, SfccProduct>,
): Cart {
  const currencyCode = basket.currency || "USD";
  const items = basket.productItems ?? [];
  // SFCC's subtotal is after product discounts and its product total after order discounts as well.
  const total = basket.productTotal ?? basket.productSubTotal ?? 0;
  const subtotal = basket.productSubTotal ?? total;

  // A coupon's discount is a price adjustment on the order or on the lines it applies to. Its `itemText` is the promotion's name, which SFCC gives in the locale the basket was asked for in.
  const adjustments = [
    ...(basket.orderPriceAdjustments ?? []),
    ...items.flatMap((item) => item.priceAdjustments ?? []),
  ];

  return {
    // A code can sit on the basket and discount nothing in it; only an applied one counts.
    coupons: (basket.couponItems ?? []).map((item) => ({
      applied: item.statusCode === "applied" || item.statusCode === "adhoc",
      code: item.code,
      label:
        adjustments.find((adjustment) => adjustment.couponCode === item.code)?.itemText || null,
    })),
    currencyCode,
    id: basket.basketId,
    lines: items.map((item) => toLine(item, products.get(item.productId), currencyCode)),
    subtotal: money(subtotal, currencyCode),
    total: money(total, currencyCode),
    totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
  };
}
