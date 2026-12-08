import type { Collection } from "@/lib/collections/types";
import type { Image } from "@/lib/media/types";
import type { SfccCategory } from "@/lib/sfcc/types";

// A category document carries an image as a URL alone, so layout reserves this square until the file loads; the hero and the listing card set their own aspect ratio.
const UNKNOWN_IMAGE_SIZE = 800;

// A category's `image` or `thumbnail`. Only an absolute URL is an image the storefront can load; its host must be one `getSfccImageHosts` returns.
export function toSfccCategoryImage(url: string | undefined, altText: string): Image | null {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  return { altText, height: UNKNOWN_IMAGE_SIZE, url, width: UNKNOWN_IMAGE_SIZE };
}

export function transformSfccCategory(category: SfccCategory): Collection {
  const title = category.name || category.id;
  const description = category.description ?? "";
  return {
    description,
    handle: category.id,
    id: category.id,
    image: toSfccCategoryImage(category.image, title),
    path: `/collections/${category.id}`,
    seo: {
      description: category.pageDescription || description,
      title: category.pageTitle || title,
    },
    title,
  };
}
