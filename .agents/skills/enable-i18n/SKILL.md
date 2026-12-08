---
name: enable-i18n
description: >
  Enable next-intl-based i18n in the shop template — locale-prefixed URLs,
  per-locale message catalogs, and a locale switcher. Use when the user wants
  "locale URLs", "multi-language", or "i18n". This skill translates storefront
  copy and adds routing; it does not add regional pricing, currency, or
  catalogs.
---

# Enable i18n (next-intl)

Add next-intl so the storefront serves locale-prefixed URLs (`/en-US/products/foo`), loads per-locale message catalogs, and exposes a copy-language switcher. The default is one deployment with clean URLs, inline component copy with reusable functions in `lib/content/index.ts`, and `shopConfig.localization = { country: "US", language: "EN", locale: "en-US" }`. There is no next-intl dependency, message catalog, `lib/i18n/` directory, or `lib/params/server.ts` locale resolver to reuse in a fresh template.

> **Copy and routing only.** This skill translates storefront copy and adds routing. Unless `shopConfig.localization.currencies` names a currency for a locale's country, every locale shows the same catalog, prices, and currency. SFCC requests name the market's locale, so catalog names, promotion texts, and content come back in it where the instance has them, and in its default locale otherwise; do not translate them in the storefront. A refused cart change arrives as a code: give every `CartErrorCode` in `lib/cart/types.ts` a message in each catalog and render it in place of `cartErrorMessage`. Do not infer a currency or country from a copy locale, and always display currency from SFCC responses. Keep the `locale` arguments on cached reads in `lib/<domain>/server.ts` as they are: they carry the market to SFCC and into the cache key.

## Inspect and preserve the installation

Read scoped `AGENTS.md`, `package.json`, `next.config.ts`, `lib/config/index.ts`, `lib/content/index.ts`, routes, components, layout, proxy, and any existing localization files. Trace copy consumers, formatting, SEO, markdown, cart, checkout, and chat boundaries before editing.

Choose the migration path from evidence:

- **Fresh simplified template:** introduce next-intl, catalogs, request config, routing, and the locale resolver using the steps below.
- **Already localized or customized:** preserve its next-intl version/configuration, catalogs, translations, rich text, providers, supported locales, domains, prefixes, locale cookies, redirects, and commerce behavior. Fill only missing pieces. Do not replace existing catalogs with template English, move routes twice, or reset the locale list to these examples. If the requested routing conflicts with existing public URLs, obtain a migration decision before changing them.
- **Mixed migration:** inventory inline copy, content functions, and catalogs. Convert only unmigrated consumers and retain modules still in use. Do not delete working translations or collapse locale-sensitive commerce/cache arguments.

Confirm the default copy locale and supported copy locales with the user. In a noninteractive run, report any unresolved choice and stop rather than choosing a routing or translation policy.

## Introduce next-intl and migrate copy

