# Cart Provider and Bootstrap Contract

Use this contract when changing cart bootstrap, badges, overlays, cart pages, forms, or assistant mutations. The storefront's own client store in `lib/cart/` owns cart state and reconciliation, over SFCC baskets.

## Reference implementation

- Provider: `components/cart/context.tsx`
- Server seed: `lib/cart/server.ts`
- Cart route: `app/api/cart/route.ts`
- Protocol: `lib/cart/protocol.ts`
- Cart cookie: `lib/cart/cookie.ts`
- Basket changes: `lib/cart/mutate.ts`, `lib/sfcc/operations/baskets/server.ts`
- Basket to cart: `lib/cart/basket.ts`, `lib/sfcc/transforms/cart/index.ts`
- Cart and state types: `lib/cart/types.ts`
- Client store and hooks: `lib/cart/store.ts`, `lib/cart/client.tsx`
- Line controls: `components/cart/line-item.tsx`
- Root bootstrap: `app/layout.tsx`
- Cart page: `app/cart/page.tsx`, `components/cart/cart-page.tsx`
- Assistant synchronization: `components/agent/cart-bridge.tsx`, `agent/lib/cart.ts`
- Docs: [cart anatomy](https://demo-sfcc-shop-docs.vercel.zone/docs/anatomy/cart)

## Ownership

Use `CartProvider`, `useCart`, `useSuspenseCart`, `useCartActions`, and `useCheckout` from `lib/cart/client.tsx` for cart state, pending changes, errors, and reconciliation. Do not add a parallel reducer, a second confirmed-cart store, or a server-to-client hydration effect. The template's drawer context owns only overlay visibility.

The store in `lib/cart/store.ts` keeps the server's last answer and a queue of changes still waiting. The cart it shows is that answer with the waiting changes applied on top, so a refused or failed change drops out without rollback code. Changes are sent one at a time, in order; quick repeated quantity changes to one line collapse into the last one.

`useCart(selector)` reads `CartState`: `cart`, `loading`, `revalidating`, `pending` (`lines`, `coupons`, `totals`), and `errors` (`cart`, `coupons`, `lines`, `networkAt`). `useCartActions()` returns `addItem`, `setLineQuantity`, `removeLine`, `applyCoupon`, `removeCoupon`, and `refresh`; each change resolves to `{ ok: true }` or `{ ok: false, errors }`. Pass `addItem` a `preview` of the line so it shows before the server answers.

The cart is defined in SFCC terms in `lib/cart/types.ts`: the basket ID, lines with their basket item ID, product ID, option values, image, unit price, list price, and totals, coupons, subtotal, total, and currency. `transformSfccBasket` builds it from a basket and the products its lines name. IDs are SFCC's own and are never wrapped. Generic `ui/` primitives still receive primitive presentation props.

The `sfcc_basket` cookie holds the basket ID: `Path=/`, `HttpOnly`, `SameSite=Lax`, and `Secure` in production. Read and write it only through `lib/cart/cookie.ts`.

## Bootstrap and live reads

1. Start the request-memoized `seedCartData()` in the root layout and pass its promise as `CartProvider` initial data without awaiting it in the shell.
2. Resolve cart-dependent UI under narrow Suspense boundaries with the typed `useSuspenseCart` hook. Keep navigation and static headings outside those boundaries.
3. Read the provider's live cart in the cart page and overlay leaves so empty/populated transitions follow mutations without a route refresh.
4. Preserve the store's bootstrap-versus-mutation ordering. Do not publish a second server seed into an initialized provider.

Without a cart cookie, `seedCartData()` answers an empty cart without calling SFCC. Cart cache and invalidation: `AGENTS.md` invariant 2, and the cache-role table in `rendering-architecture.md`.

## Mutations

The store calls `/api/cart`. `GET` answers `{ cart }`. `POST` takes one change as JSON, validated by `cartActionSchema` in `lib/cart/protocol.ts`:

- `{ "action": "add", "items": [{ "productId", "quantity" }] }`
- `{ "action": "update", "lines": [{ "lineId", "quantity", "productId"? }] }`; a quantity of 0 removes the line, and a `productId` swaps its variant
- `{ "action": "remove", "lineIds": [...] }`
- `{ "action": "applyCoupon", "code" }` and `{ "action": "removeCoupon", "code" }`

The route gets the shopper, or creates a guest, with `getShopperSession`, creates a basket when the cookie names none, applies the change with `applyCartAction`, and answers `{ cart, errors }`: the cart after the change and why any part of it was refused. A malformed request is a 400 with `{ error }`. The change goes to the basket the cookie names without reading it first. Only when SFCC answers 404 does the route read the shopper's baskets: an add then goes to the basket the shopper already has or a new one, and any other change returns an empty cart and clears the cart cookie. The response sets the cart cookie and the shopper token cookies.

`toCart` in `lib/cart/basket.ts` builds the cart from a basket and one `fetchSfccLineProducts` read for all of its lines (Shopper Products `ids`, 24 per request), in the basket's currency. Prices and totals are the basket's; the products supply images, option labels, and the list price. Do not read a product per line.

The checkout button takes no request: `useCheckout` enables it once every change is confirmed and then navigates to `/checkout`, which reads the basket itself.

`applyCartAction` supports add, update, remove, and coupon codes. A basket line cannot change its product, so a variant change adds the new variant and then removes the old line. A coupon SFCC refuses comes back as an error and the cart is unchanged; a coupon SFCC accepts that discounts nothing stays on the cart and comes back with the `coupon_not_applicable` error.

An error is `{ code, message }`. The code is a `CartErrorCode` from `lib/cart/types.ts`, which `lib/sfcc/transforms/cart-error/index.ts` derives from the `type` of SFCC's problem document or from a coupon item's `statusCode`. Components show `cartErrorMessage(code)` from `lib/cart/index.ts`, which reads a code it does not know as a general refusal; a localized installation shows its catalog's message for the code instead. `message` is the same reason in English for logs and Shop Agent. Never render it, or SFCC's `detail`, which is English for developers in every locale.

Eve tools call `applyCartAction` through `agent/lib/cart.ts`. Prepare the cookie-bound cart at `/api/agent/session` before sending; the cart ID and shopper token reach tools through channel auth, and model arguments must not choose them. Refresh the store when turns settle and after fresh confirmed mutations during streaming. Open the drawer only for fresh mutations after successful reconciliation. Keep checkout and new messages blocked until the turn settles and the cart is confirmed. Restored results must not replay writes or reopen the drawer. Do not automatically retry uncertain writes.

Keep SFCC authoritative for inventory, totals, and line prices. Use the store's pending/error state rather than locally reconstructing a confirmed cart. Keep checkout unavailable while cart changes are pending.

## Acceptance checks

These are behavioral requirements for the store:

1. Empty cart, add one: `0 → 1`, never `0 → 1 → 2 → 1`.
2. Existing quantity one, add one: `1 → 2` with no reversion.
3. Add during delayed bootstrap; the late seed must not overwrite the mutation.
4. Rapid same-variant adds converge on the requested quantity.
5. Repeated line changes and out-of-order responses do not restore older intent.
6. Changes to different lines preserve both outcomes.
7. Failed add, update, and remove operations restore confirmed state and show the relevant error.
8. First-cart creation persists across navigation and reload through the browser cookie.
9. Cart page, badge, overlay, and assistant converge on the same state, including empty/populated transitions.
10. A cart cookie whose basket is gone shows an empty cart, and the next add goes to the shopper's open basket if they have one and to a new basket otherwise.

Run focused automated checks and browser checks against the commerce backend appropriate to the change. Report unavailable live flows explicitly; mocks and typechecks are not end-to-end proof.
