import type { Metadata } from "next";
import { Suspense } from "react";

import { CheckoutForm } from "@/components/checkout/checkout-form";
import { DiscountRows, OrderLines, TotalRow } from "@/components/checkout/order-lines";
import { Container } from "@/components/ui/container";
import { Link } from "@/components/ui/link";
import { Page } from "@/components/ui/page";
import { getCheckoutData } from "@/lib/checkout/server";

export const metadata: Metadata = {
  robots: { follow: false, index: false },
  title: "Checkout",
};

export default function CheckoutPage() {
  return (
    <Page>
      <Container className="grid gap-10">
        <h1 className="text-3xl md:text-4xl">Checkout</h1>
        <Suspense fallback={<p className="text-muted-foreground text-sm">Loading your cart…</p>}>
          <CheckoutContent />
        </Suspense>
      </Container>
    </Page>
  );
}

async function CheckoutContent() {
  const checkout = await getCheckoutData();
  if (!checkout) {
    return (
      <div className="grid justify-items-start gap-5">
        <p className="text-muted-foreground text-sm">Your cart is empty.</p>
        <Link
          className="inline-flex h-12 items-center justify-center rounded-lg bg-primary px-8 font-medium text-primary-foreground text-sm transition-colors hover:bg-primary/90"
          href="/collections/all"
        >
          Continue Shopping
        </Link>
      </div>
    );
  }

  return (
    <div className="grid gap-10 lg:grid-cols-5 lg:gap-20">
      <div className="lg:col-span-3">
        <CheckoutForm checkout={checkout} />
      </div>
      <aside className="grid content-start gap-5 lg:col-span-2">
        <h2 className="text-xl">Order summary</h2>
        <OrderLines lines={checkout.lines} />
        <div className="grid gap-1.5 border-border border-t pt-5">
          {checkout.discounts.length > 0 ? (
            <>
              <TotalRow label="Items" value={checkout.subtotal} />
              <DiscountRows discounts={checkout.discounts} />
            </>
          ) : null}
          <TotalRow emphasis label="Subtotal" value={checkout.total} />
          <p className="text-muted-foreground text-xs">
            Shipping and tax are added when the order is placed.
          </p>
        </div>
      </aside>
    </div>
  );
}
