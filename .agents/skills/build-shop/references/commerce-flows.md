# Commerce Flows

Verify commerce outcomes without prescribing visual composition. Adapt the presentation freely while preserving the applicable behaviors below.

## Reference implementation

- Route docs: [route reference](https://demo-sfcc-shop-docs.vercel.zone/docs/reference/routes)
- Cart docs: [cart anatomy](https://demo-sfcc-shop-docs.vercel.zone/docs/anatomy/cart)
- Product and PLP docs: [PDP anatomy](https://demo-sfcc-shop-docs.vercel.zone/docs/anatomy/pages/pdp), [PLP anatomy](https://demo-sfcc-shop-docs.vercel.zone/docs/anatomy/pages/plp)
- Source paths to inspect by flow: `app/`, `components/product-detail/`, `components/collections/`, `components/cart/`, `components/checkout/`, `lib/sfcc/operations/`, `lib/cart/`, `lib/checkout/`

## Discovery

- Show price and currency consistently across navigation, listings, search, PDP, and cart.
- Preserve product and collection URLs through sorting, pagination, and back/forward navigation.
- Keep useful content visible while request-dependent results transition.
- Provide intentional empty, missing-image, unavailable-product, and transport-error states.
- Ensure product links, sorting, pagination, and search remain keyboard operable with visible focus.

## Product selection

- Resolve default and URL-selected options consistently.
- Update selected state, media, price, compare-at price, availability, and variant ID from the same effective variant.
- Prevent purchase when the selection is incomplete or unavailable, and explain why without relying on color alone.
- Keep option changes responsive; do not block stable product content.
- Preserve shareable selection URLs and back/forward behavior.

## Cart and checkout

- Create a basket when none exists and persist its identifier using the existing cart cookie path in `/api/cart`.
- Apply each optimistic intent exactly once, then reconcile errors and the confirmed cart without quantity flashes or reversions.
- Preserve line identity, totals, currency, and the checkout URL.
- Keep the checkout link usable without requiring unrelated client state to finish hydrating.
- Show checkout validation errors at the relevant field, and the storefront's own message, chosen by the `type` of SFCC's problem, when the order cannot be placed.
- Show an order only to the shopper who placed it.

## Content lifecycle

- Preserve cache tags for public catalog data. SFCC sends the storefront no change notification: cached data refreshes through `POST /api/revalidate` with the `products`, `collections`, or `products-index` tag, or on redeploy.
- Never share cart, shopper token, or order data through public caches.
- Confirm a catalog change moves through revalidation to the intended shell or runtime result without mixed stale and fresh copies.

## Required end-to-end checks

Run the flows affected by the change:

1. Browse or search, sort, open a product, and use back navigation.
2. Select a variant, add it to an empty cart, add the same variant again, change quantity, remove it, and open checkout. Counts must move monotonically to the confirmed result without double-application or reversion.
3. Check out with invalid and valid details, and open the confirmation page.
4. Exercise sold-out, incomplete-selection, missing-media, empty-result, empty-cart, and API-failure states.
5. Refresh after cart creation and confirm state persists and reconciles.
6. Verify keyboard navigation, focus restoration for overlays, announcements for asynchronous outcomes, and mobile interaction.
