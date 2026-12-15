/**
 * BERSA native decoder-only language model forward pass.
 * Loads weights supplied by BERSA checkpoints; it does not fetch model services.
 */
import type { BersaModelConfig } from "./architecture";
import { layerNorm, matrix, type Matrix } from "./tensor";
import { transformerBlockForward, type BersaTransformerBlockWeights } from "./transformer-block";

export interface BersaModelWeights {
  readonly tokenEmbeddings: Matrix;
  readonly positionEmbeddings: Matrix;
  readonly blocks: readonly BersaTransformerBlockWeights[];
  readonly finalNormScale: Float32Array;
  readonly finalNormBias: Float32Array;
}

export interface BersaForwardResult {
  readonly hiddenStates: Matrix;
  readonly logits: Matrix;
  readonly nextTokenId: number;
}

function validateModelWeights(config: BersaModelConfig, weights: BersaModelWeights): void {
  if (weights.tokenEmbeddings.rows !== config.vocabularySize
    || weights.tokenEmbeddings.columns !== config.hiddenSize) {
    throw new Error("Token embedding matrix does not match model configuration.");
  }
  if (weights.positionEmbeddings.rows < config.maximumSequenceLength
    || weights.positionEmbeddings.columns !== config.hiddenSize) {
    throw new Error("Position embedding matrix does not match model configuration.");
  }
  if (weights.blocks.length !== config.layerCount) {
    throw new Error("Transformer block count does not match model configuration.");
  }
  if (weights.finalNormScale.length !== config.hiddenSize
    || weights.finalNormBias.length !== config.hiddenSize) {
    throw new Error("Final normalization parameters do not match model configuration.");
  }
}

function embedTokens(tokenIds: readonly number[], weights: BersaModelWeights, config: BersaModelConfig): Matrix {
  if (tokenIds.length === 0 || tokenIds.length > config.maximumSequenceLength) {
    throw new Error("Input token sequence is empty or exceeds the configured context window.");
  }
  const output = matrix(tokenIds.length, config.hiddenSize);
  for (let position = 0; position < tokenIds.length; position += 1) {
    const tokenId = tokenIds[position]!;
    if (!Number.isSafeInteger(tokenId) || tokenId < 0 || tokenId >= config.vocabularySize) {
      throw new Error(`Token id at position ${position} is outside the vocabulary.`);
    }
    for (let dimension = 0; dimension < config.hiddenSize; dimension += 1) {
      output.data[position * config.hiddenSize + dimension] =
        weights.tokenEmbeddings.data[tokenId * config.hiddenSize + dimension]!
        + weights.positionEmbeddings.data[position * config.hiddenSize + dimension]!;
    }
  }
  return output;
}

/** Tied output projection: logits = hidden × tokenEmbeddingᵀ. */
function projectToVocabulary(hiddenStates: Matrix, tokenEmbeddings: Matrix): Matrix {
  if (hiddenStates.columns !== tokenEmbeddings.columns) {
    throw new Error("Hidden state width does not match token embedding width.");
  }
  const logits = matrix(hiddenStates.rows, tokenEmbeddings.rows);
  for (let position = 0; position < hiddenStates.rows; position += 1) {
    for (let token = 0; token < tokenEmbeddings.rows; token += 1) {
      let score = 0;
      const hiddenOffset = position * hiddenStates.columns;
      const embeddingOffset = token * tokenEmbeddings.columns;
      for (let dimension = 0; dimension < hiddenStates.columns; dimension += 1) {
        score += hiddenStates.data[hiddenOffset + dimension]!
          * tokenEmbeddings.data[embeddingOffset + dimension]!;
      }
      logits.data[position * tokenEmbeddings.rows + token] = score;
    }
  }
  return logits;
}

export function selectGreedyToken(logits: Matrix, row = logits.rows - 1): number {
  if (!Number.isSafeInteger(row) || row < 0 || row >= logits.rows) {
    throw new Error("Logit row is outside the output matrix.");
  }
  const offset = row * logits.columns;
  let bestToken = 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let token = 0; token < logits.columns; token += 1) {
    const score = logits.data[offset + token]!;
    if (score > bestScore) {
      bestScore = score;
      bestToken = token;
    }
  }
  return bestToken;
}

function computeFinalHiddenStates(
  tokenIds: readonly number[],
  config: BersaModelConfig,
  weights: BersaModelWeights,
): Matrix {
  validateModelWeights(config, weights);
  let hiddenStates = embedTokens(tokenIds, weights, config);
  for (const block of weights.blocks) {
    hiddenStates = transformerBlockForward(hiddenStates, block, config.attentionHeadCount);
  }
  return layerNorm(hiddenStates, weights.finalNormScale, weights.finalNormBias);
}

/**
 * Computes only the final position's vocabulary scores.
 * Autoregressive decoding needs these logits alone; avoiding a sequenceLength
 * × vocabulary allocation reduces temporary memory on every generated token.
 */
export function bersaNextTokenLogits(
  tokenIds: readonly number[],
  config: BersaModelConfig,
  weights: BersaModelWeights,
): Float32Array {
  const hiddenStates = computeFinalHiddenStates(tokenIds, config, weights);
  const lastOffset = (hiddenStates.rows - 1) * hiddenStates.columns;
  const logits = new Float32Array(weights.tokenEmbeddings.rows);
  for (let token = 0; token < weights.tokenEmbeddings.rows; token += 1) {
    const embeddingOffset = token * weights.tokenEmbeddings.columns;
    let score = 0;
    for (let dimension = 0; dimension < hiddenStates.columns; dimension += 1) {
      score += hiddenStates.data[lastOffset + dimension]!
        * weights.tokenEmbeddings.data[embeddingOffset + dimension]!;
    }
    logits[token] = score;
  }
  return logits;
}

/** Executes embedding, all decoder blocks, final LayerNorm and tied vocabulary projection. */
export function bersaForward(
  tokenIds: readonly number[],
  config: BersaModelConfig,
  weights: BersaModelWeights,
): BersaForwardResult {
  const hiddenStates = computeFinalHiddenStates(tokenIds, config, weights);
  const logits = projectToVocabulary(hiddenStates, weights.tokenEmbeddings);
  return {
    hiddenStates,
    logits,
    nextTokenId: selectGreedyToken(logits),
  };
}
