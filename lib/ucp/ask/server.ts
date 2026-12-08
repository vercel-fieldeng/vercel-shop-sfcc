import { z } from "zod";

import { getPages } from "@/lib/pages/server";
import { getShopPolicies } from "@/lib/policies/server";
import { htmlToPlainText } from "@/lib/sfcc/transforms/content";
import { toStorefrontUrl } from "@/lib/ucp";
import { toLinkType } from "@/lib/ucp/links/server";
import { resolveUcpMarket } from "@/lib/ucp/market";
import { contextSchema, type UcpToolOutcome } from "@/lib/ucp/tools";
import type { UcpLink, UcpMessage } from "@/lib/ucp/types";

const MAX_QUERY_LENGTH = 500;
const MAX_PASSAGES = 3;
const MAX_PASSAGE_LENGTH = 700;

export const askBusinessSchema = z.looseObject({
  context: contextSchema.optional(),
  conversation: z.looseObject({ id: z.string().max(256) }).optional(),
  ids: z.array(z.string().max(256)).max(24).optional(),
  query: z
    .string()
    .trim()
    .min(1)
    .max(MAX_QUERY_LENGTH)
    .describe(
      "A question about the store's shipping, returns, sizing, privacy, terms, or help pages.",
    ),
  signals: z.record(z.string(), z.unknown()).optional(),
});

// Words that say nothing about which passage answers a question.
const STOP_WORDS = new Set(
  (
    "about and any are can could does for from get have how policies policy please store that the " +
    "there this what when where which who will with would you your"
  ).split(" "),
);

// A word reduced far enough that `returns`, `returned`, and `return` agree, and `sizing` meets `size`.
function stem(word: string): string {
  const base = word.replace(/(?:ies|ing|ed|es|s)$/, (ending) => (ending === "ies" ? "y" : ""));
  const kept = base.length >= 3 ? base : word;
  return kept.length > 3 ? kept.replace(/e$/, "") : kept;
}

function stems(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return new Set(words.filter((word) => !STOP_WORDS.has(word)).map(stem));
}

// A stem also meets a longer one it begins, so `ship` finds `shipp` from `shipping`.
function has(words: Set<string>, word: string): boolean {
  if (words.has(word)) return true;
  if (word.length < 4) return false;
  for (const candidate of words) {
    if (candidate.length >= 4 && (candidate.startsWith(word) || word.startsWith(candidate))) {
      return true;
    }
  }
  return false;
}

/** One section of a policy or page: its heading, when it has one, and the text under it. */
interface Passage {
  heading?: string;
  path: string;
  text: string;
  title: string;
}

// A document's sections, split at its headings. The body is HTML the content transform already sanitized.
function toPassages(document: { body: string; path: string; title: string }): Passage[] {
  return document.body.split(/(?=<h[1-6][\s>])/i).flatMap((section): Passage[] => {
    const [first = "", ...rest] = htmlToPlainText(section).split("\n");
    const startsWithHeading = /^<h[1-6][\s>]/i.test(section);
    const text = (startsWithHeading ? rest : [first, ...rest]).join("\n").trim();
    if (!text) return [];
    return [
      {
        ...(startsWithHeading && first ? { heading: first } : {}),
        path: document.path,
        text,
        title: document.title,
      },
    ];
  });
}

// How well a passage answers the question: each of its words found in the passage counts once, twice in its heading, and once more in the document's title.
function score(passage: Passage, question: Set<string>): number {
  const heading = stems(passage.heading ?? "");
  const text = stems(passage.text);
  const title = stems(passage.title);
  let total = 0;
  for (const word of question) {
    total += (has(heading, word) ? 2 : 0) + (has(text, word) ? 1 : 0) + (has(title, word) ? 1 : 0);
  }
  return total;
}

function excerpt(text: string): string {
  if (text.length <= MAX_PASSAGE_LENGTH) return text;
  const cut = text.slice(0, MAX_PASSAGE_LENGTH);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("\n"));
  return `${cut.slice(0, end > 0 ? end + 1 : MAX_PASSAGE_LENGTH).trimEnd()} …`;
}

// A request to change a cart, a checkout, or an order, which `ask` never does.
const OPERATION_REQUEST =
  /\b(?:add|apply|book|buy|cancel|check\s?out|delete|order|place|purchase|put|remove|reserve)\b[^.?!]*\b(?:bag|basket|cart|checkout|code|coupon|discount|for me|order)\b/i;

const NOT_PERFORMED = "No cart, checkout, or order operation was performed.";

// Answers from the store's own policies and pages: the passages that share the most words with the question, quoted as written, with a link to each document quoted. No model is called and nothing is written that the store did not publish.
export async function askBusiness(
  input: z.infer<typeof askBusinessSchema>,
): Promise<UcpToolOutcome> {
  const locale = resolveUcpMarket(input.context);
  const [policies, pages] = await Promise.all([getShopPolicies({ locale }), getPages({ locale })]);
  const passages = [
    ...policies.map((policy) => ({ ...policy, path: `/policies/${policy.handle}` })),
    ...pages.map((page) => ({ ...page, path: `/pages/${page.handle}` })),
  ].flatMap(toPassages);

  const question = stems(input.query);
  const ranked = passages
    .map((passage, position) => ({ passage, position, score: score(passage, question) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.position - b.position);
  const best = ranked[0]?.score ?? 0;
  // A passage far behind the best one shares a word with the question and little else.
  const quoted = ranked
    .filter((entry) => entry.score * 2 >= best)
    .slice(0, MAX_PASSAGES)
    .map(({ passage }) => passage);

  const messages: UcpMessage[] = [];
  const asksOperation = OPERATION_REQUEST.test(input.query);
  if (asksOperation) {
    messages.push({ code: "operation_not_performed", content: NOT_PERFORMED, type: "info" });
  }
  if (input.ids && input.ids.length > 0) {
    messages.push({
      code: "not_found",
      content: "Answers come from the store's policies and pages; the identifiers were not used.",
      type: "info",
    });
  }
  if (input.conversation) {
    messages.push({
      code: "conversation_not_found",
      content: "Conversations are not kept; the question was answered on its own.",
      type: "info",
    });
  }

  const answer =
    quoted.length > 0
      ? quoted
          .map(({ heading, text, title }) => {
            return `${heading ? `${title}: ${heading}` : title}\n${excerpt(text)}`;
          })
          .join("\n\n")
      : "This store has published no policy or help page that answers this question.";
  const links = [...new Map(quoted.map((passage) => [passage.path, passage])).values()].map(
    ({ path, title }): UcpLink => ({ title, type: toLinkType(path), url: toStorefrontUrl(path) }),
  );

  return {
    body: {
      answer: { plain: asksOperation ? `${NOT_PERFORMED}\n\n${answer}` : answer },
      ...(links.length > 0 ? { links } : {}),
      ...(messages.length > 0 ? { messages } : {}),
    },
  };
}
