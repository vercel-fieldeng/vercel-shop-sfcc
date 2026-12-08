export interface SfccTokenResponse {
  access_token: string;
  customer_id?: string;
  expires_in?: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  token_type?: string;
  usid?: string;
}

export interface SfccImage {
  alt?: string;
  disBaseLink?: string;
  height?: number;
  link: string;
  title?: string;
  width?: number;
}

export interface SfccImageGroup {
  images: SfccImage[];
  variationAttributes?: Array<{
    id: string;
    values?: Array<{ value: string }>;
  }>;
  viewType: string;
}

export interface SfccInventory {
  ats?: number;
  backorderable?: boolean;
  id?: string;
  orderable?: boolean;
  preorderable?: boolean;
  stockLevel?: number;
}

/** A product's price in one price book, from the quantity named. Sent when a request asks for `perPricebook`. */
export interface SfccTieredPrice {
  price?: number;
  pricebook?: string;
  quantity?: number;
}

/** The lowest and highest price a price book holds among a master product's variants. Sent when a request asks for `perPricebook`. */
export interface SfccPriceRange {
  maxPrice?: number;
  minPrice?: number;
  pricebook?: string;
}

export interface SfccVariationAttributeValue {
  name?: string;
  orderable?: boolean;
  value: string;
}

export interface SfccVariationAttribute {
  id: string;
  name?: string;
  values?: SfccVariationAttributeValue[];
}

export interface SfccVariant {
  orderable?: boolean;
  price?: number;
  productId: string;
  tieredPrices?: SfccTieredPrice[];
  variationValues?: Record<string, string>;
}

export interface SfccVariationGroup {
  orderable?: boolean;
  position?: number;
  productId: string;
  variationValues?: Record<string, string>;
}

export interface SfccProductRecommendation {
  recommendationType?: {
    displayValue?: string;
    value?: number;
  };
  recommendedItemId?: string;
}

export interface SfccProduct {
  brand?: string;
  /** Average review rating out of five, a custom attribute a site may set. */
  c_rating?: number;
  c_reviewCount?: number;
  currency?: string;
  id: string;
  imageGroups?: SfccImageGroup[];
  inventory?: SfccInventory;
  longDescription?: string;
  master?: {
    masterId: string;
    orderable?: boolean;
    price?: number;
  };
  name?: string;
  pageDescription?: string;
  pageTitle?: string;
  price?: number;
  priceMax?: number;
  priceRanges?: SfccPriceRange[];
  primaryCategoryId?: string;
  recommendations?: SfccProductRecommendation[];
  shortDescription?: string;
  slugUrl?: string;
  type?: {
    bundle?: boolean;
    item?: boolean;
    master?: boolean;
    option?: boolean;
    set?: boolean;
    variant?: boolean;
    variationGroup?: boolean;
  };
  tieredPrices?: SfccTieredPrice[];
  /** A date-time. */
  validFrom?: string;
  variants?: SfccVariant[];
  variationAttributes?: SfccVariationAttribute[];
  variationGroups?: SfccVariationGroup[];
  variationValues?: Record<string, string>;
}

export interface SfccProductSearchHit {
  currency?: string;
  image?: SfccImage;
  orderable?: boolean;
  price?: number;
  priceMax?: number;
  priceRanges?: SfccPriceRange[];
  productId: string;
  productName?: string;
  representedProduct?: { id: string };
  tieredPrices?: SfccTieredPrice[];
}

export interface SfccRefinementValue {
  hitCount?: number;
  label?: string;
  presentationId?: string;
  value: string;
}

export interface SfccRefinement {
  attributeId: string;
  label?: string;
  values?: SfccRefinementValue[];
}

export interface SfccProductSearchResponse {
  hits?: SfccProductSearchHit[];
  limit?: number;
  offset?: number;
  refinements?: SfccRefinement[];
  /** Attribute ID to the value applied, as it was sent. */
  selectedRefinements?: Record<string, string>;
  total?: number;
}

export interface SfccProductResult {
  data?: SfccProduct[];
  limit?: number;
  total?: number;
}

