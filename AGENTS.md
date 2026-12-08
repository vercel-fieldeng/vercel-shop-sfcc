# Vercel Shop

Vercel Shop is a Next.js storefront for Salesforce Commerce Cloud (SFCC), deployed to Vercel, with agent skills in `.agents/skills/`.

## Three owners

Every feature belongs to exactly one owner; place new work by owner, then by domain. If a change cannot name its owner, or reaches into another owner's territory, redesign it.

- **Salesforce Commerce Cloud owns commerce**: the catalog, search, shopper sessions for guests and signed-in customers, baskets, checkout, orders, and customer accounts, read through the Shopper APIs in `lib/sfcc/` and adapted in `lib/cart/`, `lib/checkout/`, and `lib/customer/`. Prices, availability, currency, and cart totals always come from SFCC responses.
- **Next.js owns the app**: routing, Server Components, caching, metadata and SEO, Suspense, the `/api/cart` Route Handler, the answer-engine surface (Markdown representations, `/llms.txt`, structured data, sitemap, robots), and the Universal Commerce Protocol (UCP) endpoint for outside agents, in `app/`, `components/`, and `lib/<domain>/`.
- **Eve owns the agent**: sessions, channels, tools, instructions, model selection, and `/eve/v1/*`, in `agent/`, `lib/agent/`, and `components/agent/`. It extends Eve's channels and tool registry instead of adding chat routes or dispatchers.

Client state is first-party and small: the cart store in `lib/cart/`, the variant picker in `lib/product/`, and browse URL state in `lib/collections/`. The storefront depends on no commerce vendor's client SDK and loads no third-party commerce script; do not add one.

## Invariants

1. **Commerce facts come from SFCC.** Show the prices and currency a response carries, and never guess response fields. The one thing the storefront tells SFCC is the currency a market shops in, set in `shopConfig.localization.currencies` and read only through `getMarketCurrency` in `lib/sfcc/market/index.ts`: SFCC response types live in `lib/sfcc/types.ts`, and transforms in `lib/sfcc/transforms/` turn them into domain models. Presentation uses domain models, never raw responses.
2. **Cart writes go through `/api/cart`.** `app/api/cart/route.ts`, Eve's cart tools, and the UCP endpoint's cart and checkout tools all change a basket through `applyCartAction` in `lib/cart/mutate.ts`; components change the cart through `useCartActions` from `lib/cart/client.tsx`, which shows each change at once and rolls it back when it is refused. The request and response shapes are defined once, in `lib/cart/protocol.ts`. Cart changes never use Server Actions, and carts never enter public caches or cache-tag invalidation. A basket answers only to the shopper who owns it, a guest or a signed-in customer, so every basket call carries that shopper's token from `getShopperSession` in `lib/sfcc/shopper/server.ts`.
3. **SFCC fetches, Next.js caches.** `lib/sfcc/operations/**/server.ts` exports uncached `fetch*` operations; `lib/<domain>/server.ts` wraps them in cached `get*` functions. Pages call `get*`; Eve tools, Load more pages, sorted or filtered views, and search call `fetch*`. A cached read of one record keeps a found record with `cacheLife("max")` and a missing one with `cacheLife("minutes")`, and a route answers a missing record with `notFoundForRequest()` from `lib/errors/server.ts`, never `notFound()` in a shell that prerenders.
4. **Rendering never stores shopper tokens.** Rendering cannot set cookies. `proxy.ts` renews an expired access token before a page renders, `/api/cart`, `/api/agent/session`, and `/api/ucp/handoff` store a new shopper's, the sign-in and create-account actions in `lib/customer/action.ts` replace a guest's with the customer's, and `/account/sign-out` removes them. The `sfcc_at` and `sfcc_rt` cookies are always `HttpOnly` and `SameSite=Lax`, and `Secure` in production.
5. **Server Actions are public endpoints.** Each `action.ts` export parses every argument with a module-private `zod` schema before any other work. The writes a bot would target, sign-in, registration, password change, place order, and `POST /api/cart`, then ask `isBotRequest` from `lib/botid/server.ts` before any SFCC call and answer a refusal with the failure the form already shows. A request checked there must also be listed, by the path the browser posts to, in `botIdProtectedRoutes` in `lib/botid/index.ts`, or every shopper is refused.
6. **SFCC HTML is sanitized when transformed.** Render a product's `descriptionHtml` or a policy or page `body` only after its transform in `lib/sfcc/transforms/` passes it through `sanitizeHtml` from `lib/html/server.ts`.
7. **`components/ui/` takes primitive props only.** Wrappers in `components/<domain>/` supply labels and data.
8. **Copy is inline and server-first.** Labels live beside their component, shared content helpers in `lib/content/index.ts`, and client leaves receive primitive labels. The default storefront has no `t()` runtime or next-intl; a localized installation keeps its aligned catalogs and narrowly scoped `NextIntlClientProvider` boundaries.
9. **Locale stays explicit.** `shopConfig.localization.locale` formats prices and dates and sets `<html lang>`. An SFCC request names the market's locale, `getMarketLocale` in `lib/sfcc/market/index.ts`, wherever the Shopper APIs take `locale`, and the currency configured for its country; SFCC answers with the names, promotion texts, and content it has in that locale. Pass the `locale` argument through cached reads and `fetch*` operations so the request and the cache key change together.
10. **The agent surface never takes payment.** Next.js describes the storefront for answer engines from the same domain types as the HTML pages. With `shopConfig.ucp.isEnabled`, `/.well-known/ucp` and `/api/ucp/mcp` serve UCP `2026-08-25` over MCP from `lib/ucp/`: catalog search and lookup, `ask_business`, carts, and checkouts. A checkout always answers `requires_escalation` with a `continue_url`, and `complete_checkout` never places an order; the shopper pays on `/checkout`, in a cart of their own that the link filled. It has no order tool. `/llms.txt` and Markdown name the endpoint only while it is on, and list its tools from `UCP_TOOLS` in `lib/ucp/tools/server.ts`, never by hand.
11. **Every environment variable is declared.** Each user-configurable `process.env.X` read has a commented row in `.env.example` with a realistic placeholder, and every read is listed in each `env` list in `turbo.json`; Turborepo's strict mode hides undeclared variables.

