"use client";

import { useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import { ProductInfoOptions } from "@/components/product-detail/product-info";
import { ProductPrice } from "@/components/product-detail/product-price";
import { buildProductUrl } from "@/lib/product";
import { ProductSelectionProvider, useProductSelection } from "@/lib/product/client";
import type { ProductSelection, ProductSelectionData, ProductVariant } from "@/lib/product/types";

// The product page's picker: the URL names the selection, so a choice replaces the URL and the server answers with that variant's gallery.
export function ProductForm({
  children,
  product,
  selection,
}: {
  children: ReactNode;
  product: ProductSelectionData;
  selection: ProductSelection;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  return (
    <ProductSelectionProvider
      initialSelection={selection}
      product={product}
      onSelect={(next) => {
        router.replace(buildProductUrl(product.handle, next, searchParams), { scroll: false });
      }}
    >
      {children}
    </ProductSelectionProvider>
  );
}

export function ProductFormOptions() {
  const { options, select } = useProductSelection();
  return <ProductInfoOptions options={options} onSelectValue={select} />;
}

export function ProductFormPrice({
  fallbackVariant,
}: {
  /** Priced when the selection names no variant. */
  fallbackVariant?: Pick<ProductVariant, "compareAtPrice" | "price">;
}) {
  const { selectedVariant } = useProductSelection();
  const variant = selectedVariant ?? fallbackVariant;
  if (!variant) return null;
  return (
    <ProductPrice
      amount={variant.price.amount}
      currencyCode={variant.price.currencyCode}
      compareAtAmount={variant.compareAtPrice?.amount}
    />
  );
}
