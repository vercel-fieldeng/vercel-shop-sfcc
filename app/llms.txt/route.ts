import { getCollections } from "@/lib/collections/server";
import { shopConfig } from "@/lib/config";
import { summarizeText } from "@/lib/content";
import { escapeMarkdown } from "@/lib/markdown";
import { getPages } from "@/lib/pages/server";
import { getShopPolicies } from "@/lib/policies/server";
import { isUcpEnabled, UCP_MCP_PATH, UCP_PROFILE_PATH, UCP_VERSION } from "@/lib/ucp";
import { UCP_TOOLS } from "@/lib/ucp/tools/server";

export async function GET(): Promise<Response> {
  const { description, name, url } = shopConfig.site;
  const { locale } = shopConfig.localization;
  const [collections, pages, policies] = await Promise.all([
    getCollections({ limit: 50 }).catch(() => []),
    getPages().catch(() => []),
    getShopPolicies().catch(() => []),
  ]);
  const collectionLinks = collections.map((collection) => {
    const link = `[${escapeMarkdown(collection.title)}](${url}${collection.path})`;
    const summary = summarizeText(collection.description);
    return summary ? `- ${link}: ${escapeMarkdown(summary)}` : `- ${link}`;
  });
  const pageLinks = pages.map((page) => {
    const link = `[${escapeMarkdown(page.title)}](${url}/pages/${page.handle})`;
    const summary = summarizeText(page.seo.description);
    return summary ? `- ${link}: ${escapeMarkdown(summary)}` : `- ${link}`;
  });
  const policyLinks = policies.map(
    (policy) => `- [${escapeMarkdown(policy.title)}](${url}/policies/${policy.handle})`,
  );

  // The agent endpoint is described only while it is on, and only by the tools it serves.
  const agentSection = isUcpEnabled()
    ? `## For agents

This storefront serves the Universal Commerce Protocol (UCP) ${UCP_VERSION} over MCP, for searching the catalog, asking about the store, building a cart, and starting a checkout that the shopper finishes in a browser.

- [UCP profile](${url}${UCP_PROFILE_PATH}): The version, capabilities, and endpoint.
- UCP MCP endpoint: \`POST ${url}${UCP_MCP_PATH}\` with JSON-RPC; \`tools/list\` returns the tools and their schemas.

${UCP_TOOLS.map((tool) => `- \`${tool.name}\`: ${tool.description}`).join("\n")}

Every \`tools/call\` names your platform's UCP profile, an \`https\` URL, in \`meta.ucp-agent.profile\`. Pass the shopper's \`address_country\`, \`currency\`, and \`language\` in \`context\`; prices are integers in ISO 4217 minor units. Back off when the endpoint answers \`429\`.

Cart lines name variant IDs from the catalog tools. A cart's or checkout's \`id\` is what gives access to it: keep the one in the latest response and share it with no one.

Payment always happens in the shopper's browser. \`create_checkout\` and \`complete_checkout\` answer \`requires_escalation\` with a \`continue_url\`; give it to the shopper, and it puts the cart's items and discount codes in the shopper's own cart and opens the storefront's checkout. The link works for 15 minutes and each response carries a new one. The endpoint places no orders, has no order tools, and does not report whether the shopper ordered.`
    : "Carts and checkout are available to shoppers on the storefront pages. This storefront has no agent endpoint for search, carts, or checkout; link shoppers to the product page to buy.";

  return new Response(
    `# ${escapeMarkdown(name)}

> ${escapeMarkdown(summarizeText(description))}

Home, product, collection, and search pages return Markdown with an \`Accept: text/markdown\` header or at the page URL with \`.md\` appended (\`/index.md\` for the home page). Prices and availability are for locale \`${locale}\`.

${agentSection}
${policyLinks.length > 0 ? `\n## Policies\n\n${policyLinks.join("\n")}\n` : ""}${pageLinks.length > 0 ? `\n## Pages\n\n${pageLinks.join("\n")}\n` : ""}
## Browse

- [All products](${url}/collections/all): The full product catalog.
${collectionLinks.length > 0 ? `\n## Collections\n\n${collectionLinks.join("\n")}\n` : ""}
## Discovery

- [Sitemap](${url}/sitemap.xml): Complete index of product, collection, page, and policy URLs.
- [Robots](${url}/robots.txt): Crawl policy.
`,
    {
      headers: {
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
        "Content-Type": "text/plain; charset=utf-8",
      },
    },
  );
}
