import type { Image } from "@/lib/media/types";
import type { Money } from "@/lib/money/types";
import type { PageInfo } from "@/lib/pagination/types";

export interface AccountActionResult {
  error?: string;
  fieldErrors?: Record<string, string>;
  success: boolean;
}

export type SignInState =
  | { status: "idle" }
  | { fieldErrors?: Record<string, string>; message: string; status: "error" }
  /** Signed in: the browser moves to `next` with a full navigation. */
  | { next: string; status: "signed-in" };

/** What a signed-in customer's checkout starts with. */
export interface CheckoutPrefill {
  address1: string;
  address2: string;
  city: string;
  countryCode: string;
  email: string;
  firstName: string;
  lastName: string;
  postalCode: string;
  stateCode: string;
}

export interface CustomerProfile {
  email: string;
  firstName: string | null;
  lastName: string | null;
  /** What the customer signs in with, when the backend keeps it apart from the email. */
  login?: string;
}

export interface OrderLineItem {
  image: Image | null;
  quantity: number;
  title: string;
  totalPrice: Money | null;
  variantTitle: string | null;
}

export interface CustomerOrderSummary {
  financialStatus: string | null;
  fulfillmentStatus: string;
  id: string;
  name: string;
  number: number;
  processedAt: string;
  totalPrice: Money;
}

export interface CustomerOrder extends CustomerOrderSummary {
  lineItems: OrderLineItem[];
  shippingAddress: CustomerAddress | null;
  /** Where the backend hosts the order's status, when it has such a page. */
  statusPageUrl?: string;
  subtotal: Money | null;
  totalShipping: Money | null;
  totalTax: Money | null;
}

export interface CustomerOrdersPage {
  orders: CustomerOrderSummary[];
  pageInfo: PageInfo;
}

export interface CustomerAddress {
  address1: string | null;
  address2: string | null;
  city: string | null;
  company: string | null;
  countryCode: string | null;
  firstName: string | null;
  formatted: string[];
  id: string;
  isDefault: boolean;
  lastName: string | null;
  phone: string | null;
  postalCode: string | null;
  stateCode: string | null;
}

// The address form's values, keyed by the address fields a customer can edit.
export type CustomerAddressInput = Partial<
  Record<Exclude<keyof CustomerAddress, "formatted" | "id" | "isDefault">, string>
>;