## Next.js

- Keep stable headings, primary media, and likely LCP content in the static shell. Push request-time reads into the smallest Suspense boundary, with a fallback that matches the resolved geometry, and do not opt out with `export const instant = false`.
- Routes with runtime params render a synchronous page that wraps their async content in `Suspense` with an `aria-busy="true"` skeleton exported beside the component it mirrors, not `loading.tsx`.
- Link internally with `Link` from `@/components/ui/link`, never `next/link`; it prefetches on intent.
- `proxy.ts` runs only for requests its `matcher` entries name: token renewal (the `sfcc_rt` cookie without `sfcc_at`), account pages, and Markdown. Anonymous page requests and prefetches skip it, and so does BotID's request path, `/149e9513-01fa-4fb0-aad4-566afd725d1b/`. Give a new proxy rule its own narrow entry; matcher values are literals read at build time.
- `generateMetadata` reads `params` and cached data only; awaiting `searchParams` there takes the title, description, and canonical link out of the prerendered shell.
- Images use `next/image` with reserved dimensions and the shared `sizes="100vw"`; do not tune `sizes` or add widths.
- Read `shopConfig` from `lib/config/index.ts` directly in server and client code.

Use the `build-shop` skill for route work and audits; it documents the rendering, caching, and prefetch architecture.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Salesforce Commerce Cloud

