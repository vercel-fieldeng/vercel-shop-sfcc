"use client";

import { Loader2 } from "lucide-react";
import { Suspense, useActionState, useEffect } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { registerAction, signInAction } from "@/lib/customer/action";
import type { SignInState } from "@/lib/customer/types";

import { ReturnPathField } from "./return-path";

const INITIAL_STATE: SignInState = { status: "idle" };

interface AccountField {
  autoComplete: string;
  label: string;
  name: string;
  type: "email" | "password" | "text";
}

interface AccountFormProps {
  fields: AccountField[];
  pendingLabel: string;
  submitLabel: string;
}

function AccountForm({
  action,
  fields,
  pendingLabel,
  submitLabel,
}: AccountFormProps & { action: typeof signInAction }) {
  const [state, formAction, pending] = useActionState(action, INITIAL_STATE);
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const next = state.status === "signed-in" ? state.next : null;
  const busy = pending || next !== null;

  // A full navigation, so the cart in the header starts again from the customer's cart cookie.
  useEffect(() => {
    if (next) window.location.assign(next);
  }, [next]);

  return (
    <form action={formAction} className="grid gap-5">
      <Suspense fallback={null}>
        <ReturnPathField />
      </Suspense>
      {fields.map((field) => {
        const error = errors[field.name];
        const errorId = `${field.name}-error`;
        return (
          <div className="grid gap-1.5" key={field.name}>
            <Label htmlFor={field.name}>{field.label}</Label>
            <Input
              aria-describedby={error ? errorId : undefined}
              aria-invalid={error ? true : undefined}
              autoComplete={field.autoComplete}
              id={field.name}
              name={field.name}
              required
              type={field.type}
            />
            {error ? (
              <p className="text-xs text-destructive" id={errorId}>
                {error}
              </p>
            ) : null}
          </div>
        );
      })}
      <div className="grid gap-2.5">
        <Button
          aria-busy={busy || undefined}
          className="h-12 w-full justify-center"
          disabled={busy}
          type="submit"
        >
          {busy ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : null}
          {busy ? pendingLabel : submitLabel}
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

export function SignInForm(props: AccountFormProps) {
  return <AccountForm {...props} action={signInAction} />;
}

export function RegisterForm(props: AccountFormProps) {
  return <AccountForm {...props} action={registerAction} />;
}
