import type { Money } from "@/lib/money/types";
import type { OptionValueSwatch } from "@/lib/product/types";

export interface AgentProduct {
  available: boolean;
  compareAtPrice: Money | null;
  handle: string;
  image: string | null;
  price: Money;
  title: string;
  vendor: string | null;
}

interface AgentOptionValue {
  /** The value as a product URL carries it. */
  id: string;
  image?: string;
  name: string;
  swatch?: OptionValueSwatch;
}

export interface AgentVariant {
  available: boolean;
  compareAtPrice: Money | null;
  id: string;
  options: { name: string; value: string }[];
  price: Money;
  title: string;
}

export interface AgentProductDetails extends AgentProduct {
  description: string;
  images: string[];
  options: { id: string; name: string; values: AgentOptionValue[] }[];
  variants?: AgentVariant[];
  variantsComplete: boolean;
}

export type CompleteAgentProductDetails = AgentProductDetails & {
  variants: AgentVariant[];
  variantsComplete: true;
};
