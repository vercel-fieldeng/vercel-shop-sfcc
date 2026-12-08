import type { Cart } from "@/lib/cart/types";
import type { CommerceLocale } from "@/lib/config/types";
import { fetchSfccLineProducts } from "@/lib/sfcc/operations/products/server";
import { transformSfccBasket } from "@/lib/sfcc/transforms/cart";
import type { SfccBasket, SfccProduct } from "@/lib/sfcc/types";

// A basket line names only a product ID. Its prices are the basket's own; the image, option labels, and list price come from the products, read together in the basket's currency and the locale named. When that read fails the lines show under the names the basket carries.
export async function toCart(basket: SfccBasket, locale?: CommerceLocale): Promise<Cart> {
  const ids = (basket.productItems ?? []).map((item) => item.productId);
  const products =
    ids.length > 0
      ? await fetchSfccLineProducts(ids, { currency: basket.currency, locale, type: "cart" }).catch(
          () => new Map<string, SfccProduct>(),
        )
      : new Map<string, SfccProduct>();
  return transformSfccBasket(basket, products);
}
