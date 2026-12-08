import { CART_API_PATH, cartError } from "@/lib/cart";
import type {
  CartAction,
  CartFailureResponse,
  CartGetResponse,
  CartMutationResponse,
} from "@/lib/cart/protocol";
import type {
  Cart,
  CartActions,
  CartError,
  CartErrors,
  CartLine,
  CartLinePreview,
  CartMutationResult,
  CartSeedData,
  CartState,
} from "@/lib/cart/types";
import type { Money } from "@/lib/money/types";

const PENDING_LINE_PREFIX = "pending:";

const NETWORK_ERROR: CartError = cartError("network");

/** A line the server has not confirmed yet; it cannot be changed until it is. */
export function isPendingLine(lineId: string): boolean {
  return lineId.startsWith(PENDING_LINE_PREFIX);
}

function money(amount: number, currencyCode: string): Money {
  return { amount: amount.toFixed(2), currencyCode };
}

export function emptyCart(currencyCode = ""): Cart {
  return {
    coupons: [],
    currencyCode,
    id: "",
    lines: [],
    subtotal: money(0, currencyCode),
    total: money(0, currencyCode),
    totalQuantity: 0,
  };
}

const NO_ERRORS: CartErrors = { cart: [], coupons: [], lines: new Map(), networkAt: null };

const INITIAL_STATE: CartState = {
  cart: emptyCart(),
  errors: NO_ERRORS,
  loading: true,
  pending: { coupons: new Set(), lines: new Set(), totals: false },
  revalidating: false,
};

/** The state a seed produces before any change, for rendering ahead of the store. */
export function toSeededState(seed: CartSeedData): CartState {
  return { ...INITIAL_STATE, cart: seed.cart ?? emptyCart(), loading: false };
}

function withQuantity(line: CartLine, quantity: number): CartLine {
  const unit = Number(line.unitPrice.amount);
  const currencyCode = line.unitPrice.currencyCode;
  return {
    ...line,
    quantity,
    subtotal: money(unit * quantity, currencyCode),
    total: money(unit * quantity, currencyCode),
  };
}

function withLines(cart: Cart, lines: CartLine[]): Cart {
  return {
    ...cart,
    lines,
    totalQuantity: lines.reduce((sum, line) => sum + line.quantity, 0),
  };
}

// A change waiting for the server: what to send, how the cart looks meanwhile, and what it touches.
interface PendingChange {
  action: CartAction;
  apply: (cart: Cart) => Cart;
  coupon?: string;
  /** Where a refusal is reported. */
  errorTarget: "cart" | "coupons" | { lineId: string };
  id: number;
  lineId?: string;
  resolve: (result: CartMutationResult) => void;
  started: boolean;
}

export interface CartStore extends CartActions {
  getServerSnapshot: () => CartState;
  getSnapshot: () => CartState;
  /** Gives the store the cart the page was rendered with. Only the first seed counts. */
  seed: (seed: Promise<CartSeedData>) => void;
  subscribe: (listener: () => void) => () => void;
}

