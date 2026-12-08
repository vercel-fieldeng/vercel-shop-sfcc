import type { CheckoutPrefill } from "@/lib/customer/types";
import type { Money } from "@/lib/money/types";

export interface CheckoutLine {
  id: string;
  quantity: number;
  title: string;
  total: Money;
}

export interface CheckoutDiscount {
  /** What the code takes off, as a negative amount. */
  amount: Money;
  code: string;
}

export interface CheckoutShippingMethod {
  description: string;
  id: string;
  name: string;
  price: Money;
}

export interface CheckoutData {
  defaultShippingMethodId: string | null;
  discounts: CheckoutDiscount[];
  lines: CheckoutLine[];
  /** A signed-in customer's details to start the form with. */
  prefill?: CheckoutPrefill;
  shippingMethods: CheckoutShippingMethod[];
  /** Products before discounts. */
  subtotal: Money;
  /** Products after discounts, before shipping and tax. */
  total: Money;
}

export interface OrderSummary {
  discounts: CheckoutDiscount[];
  email: string | null;
  lines: CheckoutLine[];
  orderNo: string;
  paymentLastDigits: string | null;
  shipping: Money;
  shippingAddress: string[];
  shippingMethodName: string | null;
  /** Products before discounts. */
  subtotal: Money;
  tax: Money;
  total: Money;
}

/** What the checkout form shows. A placed order has no state: the action redirects to its confirmation. */
export type PlaceOrderState =
  | { status: "idle" }
  | { fieldErrors?: Record<string, string>; message: string; status: "error" };
