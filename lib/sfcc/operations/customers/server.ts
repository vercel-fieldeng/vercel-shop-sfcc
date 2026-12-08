import {
  getSfccConfig,
  SfccRequestError,
  sfccShopperFetch,
  sfccShopperRequest,
} from "@/lib/sfcc/client/server";
import type {
  SfccAddress,
  SfccBasket,
  SfccCustomer,
  SfccCustomerAddress,
  SfccCustomerBasketsResult,
  SfccCustomerOrdersResult,
} from "@/lib/sfcc/types";

// A token reaches only its own customer: SFCC answers 400 for any other customer ID and 404 for one that no longer exists.

function customersPath(suffix = ""): string {
  const { organizationId } = getSfccConfig();
  return `/customer/shopper-customers/v1/organizations/${organizationId}/customers${suffix}`;
}

function customerPath(customerId: string, suffix = ""): string {
  return customersPath(`/${encodeURIComponent(customerId)}${suffix}`);
}

function addressPath(customerId: string, addressId: string): string {
  return customerPath(customerId, `/addresses/${encodeURIComponent(addressId)}`);
}

export interface CustomerRegistration {
  email: string;
  firstName: string;
  lastName: string;
  password: string;
}

// Any shopper token registers a customer; the email is also what they sign in with. A login already taken is a 400.
export async function registerCustomer(
  token: string,
  { email, firstName, lastName, password }: CustomerRegistration,
): Promise<SfccCustomer> {
  return sfccShopperFetch<SfccCustomer>(token, "POST", customersPath(), {
    customer: { email, firstName, lastName, login: email },
    password,
  });
}

// Undefined when the token no longer reaches the customer: signed out, expired, or the customer is gone.
export async function fetchCustomer(
  token: string,
  customerId: string,
): Promise<SfccCustomer | undefined> {
  try {
    return await sfccShopperFetch<SfccCustomer>(token, "GET", customerPath(customerId));
  } catch (error) {
    if (error instanceof SfccRequestError && (error.status === 401 || error.status === 404)) {
      return undefined;
    }
    throw error;
  }
}

export async function updateCustomer(
  token: string,
  customerId: string,
  changes: Pick<SfccCustomer, "email" | "firstName" | "lastName">,
): Promise<SfccCustomer> {
  return sfccShopperFetch<SfccCustomer>(token, "PATCH", customerPath(customerId), changes);
}

// SFCC refuses a wrong current password; `changePasswordAction` tells that refusal from an expired token.
export async function updateCustomerPassword(
  token: string,
  customerId: string,
  passwords: { currentPassword: string; password: string },
): Promise<void> {
  await sfccShopperRequest(token, "PUT", customerPath(customerId, "/password"), passwords);
}

// A field sent as null is removed. Marking an address preferred unmarks the others.
export type SfccAddressChanges = {
  [Field in keyof Omit<SfccAddress, "fullName">]?: string | null;
} & { preferred?: boolean };

// SFCC requires the ID, a last name, and a country.
export async function createCustomerAddress(
  token: string,
  customerId: string,
  address: SfccAddressChanges & { addressId: string },
): Promise<SfccCustomerAddress> {
  return sfccShopperFetch<SfccCustomerAddress>(
    token,
    "POST",
    customerPath(customerId, "/addresses"),
    // A new address has nothing to remove, so a blank field is left out rather than sent as null.
    Object.fromEntries(Object.entries(address).filter(([, value]) => value !== null)),
  );
}

export async function updateCustomerAddress(
  token: string,
  customerId: string,
  addressId: string,
  changes: SfccAddressChanges,
): Promise<SfccCustomerAddress> {
  return sfccShopperFetch<SfccCustomerAddress>(
    token,
    "PATCH",
    addressPath(customerId, addressId),
    changes,
  );
}

export async function deleteCustomerAddress(
  token: string,
  customerId: string,
  addressId: string,
): Promise<void> {
  await sfccShopperRequest(token, "DELETE", addressPath(customerId, addressId));
}

// A shopper's open baskets. SFCC takes a guest's customer ID here as well as a registered customer's.
export async function fetchCustomerBaskets(
  token: string,
  customerId: string,
): Promise<SfccBasket[]> {
  const result = await sfccShopperFetch<SfccCustomerBasketsResult>(
    token,
    "GET",
    customerPath(customerId, "/baskets"),
  );
  return result.baskets ?? [];
}

// Orders placed while signed in, newest first.
export async function fetchCustomerOrders(
  token: string,
  customerId: string,
  { limit, offset }: { limit: number; offset: number },
): Promise<SfccCustomerOrdersResult> {
  return sfccShopperFetch<SfccCustomerOrdersResult>(
    token,
    "GET",
    customerPath(customerId, `/orders?limit=${limit}&offset=${offset}`),
  );
}
