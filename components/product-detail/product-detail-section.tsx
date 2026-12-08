import { cn } from "cn";
import { MinusIcon, PlusIcon } from "lucide-react";
import { Suspense } from "react";

import { BuyButtons } from "@/components/product-detail/buy-buttons";
import { ProductOpenGraph } from "@/components/product-detail/open-graph";
import {
  ProductForm,
  ProductFormOptions,
  ProductFormPrice,
} from "@/components/product-detail/product-form";
import {
  ProductInfoDescription,
  ProductInfoOptions,
} from "@/components/product-detail/product-info";
import {
  ColorImageCarouselItems,
  ColorImageGrid,
  ProductMedia,
} from "@/components/product-detail/product-media";
import { ProductPrice } from "@/components/product-detail/product-price";
import { ProductSchema } from "@/components/product-detail/schema";
import { BreadcrumbSchema } from "@/components/schema/breadcrumb-schema";
import { Skeleton } from "@/components/ui/skeleton";
import { shopConfig } from "@/lib/config";
import {
  findVariant,
  getSelectedColorImage,
  getSharedImages,
  hasColorImagePartitioning,
  toSelectionData,
  toStaticOptionGroups,
} from "@/lib/product";
import type { ProductDetails, ProductSelection } from "@/lib/product/types";

export function ProductDetailSection({
  product,
  selectionPromise,
}: {
  product: ProductDetails;
  /** The selection the URL names, over the default variant's. Unawaited, so the product stays in the static shell. */
  selectionPromise: Promise<ProductSelection>;
}) {
  return (
    <>
      <ProductSchema
        product={{
          availableForSale: product.availableForSale,
          currencyCode: product.currencyCode,
          description: product.description,
          handle: product.handle,
          images: product.images,
          offerCount: product.variants.length,
          priceRange: product.priceRange,
          sku: product.defaultVariant?.id,
          title: product.title,
          vendor: product.vendor,
        }}
      />
      <ProductOpenGraph
        availableForSale={product.availableForSale}
        price={product.priceRange.minVariantPrice}
      />
      <BreadcrumbSchema
        items={[
          { name: shopConfig.site.name, path: "/" },
          { name: product.title, path: `/products/${product.handle}` },
        ]}
      />
      <div className="grid gap-10 lg:grid-cols-10 lg:items-start lg:gap-5">
        <ProductMediaArea product={product} selectionPromise={selectionPromise} />
        <ProductInfoArea product={product} selectionPromise={selectionPromise} />
      </div>
    </>
  );
}

function ProductMediaArea({
  product,
  selectionPromise,
}: {
  product: ProductDetails;
  selectionPromise: Promise<ProductSelection>;
}) {
  if (!hasColorImagePartitioning(product.options)) {
    return (
      <ProductMedia
        otherImages={product.images}
        videos={product.videos}
        title={product.title}
        className="lg:col-span-6"
      />
    );
  }

  return (
    <ProductMedia
      otherImages={getSharedImages(product.images, product.options)}
      videos={product.videos}
      title={product.title}
      className="lg:col-span-6"
      desktopSlot={
        // Color image is the LCP slot; a pulsing skeleton flashes harder than an empty image canvas.
        <Suspense fallback={<div className="aspect-square w-full" />}>
          <ResolvedColorImageGrid product={product} selectionPromise={selectionPromise} />
        </Suspense>
      }
      mobileSlot={
        <Suspense
          fallback={
            <div className="relative shrink-0 w-full snap-start snap-always overflow-hidden aspect-square" />
          }
        >
          <ResolvedColorImageCarousel product={product} selectionPromise={selectionPromise} />
        </Suspense>
      }
    />
  );
}

async function ResolvedColorImageGrid({
  product,
  selectionPromise,
}: {
  product: ProductDetails;
  selectionPromise: Promise<ProductSelection>;
}) {
  const image = getSelectedColorImage(product, await selectionPromise);
  if (!image) return null;
  return <ColorImageGrid images={[image]} title={product.title} />;
}

async function ResolvedColorImageCarousel({
  product,
  selectionPromise,
}: {
  product: ProductDetails;
  selectionPromise: Promise<ProductSelection>;
}) {
  const image = getSelectedColorImage(product, await selectionPromise);
  if (!image) return null;
  return <ColorImageCarouselItems images={[image]} title={product.title} />;
}

function ProductInfoArea({
  product,
  selectionPromise,
}: {
  product: ProductDetails;
  selectionPromise: Promise<ProductSelection>;
}) {
  const { options, descriptionHtml } = product;
  const singleVariant = product.variants.length === 1;
  const showBuyLabel = product.allVariantsInStock && !singleVariant;
  const allInStock = product.defaultVariant?.availableForSale ?? product.availableForSale;
  const hasOptions = options.some((option) => option.values.length > 1);
  return (
    <div className="grid gap-10 lg:sticky lg:top-20 lg:col-span-4">
      <div
        className="grid data-[uniform-price=true]:gap-10"
        data-uniform-price={product.hasUniformPricing}
      >
        <div data-slot="product-info-header">
          <h1 className="text-foreground text-3xl">{product.title}</h1>
          {product.hasUniformPricing ? (
            <ProductPrice
              amount={product.priceRange.minVariantPrice.amount}
              currencyCode={product.priceRange.minVariantPrice.currencyCode}
              compareAtAmount={product.compareAtPriceRange?.minVariantPrice.amount}
            />
          ) : null}
        </div>

        {singleVariant ? (
          // One variant leaves nothing for the URL to choose, so the whole panel is in the static shell.
          <ProductInfoContent product={product} selection={product.defaultSelection} />
        ) : (
          <Suspense
            fallback={
              <ProductInfoFallback
                allInStock={allInStock}
                hasOptions={hasOptions}
                product={product}
                showLabel={showBuyLabel}
              />
            }
          >
            <ResolvedProductInfo product={product} selectionPromise={selectionPromise} />
          </Suspense>
        )}
      </div>

      <ProductInfoDescription descriptionHtml={descriptionHtml} />
    </div>
  );
}

