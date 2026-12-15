/**
 * Model-aware BERSA checkpoint mapping.
 * Persists every trainable tensor and validates architecture compatibility on restore.
 */
import type { BersaModelConfig } from "./architecture";
import { decodeBersaCheckpoint, encodeBersaCheckpoint, type BersaCheckpoint, type BersaCheckpointTensor } from "./checkpoint";
import { GradientTape, type ADTensor } from "./autograd";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { DifferentiableTransformerBlockWeights } from "./autograd-transformer-block";
import { matrix, type Matrix } from "./tensor";
import type { BersaModelWeights } from "./model";
import type { BersaTransformerBlockWeights } from "./transformer-block";

function configMetadata(config: BersaModelConfig): Record<string, string | number | boolean> {
  return {
    vocabularySize: config.vocabularySize,
    hiddenSize: config.hiddenSize,
    layerCount: config.layerCount,
    attentionHeadCount: config.attentionHeadCount,
    feedForwardSize: config.feedForwardSize,
    maximumSequenceLength: config.maximumSequenceLength,
    tiedTokenEmbeddings: config.tiedTokenEmbeddings,
    architecture: config.architecture,
    normalization: config.normalization,
    positionEncoding: config.positionEncoding,
    parameterDtype: config.parameterDtype,
  };
}

function matrixTensor(name: string, value: Matrix): BersaCheckpointTensor {
  return { name, shape: [value.rows, value.columns], values: value.data };
}

function vectorTensor(name: string, value: Float32Array): BersaCheckpointTensor {
  return { name, shape: [value.length], values: value };
}

function modelTensors(weights: BersaModelWeights): BersaCheckpointTensor[] {
  const tensors = [
    matrixTensor("token_embeddings", weights.tokenEmbeddings),
    matrixTensor("position_embeddings", weights.positionEmbeddings),
    vectorTensor("final_norm_scale", weights.finalNormScale),
    vectorTensor("final_norm_bias", weights.finalNormBias),
  ];
  for (const [index, block] of weights.blocks.entries()) {
    const prefix = `blocks.${index}.`;
    tensors.push(
      vectorTensor(prefix + "attention_norm_scale", block.attentionNormScale),
      vectorTensor(prefix + "attention_norm_bias", block.attentionNormBias),
      matrixTensor(prefix + "query_weights", block.queryWeights),
      vectorTensor(prefix + "query_bias", block.queryBias),
      matrixTensor(prefix + "key_weights", block.keyWeights),
      vectorTensor(prefix + "key_bias", block.keyBias),
      matrixTensor(prefix + "value_weights", block.valueWeights),
      vectorTensor(prefix + "value_bias", block.valueBias),
      matrixTensor(prefix + "attention_output_weights", block.attentionOutputWeights),
      vectorTensor(prefix + "attention_output_bias", block.attentionOutputBias),
      vectorTensor(prefix + "feed_forward_norm_scale", block.feedForwardNormScale),
      vectorTensor(prefix + "feed_forward_norm_bias", block.feedForwardNormBias),
      matrixTensor(prefix + "feed_forward_up_weights", block.feedForwardUpWeights),
      vectorTensor(prefix + "feed_forward_up_bias", block.feedForwardUpBias),
      matrixTensor(prefix + "feed_forward_down_weights", block.feedForwardDownWeights),
      vectorTensor(prefix + "feed_forward_down_bias", block.feedForwardDownBias),
    );
  }
  return tensors;
}

/** Exposes checkpoint tensor views without copying model weight buffers. */
export function getBersaModelCheckpointTensors(weights: BersaModelWeights): readonly BersaCheckpointTensor[] {
  return modelTensors(weights);
}

function differentiableToRaw(weights: DifferentiableBersaModelWeights): BersaModelWeights {
  const matrixValue = (tensor: ADTensor): Matrix => tensor.value;
  const vectorValue = (tensor: ADTensor): Float32Array => tensor.value.data;
  const blocks: BersaTransformerBlockWeights[] = weights.blocks.map((block) => ({
    attentionNormScale: vectorValue(block.attentionNormScale),
    attentionNormBias: vectorValue(block.attentionNormBias),
    queryWeights: matrixValue(block.queryWeights),
    queryBias: vectorValue(block.queryBias),
    keyWeights: matrixValue(block.keyWeights),
    keyBias: vectorValue(block.keyBias),
    valueWeights: matrixValue(block.valueWeights),
    valueBias: vectorValue(block.valueBias),
    attentionOutputWeights: matrixValue(block.attentionOutputWeights),
    attentionOutputBias: vectorValue(block.attentionOutputBias),
    feedForwardNormScale: vectorValue(block.feedForwardNormScale),
    feedForwardNormBias: vectorValue(block.feedForwardNormBias),
    feedForwardUpWeights: matrixValue(block.feedForwardUpWeights),
    feedForwardUpBias: vectorValue(block.feedForwardUpBias),
    feedForwardDownWeights: matrixValue(block.feedForwardDownWeights),
    feedForwardDownBias: vectorValue(block.feedForwardDownBias),
  }));
  return {
    tokenEmbeddings: weights.tokenEmbeddings.value,
    positionEmbeddings: weights.positionEmbeddings.value,
    blocks,
    finalNormScale: vectorValue(weights.finalNormScale),
    finalNormBias: vectorValue(weights.finalNormBias),
  };
}

