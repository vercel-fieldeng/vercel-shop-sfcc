---
name: build-shop
description: Build or adapt Vercel Shop storefront routes on Salesforce Commerce Cloud. Use for route-level data, rendering, caching, streaming, prefetch, navigation, cart and checkout work, and storefront reviews or audits. Feature setup belongs to the `enable-analytics` and `enable-i18n` skills.
---

# Build with Vercel Shop

Build the shop around commerce truth first: what product or collection is being shown, what the customer has selected, what can be bought now, what price is authoritative, and what state belongs in the URL, Salesforce Commerce Cloud (SFCC), the server cache, or the browser. Use the template as the reference implementation, but adapt the behavior to the current storefront instead of copying files blindly.

## Ground the work in source

1. Read the project's `AGENTS.md` for ownership, invariants, `lib/` layout, import boundaries, and code style. Then read the target route, its view contract, and every operation it calls.
2. Inspect the source:
   - Route and layout shell: `app/layout.tsx`, `app/page.tsx`
   - SFCC boundary: `lib/sfcc/client/server.ts`, `lib/sfcc/shopper/server.ts`, `lib/sfcc/operations/`, `lib/sfcc/transforms/`, `lib/sfcc/types.ts`, `lib/product/types.ts`
   - Next.js cache boundary: the cached `get*` wrappers in `lib/<domain>/server.ts` around the uncached `fetch*` operations
   - Shared layout primitives: `components/ui/container.tsx`, `components/ui/page.tsx`, `components/ui/sections.tsx`
