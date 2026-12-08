---
name: enable-analytics
description: Enable Vercel Analytics, Vercel Speed Insights, or Google Tag Manager in a Vercel Shop storefront. Use when the user wants page views, Core Web Vitals, or GTM tracking, or asks to turn a storefront's analytics on or off.
---

# Enable Analytics

Vercel Web Analytics and Vercel Speed Insights ship installed and disabled: `analytics.vercel.isEnabled` and `analytics.speedInsights.isEnabled` in `lib/config/index.ts` are `false`, and `components/analytics/index.tsx` renders each provider only behind its flag. Enabling them is a config edit. Google Tag Manager needs a package, an environment variable, and one line in that component.

## Before you start

Ask two questions, then wait for both answers.

### 1. Vercel Analytics and/or Speed Insights?

Both, analytics only, Speed Insights only, or neither — leave both flags `false` for neither.

### 2. Google Tag Manager?

If yes, ask for the container ID (`GTM-XXXXXX`), stored in `NEXT_PUBLIC_GTM_ID`.

## Part A: Vercel Analytics and Speed Insights

Set the selected flags to `true` in `lib/config/index.ts`. Nothing else changes: both packages are dependencies, `components/analytics/index.tsx` gates each provider with `&&`, and `app/layout.tsx` already mounts `<AnalyticsComponents />`.

Only if the storefront lacks the integration, add the selected package with `pnpm add @vercel/analytics` and/or `pnpm add @vercel/speed-insights`, import from the `/next` subpath, and render it inside the existing gate in `components/analytics/index.tsx`.

## Part B: Google Tag Manager

Skip this section if the user did not want GTM.

1. Install the integration: `pnpm add @next/third-parties`.
2. Add this row to the `# Optional` block of `.env.example`, keeping it alphabetical:

   ```bash
   # NEXT_PUBLIC_GTM_ID="GTM-XXXXXX" # Set to load Google Tag Manager; leave unset to skip it.
   ```

3. Add `NEXT_PUBLIC_GTM_ID` to every `env` list in `turbo.json`, keeping each alphabetical; Turborepo's strict mode hides undeclared variables from tasks and leaves them out of cache keys.
4. In `components/analytics/index.tsx`, import `GoogleTagManager` from `@next/third-parties/google`, add `const gtmId = process.env.NEXT_PUBLIC_GTM_ID;` to `AnalyticsComponents`, and render `{gtmId && <GoogleTagManager gtmId={gtmId} />}` in the fragment beside the other providers.

Set the actual value in `.env.local` or in the Vercel dashboard under Environment Variables.

## Guardrails

- Keep providers and their gates in `components/analytics/index.tsx`, and keep it mounted from the root layout even with every provider disabled. Never add a sibling `components/analytics.tsx`, which would shadow the directory import.
- Read the container ID from `NEXT_PUBLIC_GTM_ID`; never hardcode it or use a manual `<script>` tag.
- Do not add next-intl or a root message catalog for analytics, and do not pass a complete catalog to a root `NextIntlClientProvider` in a localized storefront.
