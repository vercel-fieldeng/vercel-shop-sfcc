"use client";

import { cn } from "cn";
import { Loader2, X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cartErrorMessage } from "@/lib/cart";
import { useCart, useCartActions } from "@/lib/cart/client";
import type { Cart } from "@/lib/cart/types";

interface DiscountFormProps {
  cart: Cart;
}

export function DiscountForm({ cart }: DiscountFormProps) {
  const { applyCoupon, removeCoupon } = useCartActions();
  const couponErrors = useCart((state) => state.errors.coupons);
  const pendingCoupons = useCart((state) => state.pending.coupons);
  const [code, setCode] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const isPending = pendingCoupons.size > 0;
  const couponError = couponErrors[0];
  const error = localError ?? (couponError ? cartErrorMessage(couponError.code) : null);
  return (
    <div className="grid gap-2.5">
      <form
        className="flex gap-2.5"
        onSubmit={(event) => {
          event.preventDefault();
          const normalized = code.trim().toUpperCase();
          if (!normalized) {
            setLocalError("Enter a valid discount code");
            return;
          }
          if (cart.coupons.some((coupon) => coupon.code.toUpperCase() === normalized)) {
            setLocalError(cartErrorMessage("coupon_already_applied"));
            return;
          }
          setLocalError(null);
          setCode("");
          void applyCoupon(normalized);
        }}
      >
        <Input
          type="text"
          name="discountCode"
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            if (localError) setLocalError(null);
          }}
          placeholder="Discount code"
          aria-label="Discount code"
          aria-invalid={error ? true : undefined}
          disabled={isPending}
          autoComplete="off"
          spellCheck={false}
          className="flex-1"
        />
        <Button type="submit" disabled={isPending || code.trim() === ""}>
          {isPending ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              <span className="sr-only">Apply</span>
            </>
          ) : (
            "Apply"
          )}
        </Button>
      </form>

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}

      {cart.coupons.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Discount">
          {cart.coupons.map((coupon) => {
            const isCodePending = pendingCoupons.has(coupon.code.toUpperCase());
            const isInvalid = !coupon.applied && !isCodePending;
            return (
              <li
                key={coupon.code}
                data-code={coupon.code}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs",
                  coupon.applied || isCodePending
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground border border-input",
                )}
              >
                <span className={cn(isInvalid && "line-through")}>{coupon.code}</span>
                {coupon.applied && coupon.label ? (
                  <span data-slot="discount-label" className="opacity-80">
                    {coupon.label}
                  </span>
                ) : null}
                {isInvalid ? (
                  <span className="text-xs uppercase tracking-wide">Not applicable</span>
                ) : null}
                <button
                  type="button"
                  aria-label={`Remove discount: ${coupon.code}`}
                  disabled={isPending}
                  onClick={() => {
                    setLocalError(null);
                    void removeCoupon(coupon.code);
                  }}
                  className={cn(
                    "ml-0.5 inline-flex size-4 items-center justify-center rounded-sm cursor-pointer disabled:cursor-not-allowed",
                    coupon.applied || isCodePending
                      ? "hover:bg-primary-foreground/15"
                      : "hover:bg-foreground/10",
                  )}
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
