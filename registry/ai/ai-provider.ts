/**
 * One model accessor, three gateways behind it.
 *
 * A gateway exists so the project holds ONE key instead of one per provider.
 * You ask for "anthropic/claude-sonnet-4.5" or "openai/gpt-5" and the gateway
 * routes it, bills it and falls back. Swapping gateway is a change to
 * AI_PROVIDER, not a change to any feature code.
 *
 * Usage:
 *   import { generateText } from "ai";
 *   import { chatModel } from "@/lib/ai";
 *
 *   const { text } = await generateText({
 *     model: chatModel(),                      // the default model
 *     prompt: "Summarise this in one line.",
 *   });
 *
 *   const { text } = await generateText({
 *     model: chatModel("anthropic/claude-sonnet-4.5"),
 *     prompt: "...",
 *   });
 *
 * Model ids are "provider/model" in every gateway here, which is why swapping
 * one for another does not touch call sites.
 *
 * Env:
 *   AI_PROVIDER         gateway | openrouter | cloudflare   (default: gateway)
 *   AI_DEFAULT_MODEL    e.g. anthropic/claude-sonnet-4.5
 *   plus the key for whichever provider you chose; see each adapter.
 */

import type { LanguageModel } from "ai";

import { gatewayModel } from "@/lib/ai-gateway";
import { openRouterModel } from "@/lib/ai-openrouter";
import { cloudflareModel } from "@/lib/ai-cloudflare";

export type AiProvider = "gateway" | "openrouter" | "cloudflare";

const PROVIDERS: Record<AiProvider, (modelId: string) => LanguageModel> = {
  gateway: gatewayModel,
  openrouter: openRouterModel,
  cloudflare: cloudflareModel,
};

/**
 * Deliberately not a module-level constant: reading it per call means a test
 * can set the variable and a serverless instance that was warm before the
 * variable changed does not keep the old one forever.
 */
function activeProvider(): AiProvider {
  const raw = (process.env.AI_PROVIDER ?? "gateway").trim().toLowerCase();
  if (raw in PROVIDERS) return raw as AiProvider;
  throw new Error(
    `AI_PROVIDER is "${raw}", which is not one of: ${Object.keys(PROVIDERS).join(", ")}`,
  );
}

/** The model id used when a call site does not name one. */
export function defaultModelId(): string {
  const id = process.env.AI_DEFAULT_MODEL?.trim();
  if (!id) {
    throw new Error(
      "AI_DEFAULT_MODEL is not set. Set it to a provider/model id such as " +
        "anthropic/claude-sonnet-4.5, or pass a model id to chatModel().",
    );
  }
  return id;
}

/**
 * The model to hand to generateText, streamText, generateObject and the rest.
 * Fails closed: a missing key throws here, at the call, rather than producing
 * a request that a provider rejects with something unreadable.
 */
export function chatModel(modelId?: string): LanguageModel {
  return PROVIDERS[activeProvider()](modelId ?? defaultModelId());
}

/** Which gateway is in use, for a health endpoint or a debug line. */
export function aiProviderName(): AiProvider {
  return activeProvider();
}
