/**
 * Autoregressive BERSA token generation.
 * Uses only the supplied BERSA weights and native forward pass.
 */
import type { BersaModelConfig } from "./architecture";
import type { BersaModelWeights } from "./model";
import { bersaStep, createBersaModelKVCache } from "./model";

export interface BersaGenerationOptions {
  readonly maxNewTokens: number;
  /** Zero selects greedy decoding; positive values enable temperature sampling. */
  readonly temperature?: number;
  readonly topK?: number;
  readonly eosTokenId?: number;
  /** Token IDs that must never be sampled (e.g. PAD, BOS and unused vocabulary slots). */
  readonly bannedTokenIds?: readonly number[];
  readonly seed?: number;
  /** Called synchronously after each token is appended, including EOS. */
  readonly onToken?: (tokenId: number, generatedTokenIds: readonly number[]) => void;
}

export interface BersaGenerationResult {
  readonly promptTokenIds: readonly number[];
  readonly generatedTokenIds: readonly number[];
  readonly allTokenIds: readonly number[];
  readonly stopReason: "eos" | "length";
}

function randomGenerator(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4_294_967_296;
  };
}

function validatePromptTokens(promptTokenIds: readonly number[], config: BersaModelConfig): void {
  if (promptTokenIds.length === 0) throw new Error("Generation requires at least one prompt token.");
  if (promptTokenIds.length > config.maximumSequenceLength) {
    throw new Error("Prompt exceeds the configured context window.");
  }
  for (const tokenId of promptTokenIds) {
    if (!Number.isSafeInteger(tokenId) || tokenId < 0 || tokenId >= config.vocabularySize) {
      throw new Error("Prompt token ID is outside the BERSA model vocabulary.");
    }
  }
}

function validateGenerationOptions(
  config: BersaModelConfig,
  options: BersaGenerationOptions,
): { temperature: number; topK: number; eosTokenId: number; seed: number; bannedTokenIds: ReadonlySet<number> } {
  if (!Number.isSafeInteger(options.maxNewTokens) || options.maxNewTokens <= 0) {
    throw new Error("Maximum generated token count must be a positive integer.");
  }
  const temperature = options.temperature ?? 0;
  const topK = options.topK ?? config.vocabularySize;
  const eosTokenId = options.eosTokenId ?? 3;
  const seed = options.seed ?? 1;
  if (!Number.isFinite(temperature) || temperature < 0) {
    throw new Error("Generation temperature must be finite and non-negative.");
  }
  if (!Number.isSafeInteger(topK) || topK <= 0 || topK > config.vocabularySize) {
    throw new Error("Top-k must be a positive integer no larger than the vocabulary.");
  }
  if (!Number.isSafeInteger(eosTokenId) || eosTokenId < 0 || eosTokenId >= config.vocabularySize) {
    throw new Error("EOS token ID is outside the model vocabulary.");
  }
  if (!Number.isSafeInteger(seed)) throw new Error("Generation seed must be a safe integer.");
  const bannedTokenIds = new Set<number>();
  for (const tokenId of options.bannedTokenIds ?? []) {
    if (!Number.isSafeInteger(tokenId) || tokenId < 0 || tokenId >= config.vocabularySize) {
      throw new Error("A banned token ID is outside the model vocabulary.");
    }
    if (tokenId === eosTokenId) continue;
    bannedTokenIds.add(tokenId);
  }
  if (bannedTokenIds.size >= config.vocabularySize - 1) {
    throw new Error("Generation must leave at least one non-banned token available.");
  }
  return { temperature, topK, eosTokenId, seed, bannedTokenIds };
}

function sampleToken(
  logits: Float32Array,
  temperature: number,
  topK: number,
  random: () => number,
  bannedTokenIds: ReadonlySet<number>,
): number {
  if (logits.length === 0) throw new Error("Model returned an empty logits vector.");
  for (const logit of logits) {
    if (!Number.isFinite(logit)) throw new Error("Model returned non-finite logits; generation was stopped.");
  }
  // Greedy decoding is the default path: scan logits in place instead of
  // allocating and sorting a vocabulary-sized candidate array on every token.
  if (temperature === 0) {
    let bestToken = -1;
    let bestLogit = Number.NEGATIVE_INFINITY;
    for (let tokenId = 0; tokenId < logits.length; tokenId += 1) {
      if (bannedTokenIds.has(tokenId)) continue;
      const logit = logits[tokenId]!;
      if (bestToken < 0 || logit > bestLogit) {
        bestLogit = logit;
        bestToken = tokenId;
      }
    }
    if (bestToken < 0) throw new Error("No permitted token remains for BERSA generation.");
    return bestToken;
  }

  const candidates = Array.from({ length: logits.length }, (_, tokenId) => tokenId)
    .filter((tokenId) => !bannedTokenIds.has(tokenId))
    .sort((left, right) => {
      const difference = logits[right]! - logits[left]!;
      return difference === 0 ? left - right : difference;
    })
    .slice(0, topK);
  if (candidates.length === 0) throw new Error("No permitted token remains for BERSA generation.");

  const maximum = logits[candidates[0]!]! / temperature;
  const weights = candidates.map((tokenId) => Math.exp(logits[tokenId]! / temperature - maximum));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let draw = random() * total;
  for (let index = 0; index < candidates.length; index += 1) {
    draw -= weights[index]!;
    if (draw <= 0) return candidates[index]!;
  }
  return candidates[candidates.length - 1]!;
}

