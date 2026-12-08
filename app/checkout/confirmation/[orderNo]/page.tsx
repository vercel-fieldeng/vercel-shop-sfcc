import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { CartRefresh } from "@/components/checkout/cart-refresh";
import { DiscountRows, OrderLines, TotalRow } from "@/components/checkout/order-lines";
import { Container } from "@/components/ui/container";
import { Link } from "@/components/ui/link";
import { Page } from "@/components/ui/page";
import { getOrderSummary } from "@/lib/checkout/server";

export const metadata: Metadata = {
  robots: { follow: false, index: false },
  title: "Order confirmed",
};

export default function OrderConfirmationPage({
  params,
}: PageProps<"/checkout/confirmation/[orderNo]">) {
  return (
    <Page>
      <Container className="grid max-w-2xl gap-10">
        <Suspense fallback={<p className="text-muted-foreground text-sm">Loading your order…</p>}>
          <OrderConfirmation params={params} />
        </Suspense>
      </Container>
    </Page>
  );
}

async function OrderConfirmation({
  params,
}: Pick<PageProps<"/checkout/confirmation/[orderNo]">, "params">) {
  const { orderNo } = await params;
  const order = await getOrderSummary(orderNo);
  if (!order) notFound();

  return (
    <>
      <CartRefresh />
      <div className="grid gap-2.5">
        <h1 className="text-3xl md:text-4xl">Thank you for your order</h1>
        <p className="text-muted-foreground text-sm">
          Order {order.orderNo}
          {order.email ? `. A confirmation would be sent to ${order.email}.` : "."}
        </p>
      </div>

      <section className="grid gap-5">
        <h2 className="text-xl">Items</h2>
        <OrderLines lines={order.lines} />
        <div className="grid gap-1.5 border-border border-t pt-5">
          <TotalRow label="Subtotal" value={order.subtotal} />
          <DiscountRows discounts={order.discounts} />
          <TotalRow
            label={order.shippingMethodName ? `Shipping (${order.shippingMethodName})` : "Shipping"}
            value={order.shipping}
          />
          <TotalRow label="Tax" value={order.tax} />
          <TotalRow emphasis label="Total" value={order.total} />
        </div>
      </section>

      <section className="grid gap-5 sm:grid-cols-2">
        <div className="grid content-start gap-2.5">
          <h2 className="text-xl">Shipping to</h2>
          <address className="text-muted-foreground text-sm not-italic">
            {order.shippingAddress.map((line) => (
              <span className="block" key={line}>
                {line}
              </span>
            ))}
          </address>
        </div>
        {order.paymentLastDigits ? (
          <div className="grid content-start gap-2.5">
            <h2 className="text-xl">Payment</h2>
            <p className="text-muted-foreground text-sm">Card ending {order.paymentLastDigits}</p>
          </div>
        ) : null}
      </section>

      <Link
        className="inline-flex h-12 items-center justify-center justify-self-start rounded-lg bg-primary px-8 font-medium text-primary-foreground text-sm transition-colors hover:bg-primary/90"
        href="/collections/all"
      >
        Continue Shopping
      </Link>
    </>
  );
}
