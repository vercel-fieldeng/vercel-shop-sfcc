import { headers } from "next/headers";

import { getCartIdFromCookie } from "@/lib/cart/server";
import type {
  CheckoutData,
  CheckoutDiscount,
  CheckoutLine,
  OrderSummary,
} from "@/lib/checkout/types";
import { getCheckoutPrefill } from "@/lib/customer/server";
import type { Money } from "@/lib/money/types";
import {
  fetchOrder,
  fetchShippingMethods,
  fetchShopperBasket,
} from "@/lib/sfcc/operations/baskets/server";
import { getShopperSession } from "@/lib/sfcc/shopper/server";
import { getSfccMerchandiseTotal, summarizeSfccDiscounts } from "@/lib/sfcc/transforms/discounts";
import type { SfccBasket, SfccBasketItem } from "@/lib/sfcc/types";

function money(amount: number | undefined, currencyCode: string): Money {
  return { amount: (amount ?? 0).toFixed(2), currencyCode };
}

function toLines(items: SfccBasketItem[] | undefined, currencyCode: string): CheckoutLine[] {
  return (items ?? []).map((item) => ({
    id: item.itemId,
    quantity: item.quantity,
    title: item.productName || item.productId,
    total: money(item.price, currencyCode),
  }));
}

function toDiscounts(
  basket: Pick<SfccBasket, "orderPriceAdjustments" | "productItems">,
  currencyCode: string,
): CheckoutDiscount[] {
  return summarizeSfccDiscounts(basket).map(({ amount, code }) => ({
    amount: money(-amount, currencyCode),
    code,
  }));
}

async function getCookieHeader(): Promise<string | undefined> {
  return (await headers()).get("cookie") ?? undefined;
}

// Undefined when the shopper has nothing to check out.
export async function getCheckoutData(): Promise<CheckoutData | undefined> {
  const basketId = await getCartIdFromCookie();
  if (!basketId) return undefined;
  const session = await getShopperSession(await getCookieHeader());
  if (!session) return undefined;

  const basket = await fetchShopperBasket(session, basketId);
  if (!basket || !basket.productItems?.length) return undefined;

  const currencyCode = basket.currency || "USD";
  const [methods, customerPrefill] = await Promise.all([
    fetchShippingMethods(session.accessToken, basket.basketId),
    getCheckoutPrefill(),
  ]);
  // A guest's basket can already name the email its order is confirmed to, as one an agent built does.
  const basketEmail = basket.customerInfo?.email;
  const prefill =
    customerPrefill ??
    (basketEmail
      ? {
          address1: "",
          address2: "",
          city: "",
          countryCode: "",
          email: basketEmail,
          firstName: "",
          lastName: "",
          postalCode: "",
          stateCode: "",
        }
      : undefined);
  return {
    defaultShippingMethodId: methods.defaultShippingMethodId ?? null,
    discounts: toDiscounts(basket, currencyCode),
    lines: toLines(basket.productItems, currencyCode),
    prefill,
    shippingMethods: (methods.applicableShippingMethods ?? []).map((method) => ({
      description: method.description ?? "",
      id: method.id,
      name: method.name || method.id,
      price: money(method.price, currencyCode),
    })),
    subtotal: money(getSfccMerchandiseTotal(basket), currencyCode),
    total: money(basket.productTotal ?? basket.productSubTotal, currencyCode),
  };
}

// An order is visible only to the shopper who placed it.
export async function getOrderSummary(orderNo: string): Promise<OrderSummary | undefined> {
  const session = await getShopperSession(await getCookieHeader());
  if (!session) return undefined;
  const order = await fetchOrder(session.accessToken, orderNo);
  if (!order) return undefined;

  const currencyCode = order.currency || "USD";
  const shipment = order.shipments?.[0];
  const address = shipment?.shippingAddress;
  return {
    discounts: toDiscounts(order, currencyCode),
    email: order.customerInfo?.email ?? null,
    lines: toLines(order.productItems, currencyCode),
    orderNo: order.orderNo,
    paymentLastDigits: order.paymentInstruments?.[0]?.paymentCard?.numberLastDigits ?? null,
    shipping: money(order.shippingTotal, currencyCode),
    shippingAddress: address
      ? [
          address.fullName ?? [address.firstName, address.lastName].filter(Boolean).join(" "),
          address.address1 ?? "",
          address.address2 ?? "",
          [address.city, address.stateCode, address.postalCode].filter(Boolean).join(", "),
          address.countryCode ?? "",
        ].filter(Boolean)
      : [],
    shippingMethodName: shipment?.shippingMethod?.name ?? null,
    subtotal: money(getSfccMerchandiseTotal(order), currencyCode),
    tax: money(order.taxTotal, currencyCode),
    total: money(order.orderTotal, currencyCode),
  };
}
