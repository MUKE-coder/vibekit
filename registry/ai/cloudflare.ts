/**
 * Cloudflare AI Gateway.
 *
 * Unlike the other two this is a proxy in front of a provider rather than a
 * provider itself: it adds caching, rate limiting, retries and analytics, and
 * you still authenticate with the upstream provider's key. So a model id here
 * is "provider/model" and the provider half picks which upstream path the
 * request takes.
 *
 * Only the OpenAI-compatible upstreams are wired, which is most of them. If
 * you need a provider that is not OpenAI-compatible, use the Vercel AI Gateway
 * or OpenRouter instead rather than special-casing it here.
 *
 * Env:
 *   CLOUDFLARE_ACCOUNT_ID       from the Cloudflare dashboard URL
 *   CLOUDFLARE_GATEWAY_ID       the gateway's name, which you chose
 *   CLOUDFLARE_GATEWAY_TOKEN    optional, if the gateway is authenticated
 *   OPENAI_API_KEY              the upstream key the gateway forwards
 */

import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";

const clients = new Map<string, ReturnType<typeof createOpenAICompatible>>();

function client(upstream: string) {
  const existing = clients.get(upstream);
  if (existing) return existing;

  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const gatewayId = process.env.CLOUDFLARE_GATEWAY_ID?.trim();
  if (!accountId || !gatewayId) {
    throw new Error(
      "CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_GATEWAY_ID must both be set to use " +
        "the Cloudflare AI Gateway.",
    );
  }

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "OPENAI_API_KEY is not set. The Cloudflare gateway proxies to the upstream " +
        "provider, so the upstream key is still required.",
    );
  }

  const headers: Record<string, string> = {};
  const token = process.env.CLOUDFLARE_GATEWAY_TOKEN?.trim();
  if (token) headers["cf-aig-authorization"] = `Bearer ${token}`;

  const created = createOpenAICompatible({
    name: `cloudflare-${upstream}`,
    baseURL: `https://gateway.ai.cloudflare.com/v1/${accountId}/${gatewayId}/${upstream}`,
    apiKey,
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
  });

  clients.set(upstream, created);
  return created;
}

export function cloudflareModel(modelId: string): LanguageModel {
  // "openai/gpt-5" becomes upstream "openai", model "gpt-5". The gateway needs
  // the upstream in the URL, so the two halves cannot be passed through whole.
  const slash = modelId.indexOf("/");
  if (slash < 1 || slash === modelId.length - 1) {
    throw new Error(
      `Model id "${modelId}" must be "upstream/model", for example "openai/gpt-5", ` +
        "so the gateway knows which upstream to route to.",
    );
  }

  const upstream = modelId.slice(0, slash);
  const model = modelId.slice(slash + 1);
  return client(upstream)(model);
}