1. On a fresh installation, run `pnpm add next-intl` from the storefront root. Read the installed next-intl plugin/request/routing APIs and local Next.js guides before wiring them. If next-intl already exists, preserve its compatible version rather than reinstalling blindly.
2. Create `lib/i18n/request/server.ts` as described below, then create the plugin with `createNextIntlPlugin` from `next-intl/plugin` and the explicit request-config path. In the current template, add that plugin to the list passed to `withShopConfig(nextConfig, plugins)`; preserve the conditional `withBotId` and `withEve` entries and their existing order. Do not pass the exported async config factory to a plugin that expects a config object. Preserve customized wrapper composition, rewrites, redirects, and Cache Components settings, and do not enable optional features as part of localization.
3. Inventory inline JSX text, labels in component configuration, template literals, and reusable functions in `lib/content/index.ts`. Create the default catalog from the storefront's actual customized copy, not a template snapshot. Convert functions to equivalent ICU messages with the same parameter names, zero/one/many behavior, number formatting, rich text, and accessibility labels. Do not serialize functions into JSON or build a custom `t()` parser.
4. Create catalogs and explicit loaders for each approved locale. Keep keys and interpolation arguments aligned. Do not present an English fallback as a completed translation; agree on any temporary fallback before enabling that locale publicly.
5. Replace inline server copy and content function calls with `getTranslations()` from `next-intl/server`. Pass translated primitive labels to client leaves when possible. For interactive plurals/interpolation, wrap only the relevant leaf in a Server Component's `NextIntlClientProvider` with the namespaces it uses, then use `useTranslations()` there. Never pass the full catalog from the root layout, and never pass ordinary copy functions across the server/client boundary. Keep `components/ui/` copy-agnostic.
6. Cover error boundaries, not-found screens, metadata, email/contact text, and dynamic announcements as well as visible page headings. Components outside a provider need resolved labels or an explicitly scoped provider. Keep a minimal fallback for global errors that cannot access locale context.
7. Set `<html lang>` and UI number/date formatting from the validated copy locale. Leave `shopConfig.localization.country` and `.language` unchanged. A copy locale such as `fr-FR` does not by itself mean shipping/pricing country `FR`.
8. After all consumers are migrated and checked, remove only unused content functions. Preserve custom copy and existing catalogs. Update the installation's `AGENTS.md` to require aligned locale catalogs and scoped providers now that it is localized.

## Create the locale source of truth

On a fresh installation, create `lib/i18n/index.ts` with the user's approved locales. On an existing installation, extend its current source of truth instead. Routing, sitemap, alternates, and the switcher must read the same list. This list describes copy/routing locales, not a locale-to-currency or commerce-country map.

Example only; replace with the approved list and seed the default from the deployment's formatting locale when appropriate:

```ts
import type { Locale } from "./types";

export const locales = ["en-US", "fr-FR"] as const;
export const defaultLocale: Locale = "en-US";
export const enabledLocales: readonly Locale[] = locales;

export function isEnabledLocale(value: string): value is Locale {
  return enabledLocales.some((locale) => locale === value);
}
```

Define the shared `Locale` contract in `lib/i18n/types.ts`; import it directly wherever it is needed:

```ts
import type { locales } from "./index";

export type Locale = (typeof locales)[number];
```

Use domain/context files for new modules: universal routing configuration in `lib/i18n/routing/index.ts`, client navigation in `lib/i18n/navigation/client.ts`, server request configuration in `lib/i18n/request/server.ts`, and the root-param resolver in `lib/params/server.ts`. Do not add barrels or forwarding exports. Preserve working paths in an existing customized installation rather than renaming them solely to match these examples.

Validate route params, action inputs, and request payloads against this list. Retain any existing resolver and fallback policy rather than resetting it.

## Cache Components compatibility — read this first

The template runs with `cacheComponents: true`, Partial Prefetching, and `export const ensureStatic = "prefetch"` on the root layout, which requires the App Shell and per-link prefetches to be static. Skipping any of these produces build errors that look unrelated:

### A. There must be no `app/layout.tsx` above `app/[locale]/`

For `[locale]` to be recognized as a root param, the dynamic segment must be the root layout. After Step 2, the file at `app/layout.tsx` should be gone (moved into `app/[locale]/layout.tsx`). If both exist, `rootParams.locale()` returns `undefined`.

### B. Carry `ensureStatic` and give `locale` static params

Move `export const ensureStatic = "prefetch"` with the root layout into `app/[locale]/layout.tsx`, and export `generateStaticParams` there for every enabled locale (Step 11). Cache Components requires at least one value for each root param; without one, the build fails:

```
Error: A required root parameter (locale) was not provided in generateStaticParams for /[locale]/cart, please provide at least one value.
```

Keep the nested `generateStaticParams` exports that return placeholder handles from `lib/static-params`; Next.js combines them with the layout's locales. A localized page or layout must not set a weaker `ensureStatic` than the locale layout:

```
A child segment cannot override a parent segment with a less-constrained `ensureStatic`.
```

### C. Keep request reads behind Suspense

Resolve locale from the root param, never from `headers()`, `cookies()`, or `searchParams` in the shell. A request read outside `<Suspense>` anywhere under the locale layout fails every localized route:

