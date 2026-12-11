/**
 * OpenRouter. One key, several hundred models, including ones no first-party
 * gateway carries.
 *
 * Env:
 *   OPENROUTER_API_KEY   from https://openrouter.ai/keys
 *   OPENROUTER_APP_URL   optional, your site URL. OpenRouter shows it on their
 *                        public leaderboard and uses it for attribution.
 *   OPENROUTER_APP_NAME  optional, same purpose.
 */

import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";

let cached: ReturnType<typeof createOpenRouter> | null = null;

function client() {
  if (cached) return cached;

  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("OPENROUTER_API_KEY is not set. Create one at https://openrouter.ai/keys");
  }

  // These two are optional attribution headers. Sent only when set, because an
  // empty header is worse than an absent one.
  const headers: Record<string, string> = {};
  const referer = process.env.OPENROUTER_APP_URL?.trim();
  const title = process.env.OPENROUTER_APP_NAME?.trim();
  if (referer) headers["HTTP-Referer"] = referer;
  if (title) headers["X-Title"] = title;

  cached = createOpenRouter({
    apiKey,
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
  });
  return cached;
}

export function openRouterModel(modelId: string): LanguageModel {
  return client()(modelId);
}
