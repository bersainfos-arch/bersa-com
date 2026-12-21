/**
 * BERSA Native Language Model — architecture contract.
 *
 * Dependency-free model specification for a decoder-only Transformer.
 * This computes parameter counts only; it does not allocate weights or train
 * the network. The actual 110M+ parameter runtime requires dedicated compute.
 */

export interface BersaModelConfig {
  readonly name: string;
  readonly architecture: "decoder-only-transformer";
  readonly vocabularySize: number;
  readonly hiddenSize: number;
  readonly layerCount: number;
  readonly attentionHeadCount: number;
  readonly feedForwardSize: number;
  readonly maximumSequenceLength: number;
  readonly tiedTokenEmbeddings: boolean;
  readonly normalization: "layernorm";
  readonly positionEncoding: "learned";
  readonly parameterDtype: "float32";
}

// Every trained artifact must match this exact profile. Older MICRO candidates
// with a different tensor layout are retained for audit but cannot run here.
// This bounded profile is retrained only through an explicit [train-micro] commit.
// Context and training windows are both 256 tokens; output budget is capped at 96.
export const BERSA_MICRO_CONFIG: BersaModelConfig = Object.freeze({
  name: "BERSA-MICRO",
  architecture: "decoder-only-transformer",
  vocabularySize: 4_096,
  hiddenSize: 96,
  layerCount: 4,
  attentionHeadCount: 4,
  feedForwardSize: 384,
  maximumSequenceLength: 256,
  tiedTokenEmbeddings: true,
  normalization: "layernorm",
  positionEncoding: "learned",
  parameterDtype: "float32",
});

export const BERSA_110M_CONFIG: BersaModelConfig = Object.freeze({
  name: "BERSA-LM-110M",
  architecture: "decoder-only-transformer",
  vocabularySize: 32_000,
  hiddenSize: 768,
  layerCount: 12,
  attentionHeadCount: 12,
  feedForwardSize: 3_072,
  maximumSequenceLength: 2_048,
  tiedTokenEmbeddings: true,
  normalization: "layernorm",
  positionEncoding: "learned",
  parameterDtype: "float32",
});

export interface ParameterBreakdown {
  tokenEmbeddings: number;
  positionEmbeddings: number;
  attentionAndFeedForwardWeights: number;
  linearBiases: number;
  layerNormParameters: number;
  outputProjection: number;
  total: number;
  approximateFloat32WeightBytes: number;
}

function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive safe integer.`);
  }
}

export function validateBersaModelConfig(config: BersaModelConfig): void {
  assertPositiveInteger("vocabularySize", config.vocabularySize);
  assertPositiveInteger("hiddenSize", config.hiddenSize);
  assertPositiveInteger("layerCount", config.layerCount);
  assertPositiveInteger("attentionHeadCount", config.attentionHeadCount);
  assertPositiveInteger("feedForwardSize", config.feedForwardSize);
  assertPositiveInteger("maximumSequenceLength", config.maximumSequenceLength);
  if (config.hiddenSize % config.attentionHeadCount !== 0) {
    throw new Error("hiddenSize must be divisible by attentionHeadCount.");
  }
  if (config.architecture !== "decoder-only-transformer") {
    throw new Error("Unsupported BERSA architecture.");
  }
}

/** Count dense GPT-style parameters, including learned positions, biases and LayerNorm. */
export function countBersaParameters(config: BersaModelConfig): ParameterBreakdown {
  validateBersaModelConfig(config);
  const d = config.hiddenSize;
  const f = config.feedForwardSize;
  const tokenEmbeddings = config.vocabularySize * d;
  const positionEmbeddings = config.maximumSequenceLength * d;
  // Q, K, V and attention output: four d×d matrices.
  // MLP up/down projections: two d×f matrices.
  const attentionAndFeedForwardWeights = config.layerCount * (4 * d * d + 2 * d * f);
  // QKV + attention projection + MLP up/down biases.
  const linearBiases = config.layerCount * (5 * d + f);
  // Two LayerNorms per block and one final LayerNorm; scale + bias each.
  const layerNormParameters = config.layerCount * 4 * d + 2 * d;
  const outputProjection = config.tiedTokenEmbeddings ? 0 : tokenEmbeddings;
  const total = tokenEmbeddings + positionEmbeddings + attentionAndFeedForwardWeights
    + linearBiases + layerNormParameters + outputProjection;
  return {
    tokenEmbeddings,
    positionEmbeddings,
    attentionAndFeedForwardWeights,
    linearBiases,
    layerNormParameters,
    outputProjection,
    total,
    approximateFloat32WeightBytes: total * Float32Array.BYTES_PER_ELEMENT,
  };
}

export function formatParameterCount(count: number): string {
  if (!Number.isSafeInteger(count) || count < 0) throw new Error("Parameter count must be a non-negative safe integer.");
  return `${(count / 1_000_000).toFixed(2)} million`;
}