```
Error: Route "/[locale]/cart": Next.js encountered uncached or runtime data during prerendering.
```

Move the read into the smallest Suspense boundary that needs it; `next build --debug-prerender` reports the source line. Do not set `export const instant = false` to silence the error: `AGENTS.md` forbids that opt-out, and it does not relax `ensureStatic`.

### D. `setRequestLocale` is not used

next-intl docs sometimes show `setRequestLocale(locale)` calls in layouts/pages. **Don't add them under cacheComponents.** That helper writes to a request-scoped store and forces dynamic rendering — it defeats the cache. The rootParams + request-config pattern below makes it unnecessary because the resolved locale is already a cache key.

### E. Keep the template `Link`

Do not replace `Link` from `@/components/ui/link` with next-intl's `Link`. The template `Link` owns intent-based prefetching, and `AGENTS.md` requires it for every internal link. Pass explicitly locale-prefixed hrefs from a Server Component using its validated locale. Middleware can redirect legacy unprefixed paths, but those redirects may negotiate a different locale and must not be the only mechanism keeping navigation in the selected language.

For Server Component redirects, use `next/navigation` and an explicitly prefixed path: `` `/${await getLocale()}/cart` ``. `next/root-params` is not available in Server Actions or Route Handlers: receive and validate locale at those boundaries instead. Do not rely on middleware language detection to preserve the current URL locale; prefer explicit prefixed hrefs passed from the server for ordinary links.

### F. Keep server redirects outside client navigation

Do not import `lib/i18n/navigation/client.ts` into a Server Component that redirects. Use `next/navigation`'s `redirect` (which returns `never`) and prefix the locale yourself:

```ts
import { redirect } from "next/navigation";
import { getLocale } from "@/lib/params/server";

if (!checkout) redirect(`/${await getLocale()}/cart`);
return checkout; // OK, narrowed
```

## Step-by-step

### Step 1: Routing config

Create `lib/i18n/routing/index.ts`:

```ts
import { defineRouting } from "next-intl/routing";
import { defaultLocale, enabledLocales } from "@/lib/i18n";

export const routing = defineRouting({
  locales: enabledLocales, // pulled from lib/i18n/index.ts — never hardcode
  defaultLocale,
  localePrefix: "always",
});
```

Create `lib/i18n/navigation/client.ts`:

```ts
"use client";

import { createNavigation } from "next-intl/navigation";
import { routing } from "@/lib/i18n/routing";

export const { usePathname, useRouter } = createNavigation(routing);
```

> Use this navigation only in the locale switcher and other client-side programmatic routing; internal links keep the template `Link` (E).

### Step 2: Move routes under `app/[locale]/`

Move every route file from `app/` into `app/[locale]/`:

- `app/layout.tsx` → `app/[locale]/layout.tsx` (becomes the root layout for the locale segment). **Delete the original `app/layout.tsx` after the move** — see compatibility A above; both files cannot coexist.
- `app/page.tsx`, `app/error.tsx`, `app/not-found.tsx` → `app/[locale]/...`
- `app/account/`, `app/cart/`, `app/checkout/`, `app/collections/`, `app/pages/`, `app/policies/`, `app/products/`, `app/search/` → `app/[locale]/...`

**Stay at `app/`:** `api/`, `.well-known/`, `md/`, `llms.txt/`, `sitemap.xml/`, `sitemap/`, `robots.ts`, `global-error.tsx`, `globals.css`, `favicon.ico`, `icon.svg`, `apple-icon.png`, `manifest.ts`. Include any custom storefront pages in the localized route audit; do not limit the move to the example list.

In the moved layout, fix `import "./globals.css"` → `import "../globals.css"` and keep every export, including `export const ensureStatic = "prefetch"`, metadata, and viewport.

Update every `PageProps<"/foo">` and `LayoutProps<"/foo">` generic to include the locale segment: `PageProps<"/[locale]/products/[handle]">`, `LayoutProps<"/[locale]">`, etc.

### Step 3: Create `lib/params/server.ts` for Server Component root params

