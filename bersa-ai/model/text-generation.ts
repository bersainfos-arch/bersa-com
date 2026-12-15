/**
 * Text-level BERSA generation using the BERSA tokenizer and native model weights.
 */
import type { BersaModelConfig } from "./architecture";
import type { BersaAsyncGenerationOptions, BersaGenerationOptions, BersaGenerationResult } from "./generation";
import { generateBersaTokens, streamBersaTokens } from "./generation";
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

function validateTextGenerationInputs(prompt: string, tokenizer: BersaTokenizer, config: BersaModelConfig): number {
  if (typeof prompt !== "string") throw new Error("BERSA prompt must be text.");
  if (tokenizer.tokens.length !== config.vocabularySize) {
    throw new Error("Tokenizer vocabulary size does not match the BERSA model.");
  }
  if (new Set(tokenizer.tokens).size !== tokenizer.tokens.length
    || tokenizer.tokens[0] !== "<pad>"
    || tokenizer.tokens[1] !== "<unk>"
    || tokenizer.tokens[2] !== "<bos>"
    || tokenizer.tokens[3] !== "<eos>") {
    throw new Error("Tokenizer reserved tokens or vocabulary IDs are inconsistent.");
  }
  const beginningTokenId = tokenizer.tokens.indexOf("<bos>");
  if (beginningTokenId !== 2) throw new Error("Tokenizer is missing its BOS token at the reserved ID.");
  return beginningTokenId;
}

export function generateBersaText(
  prompt: string,
  tokenizer: BersaTokenizer,
  config: BersaModelConfig,
  weights: Parameters<typeof generateBersaTokens>[2],
  options: BersaTextGenerationOptions,
): BersaTextGenerationResult {
  const beginningTokenId = validateTextGenerationInputs(prompt, tokenizer, config);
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


export interface BersaTextStreamEvent {
  readonly text: string;
  readonly tokenId: number;
  readonly generatedTokenIds: readonly number[];
}

export type BersaAsyncTextGenerationOptions = BersaAsyncGenerationOptions;

/** Stream decoded text after each generated token, with a final result on completion. */
export async function* streamBersaText(
  prompt: string,
  tokenizer: BersaTokenizer,
  config: BersaModelConfig,
  weights: Parameters<typeof generateBersaTokens>[2],
  options: BersaAsyncTextGenerationOptions,
): AsyncGenerator<BersaTextStreamEvent, BersaTextGenerationResult, void> {
  const beginningTokenId = validateTextGenerationInputs(prompt, tokenizer, config);
  const promptTokenIds = [beginningTokenId, ...tokenizer.encode(prompt)];
  const iterator = streamBersaTokens(promptTokenIds, config, weights, options);
  let decodedText = "";
  while (true) {
    const item = await iterator.next();
    if (item.done) {
      return {
        text: decodedText,
        promptTokenIds,
        generatedTokenIds: item.value.generatedTokenIds,
        stopReason: item.value.stopReason,
      };
    }
    decodedText += tokenizer.decode([item.value.tokenId]);
    yield {
      text: decodedText,
      tokenId: item.value.tokenId,
      generatedTokenIds: item.value.generatedTokenIds,
    };
  }
}
