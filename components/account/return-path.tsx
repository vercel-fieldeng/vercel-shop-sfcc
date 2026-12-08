"use client";

import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import { Link } from "@/components/ui/link";

// Both read `?next=` in the browser, so the sign-in and create-account pages stay static. Wrap each in Suspense.

export function ReturnPathField() {
  return <input name="next" type="hidden" value={useSearchParams().get("next") ?? ""} />;
}

export function ReturnPathLink({
  children,
  className,
  href,
}: {
  children: ReactNode;
  className?: string;
  href: string;
}) {
  const next = useSearchParams().get("next");
  return (
    <Link className={className} href={next ? `${href}?next=${encodeURIComponent(next)}` : href}>
      {children}
    </Link>
  );
}
