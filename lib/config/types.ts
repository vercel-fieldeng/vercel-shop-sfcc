import type { initBotId } from "botid/client/core";
import type { NextConfig } from "next";

/** The market a request is for: an ISO 3166-1 alpha-2 country and an ISO 639-1 language, both upper case. */
export interface CommerceLocale {
  country: string;
  language: string;
}

export interface NextConfigContext {
  defaultConfig: NextConfig;
}

export type NextConfigFactory = (
  phase: string,
  context: NextConfigContext,
) => NextConfig | Promise<NextConfig>;

export type NextConfigInput = NextConfig | NextConfigFactory;

export type NextConfigPlugin = (config: NextConfig) => NextConfigInput | Promise<NextConfigInput>;

export interface ShopConfig {
  agent: {
    isEnabled: boolean;
  };
  analytics: {
    speedInsights: {
      isEnabled: boolean;
    };
    vercel: {
      isEnabled: boolean;
    };
  };
  auth: {
    isEnabled: boolean;
  };
  botid: {
    checkLevel: NonNullable<
      NonNullable<
        Parameters<typeof initBotId>[0]["protect"][number]["advancedOptions"]
      >["checkLevel"]
    >;
    isEnabled: boolean;
  };
  localization: CommerceLocale & {
    /** Country to the currency its shoppers are priced in, for markets that do not use the SFCC site's default currency. */
    currencies?: Partial<Record<CommerceLocale["country"], string>>;
    locale: string;
  };
  pdp: {
    quantityPicker: {
      isEnabled: boolean;
    };
    relatedProducts: {
      isEnabled: boolean;
    };
  };
  search: {
    isEnabled: boolean;
  };
  site: {
    description: string;
    name: string;
    url: string;
  };
  ucp: {
    isEnabled: boolean;
  };
}