- `lib/sfcc/client/server.ts` holds the two ways to call SFCC: `sfccScapiFetch` for catalog reads with a guest token shared by the instance, and `sfccShopperFetch` for one shopper's baskets, orders, and customer record. Every call is a Shopper API (SCAPI) call; the storefront does not use OCAPI. Add an endpoint as a `fetch*` operation in `lib/sfcc/operations/<domain>/server.ts` and a transform in `lib/sfcc/transforms/`. The SLAS client is private when `SFCC_SECRET` is set and public when it is empty: a private client gets a guest with `client_credentials` and signs token requests with its secret, and a public one gets a guest by authorizing with `hint=guest` and PKCE and names itself by `client_id`.
- A product's handle is its SFCC product ID and a collection's handle is its category ID. Collections are the categories directly under `root`.
- IDs are SFCC's own everywhere: a cart's ID is its basket ID, a line's is its basket item ID, and a variant's is its product ID. `lib/cart/types.ts` defines the cart in those terms and `lib/sfcc/transforms/cart/index.ts` builds it from a basket. The `sfcc_basket` cookie holds the basket ID and nothing else; read and write it only through `lib/cart/cookie.ts`. SFCC allows a shopper one open basket, so get one only through `ensureBasket` in `lib/sfcc/operations/baskets/server.ts`, which returns the basket the shopper already has before creating another.
- A product carries every variant, so the variant picker resolves a selection in the browser from `lib/product/index.ts` without a request. A product URL names the selection by option and value ID, `?color=yellow&size=xs`; build one only with `buildProductUrl`.
- A cart or order line names only a product ID. `fetchSfccLineProducts` in `lib/sfcc/operations/products/server.ts` reads the products of every line together for their images and option labels; prices and totals are the basket's or the order's own. `/api/cart` sends a change without reading the basket first and looks for the shopper's basket only when SFCC answers 404.
- A listing or search view is one Shopper Search request: `fetchCollectionProducts` and `fetchSearchProducts` take the products, facets, and total from the same response.
- Checkout is the storefront's own page: `lib/checkout/` reads the basket and shipping methods, and `placeOrderAction` places the order, deletes the cart cookie, and redirects to the confirmation. No payment is taken: `toSfccPaymentCard` in `lib/sfcc/transforms/payment/index.ts` sends the card holder, the card type its first digits name, and a masked number ending in the last four digits, never the number.
- Filters are Shopper Search refinements: `lib/sfcc/transforms/filters/index.ts` turns the browse URL's filters into `refine` parameters and the response's refinements into facets. A browse URL reads `?category=mens&color=black,blue&size=md&price=50-100&instock=1&sort=price-asc`; parse and write it only through `lib/collections/index.ts`.
- Discount codes are basket coupons, set through `setBasketCoupons` in `lib/sfcc/operations/coupons/server.ts`. A refused code is a cart error whose code names the reason, and discounted totals come from the basket.
- A refused cart change reaches the shopper as a code, never as SFCC's text. SFCC's problem `detail` is English for developers in every locale, so `lib/sfcc/transforms/cart-error/index.ts` turns the problem's `type`, or a coupon item's `statusCode`, into a `CartErrorCode`, and the cart UI shows the message `cartErrorMessage` in `lib/cart/index.ts` has for it. A new reason is a new code there, with its message.
- Policies and content pages are content assets in the `policies` and `pages` folders of the content library, read through Shopper Experience in `lib/sfcc/operations/content/server.ts`. Related products are the product's own `recommendations`, read in `lib/sfcc/operations/products/server.ts`.
- A markdown shows as a compare-at price. Product and search reads ask for `perPricebook`, and the highest single-unit price among an item's price books is taken as its list price (`getSfccListPrice` in `lib/sfcc/transforms/product/index.ts`); no price book ID is named in code.
- Product and category images load only from the hosts `getSfccImageHosts` in `lib/sfcc/images/index.ts` returns: the demo catalog's image store and the hosts listed in `SFCC_IMAGE_HOSTS`.
- A collection's image is its category's `image`, and the collections index shows a category's `thumbnail`, or its `image`, from the one category read that lists them. Only a category with neither takes a search for a product image.
- Customer accounts are SFCC registered customers, on when `auth.isEnabled` is. SFCC hosts no login page for a private client, so `/account/sign-in` and `/account/register` post to actions in `lib/customer/action.ts`: `signInShopper` makes SLAS's login server-side, the customer's tokens replace the guest's in the same cookies, `restoreCustomerBasket` transfers what the guest added into the basket saved on the account (a guest basket in another currency replaces the saved one), and the `sfcc_basket` cookie is pointed at the result. A password goes to SLAS and nowhere else: never store it, log it, or put it in an error.
- `lib/customer/server.ts` reads the profile, addresses, and orders through `lib/sfcc/operations/customers/server.ts`, per request and never from a cache. A token's claims decide only what to render, such as the account icon and the proxy's redirect to sign-in; SFCC verifies the token on every read and write, and refuses another customer's record or order.
- A `next` return path is accepted only through `toSafeReturnPath` in `lib/customer/index.ts`, which keeps same-site paths.
- Cached catalog data refreshes through `POST /api/revalidate?tag=…`, with the tags in `lib/cache-tags/index.ts`.

