import { CART_API_PATH, CHECKOUT_PATH } from "@/lib/cart";
import { shopConfig } from "@/lib/config";
import { PROFILE_PATH, REGISTER_PATH, SIGN_IN_PATH } from "@/lib/customer";

// Cart writes are frequent, so they take the free Basic check whatever level is configured.
export const CART_CHECK_LEVEL = "basic" as const;

const configuredLevel = { advancedOptions: { checkLevel: shopConfig.botid.checkLevel } };

// The requests the browser sends with a BotID challenge, matched by path without the query. A Server Action posts to the page that calls it, so sign-in, registration, the password change on the profile page, and place order are listed by page. The server checks each one at the same level through lib/botid/server.ts; a path checked there and missing here is refused for every shopper.
export const botIdProtectedRoutes = [
  ...(shopConfig.auth.isEnabled
    ? [SIGN_IN_PATH, REGISTER_PATH, PROFILE_PATH].map((path) => ({
        ...configuredLevel,
        method: "POST",
        path,
      }))
    : []),
  { ...configuredLevel, method: "POST", path: CHECKOUT_PATH },
  { advancedOptions: { checkLevel: CART_CHECK_LEVEL }, method: "POST", path: CART_API_PATH },
  ...(shopConfig.agent.isEnabled
    ? [
        { ...configuredLevel, method: "*", path: "/eve/v1/session" },
        { ...configuredLevel, method: "*", path: "/eve/v1/session/*" },
      ]
    : []),
];