/** A content asset from Shopper Experience. */
export interface SfccContentAsset {
  /** The asset's HTML body, a custom attribute of the content library. */
  c_body?: string;
  description?: string;
  id: string;
  name?: string;
  pageDescription?: string;
  pageTitle?: string;
}

export interface SfccContentSearchResult {
  hits?: SfccContentAsset[];
  limit?: number;
  offset?: number;
  total?: number;
}

export interface SfccContentResult {
  data?: SfccContentAsset[];
  limit?: number;
  total?: number;
}

export interface SfccCategory {
  categories?: SfccCategory[];
  description?: string;
  id: string;
  /** The URL of the category's image. */
  image?: string;
  name?: string;
  pageDescription?: string;
  pageTitle?: string;
  parentCategoryId?: string;
  /** The URL of a smaller image for listings. */
  thumbnail?: string;
}

export interface SfccPriceAdjustment {
  couponCode?: string;
  itemText?: string;
  /** What the adjustment takes off, as a negative amount. */
  price?: number;
  priceAdjustmentId?: string;
  promotionId?: string;
}

export interface SfccCouponItem {
  code: string;
  couponItemId: string;
  /** `applied` when the code discounts something in this basket. */
  statusCode?: string;
  valid?: boolean;
}

export interface SfccBasketItem {
  basePrice?: number;
  /** True for a line a promotion gives away. */
  bonusProductLineItem?: boolean;
  itemId: string;
  /** The line before any discount. */
  price?: number;
  priceAdjustments?: SfccPriceAdjustment[];
  priceAfterItemDiscount?: number;
  priceAfterOrderDiscount?: number;
  productId: string;
  productName?: string;
  quantity: number;
}

export interface SfccAddress {
  address1?: string;
  address2?: string;
  city?: string;
  companyName?: string;
  countryCode?: string;
  firstName?: string;
  fullName?: string;
  lastName?: string;
  phone?: string;
  postalCode?: string;
  stateCode?: string;
}

export interface SfccShippingMethod {
  description?: string;
  id: string;
  name?: string;
  price?: number;
}

export interface SfccShipment {
  shipmentId?: string;
  shippingAddress?: SfccAddress;
  shippingMethod?: SfccShippingMethod;
}

export interface SfccBasket {
  basketId: string;
  billingAddress?: SfccAddress;
  couponItems?: SfccCouponItem[];
  currency?: string;
  customerInfo?: { email?: string };
  lastModified?: string;
  orderPriceAdjustments?: SfccPriceAdjustment[];
  orderTotal?: number;
  paymentInstruments?: Array<{ paymentInstrumentId?: string }>;
  productItems?: SfccBasketItem[];
  /** Products after product discounts. */
  productSubTotal?: number;
  /** Products after product and order discounts. */
  productTotal?: number;
  shipments?: SfccShipment[];
  shippingTotal?: number;
  taxTotal?: number;
  /** A basket for an immediate order, kept apart from the shopper's cart. */
  temporaryBasket?: boolean;
}

export interface SfccShippingMethodResult {
  applicableShippingMethods?: SfccShippingMethod[];
  defaultShippingMethodId?: string;
}

export interface SfccOrder extends Omit<SfccBasket, "basketId" | "paymentInstruments"> {
  creationDate?: string;
  orderNo: string;
  paymentInstruments?: Array<{
    paymentCard?: { cardType?: string; numberLastDigits?: string };
    paymentMethodId?: string;
  }>;
  paymentStatus?: string;
  shippingStatus?: string;
  status?: string;
}

export interface SfccCustomerAddress extends SfccAddress {
  /** The name the customer's address book knows the address by. */
  addressId: string;
  /** The customer's default address. */
  preferred?: boolean;
}

export interface SfccCustomer {
  addresses?: SfccCustomerAddress[];
  authType?: string;
  customerId: string;
  customerNo?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  /** What the customer signs in with. It stays as registered when the email changes. */
  login?: string;
}

export interface SfccCustomerBasketsResult {
  baskets?: SfccBasket[];
  total?: number;
}

export interface SfccCustomerOrdersResult {
  data?: SfccOrder[];
  limit?: number;
  offset?: number;
  total?: number;
}