## UCP

- A tool is one entry in `UCP_TOOLS` with a `zod` schema for its payload, and its capability is an entry in `UCP_CAPABILITIES` in `lib/ucp/index.ts`; the business profile, `tools/list`, and `/llms.txt` follow from the two. A response's shape is the capability's published schema for `2026-08-25`, and money is an integer in ISO 4217 minor units, converted only by `lib/ucp/money/index.ts`.
- Every `tools/call` names the platform's profile URL. `lib/ucp/negotiation/server.ts` is the only code that fetches a URL a caller supplies: `https` only, no redirects, no special-use address before or after DNS resolution, a deadline, and a size cap. Do not fetch a caller's URL anywhere else, and do not relax those rules to test.
- The callers are programs, so the two routes are never BotID routes and never call `isBotRequest`. Bound each request in its schema (lengths, counts, page size) and leave how often a caller may ask to the Vercel Firewall rule in the docs.
- Tools read through the cached `get*` functions where a page does (`getProduct`, `getShopPolicies`, `getPages`) and the uncached `fetch*` operations for search and reads by ID. `context` selects the market through `resolveUcpMarket` in `lib/ucp/market/index.ts`; a cookie never does.
- `ask_business` quotes the store's policies and content pages and calls no model. It never writes policy text of its own.
- A UCP cart is an SFCC basket owned by a SLAS guest of its own, minted by `create_cart` and by `create_checkout` from line items, never by a catalog or ask call. The storefront stores no carts: a cart's or checkout's `id` is a token `lib/ucp/seal/server.ts` seals with `UCP_CART_SECRET`, holding the basket ID, the guest's refresh token, the market, and an expiry. Only that module makes or reads one. Never log an ID, a handoff token, or what they hold, and answer every ID that does not open with the same `not_found`.
- Cart and checkout tools change a basket only through `applyCartAction` in `lib/cart/mutate.ts` and `setBasketCoupons`, from `lib/ucp/basket/server.ts`. An update is a full replacement, applied as the difference from the basket. A change SFCC refuses becomes a message; one that may or may not have been applied is never sent again.
- A cart keeps the market `create_cart` resolved from `context`, and with it the currency. Totals are the basket's own figures, converted by `lib/ucp/basket/index.ts`.
- A `continue_url` points at `/api/ucp/handoff` with a token sealed for that purpose alone, good for 15 minutes. Opening it copies the agent's cart: `lib/ucp/handoff/server.ts` reads the agent's basket on the server and makes the opener's own basket hold its variant IDs, quantities, and codes, through `applyCartAction`, `setBasketCoupons`, and `ensureBasket`, then redirects to `/cart` or `/checkout`. The opener keeps their session, guest or signed-in, or gets a new guest's; a basket that holds other items is replaced only after the shopper agrees on `/checkout/handoff`. Never set the agent guest's tokens as cookies, return them, or copy anything else from the agent's basket: a link can reach someone other than the buyer, so no two browsers may share a session and no personal data crosses. `buyer.email` is accepted and not kept.
- The agent's basket stays the agent's. The handoff does not change or delete it, and the endpoint reports nothing a shopper does after opening a link, an order included: a checkout stays `requires_escalation` until the agent cancels it.
- The handoff route copies a cart only for a page navigation (`Sec-Fetch-Mode`, `Sec-Fetch-Dest`, no `Sec-Purpose`), and takes the confirmation page's answer only from its own origin. It is not a BotID route, and neither path is named in `/llms.txt` or Markdown.

## Eve

