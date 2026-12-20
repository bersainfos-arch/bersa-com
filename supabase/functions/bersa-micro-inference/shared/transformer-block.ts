/**
 * BERSA decoder Transformer block.
 * Pre-LayerNorm residual block with multi-head causal self-attention and GELU MLP.
 * Weights are supplied by the model checkpoint; this module does not invent trained weights.
 */
import {
  addMatrices,
  causalSelfAttention,
  gelu,
  layerNorm,
  linear,
  matrix,
  type Matrix,
} from "./tensor.ts";

export interface BersaTransformerBlockWeights {
  readonly attentionNormScale: Float32Array;
  readonly attentionNormBias: Float32Array;
  readonly queryWeights: Matrix;
  readonly queryBias: Float32Array;
  readonly keyWeights: Matrix;
  readonly keyBias: Float32Array;
  readonly valueWeights: Matrix;
  readonly valueBias: Float32Array;
  readonly attentionOutputWeights: Matrix;
  readonly attentionOutputBias: Float32Array;
  readonly feedForwardNormScale: Float32Array;
  readonly feedForwardNormBias: Float32Array;
  readonly feedForwardUpWeights: Matrix;
  readonly feedForwardUpBias: Float32Array;
  readonly feedForwardDownWeights: Matrix;
  readonly feedForwardDownBias: Float32Array;
}

function validateProjection(weights: Matrix, inputWidth: number, outputWidth: number, label: string): void {
  if (weights.rows !== inputWidth || weights.columns !== outputWidth) {
    throw new Error(`${label} has an incompatible shape.`);
  }
}

function validateBias(bias: Float32Array, width: number, label: string): void {
  if (bias.length !== width) throw new Error(`${label} has an incompatible shape.`);
}

export function validateTransformerBlockWeights(
  hiddenSize: number,
  feedForwardSize: number,
  weights: BersaTransformerBlockWeights,
): void {
  for (const [label, matrixValue, input, output] of [
    ["query", weights.queryWeights, hiddenSize, hiddenSize],
    ["key", weights.keyWeights, hiddenSize, hiddenSize],
    ["value", weights.valueWeights, hiddenSize, hiddenSize],
    ["attention output", weights.attentionOutputWeights, hiddenSize, hiddenSize],
    ["feed-forward up", weights.feedForwardUpWeights, hiddenSize, feedForwardSize],
    ["feed-forward down", weights.feedForwardDownWeights, feedForwardSize, hiddenSize],
  ] as const) validateProjection(matrixValue, input, output, label);

  for (const [label, bias, width] of [
    ["query bias", weights.queryBias, hiddenSize],
    ["key bias", weights.keyBias, hiddenSize],
    ["value bias", weights.valueBias, hiddenSize],
    ["attention output bias", weights.attentionOutputBias, hiddenSize],
    ["feed-forward up bias", weights.feedForwardUpBias, feedForwardSize],
    ["feed-forward down bias", weights.feedForwardDownBias, hiddenSize],
    ["attention norm scale", weights.attentionNormScale, hiddenSize],
    ["attention norm bias", weights.attentionNormBias, hiddenSize],
    ["feed-forward norm scale", weights.feedForwardNormScale, hiddenSize],
    ["feed-forward norm bias", weights.feedForwardNormBias, hiddenSize],
  ] as const) validateBias(bias, width, label);
}

export function transformerBlockForward(
  input: Matrix,
  weights: BersaTransformerBlockWeights,
  attentionHeadCount: number,
): Matrix {
  const hiddenSize = input.columns;
  const feedForwardSize = weights.feedForwardUpWeights.columns;
  validateTransformerBlockWeights(hiddenSize, feedForwardSize, weights);
  if (hiddenSize % attentionHeadCount !== 0) {
    throw new Error("Hidden size must be divisible by attention head count.");
  }

  const normalizedForAttention = layerNorm(input, weights.attentionNormScale, weights.attentionNormBias);
  const query = linear(normalizedForAttention, weights.queryWeights, weights.queryBias);
  const key = linear(normalizedForAttention, weights.keyWeights, weights.keyBias);
  const value = linear(normalizedForAttention, weights.valueWeights, weights.valueBias);
  const attended = causalSelfAttention(query, key, value, attentionHeadCount);
  const attentionProjection = linear(attended, weights.attentionOutputWeights, weights.attentionOutputBias);
  const attentionResidual = addMatrices(input, attentionProjection);

  const normalizedForFeedForward = layerNorm(
    attentionResidual,
    weights.feedForwardNormScale,
    weights.feedForwardNormBias,
  );
  const expanded = linear(
    normalizedForFeedForward,
    weights.feedForwardUpWeights,
    weights.feedForwardUpBias,
  );
  const activated = gelu(expanded);
  const contracted = linear(
    activated,
    weights.feedForwardDownWeights,
    weights.feedForwardDownBias,
  );
  return addMatrices(attentionResidual, contracted);
}

