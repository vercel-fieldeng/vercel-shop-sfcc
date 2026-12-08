"use client";

import {
  createContext,
  type ReactNode,
  use,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

import { useAgentCartPending } from "@/lib/agent/cart/client";
import { CHECKOUT_PATH } from "@/lib/cart";
import { type CartStore, createCartStore, toSeededState } from "@/lib/cart/store";
import type { CartActions, CartSeedData, CartState } from "@/lib/cart/types";

interface CartContextValue {
  seed: Promise<CartSeedData>;
  store: CartStore;
}

const CartContext = createContext<CartContextValue | null>(null);

function useCartContext(): CartContextValue {
  const context = useContext(CartContext);
  if (!context) throw new Error("Cart hooks must be used within CartProvider");
  return context;
}

interface CartProviderProps {
  children: ReactNode;
  /** The shopper's cart as the server read it for this page. A promise, so the shell never waits for it. */
  initialData: Promise<CartSeedData>;
}

export function CartProvider({ children, initialData }: CartProviderProps) {
  const [store] = useState(createCartStore);
  useEffect(() => {
    store.seed(initialData);
  }, [initialData, store]);
  const value = useMemo(() => ({ seed: initialData, store }), [initialData, store]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

// Reads a slice of the cart state. Until the seeded cart arrives the state is `loading` with an empty cart, so nothing here suspends.
export function useCart<T>(selector: (state: CartState) => T): T {
  const { store } = useCartContext();
  return selector(
    useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot),
  );
}

// Like `useCart`, but suspends until the seeded cart arrives, so the server streams the cart's markup and the first client render matches it.
export function useSuspenseCart<T>(selector: (state: CartState) => T): T {
  const { seed, store } = useCartContext();
  const seedData = use(seed);
  const seededState = useMemo(() => toSeededState(seedData), [seedData]);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  return selector(state.loading ? seededState : state);
}

export function useCartActions(): CartActions {
  const { store } = useCartContext();
  return store;
}

export function useCheckout() {
  const agentPending = useAgentCartPending();
  const { cart, loading, pending, revalidating } = useCart((state) => state);
  const isUpdatingCart = agentPending || loading || revalidating || pending.totals;
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const isCheckoutDisabled = isUpdatingCart || isCheckingOut || cart.lines.length === 0;

  // Going back from checkout can restore this page as it was left, with the button still busy.
  useEffect(() => {
    const resetCheckout = () => setIsCheckingOut(false);
    window.addEventListener("pageshow", resetCheckout);
    return () => window.removeEventListener("pageshow", resetCheckout);
  }, []);

  // The button is enabled only once every cart change is confirmed, and the checkout page reads the basket itself, so leaving for it takes no request.
  function handleCheckout() {
    if (isCheckoutDisabled) return;
    setIsCheckingOut(true);
    window.location.href = CHECKOUT_PATH;
  }

  return {
    handleCheckout,
    isCheckingOut,
    isCheckoutDisabled,
    isUpdatingCart,
  };
}
