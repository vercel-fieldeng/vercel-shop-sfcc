"use client";

import { MinusIcon, PlusIcon, Trash2Icon } from "lucide-react";
import Image from "next/image";

import { ImagePlaceholder } from "@/components/ui/image-placeholder";
import { Link } from "@/components/ui/link";
import { MAX_LINE_QUANTITY, sanitizeQuantity } from "@/lib/cart";
import { useCart, useCartActions } from "@/lib/cart/client";
import { isPendingLine } from "@/lib/cart/store";
import type { CartLine } from "@/lib/cart/types";
import { formatPrice } from "@/lib/money";
import { buildProductUrl } from "@/lib/product";

import { CartWarnings } from "./warnings";

interface CartLineItemsProps {
  lines: CartLine[];
}

export function CartLineItems({ lines }: CartLineItemsProps) {
  const keys = getLineRowKeys(lines);
  return (
    <ul className="grid gap-5" aria-label="Cart items">
      {lines.map((line, index) => (
        <CartLineItem key={keys[index]} item={line} />
      ))}
    </ul>
  );
}

// A new line's ID changes when the server confirms it, so rows key by the variant, which does not; a variant on two lines falls back to the line ID.
function getLineRowKeys(lines: CartLine[]) {
  const keys = lines.map((line) => line.productId);
  return keys.map((key, index) =>
    keys.indexOf(key) === keys.lastIndexOf(key) ? key : lines[index].id,
  );
}

interface CartLineItemProps {
  item: CartLine;
}

function CartLineItem({ item }: CartLineItemProps) {
  const { removeLine, setLineQuantity } = useCartActions();
  const isPending = useCart((state) => state.pending.lines.has(item.id));
  // A coupon changes what every line comes to; a line change only its own.
  const isCostPending = useCart(
    (state) =>
      state.revalidating || state.pending.coupons.size > 0 || state.pending.lines.has(item.id),
  );
  const { image, quantity, title } = item;
  // The server has not confirmed the line yet, so there is no line to change.
  const isUnconfirmed = isPendingLine(item.id);
  const currencyCode = item.total.currencyCode;
  const finalUnitPrice = quantity > 0 ? Number(item.total.amount) / quantity : 0;
  const sellingUnitPrice = Number(item.unitPrice.amount);
  const listUnitPrice = Number(item.listPrice?.amount ?? 0);
  const originalUnitPrice = finalUnitPrice < sellingUnitPrice ? sellingUnitPrice : listUnitPrice;
  const variantLabel = item.options.map((option) => option.value).join(" / ");
  const lineName = variantLabel ? `${title}, ${variantLabel}` : title;
  const href = buildProductUrl(item.productHandle, item.selection);
  const imageContent = image?.url ? (
    <Image
      src={image.url}
      alt={image.altText || title}
      fill
      className="object-cover"
      sizes="100vw"
    />
  ) : (
    <ImagePlaceholder className="size-full" />
  );
  const price = (amount: number) => formatPrice({ amount: String(amount), currencyCode });
  // A typed quantity applies when the field is left or Enter is pressed; anything unreadable puts the current quantity back.
  const commitQuantity = (input: HTMLInputElement) => {
    const next = sanitizeQuantity(input.value, { fallback: quantity });
    input.value = String(next);
    if (next !== quantity) void setLineQuantity(item.id, next);
  };

  return (
    <li className="flex gap-2.5" aria-busy={isPending || undefined} aria-label={title}>
      <Link
        href={href}
        className="relative size-18 shrink-0 cursor-pointer self-start overflow-hidden transition-opacity hover:opacity-80"
      >
        {imageContent}
      </Link>
      <div className="grid min-h-18 min-w-0 flex-1 gap-2.5 pt-0.5">
        <div className="grid gap-2.5">
          <div className="grid gap-1">
            <Link href={href} className="cursor-pointer transition-opacity hover:opacity-70">
              <h3 className="line-clamp-1 text-sm font-medium text-foreground">{title}</h3>
            </Link>
            {variantLabel ? <p className="text-xs text-muted-foreground">{variantLabel}</p> : null}
          </div>
        </div>
        <form
          className="flex items-center gap-1.5 self-end"
          onSubmit={(event) => {
            event.preventDefault();
            const input = event.currentTarget.elements.namedItem("quantity");
            if (input instanceof HTMLInputElement) commitQuantity(input);
          }}
        >
          <div
            aria-label="Item quantity"
            className="grid h-6 grid-cols-[1.75rem_1.5rem_1.75rem] rounded-full ring-1 ring-border ring-inset"
            role="group"
          >
            <button
              type="button"
              aria-label={`Decrease quantity: ${lineName}`}
              className="flex h-6 cursor-pointer items-center justify-center p-0 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={isUnconfirmed || quantity <= 1}
              onClick={() => void setLineQuantity(item.id, quantity - 1)}
            >
              <MinusIcon className="size-3 shrink-0" />
            </button>
            <input
              key={quantity}
              name="quantity"
              defaultValue={quantity}
              inputMode="numeric"
              aria-label={`Quantity: ${lineName}`}
              className="h-6 w-6 rounded-full bg-transparent text-center text-xs font-medium tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed"
              disabled={isUnconfirmed}
              onBlur={(event) => commitQuantity(event.currentTarget)}
            />
            <button
              type="button"
              aria-label={`Increase quantity: ${lineName}`}
              className="flex h-6 cursor-pointer items-center justify-center p-0 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={isUnconfirmed || quantity >= MAX_LINE_QUANTITY}
              onClick={() => void setLineQuantity(item.id, quantity + 1)}
            >
              <PlusIcon className="size-3 shrink-0" />
            </button>
          </div>
          <button
            type="button"
            className="flex cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
            disabled={isUnconfirmed}
            aria-label={`Remove item: ${lineName}`}
            onClick={() => void removeLine(item.id)}
          >
            <Trash2Icon className="size-4" />
          </button>
        </form>
        <CartWarnings lineId={item.id} />
      </div>
      <div className="grid gap-0.5 self-start py-0.5 text-right font-mono text-sm tabular-nums tracking-tight">
        <span
          className="font-medium text-foreground data-[pending=true]:text-muted-foreground"
          data-pending={isCostPending || !currencyCode}
        >
          {isCostPending || !currencyCode ? "Updating…" : price(finalUnitPrice)}
        </span>
        {!isCostPending && currencyCode && originalUnitPrice > finalUnitPrice ? (
          <span className="text-xs text-muted-foreground line-through">
            {price(originalUnitPrice)}
          </span>
        ) : null}
      </div>
    </li>
  );
}
