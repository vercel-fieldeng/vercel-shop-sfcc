import type { CommerceLocale } from "@/lib/config/types";
import {
  getSfccConfig,
  SfccRequestError,
  sfccShopperFetch,
  sfccShopperFetchOptional,
} from "@/lib/sfcc/client/server";
import { withMarketLocale } from "@/lib/sfcc/market";
import { fetchCustomerBaskets } from "@/lib/sfcc/operations/customers/server";
import type { SfccPaymentCard } from "@/lib/sfcc/transforms/payment";
import type {
  SfccAddress,
  SfccBasket,
  SfccOrder,
  SfccShippingMethodResult,
} from "@/lib/sfcc/types";

// A basket has one shipment, which SFCC names `me`.
const SHIPMENT_ID = "me";

// Every basket and order request names the market's locale: the texts a document carries for display, such as a product's name, a promotion's and a shipping method's, come back in it.
function basketsPath(suffix: string, locale: CommerceLocale | undefined): string {
  const { organizationId } = getSfccConfig();
  return withMarketLocale(
    `/checkout/shopper-baskets/v1/organizations/${organizationId}/baskets${suffix}`,
    locale,
  );
}

function ordersPath(suffix: string, locale: CommerceLocale | undefined): string {
  const { organizationId } = getSfccConfig();
  return withMarketLocale(
    `/checkout/shopper-orders/v1/organizations/${organizationId}/orders${suffix}`,
    locale,
  );
}

function basketPath(basketId: string, suffix: string, locale: CommerceLocale | undefined): string {
  return basketsPath(`/${encodeURIComponent(basketId)}${suffix}`, locale);
}

// SFCC allows a shopper one open basket and answers a second create with this 400.
function isBasketQuotaError(error: unknown): boolean {
  return (
    error instanceof SfccRequestError &&
    error.status === 400 &&
    (error.type === "customer-baskets-quota-exceeded" ||
      /baskets quota exceeded/i.test(error.title ?? ""))
  );
}

// The shopper's open basket. A temporary basket belongs to an immediate order, not to the cart.
async function fetchOpenBasket(token: string, shopperId: string): Promise<SfccBasket | undefined> {
  const baskets = await fetchCustomerBaskets(token, shopperId);
  return baskets.find((basket) => !basket.temporaryBasket);
}

// The shopper's basket: the open one they already have, or a new one. A basket keeps the currency it is created in: the one named, or the site's default currency.
export async function ensureBasket(
  { accessToken, shopperId }: { accessToken: string; shopperId?: string },
  currency?: string,
  locale?: CommerceLocale,
): Promise<SfccBasket> {
  const open = shopperId ? await fetchOpenBasket(accessToken, shopperId) : undefined;
  if (open) return open;
  try {
    return await sfccShopperFetch<SfccBasket>(
      accessToken,
      "POST",
      basketsPath("", locale),
      currency ? { currency } : {},
    );
  } catch (error) {
    // Another request of the same shopper created the basket first.
    const existing =
      shopperId && isBasketQuotaError(error)
        ? await fetchOpenBasket(accessToken, shopperId)
        : undefined;
    if (existing) return existing;
    throw error;
  }
}

// Hands the basket a shopper filled as a guest to the customer they signed in as. Merging adds it to the customer's saved basket; replacing deletes the saved basket instead. Undefined when SFCC has no basket to hand over.
async function transferGuestBasket(
  token: string,
  mode: "merge" | "replace",
  locale: CommerceLocale | undefined,
): Promise<SfccBasket | undefined> {
  try {
    return await sfccShopperFetchOptional<SfccBasket>(
      token,
      "POST",
      basketsPath(
        mode === "merge"
          ? "/actions/transfer?merge=true"
          : "/actions/transfer?overrideExisting=true",
        locale,
      ),
    );
  } catch (error) {
    // A 403 means the token names no guest the customer was before; a 409 that the guest has no basket.
    if (error instanceof SfccRequestError && (error.status === 403 || error.status === 409)) {
      return undefined;
    }
    throw error;
  }
}

// After sign-in: the basket the customer now shops with. Lines the shopper added as a guest join the basket saved on the account; a guest basket in another currency replaces the saved one, because a basket has one currency. Undefined when neither exists.
export async function restoreCustomerBasket(
  token: string,
  customerId: string,
  guestBasket: SfccBasket | undefined,
  locale?: CommerceLocale,
): Promise<SfccBasket | undefined> {
  const saved = await fetchOpenBasket(token, customerId);
  if (!guestBasket?.productItems?.length) return saved;
  const replaces =
    saved?.currency !== undefined &&
    guestBasket.currency !== undefined &&
    saved.currency !== guestBasket.currency;
  return (await transferGuestBasket(token, replaces ? "replace" : "merge", locale)) ?? saved;
}

// Undefined when the basket is gone: ordered, reset, or owned by another shopper.
export async function fetchBasket(
  token: string,
  basketId: string,
  locale?: CommerceLocale,
): Promise<SfccBasket | undefined> {
  try {
    return await sfccShopperFetch<SfccBasket>(token, "GET", basketPath(basketId, "", locale));
  } catch (error) {
    if (error instanceof SfccRequestError && error.status === 404) return undefined;
    throw error;
  }
}