This is a new module on the simplified baseline; in a customized installation, preserve unrelated helpers and extend its existing resolver.

```ts
import { notFound } from "next/navigation";
import { locale as rootLocale } from "next/root-params";
import { locales } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/types";

export async function getLocale(): Promise<Locale> {
  const current = await rootLocale();
  if (!current || !locales.includes(current as Locale)) notFound();
  return current as Locale;
}
```

### Step 4: `lib/i18n/request/server.ts` loads messages by resolved locale

```ts
import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { getLocale } from "@/lib/params/server";
import type enMessages from "@/lib/i18n/messages/en.json";
import { routing } from "@/lib/i18n/routing";

const messageLoaders: Record<string, () => Promise<{ default: typeof enMessages }>> = {
  "en-US": () => import("@/lib/i18n/messages/en.json"),
  "fr-FR": () => import("@/lib/i18n/messages/fr.json"),
};

// Read the root param, not next-intl's request locale, which reads the
// `x-next-intl-locale` request header and fails the layout's static shell.
export default getRequestConfig(async () => {
  const requested = await getLocale();
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  const loader = messageLoaders[locale];
  const messages = (await loader()).default as typeof enMessages;
  return { locale, messages };
});
```

### Step 5: Extend `proxy.ts`

The template's proxy renews an expired shopper token, sends a signed-out visit to an account page to sign-in, and negotiates Markdown (Step 9); otherwise it returns `NextResponse.next()`. Compose next-intl in place of that `NextResponse.next()`, so next-intl negotiates the public URL for every page request that is not a redirect or a Markdown rewrite. Keep the token renewal around it: the renewed cookies go on the request next-intl forwards and on the response it returns.

```ts
import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";

import { getAccountSignInPath } from "@/lib/customer/request";
import { routing } from "@/lib/i18n/routing";
import { getMarkdownRewritePath } from "@/lib/markdown/representation";
import { refreshShopperCookies, serializeShopperCookie } from "@/lib/sfcc/shopper/server";

const handleI18n = createMiddleware(routing);

export async function proxy(request: NextRequest): Promise<Response> {
  const renewed = await refreshShopperCookies(request.headers.get("cookie"));
  for (const cookie of renewed ?? []) {
    if (cookie.maxAge > 0) request.cookies.set(cookie.name, cookie.value);
    else request.cookies.delete(cookie.name);
  }

  const response = route(request);
  for (const cookie of renewed ?? []) {
    response.headers.append("Set-Cookie", serializeShopperCookie(cookie));
  }
  return response;
}

function route(request: NextRequest): Response {
  const signInPath = getAccountSignInPath(request.nextUrl, request.headers.get("cookie"));
  if (signInPath) return NextResponse.redirect(new URL(signInPath, request.url));
  const markdownPath = getMarkdownRewritePath(request);
  if (markdownPath) {
    return NextResponse.rewrite(new URL(`${markdownPath}${request.nextUrl.search}`, request.url));
  }
  return handleI18n(request);
}
```

`getAccountSignInPath` matches `/account` paths without a locale prefix. With locale-prefixed URLs, pass it the pathname with the prefix removed; until then the account layout's own redirect still sends signed-out visitors to sign-in, without the page they asked for.

Replace the matcher. The template's matchers run the proxy only for a request with one of its jobs: token renewal (the `sfcc_rt` cookie without `sfcc_at`), account pages, `.md` mirrors, and an `Accept` header naming `text/markdown`. Locale negotiation has to see every page request, so those conditional entries no longer fit, and every page request and prefetch runs the proxy again. Replace them with the `.md` mirror families and a catch-all that skips `/api`, `/md`, Eve, BotID's request path, Next.js and Vercel internals, and any path with a file extension (which covers `robots.txt`, sitemaps, `llms.txt`, and the named metadata files):

```ts
export const config = {
  matcher: [
    "/:page(index|search).md",
    "/:resource(collections|products)/:handle.md",
    "/((?!api|md(?:/|$)|eve(?:/|$)|_eve_internal(?:/|$)|149e9513-01fa-4fb0-aad4-566afd725d1b/|_next/static|_next/image|_next/data|_vercel|favicon.ico|.*\\..*).*)",
  ],
};
```

