"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { isBotRequest } from "@/lib/botid/server";
import { CART_COOKIE } from "@/lib/cart/cookie";
import { getCartIdFromCookie } from "@/lib/cart/server";
import type { PlaceOrderState } from "@/lib/checkout/types";
import { SfccRequestError } from "@/lib/sfcc/client/server";
import { fetchShopperBasket, placeOrder } from "@/lib/sfcc/operations/baskets/server";
import { getShopperSession } from "@/lib/sfcc/shopper/server";
import { toSfccPaymentCard } from "@/lib/sfcc/transforms/payment";

const required = (label: string) => z.string().trim().min(1, `Enter ${label}.`).max(200);

const CHECKOUT_INPUT = z.object({
  address1: required("an address"),
  address2: z.string().trim().max(200).optional(),
  cardHolder: required("the name on the card"),
  cardNumber: z
    .string()
    .transform((value) => value.replace(/[\s-]/g, ""))
    .pipe(z.string().regex(/^\d{12,19}$/, "Enter a card number.")),
  city: required("a city"),
  countryCode: z.string().trim().length(2, "Choose a country."),
  email: z.string().trim().email("Enter an email address.").max(200),
  firstName: required("a first name"),
  lastName: required("a last name"),
  postalCode: required("a postal code"),
  shippingMethodId: required("a shipping method"),
  stateCode: required("a state or province"),
});

export async function placeOrderAction(
  _previous: PlaceOrderState,
  formData: FormData,
): Promise<PlaceOrderState> {
  const parsed = CHECKOUT_INPUT.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? "");
      if (field && !fieldErrors[field]) fieldErrors[field] = issue.message;
    }
    return { fieldErrors, message: "Check the highlighted fields.", status: "error" };
  }
  if (await isBotRequest("place order")) {
    return { message: "The order could not be placed. Please try again.", status: "error" };
  }
  const input = parsed.data;

  const cartId = await getCartIdFromCookie();
  const session = await getShopperSession((await headers()).get("cookie"));
  if (!cartId || !session) {
    return { message: "Your cart is empty. Add a product, then check out.", status: "error" };
  }

  let orderNo: string;
  try {
    // The basket the checkout page showed, which for a customer can be the one saved on their account.
    const basket = await fetchShopperBasket(session, cartId);
    if (!basket) {
      return { message: "Your cart is empty. Add a product, then check out.", status: "error" };
    }
    const order = await placeOrder(session.accessToken, basket.basketId, {
      address: {
        address1: input.address1,
        address2: input.address2 || undefined,
        city: input.city,
        countryCode: input.countryCode,
        firstName: input.firstName,
        lastName: input.lastName,
        postalCode: input.postalCode,
        stateCode: input.stateCode,
      },
      // No payment is taken, so only the last four digits ever leave this server.
      card: toSfccPaymentCard(input.cardHolder, input.cardNumber),
      email: input.email,
      shippingMethodId: input.shippingMethodId,
    });
    orderNo = order.orderNo;
  } catch (error) {
    if (error instanceof SfccRequestError && error.status < 500) {
      // SFCC's `detail` is English for developers whatever the locale; the problem's `type` names the reason a shopper can act on.
      return {
        message:
          error.type === "product-item-not-available"
            ? "Something in your cart is no longer available. Review your cart and try again."
            : "The order could not be placed. Review your cart and try again.",
        status: "error",
      };
    }
    console.error("Placing the order failed", error);
    return { message: "The order could not be placed. Please try again.", status: "error" };
  }

  // The order used up the basket, so the cookie naming it goes too. Changing a cookie makes an action's response render a page again; redirecting makes that page the confirmation, where returning a result would render checkout again without a basket.
  (await cookies()).delete(CART_COOKIE);
  redirect(`/checkout/confirmation/${encodeURIComponent(orderNo)}`);
}
