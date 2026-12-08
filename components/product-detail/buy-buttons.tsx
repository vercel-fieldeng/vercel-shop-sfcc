"use client";

import { MinusIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { useCartDrawer } from "@/components/cart/context";
import { Button } from "@/components/ui/button";
import { MAX_LINE_QUANTITY } from "@/lib/cart";
import { useCartActions } from "@/lib/cart/client";
import { useProductSelection } from "@/lib/product/client";

interface BuyButtonsProps {
  onAddToCart?: () => void;
  quantityPicker?: boolean;
}

// Adds the selected variant. The cart shows the line at once, from what the picker already knows about the variant.
export function BuyButtons({ onAddToCart, quantityPicker = true }: BuyButtonsProps) {
  const { product, selectedVariant } = useProductSelection();
  const { addItem } = useCartActions();
  const { openOverlay } = useCartDrawer();
  const [pending, setPending] = useState(false);
  const [quantity, setQuantity] = useState(1);

  const isOutOfStock = selectedVariant ? !selectedVariant.availableForSale : false;
  const canAdd = Boolean(selectedVariant) && !isOutOfStock && !pending;
  const buttonText = pending
    ? "Adding to Cart..."
    : !selectedVariant
      ? "Unavailable"
      : isOutOfStock
        ? "Out of Stock"
        : "Add to Cart";

  return (
    <form
      className="grid gap-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!selectedVariant || !canAdd) return;
        onAddToCart?.();
        openOverlay();
        setPending(true);
        void addItem({
          preview: {
            image: selectedVariant.image,
            listPrice: selectedVariant.compareAtPrice,
            options: selectedVariant.selectedOptions,
            productHandle: product.handle,
            selection: selectedVariant.selection,
            title: product.title,
            unitPrice: selectedVariant.price,
          },
          productId: selectedVariant.id,
          quantity,
        }).finally(() => setPending(false));
      }}
    >
      <div className="flex flex-wrap gap-2.5">
        {quantityPicker ? (
          <div
            aria-label="Item quantity"
            className="grid h-12 w-32 shrink-0 grid-cols-[3rem_2rem_3rem] rounded-lg bg-background ring-1 ring-border ring-inset"
            role="group"
          >
            <button
              type="button"
              aria-label="Decrease quantity"
              className="flex size-12 cursor-pointer items-center justify-center p-0 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={quantity === 1}
              onClick={() => setQuantity((currentQuantity) => Math.max(1, currentQuantity - 1))}
            >
              <MinusIcon className="size-4 shrink-0" />
            </button>
            <span
              aria-live="polite"
              className="flex h-12 w-8 items-center justify-center text-sm font-medium tabular-nums"
              role="status"
            >
              {quantity}
            </span>
            <button
              type="button"
              aria-label="Increase quantity"
              className="flex size-12 cursor-pointer items-center justify-center p-0 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={quantity === MAX_LINE_QUANTITY}
              onClick={() =>
                setQuantity((currentQuantity) => Math.min(MAX_LINE_QUANTITY, currentQuantity + 1))
              }
            >
              <PlusIcon className="size-4 shrink-0" />
            </button>
          </div>
        ) : null}
        <Button type="submit" disabled={!canAdd} className="h-12 min-w-40 flex-1 justify-center">
          {buttonText}
        </Button>
      </div>
    </form>
  );
}
