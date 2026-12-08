import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { shopConfig } from "@/lib/config";
import { ACCOUNT_PATH, getSignInPath, PROFILE_PATH } from "@/lib/customer";
import type {
  CheckoutPrefill,
  CustomerAddress,
  CustomerOrder,
  CustomerOrdersPage,
  CustomerProfile,
} from "@/lib/customer/types";
import { fetchOrder } from "@/lib/sfcc/operations/baskets/server";
import { fetchCustomer, fetchCustomerOrders } from "@/lib/sfcc/operations/customers/server";
import { fetchSfccLineProducts } from "@/lib/sfcc/operations/products/server";
import { getShopperSession } from "@/lib/sfcc/shopper/server";
import {
  transformSfccCustomerAddress,
  transformSfccCustomerProfile,
  transformSfccOrder,
  transformSfccOrderSummary,
} from "@/lib/sfcc/transforms/customer";
import type { SfccCustomer, SfccProduct } from "@/lib/sfcc/types";

const ORDERS_PAGE_SIZE = 10;

export interface CustomerSession {
  accessToken: string;
  customerId: string;
}

// Customer data is never put in the Next.js data cache — a request shares only these per-request promises.
// Rendering cannot set cookies, so an expired token is refreshed for this read only; the proxy stores the new one.
export const getCustomerSession = cache(async (): Promise<CustomerSession | undefined> => {
  if (!shopConfig.auth.isEnabled) return undefined;
  const session = await getShopperSession((await headers()).get("cookie")).catch(() => undefined);
  return session?.customerId
    ? { accessToken: session.accessToken, customerId: session.customerId }
    : undefined;
});

// Decides what to show, such as the account icon. Pages that show customer data use `requireCustomer`, which asks SFCC.
export async function isCustomerLoggedIn(): Promise<boolean> {
  return (await getCustomerSession()) !== undefined;
}

const getSfccCustomer = cache(async (): Promise<SfccCustomer | undefined> => {
  const session = await getCustomerSession();
  return session ? fetchCustomer(session.accessToken, session.customerId) : undefined;
});

// The signed-in customer as SFCC knows them, or a redirect to sign in.
async function requireCustomer(
  returnTo: string,
): Promise<{ customer: SfccCustomer; session: CustomerSession }> {
  if (!shopConfig.auth.isEnabled) notFound();
  const [session, customer] = await Promise.all([getCustomerSession(), getSfccCustomer()]);
  if (!session || !customer) redirect(getSignInPath(returnTo));
  return { customer, session };
}

export async function requireCustomerSession(returnTo: string = ACCOUNT_PATH): Promise<void> {
  await requireCustomer(returnTo);
}

export async function getCustomerProfile(
  returnTo: string = PROFILE_PATH,
): Promise<CustomerProfile> {
  const { customer } = await requireCustomer(returnTo);
  return transformSfccCustomerProfile(customer);
}

export async function getCustomerAddresses(
  returnTo: string = "/account/addresses",
): Promise<CustomerAddress[]> {
  const { customer } = await requireCustomer(returnTo);
  return (customer.addresses ?? []).map(transformSfccCustomerAddress);
}

// SFCC pages orders by offset, so the cursors are offsets: `after` starts a page there and `before` ends one there.
export async function getCustomerOrders({
  after,
  before,
}: {
  after?: string;
  before?: string;
} = {}): Promise<CustomerOrdersPage> {
  const { session } = await requireCustomer("/account/orders");
  const requested = after ? Number(after) : before ? Number(before) - ORDERS_PAGE_SIZE : 0;
  const offset = Number.isSafeInteger(requested) && requested > 0 ? requested : 0;
  const result = await fetchCustomerOrders(session.accessToken, session.customerId, {
    limit: ORDERS_PAGE_SIZE,
    offset,
  });
  const orders = (result.data ?? []).map(transformSfccOrderSummary);
  const end = offset + orders.length;
  return {
    orders,
    pageInfo: {
      endCursor: String(end),
      hasNextPage: end < (result.total ?? end),
      hasPreviousPage: offset > 0,
      startCursor: String(offset),
    },
  };
}

// Undefined when the order does not exist or belongs to someone else; SFCC answers both the same way.
export async function getCustomerOrder(orderNo: string): Promise<CustomerOrder | undefined> {
  const { session } = await requireCustomer(`/account/orders/${encodeURIComponent(orderNo)}`);
  const order = await fetchOrder(session.accessToken, orderNo);
  if (!order) return undefined;

  const ids = (order.productItems ?? []).map((item) => item.productId);
  // A line whose product cannot be read shows under the name the order carries.
  const products = await fetchSfccLineProducts(ids, { type: "order" }).catch(
    () => new Map<string, SfccProduct>(),
  );
  return transformSfccOrder(order, products);
}

// The signed-in customer's email, name, and default address for checkout. Undefined for a guest.
export async function getCheckoutPrefill(): Promise<CheckoutPrefill | undefined> {
  const customer = await getSfccCustomer().catch(() => undefined);
  if (!customer) return undefined;
  const address =
    customer.addresses?.find((candidate) => candidate.preferred) ?? customer.addresses?.[0];
  return {
    address1: address?.address1 ?? "",
    address2: address?.address2 ?? "",
    city: address?.city ?? "",
    countryCode: address?.countryCode ?? "",
    email: customer.email ?? "",
    firstName: address?.firstName ?? customer.firstName ?? "",
    lastName: address?.lastName ?? customer.lastName ?? "",
    postalCode: address?.postalCode ?? "",
    stateCode: address?.stateCode ?? "",
  };
}