3. Read the installed Next.js documentation under `node_modules/next/dist/docs/` for any API being changed; this template may use newer Cache Components and prefetch behavior than model knowledge. [llms.txt](https://demo-sfcc-shop-docs.vercel.zone/llms.txt) indexes the route, SFCC, and API boundary docs.
4. Preserve existing cache directives, promises, invalidation tags, redirects, metadata, and `notFound()` behavior unless the task explicitly changes the domain behavior.

## What is available

The storefront serves products, collections, search, sorting, filters, a cart with discount codes, checkout, order confirmation, customer accounts, related products, policies, and content pages. Policies and pages are content assets in the `policies` and `pages` folders of the SFCC content library, read in `lib/sfcc/operations/content/server.ts`. Build a feature the storefront lacks as new SFCC operations.

Customer accounts are SFCC registered customers: `/account/sign-in`, `/account/register`, and the pages under `app/account/(authenticated)/` for the profile, password, addresses, and orders. Actions in `lib/customer/action.ts` sign in through SLAS server-side and change the customer record; `lib/customer/server.ts` reads it per request. An account page sits inside `Suspense` and calls a `get*` from `lib/customer/server.ts`, which redirects a signed-out visitor to sign-in. Password reset emails and saved payment methods are not available.

## SFCC and client state ownership

SFCC owns commerce data. `lib/sfcc/client/server.ts` calls the Shopper APIs two ways: `sfccScapiFetch` reads the catalog, product recommendations, and content assets with a guest token shared by the instance, and `sfccShopperFetch` reads and writes one shopper's baskets, orders, and customer record with that shopper's token. Operations return SFCC response types from `lib/sfcc/types.ts`, and transforms in `lib/sfcc/transforms/` turn them into the domain types pages render.

Client state is the storefront's own: the cart store in `lib/cart/`, the variant picker in `lib/product/`, and browse URL state in `lib/collections/`. Use these rather than adding a second cart or browse state, and do not add a commerce vendor's client SDK or script. The cart is defined in SFCC terms in `lib/cart/types.ts`, and `lib/sfcc/transforms/cart/index.ts` builds it from a basket.

A product's handle is its SFCC product ID, and a collection's handle is its category ID.

## Copy and locale defaults

Copy is inline and server-first, with reusable content functions in `lib/content/index.ts`. `shopConfig.localization` sets `{ country: "US", language: "EN", locale: "en-US" }`: `locale` formats output, and the currency shown comes from SFCC responses. A market that shops in another currency names it in `localization.currencies`, keyed by country; `getMarketCurrency` adds it to catalog requests and new baskets, and with none set SFCC answers in the site's default currency. Use `enable-i18n` for copy or routing; preserve an upgraded installation's next-intl catalogs and localized routes.

## Shop Agent boundaries

Shop Agent and BotID are disabled by default; unrelated work must not enable them implicitly.

With `shopConfig.botid.isEnabled`, `isBotRequest` in `lib/botid/server.ts` is the one place a request is checked: sign-in, registration, password change, place order, `POST /api/cart`, and Eve's channel call it, and it answers `false` at once when BotID is off or the server is not on Vercel. The browser attaches the challenge only to the paths in `botIdProtectedRoutes` in `lib/botid/index.ts`, where a Server Action is listed by the page that posts it, so add a path there whenever a new write calls `isBotRequest`, and when a page that hosts one of these actions moves. A refusal returns the failure the form already shows and never says why. Rate limits are Vercel Firewall rules in project settings, not code.

Eve owns `/eve/v1/*`, and Next.js prepares the browser cart through `/api/agent/session`. Tool schemas and execution belong in `agent/tools/`, shared execution helpers in `agent/lib/`, and browser state, presentation helpers, and shared result types in `lib/agent/`. Tools read the catalog through the `fetch*` operations in `lib/sfcc/operations/` and change the cart through `applyCartAction` in `lib/cart/mutate.ts`. Keep Next.js request and cache APIs out of Eve's runtime imports, and preserve the `withEve` deployment and the conditional plugin list passed to `withShopConfig` in `next.config.ts`.

## Agent endpoint boundaries

The Universal Commerce Protocol endpoint for outside agents is disabled by default (`shopConfig.ucp.isEnabled`); unrelated work must not enable it. `app/.well-known/ucp/route.ts` serves the business profile, `app/api/ucp/mcp/route.ts` serves the tools over MCP, and `app/api/ucp/handoff/route.ts` with `app/checkout/handoff/page.tsx` copies an agent's cart into the cart of whoever opens its link, all from `lib/ucp/`. Its catalog and ask tools read; its cart and checkout tools change a basket only through `applyCartAction` in `lib/cart/mutate.ts` and never place an order: every checkout answers `requires_escalation` with a `continue_url`. A cart's or checkout's ID is a sealed token that carries the basket's guest session; only `lib/ucp/seal/server.ts` makes or reads one, with `UCP_CART_SECRET`, and neither an ID nor its contents is logged. That guest session stays on the server: the handoff reads the agent's basket with it and writes the lines and codes into the opener's own basket, so a browser never receives the agent guest's tokens, two browsers never share a session, and nothing but variant IDs, quantities, and codes is copied. A new tool is an entry in `UCP_TOOLS` in `lib/ucp/tools/server.ts` with a `zod` schema that caps every length and count, and its capability an entry in `UCP_CAPABILITIES`; the profile, `tools/list`, and the section in `/llms.txt` follow. The routes are not BotID routes. Only `lib/ucp/negotiation/server.ts` fetches a URL a caller supplies.

## Route the work

Read `references/rendering-architecture.md` before changing cache ownership, data dependencies, Suspense placement, rendering mode, or prefetch behavior; its responsibility and cache-role tables are canonical. Write down the route's five layers from the responsibility table before editing, using commerce nouns for its data and state. Then read only the references that apply:

- Commerce behavior and end-to-end flows: `references/commerce-flows.md`
- Home and marketing routes: `references/home.md`
- Collection and search routes: `references/plp-search.md`
- Product routes: `references/pdp.md`
- Cart and checkout routes: `references/cart-checkout.md`
- Cart provider, bootstrap, optimistic state, and mutations: `references/cart-provider.md`

## Storefront gotchas

- Product selection must round-trip through direct visits, links, refreshes, and client navigation, then drive media, price, availability, add-to-cart payloads, and canonical links.
- Collection/search URLs are the source of truth for browsing. Empty results and back/forward navigation are not optional states.
- Cart UI must keep the confirmed cart separate from pending optimistic intent so concurrent mutations, bootstrap, and errors cannot double-apply or disappear.
- Cart, shopper token, order, and customer data must never leak into shared product, collection, or recommendation caches.
- A cart cookie can name a basket that no longer exists: after an order, after the shopper's refresh token expires, or after the commerce backend resets. Treat it as an empty cart; the next add goes to the basket `ensureBasket` returns, which is the open basket the shopper already has or a new one, because SFCC allows a shopper one open basket.
- Missing images, deleted products, sold-out variants, empty collections, and SFCC failures are normal storefront cases. Represent them deliberately.

## Keep the SFCC boundary explicit

Add an endpoint as a `fetch*` operation in `lib/sfcc/operations/<domain>/server.ts`, type its response in `lib/sfcc/types.ts` from the Salesforce Commerce API reference rather than by guessing fields, and transform it into a domain type in `lib/sfcc/transforms/`. Cache it in a `get*` wrapper in `lib/<domain>/server.ts` only when the data is public.

`sfccScapiFetch` returns `undefined` for a 404, so a missing product or category becomes not found through `notFoundForRequest()`, and its cached read keeps that answer for minutes rather than the month a found record is kept; other failures throw. `sfccShopperFetch` throws `SfccRequestError` with the response status and detail.

Product descriptions are rich text. `lib/sfcc/transforms/product/index.ts` passes them through `sanitizeHtml` from `lib/html/server.ts`; render `descriptionHtml` only under an `oxlint-disable-next-line react/no-danger` directive that names the sanitizer.

Before adding an operation, check that the SFCC instance the storefront runs against has the API and that the SLAS client has its scope.

## Verify the architecture

Run the static hotspot scan from the skill directory and treat its output as review prompts, not measurements:

```bash
node scripts/audit-storefront.mjs <storefront-root>
```

Then:

1. Run the project's check command (`pnpm check` in the template: lint, format, typecheck), plus the targeted tests and flows available in the current environment.
2. Test direct visits, client navigation, back/forward navigation, and URL round-trips for the routes changed, and run every affected flow in `references/commerce-flows.md`, including failure, empty, sold-out, and missing-media states.
3. Confirm non-critical SFCC work does not delay the shell, primary media, selected price or availability, or the primary interaction.
4. Inspect failed requests, layout shifts, LCP discovery, hydration, and interaction behavior when relevant.
5. Require a production build only when build, prerendering, caching, bundling, deployment behavior, or release readiness is in scope.

Report the final layer boundaries, blocking dependencies, cache ownership, and remaining risks.
