import { disableRoute } from "eve/channels";
import { type AuthFn, ForbiddenError, localDev, none, vercelOidc } from "eve/channels/auth";
import { eveChannel } from "eve/channels/eve";

import { isBotRequest } from "../../lib/botid/server";
import { readCartCookie } from "../../lib/cart/cookie";
import { shopConfig } from "../../lib/config";
import { getShopperSession } from "../../lib/sfcc/shopper/server";

const anonymous = none<Request>();

const browserAuth: AuthFn<Request> = async (request) => {
  if (await isBotRequest("a Shop Agent request", { headers: request.headers })) {
    throw new ForbiddenError();
  }
  return anonymous(request);
};

export default shopConfig.agent.isEnabled
  ? eveChannel({
      auth: [vercelOidc(), localDev(), browserAuth],
      async onMessage({ eve }) {
        const caller = eve.caller;
        if (!caller) return { auth: null };
        const cookie = eve.request.headers.get("cookie") ?? undefined;
        const cartId = readCartCookie(cookie);
        // Tools run without the shopper's cookies, and a cart answers only to its shopper, so each message carries that shopper's access token.
        const shopper = cartId ? await getShopperSession(cookie).catch(() => undefined) : undefined;
        return {
          auth: {
            ...caller,
            attributes: {
              ...caller.attributes,
              ...(cartId ? { cartId } : {}),
              ...(shopper ? { shopperToken: shopper.accessToken } : {}),
            },
          },
        };
      },
      turnPolicy: "queue",
      uploadPolicy: "disabled",
    })
  : disableRoute();
