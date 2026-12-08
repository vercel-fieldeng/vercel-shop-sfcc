import { Parser } from "htmlparser2";

import { summarizeText } from "@/lib/content";
import { sanitizeHtml } from "@/lib/html/server";
import type { ContentPage } from "@/lib/pages/types";
import type { ShopPolicy } from "@/lib/policies/types";
import type { SfccContentAsset } from "@/lib/sfcc/types";

const BLOCK_TAGS = new Set([
  "blockquote",
  "br",
  "dd",
  "div",
  "dt",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "li",
  "p",
  "table",
  "tr",
]);
const CELL_TAGS = new Set(["td", "th"]);
const SKIPPED_TAGS = new Set(["script", "style"]);

// The words of an HTML body, one block per line and table cells apart, for a reader that takes no markup.
export function htmlToPlainText(html: string): string {
  let text = "";
  let skipped = 0;
  const parser = new Parser({
    onclosetag(name) {
      if (SKIPPED_TAGS.has(name)) skipped = Math.max(0, skipped - 1);
      else if (BLOCK_TAGS.has(name)) text += "\n";
      else if (CELL_TAGS.has(name)) text += " | ";
    },
    onopentag(name) {
      if (SKIPPED_TAGS.has(name)) skipped++;
      else if (BLOCK_TAGS.has(name)) text += "\n";
    },
    ontext(value) {
      if (skipped === 0) text += value;
    },
  });
  parser.write(html);
  parser.end();
  return text
    .split("\n")
    .map((line) =>
      line
        .replace(/\s+/g, " ")
        .replace(/( \|)+ ?$/, "")
        .trim(),
    )
    .filter(Boolean)
    .join("\n");
}

// A content asset's body is HTML as a merchant wrote it, so it is sanitized here, before anything renders it.
export function transformSfccPolicy(asset: SfccContentAsset): ShopPolicy {
  return {
    body: sanitizeHtml(asset.c_body ?? ""),
    handle: asset.id,
    title: asset.name || asset.pageTitle || asset.id,
  };
}

export function transformSfccPage(asset: SfccContentAsset): ContentPage {
  const title = asset.name || asset.pageTitle || asset.id;
  const body = sanitizeHtml(asset.c_body ?? "");
  return {
    body,
    handle: asset.id,
    seo: {
      description:
        asset.pageDescription || asset.description || summarizeText(htmlToPlainText(body)),
      title: asset.pageTitle || title,
    },
    title,
  };
}
