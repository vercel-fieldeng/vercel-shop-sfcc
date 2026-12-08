# Product Detail Route Architecture

## Reference implementation

- Docs: [PDP anatomy](https://demo-sfcc-shop-docs.vercel.zone/docs/anatomy/pages/pdp), [SFCC integration](https://demo-sfcc-shop-docs.vercel.zone/docs/sfcc)
- Route: `app/products/[handle]/page.tsx`
- Product detail components: `components/product-detail/`
- Product card and recommendations: `components/product-card/product-card.tsx`, `components/product/related-products-section.tsx`
- Cached reads: `lib/product/server.ts`
- Operations and transforms: `lib/sfcc/operations/products/server.ts`, `lib/sfcc/transforms/product/index.ts`, `lib/product/index.ts`

## Preserve shell coherence

The PDP resolves `getProduct()` before rendering its body. Product identity, title, description, shared media, and other stable body content render together from the cached product.

Keep these coupled decisions together:

- keep `getProduct()` a cached `get*` read (`"use cache: remote"` with its `cacheLife` and tags);
- keep the route's only outer Suspense boundary around the params-dependent body, with `ProductDetailSkeleton` matching the resolved layout; do not add request-time boundaries around stable body content;
- keep `searchParams` unawaited for selected-option state;
- pass the selection as one unawaited promise to the leaves that need it — this route is the reference for the resolved-leaf shape in `rendering-architecture.md`;
- keep URL-selected variant resolution behind `searchParams`, which the root layout's `ensureStatic = "prefetch"` defers to navigation, so link prefetches never render per-variant data; the default variant comes from the cached product;
- answer the selection from the cached product with `resolveSelection` and `findVariant` in `lib/product/index.ts`: an SFCC product arrives with every variant, so a selection needs no further request, on the server or in the browser. A product URL names the selection by option and value ID, `?color=yellow&size=xs`; build one only with `buildProductUrl`.

Inspect the existing PDP boundaries before changing them. Render stable product content immediately where the data contract permits, then suspend only variant-dependent media, price, availability, option state, and purchase controls. Keep a broader boundary only when those concerns genuinely share one blocking dependency.

## Primary media

- Make the initially visible product image discoverable in the shell.
- Reserve the gallery's final geometry on mobile and desktop.
- Preload only the initially visible image when it is the LCP candidate.
- Keep thumbnails and off-screen gallery media lazy.
- Do not ship every image as eager or high-priority to hide gallery logic.
- Load lightbox code on demand when it is materially large; keep the server-rendered gallery usable without it.
- Use a stable poster for product video and defer playback work.

## Variant interaction

- Show the default or URL-selected option state without waiting for unrelated network work.
- Keep variant-dependent price, options, and purchase controls inside one `ProductSelectionProvider` from `lib/product/client.tsx`. Product copy, shared media, schema, and recommendations stay outside.
- An option value is shown as missing when no variant has it with the options chosen before it, and as sold out when none of those can be ordered; `getOptionGroups` computes both from the variant list.
- Preserve optimistic add-to-cart behavior and exact variant availability.
- Reserve price and purchase-control space so variant resolution does not shift the page.
- Avoid serial work: recommendations should not block the buy section.

## Recommendations and secondary content

Stream recommendations independently below the product body with a grid-shaped fallback. `getProductRecommendations` fills the related slot from the product's own recommendations in Shopper Products. Keep reviews, recommendations, and recently viewed sections out of the critical product path unless they determine the primary purchase UI.

Verify direct visits with and without selected-option query parameters, client option changes, back/forward navigation, unavailable variants, and products without media.
