import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import {
  ProductDetailSection,
  ProductDetailSkeleton,
} from "@/components/product-detail/product-detail-section";
import { RecentlyViewedRecorder } from "@/components/product-detail/recently-viewed";
import { RelatedProductsSection } from "@/components/product/related-products-section";
import { Container } from "@/components/ui/container";
import { Page } from "@/components/ui/page";
import { Sections } from "@/components/ui/sections";
import { shopConfig } from "@/lib/config";
import { notFoundForRequest } from "@/lib/errors/server";
import { resolveSelection } from "@/lib/product";
import { getProduct, getSearchIndexProducts } from "@/lib/product/server";
import type { ProductSelection } from "@/lib/product/types";
import { buildAlternates, buildOpenGraph, MISSING_RECORD_METADATA } from "@/lib/seo";
import { PLACEHOLDER_HANDLE } from "@/lib/static-params";

// Built from the handle and the cached product alone, so the title, description, canonical, and share tags are in the prerendered shell. The share image is the product's default image whichever color the URL selects.
async function buildProductMetadata(handle: string): Promise<Metadata> {
  const product = await getProduct({
    handle,
  });
  if (!product) return MISSING_RECORD_METADATA;
  const canonicalPath = `/products/${handle}`;
  const image = product.featuredImage;
  const images = image
    ? [
        {
          alt: image.altText,
          url: image.url,
          ...(image.width > 0 && image.height > 0
            ? { height: image.height, width: image.width }
            : {}),
        },
      ]
    : ["/og-default.png"];
  return {
    alternates: buildAlternates({
      pathname: canonicalPath,
    }),
    description: product.seo.description,
    openGraph: buildOpenGraph({
      description: product.seo.description,
      images,
      title: product.seo.title,
      url: canonicalPath,
    }),
    title: product.seo.title,
    twitter: {
      card: "summary_large_image",
      description: product.seo.description,
      images,
      title: product.seo.title,
    },
  };
}

export async function generateStaticParams() {
  try {
    const { products } = await getSearchIndexProducts({ limit: 1 });
    const first = products[0];
    return [{ handle: first ? first.handle : PLACEHOLDER_HANDLE }];
  } catch {
    return [{ handle: PLACEHOLDER_HANDLE }];
  }
}

export async function generateMetadata({
  params,
}: PageProps<"/products/[handle]">): Promise<Metadata> {
  const { handle } = await params;
  if (handle === PLACEHOLDER_HANDLE) return {};
  return buildProductMetadata(handle);
}

export default function ProductPage({ params, searchParams }: PageProps<"/products/[handle]">) {
  return (
    <Page className="pt-0">
      <Container className="bg-background">
        <Sections>
          <Suspense fallback={<ProductDetailSkeleton />}>
            <ProductPageContent params={params} searchParams={searchParams} />
          </Suspense>
        </Sections>
      </Container>
    </Page>
  );
}

async function ProductPageContent({
  params,
  searchParams,
}: Pick<PageProps<"/products/[handle]">, "params" | "searchParams">) {
  const { handle } = await params;
  if (handle === PLACEHOLDER_HANDLE) notFound();
  const product = await getProduct({
    handle,
  });
  if (!product) return notFoundForRequest();

  // The product is cached and carries every variant, so the URL's selection resolves here without another request; only this promise waits on the request.
  const selectionPromise: Promise<ProductSelection> = searchParams.then((resolvedSearchParams) =>
    resolveSelection(product, resolvedSearchParams ?? {}),
  );
  return (
    <>
      <RecentlyViewedRecorder
        product={{
          featuredImage: product.featuredImage,
          handle: product.handle,
          id: product.id,
          price: product.price,
          title: product.title,
        }}
      />
      <ProductDetailSection product={product} selectionPromise={selectionPromise} />
      {shopConfig.pdp.relatedProducts.isEnabled ? (
        <RelatedProductsSection handle={handle} limit={4} />
      ) : null}
    </>
  );
}
