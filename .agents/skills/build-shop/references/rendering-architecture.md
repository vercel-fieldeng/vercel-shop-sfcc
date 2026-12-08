# Storefront Rendering and Data Architecture

## Reference implementation

Inspect the source files listed in the skill's "Ground the work in source" step before applying the rules below. Work from the local files.

## Keep responsibilities in layers

Vercel Shop enables `cacheComponents`, `partialPrefetching`, and the React Compiler. Keep route responsibilities separated:

| Layer               | Owns                                                                                     | Must not own                                             |
| ------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Route orchestration | URL identity, metadata, redirects, real 404 decisions, promise orchestration             | Interactive state or provider-specific presentation      |
| Data operation      | SFCC requests, cache policy, tags, locale flow, transforms into domain types             | React loading UI                                         |
| Server composition  | Static shell, section composition, Suspense placement                                    | Browser effects or duplicated data fetching              |
| Client island       | Local interaction, optimistic UI, browser APIs                                           | Initial public reads, secrets, or broad page composition |
| Mutation boundary   | Authorization, canonical result, applicable invalidation                                 | Long-lived client state                                  |

Do not call internal Route Handlers from Server Components. Call the operation directly so there is no avoidable HTTP hop. Do not let presentation import raw SFCC response types.

## Design the dependency graph

List each read and mark what it requires. A dependency should block another only when its output is an input to that work.

- Resolve route identity early when it is required to return a real 404, redirect, or coherent cached body.
- Create independent promises before awaiting any of them.
- Pass request APIs and derived promises downward until their smallest consumer.
- Use sibling Suspense boundaries when sections can resolve independently.
- Keep slow recommendations, counts, or secondary marketing work off the primary path.
- Avoid a client fetch that repeats data already available to a Server Component.

A Suspense boundary exposes an async dependency; it does not remove it. If the primary heading or media is inside the slow boundary, the route remains architecturally blocked.

## Pass request-time work down to a resolved leaf

Inspect `app/products/[handle]/page.tsx` and `components/product-detail/product-detail-section.tsx` for the request-time promise boundaries. Preserve intentional operation locale inputs in localized installations.

Preserve these boundaries:

- Await stable, cacheable reads for the public shell. Pass request-input promises to smaller boundaries rather than blocking the shell.
- Await dependencies where they are consumed so slow reads do not block unrelated siblings.
- Place `Suspense` around independent request-time UI, with fallbacks that match the resolved geometry.
- Split one request input into multiple promises when their costs differ, so cheap UI never waits on a network round-trip it does not need.
- Keep stable headings in the shell rather than duplicating them in fallbacks.
- Client stores that own interaction state (variant selection, quantity) are seeded from the server-resolved value inside the resolved leaf, not hydrated from the URL on the client, so there is no first-paint mismatch.

## Choose cache ownership deliberately

| Data                                                                          | Default treatment                                                                                                                   |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Public catalog and content reads, including static shell content              | `"use cache: remote"` in the domain `get*` wrapper with the existing `cacheLife` and `cacheTag` policy                              |
| Default first page of a collection or `/collections/all`                      | `"use cache: remote"` with `cacheLife("max")` and collection and product tags; it changes when its tags are revalidated             |
| Sorted or filtered browse, Load more pages, search results, and their counts  | Uncached `fetch*` reads; cached offset pages drift apart, and each sort, filter, or query would be a rarely reused cache entry      |
| Customer, session, cart, or authorization-dependent data                      | Uncached or private per-session handling; never place it in a shared remote cache                                                   |
| Mutation results                                                              | Preserve the domain invalidation path; carts are never in the Next.js data cache, so cart mutations need no cache invalidation step |

A cached read of one record (`getProduct`, `getCollection`, `getPage`) sets `cacheLife("max")` when it finds the record and `cacheLife("minutes")` when it does not, so a record that SFCC does not have yet shows within minutes of existing. The lists of collections, pages, and policies do the same when they come back empty. Keep both branches when changing these reads; `cacheLife` takes a literal profile name, so branch with `if`.

A record SFCC does not have is never prerendered as a not-found shell. A catalog route's content calls `notFoundForRequest()` from `lib/errors/server.ts`, which waits for `connection()` before `notFound()`, and its `generateMetadata` returns `MISSING_RECORD_METADATA` (a not-found title and `noindex`) instead of throwing. Calling `notFound()` while a shell prerenders stores a not-found shell; when that shell is rebuilt after the record exists, Next.js keeps the not-found document head, `noindex` included, over the product's content for the life of the found record. A missing record therefore answers 200 with `noindex` on every request.

