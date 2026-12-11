/**
 * Vercel AI Gateway. The default.
 *
 * One key reaches every model it carries, with routing, fallbacks and spend
 * visible in the Vercel dashboard. On Vercel with OIDC enabled it can
 * authenticate without a key at all, which is why the key check below is not
 * unconditional: a wrong "missing key" error on a platform that does not need
 * one would be worse than letting the request report the real problem.
 *
 * Env:
 *   AI_GATEWAY_API_KEY   from the AI Gateway tab in the Vercel dashboard.
 *                        Not required when deployed on Vercel with OIDC.
 */

import { createGateway } from "@ai-sdk/gateway";
import type { LanguageModel } from "ai";

let cached: ReturnType<typeof createGateway> | null = null;

function client() {
  if (cached) return cached;

  const apiKey = process.env.AI_GATEWAY_API_KEY?.trim();

  // Outside Vercel there is no OIDC token to fall back on, so a missing key
  // here can only fail. Say so now, naming the variable.
  if (!apiKey && !process.env.VERCEL) {
    throw new Error(
      "AI_GATEWAY_API_KEY is not set. Create one in the Vercel dashboard under " +
        "AI Gateway, or set AI_PROVIDER=openrouter to use OpenRouter instead.",
    );
  }

  cached = createGateway(apiKey ? { apiKey } : {});
  return cached;
}

export function gatewayModel(modelId: string): LanguageModel {
  return client()(modelId);
}
