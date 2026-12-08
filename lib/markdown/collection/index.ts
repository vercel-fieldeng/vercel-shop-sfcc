import { describeCollection } from "@/lib/collections";
import type { Collection } from "@/lib/collections/types";
import { shopConfig } from "@/lib/config";
import { escapeMarkdown, markdownFrontmatter } from "@/lib/markdown";
import { getUcpProfileUrl } from "@/lib/ucp";

export function collectionToMarkdown(collection: Collection): string {
  const siteUrl = shopConfig.site.url;
  const description = collection.description || collection.seo.description;
  const sections: string[] = [
    markdownFrontmatter({
      canonicalUrl: new URL(collection.path, siteUrl).toString(),
      description: describeCollection(collection),
      lastUpdated: collection.updatedAt,
      title: collection.title,
    }),
    "",
    `# ${escapeMarkdown(collection.title)}`,
    "",
  ];

  if (description) sections.push(escapeMarkdown(description), "");

  if (collection.image?.url) {
    sections.push(`![${escapeMarkdown(collection.image.altText)}](${collection.image.url})`, "");
  }

  sections.push("## Browse", "", `- Shop: ${new URL(collection.path, siteUrl)}`);
  const profileUrl = getUcpProfileUrl();
  if (profileUrl) {
    sections.push(
      `- Live products, prices, and availability for agents: UCP catalog search, profile at ${profileUrl}`,
    );
  }

  return sections.join("\n");
}
