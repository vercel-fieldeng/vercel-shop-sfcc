import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { Container } from "@/components/ui/container";
import { Link } from "@/components/ui/link";
import { Page } from "@/components/ui/page";
import { isUcpEnabled, UCP_HANDOFF_PATH } from "@/lib/ucp";
import { getHandoffPrompt } from "@/lib/ucp/handoff/server";

export const metadata: Metadata = {
  referrer: "no-referrer",
  robots: { follow: false, index: false },
  title: "Open your assistant's cart",
};

// Where a link from an assistant lands when the browser's cart already holds other items, or when the link no longer works. The link's token is in a cookie, never in this page's URL.
export default function HandoffPage() {
  if (!isUcpEnabled()) notFound();
  return (
    <Page>
      <Container className="grid max-w-xl gap-6">
        <Suspense fallback={<p className="text-muted-foreground text-sm">Checking your link…</p>}>
          <HandoffPrompt />
        </Suspense>
      </Container>
    </Page>
  );
}

async function HandoffPrompt() {
  // The link's expiry is checked against the clock, which only a request has.
  await connection();
  const prompt = getHandoffPrompt((await headers()).get("cookie"));

  if (prompt === "expired") {
    return (
      <>
        <h1 className="text-3xl md:text-4xl">This link has expired</h1>
        <p className="text-muted-foreground text-sm">
          A checkout link from an assistant works for 15 minutes, and stops working once the
          assistant cancels its cart. Ask your assistant for a new link. Nothing in this browser was
          changed.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button render={<Link href="/cart" />}>View your cart</Button>
          <Button render={<Link href="/collections/all" />} variant="outline">
            Continue shopping
          </Button>
        </div>
      </>
    );
  }

  return (
    <>
      <h1 className="text-3xl md:text-4xl">Open the cart your assistant built?</h1>
      <p className="text-muted-foreground text-sm">This replaces your current cart.</p>
      <form action={UCP_HANDOFF_PATH} className="flex flex-wrap gap-3" method="post">
        <Button name="decision" type="submit" value="open">
          Open the assistant's cart
        </Button>
        <Button name="decision" type="submit" value="keep" variant="outline">
          Keep my cart
        </Button>
      </form>
    </>
  );
}
