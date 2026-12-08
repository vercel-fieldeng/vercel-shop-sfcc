import { shopConfig } from "@/lib/config";
import { escapeRequestText, markdownFrontmatter } from "@/lib/markdown";
import { getSearchUrl, SEARCH_TERM_MAX_LENGTH } from "@/lib/search";
import { getUcpProfileUrl } from "@/lib/ucp";

function normalizeSearchTerm(query: string | undefined): string {
  const term = query?.replace(/[\s\p{Cc}]+/gu, " ").trim() ?? "";
  return Array.from(term).slice(0, SEARCH_TERM_MAX_LENGTH).join("").trimEnd();
}

export function searchToMarkdown(query: string | undefined): string {
  const siteUrl = shopConfig.site.url;
  const term = normalizeSearchTerm(query);
  const shopPath = term ? getSearchUrl(term) : "/search";

  const title = term ? `Search: ${term}` : "Search";
  const description =
    "Search results change with the live catalog, so this page does not list products.";

  const profileUrl = getUcpProfileUrl();

  return [
    markdownFrontmatter({
      canonicalUrl: new URL(shopPath, siteUrl).toString(),
      description,
      title,
    }),
    "",
    `# ${term ? `Search: ${escapeRequestText(term)}` : "Search"}`,
    "",
    description,
    "",
    "## Search",
    "",
    `- Shop: ${new URL(shopPath, siteUrl)}`,
    ...(profileUrl
      ? [
          `- Live products, prices, and availability for agents: UCP catalog search, profile at ${profileUrl}`,
        ]
      : []),
  ].join("\n");
}
