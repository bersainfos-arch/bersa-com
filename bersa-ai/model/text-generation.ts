/**
 * Text-level BERSA generation using the BERSA tokenizer and native model weights.
 */
import type { BersaModelConfig } from "./architecture";
import type { BersaGenerationOptions, BersaGenerationResult } from "./generation";
import { generateBersaTokens } from "./generation";
import { decodeBersaModelCheckpoint } from "./model-checkpoint";
import type { BersaTokenizer } from "./tokenizer";
import { decodeBersaTokenizer } from "./tokenizer-checkpoint";

export interface BersaTextGenerationOptions extends BersaGenerationOptions {
  /** Receives the progressively decoded text after each generated token. */
  readonly onText?: (text: string, generatedTokenIds: readonly number[]) => void;
}

export interface BersaTextGenerationResult {
  readonly text: string;
  readonly promptTokenIds: readonly number[];
  readonly generatedTokenIds: readonly number[];
  readonly stopReason: BersaGenerationResult["stopReason"];
}

export function generateBersaText(
  prompt: string,
  tokenizer: BersaTokenizer,
  config: BersaModelConfig,
  weights: Parameters<typeof generateBersaTokens>[2],
  options: BersaTextGenerationOptions,
): BersaTextGenerationResult {
  if (tokenizer.tokens.length !== config.vocabularySize) {
    throw new Error("Tokenizer vocabulary size does not match the BERSA model.");
  }
  const beginningTokenId = tokenizer.tokens.indexOf("<bos>");
  if (beginningTokenId < 0) throw new Error("Tokenizer is missing its BOS token.");
  const promptTokenIds = [beginningTokenId, ...tokenizer.encode(prompt)];
  const { onText, onToken, ...generationOptions } = options;
  const generated = generateBersaTokens(promptTokenIds, config, weights, {
    ...generationOptions,
    onToken: (tokenId, generatedTokenIds) => {
      onToken?.(tokenId, generatedTokenIds);
      onText?.(tokenizer.decode(generatedTokenIds), generatedTokenIds);
    },
  });
  return {
    text: tokenizer.decode(generated.generatedTokenIds),
    promptTokenIds,
    generatedTokenIds: generated.generatedTokenIds,
    stopReason: generated.stopReason,
  };
}

export function generateBersaTextFromCheckpoint(
  prompt: string,
  checkpointBytes: Uint8Array,
  tokenizer: BersaTokenizer,
  config: BersaModelConfig,
  options: BersaTextGenerationOptions,
): BersaTextGenerationResult {
  const weights = decodeBersaModelCheckpoint(checkpointBytes, config);
  return generateBersaText(prompt, tokenizer, config, weights, options);
}

/** Generate text using both BERSA-owned model and tokenizer artifacts. */
export function generateBersaTextFromArtifacts(
  prompt: string,
  modelCheckpointBytes: Uint8Array,
  tokenizerCheckpointBytes: Uint8Array,
  config: BersaModelConfig,
  options: BersaTextGenerationOptions,
): BersaTextGenerationResult {
  const tokenizer = decodeBersaTokenizer(tokenizerCheckpointBytes);
  return generateBersaTextFromCheckpoint(
    prompt, modelCheckpointBytes, tokenizer, config, options,
  );
}