async function ResolvedProductInfo({
  product,
  selectionPromise,
}: {
  product: ProductDetails;
  selectionPromise: Promise<ProductSelection>;
}) {
  return <ProductInfoContent product={product} selection={await selectionPromise} />;
}

// The picker starts from the selection the server resolved, so server HTML and client state agree on first paint.
function ProductInfoContent({
  product,
  selection,
}: {
  product: ProductDetails;
  selection: ProductSelection;
}) {
  const hasOptions = product.options.some((option) => option.values.length > 1);
  // A URL can name a combination the product lacks; the price then falls back to the default variant's.
  const fallbackVariant = findVariant(product, selection) ?? product.defaultVariant;

  return (
    <ProductForm product={toSelectionData(product)} selection={selection}>
      <div className="grid gap-10">
        {!product.hasUniformPricing ? (
          <div data-slot="product-info-price">
            <ProductFormPrice fallbackVariant={fallbackVariant} />
          </div>
        ) : null}
        {hasOptions ? <ProductFormOptions /> : null}
        <BuyButtons quantityPicker={shopConfig.pdp.quantityPicker.isEnabled} />
      </div>
    </ProductForm>
  );
}

function ProductInfoFallback({
  showLabel,
  allInStock,
  hasOptions,
  product,
}: {
  allInStock: boolean;
  hasOptions: boolean;
  product: ProductDetails;
  showLabel: boolean;
}) {
  return (
    <div className="grid gap-10">
      {!product.hasUniformPricing ? <div className="h-7" aria-hidden /> : null}
      {hasOptions ? (
        <ProductInfoOptions options={toStaticOptionGroups(product)} hideImages />
      ) : null}
      <BuyButtonsFallback allInStock={allInStock} showLabel={showLabel} />
    </div>
  );
}

function QuantityPickerFallback() {
  return (
    <div
      aria-hidden="true"
      className="grid h-12 w-32 shrink-0 grid-cols-[3rem_2rem_3rem] rounded-lg bg-background ring-1 ring-border ring-inset"
    >
      <span className="flex size-12 items-center justify-center opacity-50">
        <MinusIcon className="size-4 shrink-0" />
      </span>
      <span className="flex h-12 w-8 items-center justify-center text-sm font-medium tabular-nums">
        1
      </span>
      <span className="flex size-12 items-center justify-center">
        <PlusIcon className="size-4 shrink-0" />
      </span>
    </div>
  );
}

function BuyButtonsFallback({
  allInStock,
  showLabel,
}: {
  allInStock: boolean;
  showLabel: boolean;
}) {
  return (
    <div className="grid gap-2.5">
      <div className="flex flex-wrap gap-2.5">
        {shopConfig.pdp.quantityPicker.isEnabled ? <QuantityPickerFallback /> : null}
        <div className="flex h-12 min-w-40 flex-1 items-center justify-center rounded-lg bg-primary text-sm font-medium text-primary-foreground">
          {showLabel ? (allInStock ? "Add to Cart" : "Out of Stock") : null}
        </div>
      </div>
    </div>
  );
}

export function ProductDetailSkeleton() {
  return (
    <div aria-busy="true" className="grid gap-10 lg:grid-cols-10 lg:items-start lg:gap-5">
      <div className="lg:col-span-6">
        {/* Media blocks stay static; a pulsing skeleton in the LCP slot flashes harder than an empty image canvas. */}
        <div className="grid gap-5 lg:hidden">
          <div className="-mx-5 aspect-square w-[calc(100%+2.5rem)] bg-accent" />
          <div aria-hidden="true" className="h-1.5" />
        </div>
        <div className="hidden grid-cols-2 gap-2.5 lg:grid">
          <div className="aspect-square w-full bg-accent" />
          <div className="aspect-square w-full bg-accent" />
          <div className="aspect-square w-full bg-accent" />
          <div className="aspect-square w-full bg-accent" />
        </div>
      </div>
      <div className="grid gap-10 lg:sticky lg:top-20 lg:col-span-4">
        <div className="grid gap-10">
          <div>
            <Skeleton className="h-9 w-3/4" />
            <Skeleton className="h-7 w-24" />
          </div>
          <div className="grid gap-10">
            <div className="grid gap-5">
              <Skeleton className="h-5 w-32" />
              <div className="grid gap-2.5">
                <Skeleton className="h-5 w-16" />
                <div className="flex flex-wrap gap-2">
                  {["w-15", "w-16", "w-16", "w-15", "w-15"].map((width, index) => (
                    <Skeleton key={index} className={cn("h-9.5 rounded-lg", width)} />
                  ))}
                </div>
              </div>
            </div>
            <div className="grid gap-2.5">
              <div className="flex flex-wrap gap-2.5">
                {shopConfig.pdp.quantityPicker.isEnabled ? <QuantityPickerFallback /> : null}
                <Skeleton className="h-12 min-w-40 flex-1" />
              </div>
            </div>
          </div>
        </div>
        <div className="grid gap-4">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
        </div>
      </div>
    </div>
  );
}