export interface BersaLayerKVCache {
  readonly keys: Float32Array;
  readonly values: Float32Array;
  /** Reused attention scratch buffers; avoids per-token allocations. */
  readonly scores: Float32Array;
  readonly probabilities: Float32Array;
  length: number;
  readonly maximumSequenceLength: number;
  readonly hiddenSize: number;
}

/** Allocate fixed-size key/value buffers once per layer and generation. */
export function createBersaLayerKVCache(
  maximumSequenceLength: number,
  hiddenSize: number,
): BersaLayerKVCache {
  if (!Number.isSafeInteger(maximumSequenceLength) || maximumSequenceLength <= 0
    || !Number.isSafeInteger(hiddenSize) || hiddenSize <= 0) {
    throw new Error("KV cache dimensions must be positive safe integers.");
  }
  return {
    keys: new Float32Array(maximumSequenceLength * hiddenSize),
    values: new Float32Array(maximumSequenceLength * hiddenSize),
    scores: new Float32Array(maximumSequenceLength),
    probabilities: new Float32Array(maximumSequenceLength),
    length: 0,
    maximumSequenceLength,
    hiddenSize,
  };
}

/**
 * One-token Transformer step. Projects only the new token's Q/K/V and reuses
 * all prior K/V projections held in the layer cache.
 */
export function transformerBlockStep(
  input: Matrix,
  weights: BersaTransformerBlockWeights,
  attentionHeadCount: number,
  cache: BersaLayerKVCache,
): Matrix {
  const hiddenSize = input.columns;
  const feedForwardSize = weights.feedForwardUpWeights.columns;
  validateTransformerBlockWeights(hiddenSize, feedForwardSize, weights);
  if (input.rows !== 1 || cache.hiddenSize !== hiddenSize) {
    throw new Error("KV cache step requires one token and a matching hidden size.");
  }
  if (!Number.isSafeInteger(cache.maximumSequenceLength) || cache.maximumSequenceLength <= 0
    || !Number.isSafeInteger(cache.length) || cache.length < 0
    || cache.keys.length !== cache.maximumSequenceLength * hiddenSize
    || cache.values.length !== cache.maximumSequenceLength * hiddenSize
    || cache.scores.length !== cache.maximumSequenceLength
    || cache.probabilities.length !== cache.maximumSequenceLength) {
    throw new Error("KV cache buffers or dimensions are invalid.");
  }
  if (cache.length >= cache.maximumSequenceLength) {
    throw new Error("KV cache has reached its configured sequence limit.");
  }
  if (!Number.isSafeInteger(attentionHeadCount) || attentionHeadCount <= 0
    || hiddenSize % attentionHeadCount !== 0) {
    throw new Error("Hidden size must be divisible by attention head count.");
  }

  const normalized = layerNorm(input, weights.attentionNormScale, weights.attentionNormBias);
  const query = linear(normalized, weights.queryWeights, weights.queryBias);
  const key = linear(normalized, weights.keyWeights, weights.keyBias);
  const value = linear(normalized, weights.valueWeights, weights.valueBias);
  const cacheOffset = cache.length * hiddenSize;
  cache.keys.set(key.data, cacheOffset);
  cache.values.set(value.data, cacheOffset);
  cache.length += 1;

  const headSize = hiddenSize / attentionHeadCount;
  const attended = matrix(1, hiddenSize);
  const scores = cache.scores;
  const probabilities = cache.probabilities;
  const scale = 1 / Math.sqrt(headSize);
  for (let head = 0; head < attentionHeadCount; head += 1) {
    const headOffset = head * headSize;
    let maximum = Number.NEGATIVE_INFINITY;
    for (let position = 0; position < cache.length; position += 1) {
      const offset = position * hiddenSize + headOffset;
      let score = 0;
      for (let dimension = 0; dimension < headSize; dimension += 1) {
        score += query.data[headOffset + dimension]! * cache.keys[offset + dimension]!;
      }
      score *= scale;
      scores[position] = score;
      maximum = Math.max(maximum, score);
    }
    let denominator = 0;
    for (let position = 0; position < cache.length; position += 1) {
      const probability = Math.exp(scores[position]! - maximum);
      probabilities[position] = probability;
      denominator += probability;
    }
    for (let dimension = 0; dimension < headSize; dimension += 1) {
      let total = 0;
      for (let position = 0; position < cache.length; position += 1) {
        total += probabilities[position]! / denominator
          * cache.values[position * hiddenSize + headOffset + dimension]!;
      }
      attended.data[headOffset + dimension] = total;
    }
  }

  const attentionProjection = linear(attended, weights.attentionOutputWeights, weights.attentionOutputBias);
  const attentionResidual = addMatrices(input, attentionProjection);
  const normalizedForFeedForward = layerNorm(
    attentionResidual, weights.feedForwardNormScale, weights.feedForwardNormBias,
  );
  const expanded = linear(normalizedForFeedForward, weights.feedForwardUpWeights, weights.feedForwardUpBias);
  const contracted = linear(gelu(expanded), weights.feedForwardDownWeights, weights.feedForwardDownBias);
  return addMatrices(attentionResidual, contracted);
}
