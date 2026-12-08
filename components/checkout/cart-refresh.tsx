"use client";

import { useEffect } from "react";

import { useCartActions } from "@/lib/cart/client";

// The browser reaches the confirmation without loading a new document, so the cart the header holds is read again: the order emptied it.
export function CartRefresh() {
  const { refresh } = useCartActions();
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return null;
}