Downstream applications must be able to add Route Handlers such as `/api/custom` without sending them through locale middleware.

Keep Eve's `/eve/v1/` and `/_eve_internal/` routes outside locale negotiation, and keep `/api/cart` and `/api/agent/session` unlocalized. The agent endpoint's routes stay outside it too: the catch-all skips `/api/ucp/mcp` and `/api/ucp/handoff` with the rest of `/api`, and `/.well-known/ucp` because the path holds a dot. The page the handoff route redirects to, `app/checkout/handoff/page.tsx`, moves under `app/[locale]/` with the rest of checkout and takes its copy from the catalogs; the route redirects to the unprefixed `/checkout/handoff`, `/checkout`, and `/cart`, which the locale middleware resolves like any other page. The handoff copies an agent's cart into the opener's own basket, so `lib/ucp/handoff/server.ts` reads the market from the locale cookie as `app/api/cart/route.ts` does: a basket it creates is in that market's currency, and its cart changes name that market's locale. A matcher entry that does match `/.well-known/` must pass `/.well-known/ucp` through untouched, since a UCP profile is served without a rewrite or a redirect. List every market the storefront sells in as `UCP_MARKETS` in `lib/ucp/market/index.ts`, so a request's `context` selects the country, currency, and language; the locale cookie never does. BotID's requests under `/149e9513-01fa-4fb0-aad4-566afd725d1b/` stay outside it too: a locale rewrite sends them to the not-found page. `botIdProtectedRoutes` in `lib/botid/index.ts` lists sign-in, registration, the profile page, and checkout by the path the browser posts to, so with locale-prefixed URLs list each as `*/account/sign-in` and so on (`*` spans segments); a path left unprefixed there is refused for every shopper when BotID is on. If Shop Agent is enabled, carry and validate the copy locale explicitly for conversation context and navigation outputs without allowing client context to select a cart. Keep Next.js request/cache APIs out of Eve's runtime imports.

The file is `proxy.ts` (Next.js 16 convention), not `middleware.ts`.

### Step 6: Internal hrefs — keep the template `Link`

Per "Cache Components compatibility E", leave `Link` from `@/components/ui/link` in place and pass locale-prefixed hrefs from the server. Inspect product cards, menus, breadcrumbs, search, cart, and pagination so navigation retains the selected language without a negotiation redirect. Use next-intl's client navigation only in the locale switcher, preserving the resource and query parameters. For programmatic server redirects, see "Cache Components compatibility F".

### Step 7: `lib/seo/index.ts` — locale-aware canonicals + hreflang alternates

Keep this module universal: callers resolve and validate the locale on the server, then pass it explicitly. Do not import the server root-param resolver into `index.ts`.

`buildAlternates` already lives there beside `normalizePath`, `toSearchParams`, and `buildCanonicalPath`, which strips `cursor`. Add only `withLocalePath(locale, pathname)`, returning `/${locale}` for `/` and the prefixed normalized path otherwise, and the `defaultLocale`, `enabledLocales`, and `Locale` imports. Require `locale: Locale`, prefix the canonical with `withLocalePath(locale, pathname)`, and return `languages` built from `enabledLocales` plus `x-default` from `defaultLocale`, each keyed through `buildCanonicalPath` so search-param handling still applies.

Update every caller to pass its validated locale. Server Components can call `getLocale()` from `lib/params/server.ts`; Route Handlers must validate their own inputs, and Server Actions parse theirs with a module-private `zod` schema.

### Step 8: Sitemap per-locale entries

Edit `app/sitemap/[shard]/route.ts`. For every resource, emit one `<url>` per enabled locale and add `<xhtml:link rel="alternate" hreflang="..." href="..." />` siblings inside each `<url>` pointing at the other locale variants. Add `xmlns:xhtml="http://www.w3.org/1999/xhtml"` to the `<urlset>` opening tag.

