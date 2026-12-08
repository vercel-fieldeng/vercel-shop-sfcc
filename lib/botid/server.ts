import { checkBotId } from "botid/server";

import { shopConfig } from "@/lib/config";
import type { ShopConfig } from "@/lib/config/types";

interface BotCheckOptions {
  checkLevel?: ShopConfig["botid"]["checkLevel"];
  // The request's headers, for a caller outside a Server Action or Route Handler.
  headers?: Headers;
  // What to answer when BotID itself fails on Vercel. Refusing is the default; a caller that must stay available while BotID is down allows.
  whenUnchecked?: "allow" | "refuse";
}

// BotID verifies a request only on Vercel. Off Vercel the library's development mode answers instead, and it passes every request, so local development and local production builds run without Vercel credentials. Both signals are the server's own, so no request can turn the check off: `VERCEL` is set on a deployment that exposes system environment variables, and the request context is set by Vercel's runtime on every deployment.
function isOffVercel(): boolean {
  return (
    process.env.VERCEL !== "1" &&
    Reflect.get(globalThis, Symbol.for("@vercel/request-context")) === undefined
  );
}

// True when the request is refused: BotID classified it as a bot, verified bots included, or the check could not run on Vercel. Always false when BotID is off. `what` names the write for the one log line and never holds what the shopper sent.
export async function isBotRequest(
  what: string,
  {
    checkLevel = shopConfig.botid.checkLevel,
    headers,
    whenUnchecked = "refuse",
  }: BotCheckOptions = {},
): Promise<boolean> {
  if (!shopConfig.botid.isEnabled) return false;
  try {
    const verdict = await checkBotId({
      advancedOptions: {
        checkLevel,
        ...(headers ? { headers: Object.fromEntries(headers.entries()) } : {}),
      },
      developmentOptions: { bypass: "HUMAN", isDevelopment: isOffVercel() },
    });
    if (!verdict.isBot) return false;
    console.warn(`BotID refused ${what}: ${verdict.isVerifiedBot ? "verified bot" : "bot"}`);
    return true;
  } catch (error) {
    console.error(
      `BotID could not check ${what}, ${whenUnchecked === "refuse" ? "refused" : "allowed"}:`,
      error instanceof Error ? error.message : "unknown error",
    );
    return whenUnchecked === "refuse";
  }
}
