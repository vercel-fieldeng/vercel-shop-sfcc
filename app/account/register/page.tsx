import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ReturnPathLink } from "@/components/account/return-path";
import { RegisterForm } from "@/components/account/sign-in-form";
import { Container } from "@/components/ui/container";
import { Link } from "@/components/ui/link";
import { Page } from "@/components/ui/page";
import { shopConfig } from "@/lib/config";
import { SIGN_IN_PATH } from "@/lib/customer";

export const metadata: Metadata = {
  robots: { follow: false, index: false },
  title: "Create an account",
};

const LINK_CLASS = "text-foreground underline underline-offset-4";

export default function RegisterPage() {
  if (!shopConfig.auth.isEnabled) notFound();

  return (
    <Page>
      <Container className="grid max-w-md gap-10">
        <div className="grid gap-2.5">
          <h1 className="text-3xl md:text-4xl">Create an account</h1>
          <p className="text-muted-foreground text-sm">
            Keep your order history and addresses in one place. Your cart comes with you.
          </p>
        </div>
        <RegisterForm
          fields={[
            { autoComplete: "given-name", label: "First name", name: "firstName", type: "text" },
            { autoComplete: "family-name", label: "Last name", name: "lastName", type: "text" },
            { autoComplete: "email", label: "Email", name: "email", type: "email" },
            {
              autoComplete: "new-password",
              label: "Password (8 characters or more)",
              name: "password",
              type: "password",
            },
          ]}
          pendingLabel="Creating account..."
          submitLabel="Create account"
        />
        <p className="text-muted-foreground text-sm">
          Already have an account?{" "}
          <Suspense
            fallback={
              <Link className={LINK_CLASS} href={SIGN_IN_PATH}>
                Sign in
              </Link>
            }
          >
            <ReturnPathLink className={LINK_CLASS} href={SIGN_IN_PATH}>
              Sign in
            </ReturnPathLink>
          </Suspense>
        </p>
      </Container>
    </Page>
  );
}