```ts
import { enabledLocales } from "@/lib/i18n";

function localizePath(locale: string, pathname: string): string {
  if (pathname === "/") return `/${locale}`;
  return `/${locale}${pathname.startsWith("/") ? pathname : `/${pathname}`}`;
}

// Inside renderShard(): for each item, for each locale, emit a <url> with
// a <loc> at the localized path and an <xhtml:link> per other locale.
```

`app/sitemap.xml/route.ts` (the index) doesn't need locale handling — it only lists shard URLs, which stay locale-agnostic.

### Step 9: Locale-aware Markdown negotiation

`proxy.ts` serves Markdown through `getMarkdownPath()` and `getMarkdownMirrorPath()` in `lib/markdown/representation/index.ts`, which map `/`, `/search`, `/collections/:handle`, `/products/:handle`, and their `.md` mirrors to the unlocalized `app/md/...` handlers. Teach both to accept and strip a validated locale prefix so `/:locale/products/:handle` negotiates like `/products/:handle`, and add locale-prefixed `.md` families to the matcher when those URLs are public. Inspect the handlers before forwarding locale; introduce and validate a copy-locale input where needed rather than assuming they already read it. Preserve search parameters, which carry the selected product options.

### Step 10: Bare `/` and unknown locales

With `localePrefix: "always"`, next-intl's middleware redirects `/` to the negotiated locale; without the proxy change, `/` returns 404. Do not add an `app/(unlocalized)/page.tsx` fallback: a page outside `app/[locale]/` has no root layout, and the build fails with `(unlocalized)/page.tsx doesn't have a root layout`.

Unknown locales and URLs outside every route render Next.js's built-in 404 page, because no root layout applies to them. A branded page needs `app/global-not-found.tsx`, which is experimental (`experimental.globalNotFound`) in this Next.js version; add it only when the user accepts that.

### Step 11: `generateStaticParams` on the locale layout

Keep `export const ensureStatic = "prefetch"` beside it (see "Cache Components compatibility B"):

```ts
import { locales } from "@/lib/i18n";

export const generateStaticParams = async () => {
  return locales.map((locale) => ({ locale }));
};
```

### Step 12: Add or adapt the language selector

Inspect the current navigation. The simplified template does not ship a dormant `LocaleCurrencySelector` to re-enable. Add a leaf language selector, or preserve and extend an existing one. Keep the current resource and query parameters when switching. A copy-language switch must not change the cart or invent a currency choice.

## Verifying

After applying:

```bash
pnpm lint
pnpm build
pnpm dev
# In another terminal, replace locale/handle with actual supported values:
curl -I http://localhost:3000/
curl -I http://localhost:3000/products/actual-handle
curl http://localhost:3000/sitemap.xml
curl http://localhost:3000/sitemap/products-1.xml
curl http://localhost:3000/en-US
```

Smoke-test checklist:

- [ ] Lint and build pass; restart dev after route moves so route types regenerate
- [ ] The build still reports localized storefront routes as partially prerendered (◐)
- [ ] Default copy matches the pre-migration storefront, including custom text
- [ ] Every enabled catalog has matching keys and arguments; zero/one/many, interpolation, errors, and accessibility labels render correctly
- [ ] Client leaves receive only needed namespaces or primitive labels; no copy functions cross the RSC boundary
- [ ] Copy-language switching preserves cart identity, prices, and currency
- [ ] Existing localized installations retain translations, public URLs, providers, and custom commerce behavior
- [ ] API, markdown, cart, checkout, and chat boundaries do not call the Server Component root-param getter
- [ ] Report which fresh and existing-installation migration paths were actually exercised; lint/build alone do not prove migration parity
- [ ] Bare `/` redirects to default locale
- [ ] Each enabled locale serves 200 at its prefix
- [ ] `<html lang>` matches the URL's locale segment
- [ ] Sitemap emits one entry per locale per page
- [ ] Canonical + hreflang alternates appear in page metadata
- [ ] Internal `Link` hrefs preserve the selected locale; legacy unprefixed public URLs still redirect correctly
