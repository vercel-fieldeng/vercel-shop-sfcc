import type { ShopConfig } from "./types";

const defaultUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : "http://localhost:3000";

export const shopConfig = {
  agent: {
    isEnabled: false,
  },
  analytics: {
    speedInsights: {
      isEnabled: false,
    },
    vercel: {
      isEnabled: false,
    },
  },
  auth: {
    isEnabled: true,
  },
  botid: {
    checkLevel: "basic",
    isEnabled: false,
  },
  localization: {
    country: "US",
    language: "EN",
    locale: "en-US" as const,
  },
  pdp: {
    quantityPicker: {
      isEnabled: true,
    },
    relatedProducts: {
      isEnabled: true,
    },
  },
  search: {
    isEnabled: true,
  },
  site: {
    description:
      "A Storefront Built on Vercel Shop. Agent-ready commerce, powered by Salesforce Commerce Cloud, Next, and Eve.",
    name: "Vercel Shop",
    url: defaultUrl,
  },
  ucp: {
    isEnabled: false,
  },
} satisfies ShopConfig;