export function generateBersaTokens(
  promptTokenIds: readonly number[],
  config: BersaModelConfig,
  weights: BersaModelWeights,
  options: BersaGenerationOptions,
): BersaGenerationResult {
  validatePromptTokens(promptTokenIds, config);
  const { temperature, topK, eosTokenId, seed, bannedTokenIds } = validateGenerationOptions(config, options);
  const random = randomGenerator(seed);
  const generatedTokenIds: number[] = [];
  const allTokenIds = [...promptTokenIds];
  let cache = createBersaModelKVCache(config);
  let lastLogits: ReturnType<typeof bersaStep> = new Float32Array(config.vocabularySize);
  for (let position = 0; position < promptTokenIds.length; position += 1) {
    lastLogits = bersaStep(promptTokenIds[position]!, position, config, weights, cache);
  }
  let stopReason: BersaGenerationResult["stopReason"] = "length";

  for (let step = 0; step < options.maxNewTokens; step += 1) {
    const nextToken = sampleToken(lastLogits, temperature, topK, random, bannedTokenIds);
    generatedTokenIds.push(nextToken);
    allTokenIds.push(nextToken);
    options.onToken?.(nextToken, [...generatedTokenIds]);
    if (nextToken === eosTokenId) {
      stopReason = "eos";
      break;
    }

    if (cache.length >= config.maximumSequenceLength) {
      // Rebase learned position embeddings when the sliding context advances.
      const context = allTokenIds.slice(-config.maximumSequenceLength);
      cache = createBersaModelKVCache(config);
      for (let position = 0; position < context.length; position += 1) {
        lastLogits = bersaStep(context[position]!, position, config, weights, cache);
      }
    } else {
      lastLogits = bersaStep(nextToken, cache.length, config, weights, cache);
    }
  }

  return { promptTokenIds: [...promptTokenIds], generatedTokenIds, allTokenIds, stopReason };
}


export interface BersaTokenStreamEvent {
  readonly tokenId: number;
  readonly generatedTokenIds: readonly number[];
  readonly allTokenIds: readonly number[];
}

export interface BersaAsyncGenerationOptions extends Omit<BersaGenerationOptions, "onToken"> {
  /** Lets the host UI render between tokens. */
  readonly yieldControl?: () => Promise<void>;
  /** Standard cancellation signal supplied by the host application. */
  readonly signal?: AbortSignal;
}

export class BersaGenerationAbortedError extends Error {
  constructor() {
    super("BERSA generation was cancelled.");
    this.name = "AbortError";
  }
}

function throwIfGenerationAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new BersaGenerationAbortedError();
}

/** Cancellable asynchronous stream; ending iteration stops further model steps. */
export async function* streamBersaTokens(
  promptTokenIds: readonly number[],
  config: BersaModelConfig,
  weights: BersaModelWeights,
  options: BersaAsyncGenerationOptions,
): AsyncGenerator<BersaTokenStreamEvent, BersaGenerationResult, void> {
  throwIfGenerationAborted(options.signal);
  validatePromptTokens(promptTokenIds, config);
  const { temperature, topK, eosTokenId, seed, bannedTokenIds } = validateGenerationOptions(config, options);

  const yieldControl = options.yieldControl
    ?? (() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  const random = randomGenerator(seed);
  const generatedTokenIds: number[] = [];
  const allTokenIds = [...promptTokenIds];
  let cache = createBersaModelKVCache(config);
  let lastLogits: ReturnType<typeof bersaStep> = new Float32Array(config.vocabularySize);
  for (let position = 0; position < promptTokenIds.length; position += 1) {
    throwIfGenerationAborted(options.signal);
    lastLogits = bersaStep(promptTokenIds[position]!, position, config, weights, cache);
  }

  let stopReason: BersaGenerationResult["stopReason"] = "length";
  for (let step = 0; step < options.maxNewTokens; step += 1) {
    throwIfGenerationAborted(options.signal);
    const nextToken = sampleToken(lastLogits, temperature, topK, random, bannedTokenIds);
    generatedTokenIds.push(nextToken);
    allTokenIds.push(nextToken);
    yield {
      tokenId: nextToken,
      generatedTokenIds: [...generatedTokenIds],
      allTokenIds: [...allTokenIds],
    };
    if (nextToken === eosTokenId) {
      stopReason = "eos";
      break;
    }
    // Yield only when another token step remains; do not schedule work after
    // the final requested token has already been emitted.
    if (step + 1 >= options.maxNewTokens) continue;
    await yieldControl();
    throwIfGenerationAborted(options.signal);
    if (cache.length >= config.maximumSequenceLength) {
      const context = allTokenIds.slice(-config.maximumSequenceLength);
      cache = createBersaModelKVCache(config);
      for (let position = 0; position < context.length; position += 1) {
        lastLogits = bersaStep(context[position]!, position, config, weights, cache);
      }
    } else {
      lastLogits = bersaStep(nextToken, cache.length, config, weights, cache);
    }
  }

  return { promptTokenIds: [...promptTokenIds], generatedTokenIds, allTokenIds, stopReason };
}
