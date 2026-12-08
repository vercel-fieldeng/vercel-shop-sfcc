import { shopConfig } from "@/lib/config";
import { getUcpProfileUrl } from "@/lib/ucp";

export function notFoundMarkdown({ kind }: { kind: "Collection" | "Product" }): string {
  const { url } = shopConfig.site;
  const profileUrl = getUcpProfileUrl();

  return `# ${kind} Not Found

The requested ${kind.toLowerCase()} could not be found.

## Continue browsing

- [Browse all products](${url}/collections/all)
${profileUrl ? `- [UCP profile](${profileUrl}): Live catalog search, prices, and availability for agents\n` : ""}- [Storefront guide](${url}/llms.txt)
- [Sitemap](${url}/sitemap.xml)
`;
}
