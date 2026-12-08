# Collection and Search Routes

## Reference implementation

- Docs: [PLP anatomy](https://demo-sfcc-shop-docs.vercel.zone/docs/anatomy/pages/plp), [route reference](https://demo-sfcc-shop-docs.vercel.zone/docs/reference/routes)
- Collection routes: `app/collections/page.tsx`, `app/collections/all/page.tsx`, `app/collections/[handle]/page.tsx`
- Search route: `app/search/page.tsx`
- Components: `components/collections/`, `components/product-card/product-card.tsx`
- Browse state and cache decisions: `lib/collections/{index,server,action,types}.ts`, `lib/search/server.ts`, `lib/product/server.ts`
- Operations and transforms: `lib/sfcc/operations/collections/server.ts`, `lib/sfcc/operations/products/server.ts`, `lib/sfcc/transforms/collection/index.ts`, `lib/sfcc/transforms/product/index.ts`

## Preserve the static header

Collection identity, title, description, and other cacheable header content belong in the static shell. The page resolves the collection before rendering and keeps `searchParams` unawaited, so the toolbar and results stream. With no sort and no filter the results are the cached first page from `getCollectionResults` or `getAllProductsResults`; a sort or a filter fetches live.

Do not move the collection header into the results boundary or give `getCollection` request-time inputs. The route wraps its params-dependent content in `Suspense` with `CollectionDetailSkeleton`, which reuses the browse toolbar and grid fallback. `generateStaticParams` builds one collection, as the product page builds one product; the rest render on first request.

Search is different: its query and results are request inputs. Keep its heading in the shell and stream results and counts behind their own boundaries.

## One browse state for collections and search

Collections and `/search` share one browse state, and the URL is that state. `BrowseProvider` in `components/collections/browse-provider.tsx` reads it from the URL; sort, filters, badges, and load-more all read `useBrowse()` and change it through `toggleFilter`, `setPrice`, `setFilters`, and `setSort`, which show the change at once and navigate in a transition. Products come from SFCC. Do not add a second path that reads `URLSearchParams` on its own.

- Every listing is one Shopper Search request in `lib/sfcc/operations/products/server.ts`: a collection is a search refined by `cgid=<category ID>`, `/search` is a search by query, and `/collections/all` is a search refined by `cgid=root`. SFCC answers a search that names no query and no category with a total of 0, so `toSfccRefine` names the root category whenever a search has neither. Paging is by offset, and the storefront's cursor is that offset as a string. A page holds at most 200 hits.
- A browse URL reads `?category=mens&color=black,blue&size=md&price=50-100&instock=1&sort=price-asc`. `parseBrowseParams` and `serializeBrowseParams` in `lib/collections/index.ts` are the only code that reads or writes it; routes (through `readBrowseState`), the provider, and the load-more server action call them. Parameters a browse URL does not own, such as `q`, pass through.
- Sorting maps `price-asc`, `price-desc`, `name-asc`, and `name-desc` to SFCC sorting options in `SORT_OPTIONS`. `SORT_VALUES` in `lib/collections/index.ts` lists those and the default order, `best-matches`, which the URL leaves out, and the sort menu offers exactly that list. Any other `sort` value returns the default order. Add a sort by adding its SFCC sorting option ID to `SORT_OPTIONS` and its value to `SORT_VALUES`.
- Filters are Shopper Search refinements, mapped in `lib/sfcc/transforms/filters/index.ts`. `toSfccRefine` turns `BrowseFilters` into `refine` parameters: `color` and `size` become `c_refinementColor` and `c_size` with the selected values joined by `|`, `price` becomes `price=(min..max)`, `instock=1` becomes `orderable_only=true`, and `category` becomes `cgid` outside a collection. `transformSfccRefinements` turns the response's `refinements` into `Facets`: each filter names the URL parameter it toggles in `paramKey`, each value carries the value that parameter takes, and its count is the refinement's `hitCount`.
- Color values render as swatches only when every value's slug is a CSS color keyword; otherwise the colors are a text list. The price refinement becomes the price range control. Inside a collection the category refinement is left out, because the collection already fixes `cgid`; on `/search` and `/collections/all` it is listed, and once a category is selected it is the only one listed, because `cgid` takes one value. SFCC counts no refinement for stock. When the response holds every result, the in-stock count is counted from the hits' `orderable`; when the results run past one page it is the total of the same search with `orderable_only=true`, one more request; with the stock filter on it is the total.
- A view is one search: `fetchCollectionProducts` and `fetchSearchProducts` return the page of products, the facets, and for a search the total from the same response. Do not add a second search for facets or a count. Load more, typeahead, and collection thumbnails call `fetchCollectionProductsPage` and `fetchSearchIndexProducts`, which apply the same filters and skip the facets. `fetchProductCount` returns the catalog's size for the sitemap.
- The collections index reads the categories once and shows each under its own `thumbnail`, or its `image`. Only a category with neither takes a search for its first product's image; the listing is cached, so that happens when its tags are revalidated.
- `q` is not a browse parameter, so it is preserved across sort and filter changes, and a new search from the search dialog starts without filters.
- Search passes `SEARCH_SORT_EXCLUDE` to `CollectionsSortSelect`. It is empty: SFCC sorts a search the same ways it sorts a category.
- Every browse route renders `BrowseResults` through the shared `Browse` component. Its `source` names what was searched: a collection for `/collections/[handle]`, a query for `/search` and `/collections/all`.
- `InfiniteProductGrid` sends the provider's current `search` on every load-more call. `loadMoreBrowseProductsAction` accepts `{ cursor, search, source }` rather than a frozen snapshot.
- Search suggestions come from `predictiveSearchAction`, which returns up to three matching products and no suggested queries.

## Results and controls

- Derive search state once and share its promise with results, counts, and controls.
- Run result and count queries concurrently when neither depends on the other.
- Use separate boundaries when toolbar and results can become useful independently.
- Keep the grid server-rendered. Isolate URL updates, pending state, drawers, and infinite-scroll observation in client leaves.
- Keep the current results visible and dimmed while `useBrowse().isPending` is true; avoid blanking the grid or the route.
- Keep skeleton cards dimensionally identical to real cards at every breakpoint.

## Images and pagination

- Keep product-card images at the shared `sizes="100vw"` so grids, product pages, cart, and the agent reuse the same small-screen or large-screen asset. Do not tune `sizes` to the column count.
- Keep grid images below the first row lazy. A dense grid magnifies every eager-loading or prefetch decision.
- Bound the initial query and payload. Fetch later pages only when requested or near the viewport.
- Deduplicate appended products and stop observers when `hasNextPage` is false.

## Prefetch traffic

Product grids are high fanout. Cards link through the shared `Link` from `@/components/ui/link`, which keeps the App Shell prefetch for every visible card and upgrades a card to its static per-link prefetch only on intent. Do not set `prefetch={true}` on cards or swap in `next/link`. Compare navigation latency against request volume only when prefetch behavior is explicitly being investigated.
