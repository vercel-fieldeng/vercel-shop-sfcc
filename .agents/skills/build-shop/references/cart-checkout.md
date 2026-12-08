# Cart and Checkout Route Architecture

## Reference implementation

- Docs: [cart anatomy](https://demo-sfcc-shop-docs.vercel.zone/docs/anatomy/cart), [SFCC integration](https://demo-sfcc-shop-docs.vercel.zone/docs/sfcc)
- Cart route and components: `app/cart/page.tsx`, `components/cart/`
- Cart data and mutations: `app/api/cart/route.ts`, `lib/cart/`, `lib/sfcc/operations/baskets/server.ts`, `lib/sfcc/transforms/cart/index.ts`
- Checkout routes and components: `app/checkout/page.tsx`, `app/checkout/confirmation/[orderNo]/page.tsx`, `components/checkout/`
- Checkout data and the order action: `lib/checkout/{server,action,types}.ts`
- Shopper session: `lib/sfcc/shopper/server.ts`

## Never share personalized data

Cart, checkout, and order data depend on the cart cookie and the shopper's token. Do not put their responses in public `"use cache"` or `"use cache: remote"` entries. Cart reads, mutations, and reconciliation follow `AGENTS.md` invariant 2 and `cart-provider.md`.

A basket and an order answer only to the shopper who owns them: a guest, or a signed-in customer. Read the shopper with `getShopperSession` and pass its `accessToken` to every basket and order operation. Rendering cannot set cookies: `proxy.ts` renews an expired token before the page renders, Route Handlers write the `sfcc_at` and `sfcc_rt` cookies from `session.setCookies`, and the sign-in actions write them from `session.cookies`.

Signing in transfers what the guest added into the basket saved on the customer's account, or restores that basket when the guest added nothing, and repoints the `sfcc_basket` cookie, and signing out removes the token and cart cookies, so both end in a full navigation that starts the cart store again. `placeOrderAction` deletes the `sfcc_basket` cookie once SFCC has the order and then calls `redirect()` to the confirmation. Changing a cookie makes an action's response render a page again, and the redirect makes that page the confirmation; returning a result instead would render checkout again without a basket. The confirmation renders `CartRefresh`, which reads the now-empty cart into the store.

Checkout for a signed-in customer starts from `getCheckoutPrefill`, and SFCC attaches the order to the customer, which lists it under `/account/orders`.

## Shared shell

- Keep navigation, page headings, and stable layout outside personalized boundaries.
- Reserve the cart badge, cart totals, and form areas so session data does not shift surrounding UI.
- Keep the cart bootstrap boundary narrow. It must not block the whole root layout.
- Use explicit, useful fallbacks for the cart and checkout pages. Their geometry and language should match the resolved experience.

## Client boundaries

- Keep cart rows and order lines server-rendered where possible.
- Isolate quantity controls, the checkout form, and dialogs into client leaves.
- Do not send shopper tokens to client components.
- Lazy-load closed cart overlays and other non-critical modal content when doing so does not break optimistic state synchronization.

## Checkout

`getCheckoutData()` returns the basket's lines, its subtotal before discounts, one discount per coupon code, the total after discounts, and shipping methods, or `undefined` when there is nothing to check out. `placeOrderAction` parses the form with `zod`, then `placeOrder` sets the customer email, shipping and billing address, shipping method, and payment instrument on the basket and creates the order. No payment is taken: the action sends only the last four digits of the card number. The confirmation page reads the order with `getOrderSummary`, which returns it only to the shopper who placed it.

The action leaves the cart cookie in place after an order. It then names a basket that no longer exists, which reads as an empty cart until the next add replaces it.

Discount codes are SFCC coupons. `applyCartAction` adds and removes them through `setBasketCoupons` in `lib/sfcc/operations/coupons/server.ts`, and a code SFCC refuses comes back as a cart error whose code names the reason (`coupon_invalid`, `coupon_already_applied`, `coupon_expired`, `coupon_limit_reached`), so the discount form shows its message for that code. `transformSfccBasket` lists each coupon in `coupons`, `applied` only when its status is `applied` or `adhoc`, with the `label` SFCC gives the discount in the request's locale; a valid code that discounts nothing in the basket stays listed as not applicable and comes back with `coupon_not_applicable`. A line's `subtotalAmount` is before discounts and its `totalAmount` after its own discounts and its share of the order's; the cart's `totalAmount` is SFCC's `productTotal`. The checkout summary and the order confirmation list each code's discount from `summarizeSfccDiscounts` in `lib/sfcc/transforms/discounts/index.ts`.

## Mutations and transitions

- Keep the confirmed cart separate from pending client intents. Derive the displayed cart from both instead of destructively editing the confirmed cart.
- Reconcile a successful mutation response and its acknowledged intent exactly once. Never replay the same optimistic delta over the returned cart.
- Ignore stale bootstrap data and out-of-order mutation responses.
- Disable only the control affected by a mutation when concurrent actions remain safe.
- Keep stable row keys and dimensions so quantity updates do not recreate the whole list.
- Reconcile errors visibly and restore the last confirmed state.

Verify empty and populated carts, first cart creation, refresh with an existing cart cookie, a cart cookie whose basket is gone, mutation failure, checkout validation errors, a placed order, and the confirmation page opened by another shopper.
