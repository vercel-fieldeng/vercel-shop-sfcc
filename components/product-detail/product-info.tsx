import { cn } from "cn";
import type { ComponentProps } from "react";

import { isColorOption } from "@/lib/product";
import type { OptionGroupState } from "@/lib/product/types";

import { ColorPicker } from "./color-picker";
import { OptionPicker } from "./option-picker";

interface ProductInfoOptionsProps extends ComponentProps<"div"> {
  compact?: boolean;
  hideImages?: boolean;
  onSelectValue?: (optionId: string, valueId: string) => void;
  options: OptionGroupState[];
}

function ProductInfoOptions({
  compact = false,
  hideImages,
  onSelectValue,
  options,
  className,
  ...props
}: ProductInfoOptionsProps) {
  const isSingleValueOption = (opt: OptionGroupState) => opt.values.length === 1;
  const renderable = options.filter((opt) => opt.values.length > 0);
  if (renderable.length === 0) return null;

  const singleValueOptions = renderable.filter(isSingleValueOption);
  const colorOptions = renderable.filter((opt) => !isSingleValueOption(opt) && isColorOption(opt));
  const otherOptions = renderable.filter((opt) => !isSingleValueOption(opt) && !isColorOption(opt));
  return (
    <div data-slot="product-info-options" className={className} {...props}>
      <div className={cn("grid", compact ? "gap-2.5" : "gap-5")}>
        {singleValueOptions.map((option) => (
          <p key={option.id} className="text-sm font-medium text-foreground/70">
            {option.name}: <span className="text-foreground">{option.values[0]?.name}</span>
          </p>
        ))}

        {colorOptions.map((option) => (
          <ColorPicker
            key={option.id}
            hideImages={hideImages}
            onSelectValue={onSelectValue}
            option={option}
          />
        ))}

        {otherOptions.map((option) => (
          <OptionPicker
            compact={compact}
            key={option.id}
            onSelectValue={onSelectValue}
            option={option}
          />
        ))}
      </div>
    </div>
  );
}

interface ProductInfoDescriptionProps extends ComponentProps<"div"> {
  descriptionHtml: string;
}

function ProductInfoDescription({
  descriptionHtml,
  className,
  ...props
}: ProductInfoDescriptionProps) {
  if (!descriptionHtml) return null;
  return (
    <div data-slot="product-info-description" className={className} {...props}>
      <div
        className="prose prose-sm text-foreground/80"
        // oxlint-disable-next-line react/no-danger -- Product descriptions pass through sanitizeHtml when fetched.
        dangerouslySetInnerHTML={{ __html: descriptionHtml }}
      />
    </div>
  );
}

export { ProductInfoDescription, ProductInfoOptions };
