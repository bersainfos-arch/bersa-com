/**
 * Adapter from the native BERSA-LM runtime to the existing chat provider
 * contract. It does not call a remote inference API.
 *
 * The async stream delegates to the native runtime's cancellable token loop.
 */
import type { BersaModelRuntime } from "../model/runtime";
import type { BersaArtifactStore } from "../model/artifact-store";
import type { BersaR2Bucket } from "../model/cloudflare-r2-store";
import { loadActiveBersaModel, type BersaActiveRuntimeLoadOptions } from "../model/active-model-loader";
import type { BersaTokenizer } from "../model/tokenizer";
import {
  BersaAIError,
  type BersaGenerationRequest,
  type BersaProvider,
} from "./types";

export interface BersaNativeProviderOptions {
  readonly runtime: BersaModelRuntime;
  readonly tokenizer: BersaTokenizer;
}

function buildPrompt(request: BersaGenerationRequest): string {
  return request.messages
    .map((message) => {
      const role = message.role === "system" ? "system"
        : message.role === "assistant" ? "assistant" : "user";
      return `<| ${role} |>\n${message.content.trim()}\n`;
    })
    .join("\n") + "<| assistant |>\n";
}

/** Uses an already-loaded BERSA-owned model and its matching tokenizer. */
export function createNativeBersaProvider(options: BersaNativeProviderOptions): BersaProvider {
  const { runtime, tokenizer } = options;
  if (tokenizer.tokens.length !== runtime.config.vocabularySize
    || tokenizer.tokens[0] !== "<pad>" || tokenizer.tokens[1] !== "<unk>"
    || tokenizer.tokens[2] !== "<bos>" || tokenizer.tokens[3] !== "<eos>") {
    throw new Error("Native BERSA tokenizer does not match the loaded model vocabulary.");
  }

  function buildPromptTokenIds(request: BersaGenerationRequest): number[] {
    if (request.signal?.aborted) throw new BersaAIError("BERSA generation was cancelled.", 499);
    const prompt = buildPrompt(request);
    const promptTokenIds = [2, ...tokenizer.encode(prompt)];
    if (promptTokenIds.length > runtime.config.maximumSequenceLength) {
      throw new BersaAIError("La conversation dépasse la fenêtre de contexte du modèle BERSA.", 413);
    }
    return promptTokenIds;
  }

  function generationLimits(request: BersaGenerationRequest) {
    return {
      maxNewTokens: Math.min(
        Math.max(1, Math.floor(request.maxTokens ?? 512)),
        runtime.status().maximumNewTokens,
      ),
      temperature: request.temperature ?? 0.4,
      topK: Math.min(40, tokenizer.tokens.length),
      eosTokenId: 3,
      // Never expose padding, unknown, BOS or reserved unused vocabulary slots.
      bannedTokenIds: tokenizer.tokens.flatMap((token, tokenId) =>
        tokenId === 0 || tokenId === 1 || tokenId === 2 || token.startsWith("<unused_")
          ? [tokenId] : []),
    };
  }

  function generateText(request: BersaGenerationRequest): string {
    const promptTokenIds = buildPromptTokenIds(request);
    const generated = runtime.generate(promptTokenIds, generationLimits(request));
    if (request.signal?.aborted) throw new BersaAIError("BERSA generation was cancelled.", 499);
    const text = tokenizer.decode(generated.generatedTokenIds).trim();
    if (!text) throw new BersaAIError("Le modèle BERSA n'a produit aucun texte.", 502);
    return text;
  }

  return {
    kind: "self-hosted",
    async generate(request) {
      return generateText(request);
    },
    async *stream(request) {
      const promptTokenIds = buildPromptTokenIds(request);
      const iterator = runtime.stream(promptTokenIds, {
        ...generationLimits(request),
        ...(request.signal ? { signal: request.signal } : {}),
      });
      let emitted = false;
      while (true) {
        const item = await iterator.next();
        if (item.done) break;
        const chunk = tokenizer.decode([item.value.tokenId]);
        if (chunk) {
          emitted = true;
          yield chunk;
        }
      }
      if (!emitted) throw new BersaAIError("Le modèle BERSA n'a produit aucun texte.", 502);
    },
    async health() {
      return runtime.status().loaded;
    },
  };
}

export interface BersaLoadedNativeProvider {
  readonly versionId: string;
  readonly provider: BersaProvider;
  /** Retained so the lifecycle manager can release model weights on shutdown. */
  readonly runtime: BersaModelRuntime;
}

/** One-step startup helper for a BERSA-owned artifact store. */
export async function loadActiveNativeBersaProvider(
  store: BersaArtifactStore,
  options: BersaActiveRuntimeLoadOptions,
): Promise<BersaLoadedNativeProvider> {
  const loaded = await loadActiveBersaModel(store, options);
  return {
    versionId: loaded.versionId,
    runtime: loaded.runtime,
    provider: createNativeBersaProvider({
      runtime: loaded.runtime,
      tokenizer: loaded.tokenizer,
    }),
  };
}

/** Cloudflare R2 entry point; caller supplies its own configured bucket binding. */
export async function loadNativeBersaProviderFromR2(
  bucket: BersaR2Bucket,
  options: BersaActiveRuntimeLoadOptions,
): Promise<BersaLoadedNativeProvider> {
  const { createBersaR2ArtifactStore } = await import("../model/cloudflare-r2-store");
  return loadActiveNativeBersaProvider(createBersaR2ArtifactStore(bucket), options);
}
