import { shopConfig } from "@/lib/config";
import { escapeXml } from "@/lib/seo";
import { getSitemapPagesCount } from "@/lib/seo/server";

export async function GET(): Promise<Response> {
  const [collectionPages, pagePages, productPages] = await Promise.all([
    getSitemapPagesCount("COLLECTION"),
    getSitemapPagesCount("PAGE"),
    getSitemapPagesCount("PRODUCT"),
  ]);

  const childIds = [
    "static",
    ...Array.from({ length: productPages }, (_, i) => `products-${i + 1}`),
    ...Array.from({ length: collectionPages }, (_, i) => `collections-${i + 1}`),
    ...Array.from({ length: pagePages }, (_, i) => `pages-${i + 1}`),
  ];

  const entries = childIds
    .map(
      (id) =>
        `  <sitemap><loc>${escapeXml(`${shopConfig.site.url}/sitemap/${id}.xml`)}</loc></sitemap>`,
    )
    .join("\n");

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</sitemapindex>
`;

  return new Response(body, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