- Shop Agent serves public traffic, and every message can incur model charges. Control spend at the edge with BotID (`shopConfig.botid`, checked in `agent/channels/eve.ts` through `isBotRequest`), deployment rate limits, and AI Gateway spending controls, not by cutting conversations short.
- Tools in `agent/tools/` read the catalog through the `fetch*` operations in `lib/sfcc/operations/`; do not add an MCP connection or a second search path. `search-policies` returns the text of the store's policies and content pages for the model to answer from; it never writes policy text of its own.
- Cart tools take the cart ID and the shopper's token from channel auth (`agent/channels/eve.ts`), never from model arguments or restored messages. The token is a guest's or a signed-in customer's; the tools treat both the same. Catalog tools pass the session's market from `agent/lib/locale.ts`. Cart writes are not deduplicated: never retry an uncertain mutation or claim exactly-once behavior.
- Read `node_modules/eve/docs/README.md` before changing framework behavior, and check `pnpm exec eve registry search <query> --json` before adding an integration.
- Verify conversation changes in a browser against real catalog data; a build or a tool result is not proof.

## Skills

Edit skills only in `.agents/skills/` (`.claude/skills` links to it), and refer to them by plain name, such as `build-shop`.

## Testing

Run `pnpm check` after every change; it lints, checks formatting, and typechecks in seconds without SFCC credentials. Lint enforces key order, file names, export style, and the import boundaries between owners. Do not add tests, test runners, or test dependencies unless the user asks. Verify further with builds and runtime or browser checks, and report what stayed unverified.

## Writing

- Code, comments, docs, skills, commits, and pull requests describe current behavior, not the work that produced it.
- Pull requests say what a shopper, merchant, or agent can now do and how it was verified.
- Names and file placement carry the architecture. If a reader needs prose to find a module's owner, fix the name or location.

<!-- BEGIN:vercel-shop-style -->

## Code Style

### Ordering and exports

- Alphabetize export specifiers, destructuring patterns, type properties, JSON keys, and string union members.
- No barrel files: never an `index.ts` that only re-exports.

### Files

- Push `"use client"` to the leaves. Split a different directive into `foo-client.tsx` or `foo-server.tsx` beside `foo.tsx`.
- `lib/` is organized by domain, then execution context, using only the files a domain needs: `index.ts` (universal), `server.ts`, `request.ts` (takes `Request` or `Headers` explicitly for `proxy.ts` and Route Handlers), `client.ts` or `client.tsx` (a React client boundary), `action.ts` (`"use server"`, verb + `Action` exports), and `types.ts`. Subdivide with the same filenames, such as `lib/agent/cart/client.ts`, never descriptive siblings like `cart-client.ts`.
- Shared models live in their domain's `types.ts`, with cross-domain primitives in `lib/money/`, `lib/media/`, and `lib/pagination/`. Never import shared types from `server.ts` or `action.ts`.

### Naming

- Components `PascalCase`, constants `SCREAMING_SNAKE_CASE`, props `interface {ComponentName}Props`.
- One React import per file with inline `type` modifiers; never `React.*`.

### Spacing

- `Container` sets horizontal padding and max width only, `Page` owns top padding, and `Sections` spaces sibling sections.
- Parents space their children with `grid gap-*`; children carry no outer margins, so a component keeps its layout wherever it is placed. Reuse nearby spacing values and leave spacing outside the task alone.

### Tailwind

- Style with utilities. `app/globals.css` holds only `@theme` tokens, resets, keyframes, and shared utilities; `@theme inline` emits no `:root` variables.
- Prefer scale utilities to arbitrary values, and `data-[attr=value]` selectors to conditional classes; use `cn()`, `data-slot`, and `cva` when needed.
- Interactive elements use `cursor-pointer`; disabled ones use `cursor-not-allowed`.

### Comments

Default to none. A comment is one line stating a hidden constraint, upstream workaround, or non-obvious invariant that an agent would otherwise break. Never narrate code, reference current work, add banners, or leave a `TODO` without `TODO(handle): reason`. Keep tooling directives and generated or license headers.

<!-- END:vercel-shop-style -->
