"use client";

import { Loader2 } from "lucide-react";
import { useActionState } from "react";

import { Price } from "@/components/product/price";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { placeOrderAction } from "@/lib/checkout/action";
import type { CheckoutData, PlaceOrderState } from "@/lib/checkout/types";

const INITIAL_STATE: PlaceOrderState = { status: "idle" };

function Field({
  autoComplete,
  defaultValue,
  error,
  inputMode,
  label,
  name,
  optional = false,
  placeholder,
  type = "text",
}: {
  autoComplete?: string;
  defaultValue?: string;
  error?: string;
  inputMode?: "email" | "numeric" | "text";
  label: string;
  name: string;
  optional?: boolean;
  placeholder?: string;
  type?: string;
}) {
  const errorId = `${name}-error`;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Input
        aria-describedby={error ? errorId : undefined}
        aria-invalid={error ? true : undefined}
        autoComplete={autoComplete}
        defaultValue={defaultValue}
        id={name}
        inputMode={inputMode}
        name={name}
        placeholder={placeholder}
        required={!optional}
        type={type}
      />
      {error ? (
        <p className="text-xs text-destructive" id={errorId}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function CheckoutForm({ checkout }: { checkout: CheckoutData }) {
  const [state, formAction, pending] = useActionState(placeOrderAction, INITIAL_STATE);
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const defaultMethodId = checkout.defaultShippingMethodId ?? checkout.shippingMethods[0]?.id;
  const { prefill } = checkout;

  return (
    <form action={formAction} className="grid gap-10">
      <fieldset className="grid gap-5">
        <legend className="mb-5 text-xl">Contact</legend>
        <Field
          autoComplete="email"
          defaultValue={prefill?.email}
          error={errors.email}
          inputMode="email"
          label="Email"
          name="email"
          type="email"
        />
      </fieldset>

      <fieldset className="grid gap-5">
        <legend className="mb-5 text-xl">Shipping address</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            autoComplete="given-name"
            defaultValue={prefill?.firstName}
            error={errors.firstName}
            label="First name"
            name="firstName"
          />
          <Field
            autoComplete="family-name"
            defaultValue={prefill?.lastName}
            error={errors.lastName}
            label="Last name"
            name="lastName"
          />
        </div>
        <Field
          autoComplete="address-line1"
          defaultValue={prefill?.address1}
          error={errors.address1}
          label="Address"
          name="address1"
        />
        <Field
          autoComplete="address-line2"
          defaultValue={prefill?.address2}
          error={errors.address2}
          label="Apartment, suite, etc. (optional)"
          name="address2"
          optional
        />
        <div className="grid gap-5 sm:grid-cols-3">
          <Field
            autoComplete="address-level2"
            defaultValue={prefill?.city}
            error={errors.city}
            label="City"
            name="city"
          />
          <Field
            autoComplete="address-level1"
            defaultValue={prefill?.stateCode}
            error={errors.stateCode}
            label="State or province"
            name="stateCode"
          />
          <Field
            autoComplete="postal-code"
            defaultValue={prefill?.postalCode}
            error={errors.postalCode}
            label="Postal code"
            name="postalCode"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="countryCode">Country</Label>
          <select
            autoComplete="country"
            className="h-12 rounded-lg border border-border bg-background px-3 text-sm"
            defaultValue={prefill?.countryCode === "CA" ? "CA" : "US"}
            id="countryCode"
            name="countryCode"
          >
            <option value="US">United States</option>
            <option value="CA">Canada</option>
          </select>
        </div>
      </fieldset>

      <fieldset className="grid gap-2.5">
        <legend className="mb-5 text-xl">Shipping method</legend>
        {checkout.shippingMethods.map((method) => (
          <label
            className="flex cursor-pointer items-center gap-3 rounded-lg border border-border p-4 text-sm has-checked:border-foreground"
            key={method.id}
          >
            <input
              defaultChecked={method.id === defaultMethodId}
              name="shippingMethodId"
              required
              type="radio"
              value={method.id}
            />
            <span className="grid flex-1 gap-0.5">
              <span className="font-medium">{method.name}</span>
              <span className="text-muted-foreground text-xs">{method.description}</span>
            </span>
            <Price amount={method.price.amount} currencyCode={method.price.currencyCode} />
          </label>
        ))}
      </fieldset>

      <fieldset className="grid gap-5">
        <legend className="mb-2.5 text-xl">Payment</legend>
        <p className="text-muted-foreground text-xs">
          This is a demo store. No payment is taken; use any card number, such as 4111 1111 1111
          1111.
        </p>
        <Field
          autoComplete="cc-name"
          error={errors.cardHolder}
          label="Name on card"
          name="cardHolder"
        />
        <Field
          autoComplete="off"
          error={errors.cardNumber}
          inputMode="numeric"
          label="Card number"
          name="cardNumber"
          placeholder="4111 1111 1111 1111"
        />
      </fieldset>

      <div className="grid gap-2.5">
        <Button
          aria-busy={pending || undefined}
          className="h-12 w-full justify-center"
          disabled={pending}
          type="submit"
        >
          {pending ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : null}
          {pending ? "Placing order..." : "Place order"}
        </Button>
        {state.status === "error" ? (
          <p className="text-xs text-destructive" role="alert">
            {state.message}
          </p>
        ) : null}
      </div>
    </form>
  );
}
