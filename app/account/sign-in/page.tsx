import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ReturnPathLink } from "@/components/account/return-path";
import { SignInForm } from "@/components/account/sign-in-form";
import { Container } from "@/components/ui/container";
import { Link } from "@/components/ui/link";
import { Page } from "@/components/ui/page";
import { shopConfig } from "@/lib/config";
import { REGISTER_PATH } from "@/lib/customer";

export const metadata: Metadata = {
  robots: { follow: false, index: false },
  title: "Sign in",
};

const LINK_CLASS = "text-foreground underline underline-offset-4";

export default function SignInPage() {
  if (!shopConfig.auth.isEnabled) notFound();

  return (
    <Page>
      <Container className="grid max-w-md gap-10">
        <div className="grid gap-2.5">
          <h1 className="text-3xl md:text-4xl">Sign in</h1>
          <p className="text-muted-foreground text-sm">
            See your orders and saved addresses, and check out faster.
          </p>
        </div>
        <SignInForm
          fields={[
            { autoComplete: "email", label: "Email", name: "email", type: "email" },
            {
              autoComplete: "current-password",
              label: "Password",
              name: "password",
              type: "password",
            },
          ]}
          pendingLabel="Signing in..."
          submitLabel="Sign in"
        />
        <p className="text-muted-foreground text-sm">
          New here?{" "}
          <Suspense
            fallback={
              <Link className={LINK_CLASS} href={REGISTER_PATH}>
                Create an account
              </Link>
            }
          >
            <ReturnPathLink className={LINK_CLASS} href={REGISTER_PATH}>
              Create an account
            </ReturnPathLink>
          </Suspense>
        </p>
      </Container>
    </Page>
  );
}
