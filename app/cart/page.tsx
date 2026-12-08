import type { Metadata } from "next";
import { Suspense } from "react";

import { CartPageContent, CartPageSkeleton } from "@/components/cart/cart-page";

export async function generateMetadata(): Promise<Metadata> {
  return {
    robots: {
      follow: false,
      index: false,
    },
    title: "Cart",
  };
}

export default function CartPage() {
  return (
    <Suspense fallback={<CartPageSkeleton />}>
      <CartPageContent />
    </Suspense>
  );
}
