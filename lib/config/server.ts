import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
} from "next/constants";

import { SFCC_REQUIRED_ENV } from "../sfcc/env";
import { decodeUcpSecret, UCP_SECRET_ENV, UCP_SECRET_PREVIOUS_ENV } from "../ucp/env";
import { shopConfig } from "./index";
import type {
  NextConfigContext,
  NextConfigFactory,
  NextConfigInput,
  NextConfigPlugin,
  ShopConfig,
} from "./types";

function assertRequiredEnv(phase: string) {
  if (![PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER].includes(phase))
    return;
  // Next typegen uses the production-build phase but does not need commerce credentials.
  if (process.argv.includes("typegen")) return;

  const missingSfcc = SFCC_REQUIRED_ENV.filter((key) => !process.env[key]);

  if (missingSfcc.length > 0) {
    throw new Error(
      `Missing required Salesforce Commerce Cloud environment variables: ${missingSfcc.join(", ")}. See .env.example.`,
    );
  }

  // The UCP endpoint seals cart and checkout IDs, so it needs its secret; a storefront with the endpoint off needs none.
  const ucp: ShopConfig["ucp"] = shopConfig.ucp;
  if (!ucp.isEnabled) return;
  if (!decodeUcpSecret(process.env.UCP_CART_SECRET)) {
    throw new Error(
      `${UCP_SECRET_ENV} must be the base64 of 32 random bytes while shopConfig.ucp.isEnabled is on. See .env.example.`,
    );
  }
  if (
    process.env.UCP_CART_SECRET_PREVIOUS &&
    !decodeUcpSecret(process.env.UCP_CART_SECRET_PREVIOUS)
  ) {
    throw new Error(
      `${UCP_SECRET_PREVIOUS_ENV} must be the base64 of 32 random bytes when it is set. See .env.example.`,
    );
  }
}

async function resolveConfig(config: NextConfigInput, phase: string, context: NextConfigContext) {
  return typeof config === "function" ? config(phase, context) : config;
}

export function withShopConfig(
  nextConfig: NextConfigInput,
  plugins: readonly (NextConfigPlugin | false | null | undefined)[] = [],
): NextConfigFactory {
  return async (phase, context) => {
    assertRequiredEnv(phase);

    let config = await resolveConfig(nextConfig, phase, context);
    for (const plugin of plugins) {
      if (plugin) config = await resolveConfig(await plugin(config), phase, context);
    }
    return config;
  };
}
