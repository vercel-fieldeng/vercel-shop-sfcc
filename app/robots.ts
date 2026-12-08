import type { MetadataRoute } from "next";

import { CHECKOUT_PATH } from "@/lib/cart";
import { BROWSE_PARAMS } from "@/lib/collections";
import { shopConfig } from "@/lib/config";
import { ACCOUNT_PATH } from "@/lib/customer";

// A filtered or sorted listing is its collection again in another order. The rules stop at /collections/ because a product URL names a variant with the same parameters, `?color=blue&size=md`, and those stay crawlable.
const FILTERED_LISTINGS = BROWSE_PARAMS.flatMap((param) => [
  `/collections/*?${param}=`,
  `/collections/*&${param}=`,
]);

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        allow: "/",
        disallow: [ACCOUNT_PATH, "/api/", "/cart", CHECKOUT_PATH, "/search", ...FILTERED_LISTINGS],
        userAgent: "*",
      },
    ],
    sitemap: `${shopConfig.site.url}/sitemap.xml`,
  };
}
