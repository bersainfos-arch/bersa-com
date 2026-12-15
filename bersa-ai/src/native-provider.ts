/**
 * Adapter from the native BERSA-LM runtime to the existing chat provider
 * contract. It does not call a remote inference API.
 *
 * Note: the current synchronous model runtime completes inference before
 * stream() emits its buffered text. True token-by-token Worker streaming is
 * a separate runtime capability and is deliberately not simulated here.
 */
import type { BersaModelRuntime } from "../model/runtime";
import type { BersaTokenizer } from "../model/tokenizer";
import {
  BersaAIError,
  type BersaGenerationRequest,
  type BersaProvider,
} from "./types";

export interface BersaNativeProviderOptions {
  readonly runtime: BersaModelRuntime;
  readonly tokenizer: BersaTokenizer;
  readonly outputChunkCharacters?: number;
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
  const chunkCharacters = options.outputChunkCharacters ?? 512;
  if (!Number.isSafeInteger(chunkCharacters) || chunkCharacters < 1 || chunkCharacters > 4096) {
    throw new Error("Native BERSA output chunk size must be between 1 and 4096 characters.");
  }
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