export function encodeBersaModelCheckpoint(
  config: BersaModelConfig,
  weights: BersaModelWeights,
  createdAt = new Date().toISOString(),
): Uint8Array {
  if (weights.blocks.length !== config.layerCount) {
    throw new Error("Checkpoint block count does not match model configuration.");
  }
  return encodeBersaCheckpoint({
    formatVersion: 1,
    modelName: config.name,
    createdAt,
    metadata: configMetadata(config),
    tensors: modelTensors(weights),
  });
}

/** Build checkpoint metadata and tensor views without allocating a serialized intermediate copy. */
export function createDifferentiableBersaModelCheckpoint(
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
  createdAt = new Date().toISOString(),
): BersaCheckpoint {
  if (weights.blocks.length !== config.layerCount) {
    throw new Error("Checkpoint block count does not match model configuration.");
  }
  return {
    formatVersion: 1,
    modelName: config.name,
    createdAt,
    metadata: configMetadata(config),
    tensors: modelTensors(differentiableToRaw(weights)),
  };
}

export function encodeDifferentiableBersaModelCheckpoint(
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
  createdAt = new Date().toISOString(),
): Uint8Array {
  return encodeBersaCheckpoint(createDifferentiableBersaModelCheckpoint(config, weights, createdAt));
}

function requireTensor(
  tensors: Map<string, BersaCheckpointTensor>,
  name: string,
  shape: readonly number[],
): BersaCheckpointTensor {
  const tensor = tensors.get(name);
  if (!tensor) throw new Error(`Checkpoint is missing model tensor: ${name}.`);
  if (tensor.shape.length !== shape.length || tensor.shape.some((dimension, index) => dimension !== shape[index])) {
    throw new Error(`Checkpoint tensor shape does not match model configuration: ${name}.`);
  }
  for (const value of tensor.values) {
    if (!Number.isFinite(value)) throw new Error(`Checkpoint tensor contains a non-finite value: ${name}.`);
  }
  return tensor;
}

export function decodeBersaModelCheckpoint(
  source: Uint8Array | BersaCheckpoint,
  config: BersaModelConfig,
): BersaModelWeights {
  const checkpoint = source instanceof Uint8Array ? decodeBersaCheckpoint(source) : source;
  if (checkpoint.modelName !== config.name) throw new Error("Checkpoint model name does not match.");
  const expectedMetadata = configMetadata(config);
  for (const [key, expected] of Object.entries(expectedMetadata)) {
    if (checkpoint.metadata[key] !== expected) throw new Error(`Checkpoint architecture mismatch: ${key}.`);
  }
  const tensors = new Map(checkpoint.tensors.map((tensor) => [tensor.name, tensor]));
  const hidden = config.hiddenSize;
  const feedForward = config.feedForwardSize;
  const vector = (name: string, width: number) =>
    new Float32Array(requireTensor(tensors, name, [width]).values);
  const matrixValue = (name: string, rows: number, columns: number) =>
    matrix(rows, columns, new Float32Array(requireTensor(tensors, name, [rows, columns]).values));
  const blocks: BersaTransformerBlockWeights[] = [];
  for (let index = 0; index < config.layerCount; index += 1) {
    const prefix = `blocks.${index}.`;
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
  const expectedTensorCount = 4 + config.layerCount * 16;
  if (checkpoint.tensors.length !== expectedTensorCount) {
    throw new Error("Checkpoint contains an unexpected number of model tensors.");
  }
  return {
    tokenEmbeddings: matrixValue("token_embeddings", config.vocabularySize, hidden),
    positionEmbeddings: matrixValue("position_embeddings", config.maximumSequenceLength, hidden),
    blocks,
    finalNormScale: vector("final_norm_scale", hidden),
    finalNormBias: vector("final_norm_bias", hidden),
  };
}

export function decodeDifferentiableBersaModelCheckpoint(
  source: Uint8Array | BersaCheckpoint,
  config: BersaModelConfig,
  tape: GradientTape,
): DifferentiableBersaModelWeights {
  const raw = decodeBersaModelCheckpoint(source, config);
  const variableMatrix = (value: Matrix) => tape.variable(value);
  const variableVector = (value: Float32Array) => tape.variable(matrix(1, value.length, value));
  const blocks: DifferentiableTransformerBlockWeights[] = raw.blocks.map((block) => ({
    attentionNormScale: variableVector(block.attentionNormScale),
    attentionNormBias: variableVector(block.attentionNormBias),
    queryWeights: variableMatrix(block.queryWeights),
    queryBias: variableVector(block.queryBias),
    keyWeights: variableMatrix(block.keyWeights),
    keyBias: variableVector(block.keyBias),
    valueWeights: variableMatrix(block.valueWeights),
    valueBias: variableVector(block.valueBias),
    attentionOutputWeights: variableMatrix(block.attentionOutputWeights),
    attentionOutputBias: variableVector(block.attentionOutputBias),
    feedForwardNormScale: variableVector(block.feedForwardNormScale),
    feedForwardNormBias: variableVector(block.feedForwardNormBias),
    feedForwardUpWeights: variableMatrix(block.feedForwardUpWeights),
    feedForwardUpBias: variableVector(block.feedForwardUpBias),
    feedForwardDownWeights: variableMatrix(block.feedForwardDownWeights),
    feedForwardDownBias: variableVector(block.feedForwardDownBias),
  }));
  return {
    tokenEmbeddings: variableMatrix(raw.tokenEmbeddings),
    positionEmbeddings: variableMatrix(raw.positionEmbeddings),
    blocks,
    finalNormScale: variableVector(raw.finalNormScale),
    finalNormBias: variableVector(raw.finalNormBias),
  };
}
