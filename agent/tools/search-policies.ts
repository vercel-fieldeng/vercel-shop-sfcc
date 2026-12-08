import { defineTool } from "eve/tools";
import { z } from "zod";

import { fetchPages, fetchShopPolicies } from "../../lib/sfcc/operations/content/server";
import { htmlToPlainText } from "../../lib/sfcc/transforms/content";

// Room for every document of a small store; a larger library is cut to the best matches.
const MAX_TOTAL_CHARACTERS = 12_000;
const MAX_DOCUMENT_CHARACTERS = 4000;
const MAX_MATCHES = 3;

interface StoreDocument {
  path: string;
  text: string;
  title: string;
}

function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
}

// How many of the question's words a document uses, counting a word in the title twice.
function score(document: StoreDocument, query: string[]): number {
  const title = new Set(words(document.title));
  const body = new Set(words(document.text));
  return query.reduce(
    (total, word) => total + (title.has(word) ? 2 : 0) + (body.has(word) ? 1 : 0),
    0,
  );
}

export default defineTool({
  description:
    "Read this store's own policy and help pages (shipping, returns, privacy, terms, FAQ, size guide, about) to answer a shopper's question. Returns their text; answer only from it, and say so when it does not cover the question.",
  inputSchema: z.strictObject({
    query: z.string().trim().min(1).max(500).describe("The shopper's question."),
  }),
  execute: async ({ query }) => {
    let documents: StoreDocument[];
    try {
      const [policies, pages] = await Promise.all([fetchShopPolicies(), fetchPages()]);
      documents = [
        ...policies.map((policy) => ({
          path: `/policies/${policy.handle}`,
          text: htmlToPlainText(policy.body),
          title: policy.title,
        })),
        ...pages.map((page) => ({
          path: `/pages/${page.handle}`,
          text: htmlToPlainText(page.body),
          title: page.title,
        })),
      ].filter((document) => document.text);
    } catch {
      return { error: "Store policies are unavailable." };
    }
    if (documents.length === 0) return { error: "This store has published no policies." };

    const total = documents.reduce((sum, document) => sum + document.text.length, 0);
    if (total <= MAX_TOTAL_CHARACTERS) return { documents };

    const queryWords = [...new Set(words(query))];
    const matches = documents
      .map((document) => ({ document, score: score(document, queryWords) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_MATCHES)
      .map(({ document }) => ({
        ...document,
        text: document.text.slice(0, MAX_DOCUMENT_CHARACTERS),
      }));
    return matches.length > 0
      ? { documents: matches }
      : { documents: [], note: "No policy or help page mentions this." };
  },
});
