import type {
  CustomerAddress,
  CustomerAddressInput,
  CustomerOrder,
  CustomerOrderSummary,
  CustomerProfile,
  OrderLineItem,
} from "@/lib/customer/types";
import type { Money } from "@/lib/money/types";
import type {
  SfccAddress,
  SfccBasketItem,
  SfccCustomer,
  SfccCustomerAddress,
  SfccOrder,
  SfccProduct,
} from "@/lib/sfcc/types";

function money(amount: number | undefined, currencyCode: string): Money {
  return { amount: (amount ?? 0).toFixed(2), currencyCode };
}

export function transformSfccCustomerProfile(customer: SfccCustomer): CustomerProfile {
  return {
    email: customer.email ?? "",
    firstName: customer.firstName ?? null,
    lastName: customer.lastName ?? null,
    login: customer.login,
  };
}

function formatAddress(address: SfccAddress): string[] {
  return [
    address.fullName ?? [address.firstName, address.lastName].filter(Boolean).join(" "),
    address.companyName ?? "",
    address.address1 ?? "",
    address.address2 ?? "",
    [address.city, address.stateCode, address.postalCode].filter(Boolean).join(", "),
    address.countryCode ?? "",
    address.phone ?? "",
  ].filter(Boolean);
}

function toAddress(address: SfccAddress, id: string, isDefault: boolean): CustomerAddress {
  return {
    address1: address.address1 ?? null,
    address2: address.address2 ?? null,
    city: address.city ?? null,
    company: address.companyName ?? null,
    countryCode: address.countryCode ?? null,
    firstName: address.firstName ?? null,
    formatted: formatAddress(address),
    id,
    isDefault,
    lastName: address.lastName ?? null,
    phone: address.phone ?? null,
    postalCode: address.postalCode ?? null,
    stateCode: address.stateCode ?? null,
  };
}

export function transformSfccCustomerAddress(address: SfccCustomerAddress): CustomerAddress {
  return toAddress(address, address.addressId, address.preferred === true);
}

// The address form's fields under SFCC's names. A blank field is sent as null, which removes it.
export function toSfccAddressFields(
  input: CustomerAddressInput,
): Record<keyof Omit<SfccAddress, "fullName">, string | null> {
  return {
    address1: input.address1 || null,
    address2: input.address2 || null,
    city: input.city || null,
    companyName: input.company || null,
    countryCode: input.countryCode || null,
    firstName: input.firstName || null,
    lastName: input.lastName || null,
    phone: input.phone || null,
    postalCode: input.postalCode || null,
    stateCode: input.stateCode || null,
  };
}

export function transformSfccOrderSummary(order: SfccOrder): CustomerOrderSummary {
  return {
    financialStatus: order.paymentStatus?.toUpperCase() ?? null,
    fulfillmentStatus: (order.shippingStatus ?? order.status ?? "created").toUpperCase(),
    id: order.orderNo,
    name: `Order ${order.orderNo}`,
    number: Number(order.orderNo) || 0,
    processedAt: order.creationDate ?? "",
    totalPrice: money(order.orderTotal, order.currency || "USD"),
  };
}

function toLineItem(
  item: SfccBasketItem,
  product: SfccProduct | undefined,
  currencyCode: string,
): OrderLineItem {
  const title = product?.name || item.productName || item.productId;
  const image = product?.imageGroups?.find((group) => group.images.length > 0)?.images[0];
  const options = (product?.variationAttributes ?? []).flatMap((attribute) => {
    const value = product?.variationValues?.[attribute.id];
    if (value === undefined) return [];
    return [attribute.values?.find((candidate) => candidate.value === value)?.name || value];
  });
  return {
    image: image
      ? {
          altText: image.alt || title,
          height: image.height ?? 1024,
          url: image.disBaseLink || image.link,
          width: image.width ?? 1024,
        }
      : null,
    quantity: item.quantity,
    title,
    // What the line came to after its own discounts and its share of the order's.
    totalPrice: money(
      item.priceAfterOrderDiscount ?? item.priceAfterItemDiscount ?? item.price,
      currencyCode,
    ),
    variantTitle: options.join(" / ") || null,
  };
}

// An order line names only a product ID; the image and options come from the product.
export function transformSfccOrder(
  order: SfccOrder,
  products: ReadonlyMap<string, SfccProduct>,
): CustomerOrder {
  const currencyCode = order.currency || "USD";
  const address = order.shipments?.[0]?.shippingAddress;
  return {
    ...transformSfccOrderSummary(order),
    lineItems: (order.productItems ?? []).map((item) =>
      toLineItem(item, products.get(item.productId), currencyCode),
    ),
    shippingAddress: address ? toAddress(address, "shipping", false) : null,
    // Products after every discount, so the rows below add up to the total.
    subtotal: money(order.productTotal ?? order.productSubTotal, currencyCode),
    totalShipping: money(order.shippingTotal, currencyCode),
    totalTax: money(order.taxTotal, currencyCode),
  };
}