// The basket a shopper's cart cookie names. Signing in on another device can replace a customer's basket, which leaves this device's cookie naming one that is gone; a customer then gets the basket saved on their account.
export async function fetchShopperBasket(
  { accessToken, customerId }: { accessToken: string; customerId?: string },
  basketId: string,
  locale?: CommerceLocale,
): Promise<SfccBasket | undefined> {
  const basket = await fetchBasket(accessToken, basketId, locale);
  if (basket || !customerId) return basket;
  return fetchOpenBasket(accessToken, customerId);
}

export async function addBasketItems(
  token: string,
  basketId: string,
  items: Array<{ productId: string; quantity: number }>,
  locale?: CommerceLocale,
): Promise<SfccBasket> {
  return sfccShopperFetch<SfccBasket>(token, "POST", basketPath(basketId, "/items", locale), items);
}

// A quantity of 0 removes the line.
export async function updateBasketItem(
  token: string,
  basketId: string,
  itemId: string,
  quantity: number,
  locale?: CommerceLocale,
): Promise<SfccBasket> {
  return sfccShopperFetch<SfccBasket>(
    token,
    "PATCH",
    basketPath(basketId, `/items/${encodeURIComponent(itemId)}`, locale),
    { quantity },
  );
}

export async function removeBasketItem(
  token: string,
  basketId: string,
  itemId: string,
  locale?: CommerceLocale,
): Promise<SfccBasket> {
  return sfccShopperFetch<SfccBasket>(
    token,
    "DELETE",
    basketPath(basketId, `/items/${encodeURIComponent(itemId)}`, locale),
  );
}

// A code the store does not honor is refused with a 400 whose `type` names the reason. One it honors is added even when it discounts nothing here, and the coupon item's `statusCode` says which.
export async function addBasketCoupon(
  token: string,
  basketId: string,
  code: string,
  locale?: CommerceLocale,
): Promise<SfccBasket> {
  return sfccShopperFetch<SfccBasket>(token, "POST", basketPath(basketId, "/coupons", locale), {
    code,
  });
}

export async function removeBasketCoupon(
  token: string,
  basketId: string,
  couponItemId: string,
  locale?: CommerceLocale,
): Promise<SfccBasket> {
  return sfccShopperFetch<SfccBasket>(
    token,
    "DELETE",
    basketPath(basketId, `/coupons/${encodeURIComponent(couponItemId)}`, locale),
  );
}

// Removes the basket, lines and all. A basket that is already gone, or another shopper's, is a 404. SFCC answers without a document, so this is the one basket request that names no locale.
export async function deleteBasket(token: string, basketId: string): Promise<void> {
  const { organizationId } = getSfccConfig();
  await sfccShopperFetchOptional(
    token,
    "DELETE",
    `/checkout/shopper-baskets/v1/organizations/${organizationId}/baskets/${encodeURIComponent(basketId)}`,
  );
}

// Sets the email the basket's order will be confirmed to.
export async function setBasketCustomerEmail(
  token: string,
  basketId: string,
  email: string,
  locale?: CommerceLocale,
): Promise<SfccBasket> {
  return sfccShopperFetch<SfccBasket>(token, "PUT", basketPath(basketId, "/customer", locale), {
    email,
  });
}

export async function fetchShippingMethods(
  token: string,
  basketId: string,
  locale?: CommerceLocale,
): Promise<SfccShippingMethodResult> {
  return sfccShopperFetch<SfccShippingMethodResult>(
    token,
    "GET",
    basketPath(basketId, `/shipments/${SHIPMENT_ID}/shipping-methods`, locale),
  );
}

export interface CheckoutDetails {
  address: SfccAddress;
  card: SfccPaymentCard;
  email: string;
  shippingMethodId: string;
}

// The steps SFCC checkout takes, in order: who, where, how it ships, how it is paid, then the order.
export async function placeOrder(
  token: string,
  basketId: string,
  details: CheckoutDetails,
  locale?: CommerceLocale,
): Promise<SfccOrder> {
  const path = (suffix: string) => basketPath(basketId, suffix, locale);
  const shipment = `/shipments/${SHIPMENT_ID}`;
  await sfccShopperFetch(token, "PUT", path("/customer"), { email: details.email });
  await sfccShopperFetch(token, "PUT", path(`${shipment}/shipping-address`), details.address);
  await sfccShopperFetch(token, "PUT", path("/billing-address"), details.address);
  const basket = await sfccShopperFetch<SfccBasket>(
    token,
    "PUT",
    path(`${shipment}/shipping-method`),
    { id: details.shippingMethodId },
  );
  // A basket keeps every payment instrument added to it, so one left by an earlier attempt is removed first.
  for (const { paymentInstrumentId } of basket.paymentInstruments ?? []) {
    if (paymentInstrumentId) {
      await sfccShopperFetch(token, "DELETE", path(`/payment-instruments/${paymentInstrumentId}`));
    }
  }
  await sfccShopperFetch(token, "POST", path("/payment-instruments"), {
    amount: basket.orderTotal ?? 0,
    paymentCard: details.card,
    paymentMethodId: "CREDIT_CARD",
  });
  return sfccShopperFetch<SfccOrder>(token, "POST", ordersPath("", locale), { basketId });
}

export async function fetchOrder(
  token: string,
  orderNo: string,
  locale?: CommerceLocale,
): Promise<SfccOrder | undefined> {
  try {
    return await sfccShopperFetch<SfccOrder>(
      token,
      "GET",
      ordersPath(`/${encodeURIComponent(orderNo)}`, locale),
    );
  } catch (error) {
    if (error instanceof SfccRequestError && error.status === 404) return undefined;
    throw error;
  }
}