// The cart's client state. Changes show at once and are sent one at a time, in order; the cart shown is always the server's last answer with the changes still waiting applied on top, so a refused change simply drops out.
export function createCartStore(): CartStore {
  let serverCart = emptyCart();
  let loading = true;
  let revalidating = false;
  let errors = NO_ERRORS;
  let queue: PendingChange[] = [];
  let draining: Promise<void> | null = null;
  let seeded: Promise<void> | null = null;
  let nextId = 1;
  let state = INITIAL_STATE;
  const listeners = new Set<() => void>();

  function publish() {
    const cart = queue.reduce((current, change) => change.apply(current), serverCart);
    state = {
      cart,
      errors,
      loading,
      pending: {
        coupons: new Set(queue.flatMap((change) => (change.coupon ? [change.coupon] : []))),
        lines: new Set(queue.flatMap((change) => (change.lineId ? [change.lineId] : []))),
        totals: queue.length > 0,
      },
      revalidating,
    };
    for (const listener of listeners) listener();
  }

  function reportErrors(change: PendingChange, refused: CartError[], network: boolean) {
    const target = change.errorTarget;
    const lines = new Map(errors.lines);
    if (typeof target === "object") lines.set(target.lineId, refused);
    errors = {
      cart: target === "cart" ? refused : errors.cart,
      coupons: target === "coupons" ? refused : errors.coupons,
      lines,
      networkAt: network ? Date.now() : errors.networkAt,
    };
  }

  // A new change clears what the last one of its kind reported.
  function clearErrors(change: PendingChange) {
    const target = change.errorTarget;
    const lines = new Map(errors.lines);
    if (typeof target === "object") lines.delete(target.lineId);
    errors = {
      cart: [],
      coupons: target === "coupons" ? [] : errors.coupons,
      lines,
      networkAt: errors.networkAt,
    };
  }

  async function send(change: PendingChange): Promise<CartMutationResult> {
    let response: Response;
    try {
      response = await fetch(CART_API_PATH, {
        body: JSON.stringify(change.action),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
    } catch {
      reportErrors(change, [], true);
      return { errors: [NETWORK_ERROR], ok: false };
    }

    if (!response.ok) {
      const body: Partial<CartFailureResponse> = await response.json().catch(() => ({}));
      const error = body.error ?? NETWORK_ERROR;
      // A malformed or impossible request is the shopper's to read; a failing server is a notification.
      if (response.status >= 500) reportErrors(change, [], true);
      else reportErrors(change, [error], false);
      return { errors: [error], ok: false };
    }

    const body: CartMutationResponse = await response.json();
    serverCart = body.cart ?? emptyCart(serverCart.currencyCode);
    if (body.errors.length > 0) {
      reportErrors(change, body.errors, false);
      return { errors: body.errors, ok: false };
    }
    return { ok: true };
  }

  async function read(): Promise<void> {
    try {
      const response = await fetch(CART_API_PATH, { credentials: "same-origin" });
      if (!response.ok) throw new Error(`Cart read failed: ${response.status}`);
      const body: CartGetResponse = await response.json();
      serverCart = body.cart ?? emptyCart(serverCart.currencyCode);
    } catch {
      errors = { ...errors, networkAt: Date.now() };
    }
  }

  async function sendQueue() {
    await seeded;
    let unanswered = false;
    while (queue.length > 0) {
      const change = queue[0]!;
      change.started = true;
      const networkBefore = errors.networkAt;
      const result = await send(change);
      if (errors.networkAt !== networkBefore) unanswered = true;
      queue = queue.slice(1);
      publish();
      change.resolve(result);
    }
    // A request that got no answer may still have changed the basket, so the cart is read again.
    if (unanswered) {
      revalidating = true;
      publish();
      await read();
      revalidating = false;
      publish();
    }
  }

  function drain() {
    if (draining) return;
    draining = sendQueue().finally(() => {
      draining = null;
      if (queue.length > 0) drain();
    });
  }

  // Resolves once no change is being sent or waiting to be.
  async function whenIdle(): Promise<void> {
    if (!draining) return;
    await draining;
    return whenIdle();
  }

  function enqueue(
    change: Omit<PendingChange, "id" | "resolve" | "started">,
  ): Promise<CartMutationResult> {
    return new Promise((resolve) => {
      const entry: PendingChange = { ...change, id: nextId++, resolve, started: false };
      clearErrors(entry);
      queue = [...queue, entry];
      publish();
      drain();
    });
  }

  function addItem({
    preview,
    productId,
    quantity,
  }: {
    preview?: CartLinePreview;
    productId: string;
    quantity: number;
  }): Promise<CartMutationResult> {
    const existing = state.cart.lines.find((line) => line.productId === productId);
    const pendingId = `${PENDING_LINE_PREFIX}${nextId}`;
    return enqueue({
      action: { action: "add", items: [{ productId, quantity }] },
      apply: (cart) => {
        const current = cart.lines.find((line) => line.productId === productId);
        if (current) {
          return withLines(
            cart,
            cart.lines.map((line) =>
              line === current ? withQuantity(line, line.quantity + quantity) : line,
            ),
          );
        }
        if (!preview) return cart;
        const { currencyCode } = preview.unitPrice;
        const line: CartLine = withQuantity(
          {
            id: pendingId,
            image: preview.image,
            listPrice: preview.listPrice ?? null,
            options: preview.options,
            productHandle: preview.productHandle,
            productId,
            quantity,
            selection: preview.selection,
            subtotal: money(0, currencyCode),
            title: preview.title,
            total: money(0, currencyCode),
            unitPrice: preview.unitPrice,
          },
          quantity,
        );
        return withLines(cart.currencyCode ? cart : { ...cart, currencyCode }, [
          ...cart.lines,
          line,
        ]);
      },
      errorTarget: "cart",
      lineId: existing?.id ?? pendingId,
    });
  }

  function setLineQuantity(lineId: string, quantity: number): Promise<CartMutationResult> {
    const apply = (cart: Cart) =>
      withLines(
        cart,
        quantity === 0
          ? cart.lines.filter((line) => line.id !== lineId)
          : cart.lines.map((line) => (line.id === lineId ? withQuantity(line, quantity) : line)),
      );
    const action: CartAction =
      quantity === 0
        ? { action: "remove", lineIds: [lineId] }
        : { action: "update", lines: [{ lineId, quantity }] };

    // Quick repeated presses on one line collapse into the last quantity instead of a request each.
    const waiting = queue.find(
      (change) =>
        !change.started &&
        change.lineId === lineId &&
        (change.action.action === "update" || change.action.action === "remove"),
    );
    if (waiting) {
      const superseded = waiting.resolve;
      return new Promise((resolve) => {
        waiting.action = action;
        waiting.apply = apply;
        waiting.resolve = (result) => {
          superseded(result);
          resolve(result);
        };
        publish();
      });
    }
    return enqueue({ action, apply, errorTarget: { lineId }, lineId });
  }

  function applyCoupon(code: string): Promise<CartMutationResult> {
    const normalized = code.trim().toUpperCase();
    return enqueue({
      action: { action: "applyCoupon", code: normalized },
      // Whether the code discounts anything is the server's to say, so it shows as applied until then.
      apply: (cart) =>
        cart.coupons.some((coupon) => coupon.code.toUpperCase() === normalized)
          ? cart
          : {
              ...cart,
              coupons: [...cart.coupons, { applied: true, code: normalized, label: null }],
            },
      coupon: normalized,
      errorTarget: "coupons",
    });
  }

  function removeCoupon(code: string): Promise<CartMutationResult> {
    const normalized = code.trim().toUpperCase();
    return enqueue({
      action: { action: "removeCoupon", code: normalized },
      apply: (cart) => ({
        ...cart,
        coupons: cart.coupons.filter((coupon) => coupon.code.toUpperCase() !== normalized),
      }),
      coupon: normalized,
      errorTarget: "coupons",
    });
  }

  async function refresh(): Promise<void> {
    await seeded;
    revalidating = true;
    publish();
    // Changes still waiting are sent first, so the read is not answered with a cart they are about to replace.
    await whenIdle();
    await read();
    revalidating = false;
    publish();
  }

  function seed(promise: Promise<CartSeedData>) {
    if (seeded) return;
    seeded = promise.then(
      ({ cart }) => {
        serverCart = cart ?? emptyCart();
        loading = false;
        publish();
      },
      // The cart could not be read for this page; the store starts empty and the next change or refresh reads it again.
      () => {
        loading = false;
        publish();
      },
    );
  }

  return {
    addItem,
    applyCoupon,
    getServerSnapshot: () => INITIAL_STATE,
    getSnapshot: () => state,
    refresh,
    removeCoupon,
    removeLine: (lineId) => setLineQuantity(lineId, 0),
    seed,
    setLineQuantity,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
