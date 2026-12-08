"use client";

import { Loader2 } from "lucide-react";

import { Price } from "@/components/product/price";
import { Button } from "@/components/ui/button";
import { useCart, useCheckout } from "@/lib/cart/client";
import type { Cart } from "@/lib/cart/types";

import { DiscountForm } from "./discount-form";

interface CartSummaryProps {
  cart: Cart;
}

export function CartSummary({ cart }: CartSummaryProps) {
  return (
    <div className="grid gap-5">
      <div className="grid gap-2.5">
        <DiscountForm cart={cart} />
        <CartTotal cart={cart} />
      </div>
      <CartCheckout label="Go to Checkout" />
    </div>
  );
}

interface CartTotalProps {
  cart: Cart;
}

export function CartTotal({ cart }: CartTotalProps) {
  const isCostPending = useCart(
    (state) => state.loading || state.pending.totals || state.revalidating,
  );
  const { amount, currencyCode } = cart.total;
  return (
    <div
      aria-busy={isCostPending || undefined}
      aria-label="Estimated total"
      className="grid gap-1"
      role="group"
    >
      <div className="flex items-baseline justify-between text-base text-foreground">
        <span>Estimated total</span>
        {isCostPending || !currencyCode ? (
          <span className="font-medium text-muted-foreground text-xl">Updating…</span>
        ) : (
          <Price amount={amount} className="font-medium text-xl" currencyCode={currencyCode} />
        )}
      </div>
      <p className="text-muted-foreground text-xs">Taxes and shipping calculated at checkout.</p>
    </div>
  );
}

interface CartCheckoutProps {
  label?: string;
}

export function CartCheckout({ label = "Checkout" }: CartCheckoutProps) {
  const { handleCheckout, isCheckingOut, isCheckoutDisabled, isUpdatingCart } = useCheckout();
  return (
    <Button
      aria-busy={isCheckingOut || isUpdatingCart || undefined}
      className="h-12 w-full justify-center"
      disabled={isCheckoutDisabled}
      onClick={handleCheckout}
      type="button"
    >
      {isCheckingOut || isUpdatingCart ? (
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
      ) : null}
      {isCheckingOut ? "Redirecting..." : isUpdatingCart ? "Updating cart..." : label}
    </Button>
  );
}
