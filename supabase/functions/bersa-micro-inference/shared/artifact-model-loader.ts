/**
 * Reconstructs a native BERSA inference model from versioned INT8 artifacts.
 * Tensors are fetched and dequantized one at a time, then placed directly in
 * the final model matrices/vectors without an extra Float32 copy.
 */
import { countBersaParameters, validateBersaModelConfig, type BersaModelConfig } from "./architecture.ts";
import {
  loadBersaQuantizedArtifacts,
  type BersaArtifactLoadOptions,
  type BersaArtifactStore,
} from "./artifact-store.ts";
import { matrix } from "./tensor.ts";
import type { BersaModelWeights } from "./model.ts";
import type { BersaTransformerBlockWeights } from "./transformer-block.ts";

export interface BersaArtifactModelLoadOptions extends BersaArtifactLoadOptions {
  /** Explicit cap for the final resident Float32 model weights. */
  readonly maximumFloat32WeightBytes: number;
}

function expectedTensorShapes(config: BersaModelConfig): Map<string, readonly number[]> {
  const hidden = config.hiddenSize;
  const feedForward = config.feedForwardSize;
  const shapes = new Map<string, readonly number[]>([
    ["token_embeddings", [config.vocabularySize, hidden]],
    ["position_embeddings", [config.maximumSequenceLength, hidden]],
    ["final_norm_scale", [hidden]],
    ["final_norm_bias", [hidden]],
  ]);
  for (let layer = 0; layer < config.layerCount; layer += 1) {
    const prefix = `blocks.${layer}.`;
    for (const [name, shape] of [
      ["attention_norm_scale", [hidden]],
      ["attention_norm_bias", [hidden]],
      ["query_weights", [hidden, hidden]],
      ["query_bias", [hidden]],
      ["key_weights", [hidden, hidden]],
      ["key_bias", [hidden]],
      ["value_weights", [hidden, hidden]],
      ["value_bias", [hidden]],
      ["attention_output_weights", [hidden, hidden]],
      ["attention_output_bias", [hidden]],
      ["feed_forward_norm_scale", [hidden]],
      ["feed_forward_norm_bias", [hidden]],
      ["feed_forward_up_weights", [hidden, feedForward]],
      ["feed_forward_up_bias", [feedForward]],
      ["feed_forward_down_weights", [feedForward, hidden]],
      ["feed_forward_down_bias", [hidden]],
    ] as const) shapes.set(prefix + name, shape);
  }
  return shapes;
}

function requireTensor(
  tensors: Map<string, Float32Array>,
  name: string,
  shape: readonly number[],
): Float32Array {
  const values = tensors.get(name);
  if (!values) throw new Error(`BERSA model artifact is missing tensor: ${name}.`);
  let expectedLength = 1;
  for (const dimension of shape) expectedLength *= dimension;
  if (values.length !== expectedLength) throw new Error(`BERSA model artifact tensor has wrong shape: ${name}.`);
  tensors.delete(name);
  return values;
}

/** Load all model weights into their final native structures under memory caps. */
export async function loadBersaModelWeightsFromArtifacts(
  store: BersaArtifactStore,
  config: BersaModelConfig,
  options: BersaArtifactModelLoadOptions,
): Promise<BersaModelWeights> {
  validateBersaModelConfig(config);
  if (!Number.isSafeInteger(options.maximumFloat32WeightBytes)
    || options.maximumFloat32WeightBytes <= 0) {
    throw new Error("Maximum Float32 model memory must be a positive safe integer.");
  }
  const expectedFloat32Bytes = countBersaParameters(config).approximateFloat32WeightBytes;
  if (expectedFloat32Bytes > options.maximumFloat32WeightBytes) {
    throw new Error(
      `Expected model weights (${expectedFloat32Bytes} bytes) exceed the configured Float32 loading limit.`,
    );
  }

  const expected = expectedTensorShapes(config);
  const tensors = new Map<string, Float32Array>();
  for await (const tensor of loadBersaQuantizedArtifacts(store, options)) {
    const shape = expected.get(tensor.name);
    if (!shape) throw new Error(`Unexpected BERSA model artifact tensor: ${tensor.name}.`);
    if (tensors.has(tensor.name)) throw new Error(`Duplicate BERSA model artifact tensor: ${tensor.name}.`);
    let length = 1;
    for (const dimension of shape) length *= dimension;
    if (tensor.shape.length !== shape.length
      || tensor.shape.some((dimension, index) => dimension !== shape[index])
      || tensor.values.length !== length) {
      throw new Error(`BERSA model artifact tensor shape mismatch: ${tensor.name}.`);
    }
    // Validate once at load time, not on every inference token. This prevents
    // corrupted or non-finite checkpoint values from poisoning all later logits.
    for (let index = 0; index < tensor.values.length; index += 1) {
      if (!Number.isFinite(tensor.values[index]!)) {
        throw new Error(`BERSA model artifact contains a non-finite value in tensor ${tensor.name} at index ${index}.`);
      }
    }
    tensors.set(tensor.name, tensor.values);
  }

  const tokenEmbeddings = matrix(
    config.vocabularySize,
    config.hiddenSize,
    requireTensor(tensors, "token_embeddings", [config.vocabularySize, config.hiddenSize]),
  );
  const positionEmbeddings = matrix(
    config.maximumSequenceLength,
    config.hiddenSize,
    requireTensor(tensors, "position_embeddings", [config.maximumSequenceLength, config.hiddenSize]),
  );
  const blocks: BersaTransformerBlockWeights[] = [];
  const hidden = config.hiddenSize;
  const feedForward = config.feedForwardSize;
  const vector = (name: string, width: number) => requireTensor(tensors, name, [width]);
  const matrixValue = (name: string, rows: number, columns: number) =>
    matrix(rows, columns, requireTensor(tensors, name, [rows, columns]));

  for (let layer = 0; layer < config.layerCount; layer += 1) {
    const prefix = `blocks.${layer}.`;
    blocks.push({
      attentionNormScale: vector(prefix + "attention_norm_scale", hidden),
      attentionNormBias: vector(prefix + "attention_norm_bias", hidden),
      queryWeights: matrixValue(prefix + "query_weights", hidden, hidden),
      queryBias: vector(prefix + "query_bias", hidden),
      keyWeights: matrixValue(prefix + "key_weights", hidden, hidden),
      keyBias: vector(prefix + "key_bias", hidden),
      valueWeights: matrixValue(prefix + "value_weights", hidden, hidden),
      valueBias: vector(prefix + "value_bias", hidden),
      attentionOutputWeights: matrixValue(prefix + "attention_output_weights", hidden, hidden),
      attentionOutputBias: vector(prefix + "attention_output_bias", hidden),
      feedForwardNormScale: vector(prefix + "feed_forward_norm_scale", hidden),
      feedForwardNormBias: vector(prefix + "feed_forward_norm_bias", hidden),
      feedForwardUpWeights: matrixValue(prefix + "feed_forward_up_weights", hidden, feedForward),
      feedForwardUpBias: vector(prefix + "feed_forward_up_bias", feedForward),
      feedForwardDownWeights: matrixValue(prefix + "feed_forward_down_weights", feedForward, hidden),
      feedForwardDownBias: vector(prefix + "feed_forward_down_bias", hidden),
    });
  }

  const finalNormScale = vector("final_norm_scale", hidden);
  const finalNormBias = vector("final_norm_bias", hidden);
  if (tensors.size !== 0) throw new Error("BERSA model artifact contains unused tensors.");
  return { tokenEmbeddings, positionEmbeddings, blocks, finalNormScale, finalNormBias };
}
