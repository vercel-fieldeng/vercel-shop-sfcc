import { Price } from "@/components/product/price";
import type { CheckoutDiscount, CheckoutLine } from "@/lib/checkout/types";
import type { Money } from "@/lib/money/types";

export function OrderLines({ lines }: { lines: CheckoutLine[] }) {
  return (
    <ul className="grid gap-2.5">
      {lines.map((line) => (
        <li className="flex items-baseline justify-between gap-5 text-sm" key={line.id}>
          <span>
            {line.title}
            <span className="text-muted-foreground"> × {line.quantity}</span>
          </span>
          <Price amount={line.total.amount} currencyCode={line.total.currencyCode} />
        </li>
      ))}
    </ul>
  );
}

export function DiscountRows({ discounts }: { discounts: CheckoutDiscount[] }) {
  return discounts.map((discount) => (
    <TotalRow
      key={discount.code}
      label={discount.code ? `Discount (${discount.code})` : "Discount"}
      value={discount.amount}
    />
  ));
}

export function TotalRow({
  emphasis = false,
  label,
  value,
}: {
  emphasis?: boolean;
  label: string;
  value: Money;
}) {
  return (
    <div
      className={
        emphasis
          ? "flex items-baseline justify-between text-base font-medium"
          : "flex items-baseline justify-between text-sm text-muted-foreground"
      }
    >
      <span>{label}</span>
      <Price amount={value.amount} currencyCode={value.currencyCode} />
    </div>
  );
}