`generateMetadata` reads only `params` and cached data. Awaiting `searchParams` there defers the whole document head to request time, which leaves the prerendered shell without a title, description, or canonical link.

Keep cache directives in the data layer. Do not add a second cache in presentation code.

The `get*` reads use `"use cache: remote"` so every instance shares one cache in front of SFCC instead of revalidating separately. Remote reads still render into a static shell when the route prerenders. Changing a directive, or moving a read behind request-time inputs, can change route coherence and SFCC request volume even when the returned data is identical.

## Shape the shell and streaming boundaries

- Put stable navigation, headings, primary copy, primary media, and other likely LCP candidates in the shell when their data is cacheable.
- Keep `notFound()` and redirects ahead of streaming when the HTTP status matters. Catalog records are the exception: see `notFoundForRequest()` above.
- Match fallback width, height, aspect ratio, and spacing to resolved content.
- Preserve useful content during transitions instead of replacing the whole page with a spinner.
- Keep unrelated sections in sibling boundaries rather than nesting them behind one request.
- Do not wrap content in Suspense merely because its component is async.

An outer route fallback is appropriate when the route truly has no useful shell. Otherwise, push the boundary inward until only request-dependent UI suspends.

## Define client and mutation boundaries

- Keep pages, layouts, data fetchers, grids, cards, static prices, and static media as Server Components.
- Isolate search dialogs, filters, variant controls, cart controls, galleries, and forms into leaf client components.
- Pass primitives or narrow serializable view models rather than complete domain objects.
- Keep optimistic state close to the mutation it predicts, then reconcile with the canonical server result.
- Invalidate only the affected domain data.
- Lazy-load expensive closed overlays or optional tools, but do not lazy-load primary content to improve a bundle report.

## Architect media and third parties

- Use `next/image`; reserve space with intrinsic dimensions or an aspect-ratio container.
- Give every image, including `fill` images and fixed-size thumbnails, the shared `sizes="100vw"` instead of tuning `sizes` to layout breakpoints. The template ships two widths, `deviceSizes: [1320, 1920]`: the screen picks one, and every surface reuses it, which costs fewer optimizations and hits the cache more often than per-layout variants.
- Preload only the clear LCP image. Keep product grids and off-screen gallery media lazy.
- Keep the LCP resource discoverable in initial server output, not behind a client effect.
- Use `next/font` and load only required families, subsets, styles, and weights.
- Use `next/script` or maintained Next.js integrations. Keep non-critical third parties off the initial execution path.
- Server-render a lightweight video poster and avoid making playback code block primary content.

## Treat navigation as part of the architecture

With partial prefetching, visible links receive a reusable App Shell by default, and `prefetch={true}` adds the destination's URL-specific content. The root layout's `ensureStatic = "prefetch"` keeps both stages static, so prefetches are served from prerendered output instead of rendering per request; `cookies()`, `headers()`, and `searchParams` resolve on navigation behind their Suspense boundary. The template's `Link` from `@/components/ui/link` makes the per-link upgrade only on intent.

- Keep `ensureStatic = "prefetch"` on the root layout, and do not add `await navigation()` or `await prefetch()` per subtree; the root level already sets the stage boundary.
- Use the template `Link` for every internal link, and leave high-fanout links on its intent upgrade.
- Consider fuller prefetching for a small number of high-intent links.
- Verify request count and navigation behavior with the tools available in the current environment. Use a production build only when prefetch or deployment behavior is explicitly under investigation.

Prefetch cannot compensate for a route whose primary content is unnecessarily request-bound.

## Verify the complete flow

Check cold direct visits, prefetched navigations, mutations, and back/forward navigation. Confirm:

- the shell paints without waiting for non-critical SFCC work;
- the primary resource starts early and is not duplicated;
- independent sections stream independently;
- fallbacks do not move surrounding content;
- interactions do not require hydrating unrelated page regions;
- no hydration, uncached-data, or blocking-route errors appear;
- mutations invalidate and reconcile the intended data only.

Use lab tools to diagnose architectural mistakes. Consult field data only when explicitly evaluating deployed user performance and the data is available.
