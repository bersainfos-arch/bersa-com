/**
 * End-to-end differentiable BERSA language-model forward pass.
 * The returned logits can be paired with tokenCrossEntropy(), then tape.backward().
 */
import type { BersaModelConfig } from "./architecture";
import {
  adLayerNorm,
  type ADTensor,
  type GradientTape,
} from "./autograd";
import type { DifferentiableTransformerBlockWeights } from "./autograd-transformer-block";
import { differentiableTransformerBlockCheckpointedForward } from "./autograd-transformer-block";
import { matrix } from "./tensor";

export interface DifferentiableBersaModelWeights {
  readonly tokenEmbeddings: ADTensor;
  readonly positionEmbeddings: ADTensor;
  readonly blocks: readonly DifferentiableTransformerBlockWeights[];
  readonly finalNormScale: ADTensor;
  readonly finalNormBias: ADTensor;
}

export function adTokenPositionEmbedding(
  tape: GradientTape,
  tokenIds: readonly number[],
  tokenEmbeddings: ADTensor,
  positionEmbeddings: ADTensor,
  config: BersaModelConfig,
): ADTensor {
  if (tokenIds.length === 0 || tokenIds.length > config.maximumSequenceLength) {
    throw new Error("Input token sequence is empty or exceeds the configured context window.");
  }
  const hidden = config.hiddenSize;
  if (tokenEmbeddings.value.rows !== config.vocabularySize
    || tokenEmbeddings.value.columns !== hidden
    || positionEmbeddings.value.rows < tokenIds.length
    || positionEmbeddings.value.columns !== hidden) {
    throw new Error("Embedding tensors do not match the model configuration.");
  }
  for (const [position, token] of tokenIds.entries()) {
    if (!Number.isSafeInteger(token) || token < 0 || token >= config.vocabularySize) {
      throw new Error(`Token id at position ${position} is outside the vocabulary.`);
    }
  }
  const output = matrix(tokenIds.length, hidden);
  for (let position = 0; position < tokenIds.length; position += 1) {
    const tokenOffset = tokenIds[position]! * hidden;
    const positionOffset = position * hidden;
    for (let dimension = 0; dimension < hidden; dimension += 1) {
      output.data[positionOffset + dimension] =
        tokenEmbeddings.value.data[tokenOffset + dimension]!
        + positionEmbeddings.value.data[positionOffset + dimension]!;
    }
  }
  return tape.recordOperation(output, (gradient) => {
    const tokenGradient = new Float32Array(tokenEmbeddings.value.data.length);
    const positionGradient = new Float32Array(positionEmbeddings.value.data.length);
    for (let position = 0; position < tokenIds.length; position += 1) {
      const tokenOffset = tokenIds[position]! * hidden;
      const positionOffset = position * hidden;
      for (let dimension = 0; dimension < hidden; dimension += 1) {
        const value = gradient[positionOffset + dimension]!;
        tokenGradient[tokenOffset + dimension] = tokenGradient[tokenOffset + dimension]! + value;
        positionGradient[positionOffset + dimension] = value;
      }
    }
    if (!tokenEmbeddings.grad) tokenEmbeddings.grad = new Float32Array(tokenGradient.length);
    if (!positionEmbeddings.grad) positionEmbeddings.grad = new Float32Array(positionGradient.length);
    for (let i = 0; i < tokenGradient.length; i += 1) {
      tokenEmbeddings.grad[i] = tokenEmbeddings.grad[i]! + tokenGradient[i]!;
    }
    for (let i = 0; i < positionGradient.length; i += 1) {
      positionEmbeddings.grad[i] = positionEmbeddings.grad[i]! + positionGradient[i]!;
    }
  });
}

/** Tied projection from hidden states to vocabulary logits. */
export function adTiedVocabularyProjection(
  tape: GradientTape,
  hiddenStates: ADTensor,
  tokenEmbeddings: ADTensor,
): ADTensor {
  if (hiddenStates.value.columns !== tokenEmbeddings.value.columns) {
    throw new Error("Hidden states and tied token embeddings have incompatible widths.");
  }
  const sequence = hiddenStates.value.rows;
  const hidden = hiddenStates.value.columns;
  const vocabulary = tokenEmbeddings.value.rows;
  const output = matrix(sequence, vocabulary);
  for (let position = 0; position < sequence; position += 1) {
    for (let token = 0; token < vocabulary; token += 1) {
      let score = 0;
      for (let dimension = 0; dimension < hidden; dimension += 1) {
        score += hiddenStates.value.data[position * hidden + dimension]!
          * tokenEmbeddings.value.data[token * hidden + dimension]!;
      }
      output.data[position * vocabulary + token] = score;
    }
  }
  return tape.recordOperation(output, (gradient) => {
    const hiddenGradient = new Float32Array(hiddenStates.value.data.length);
    const embeddingGradient = new Float32Array(tokenEmbeddings.value.data.length);
    for (let position = 0; position < sequence; position += 1) {
      for (let token = 0; token < vocabulary; token += 1) {
        const g = gradient[position * vocabulary + token]!;
        for (let dimension = 0; dimension < hidden; dimension += 1) {
          const hiddenIndex = position * hidden + dimension;
          const embeddingIndex = token * hidden + dimension;
          hiddenGradient[hiddenIndex] = hiddenGradient[hiddenIndex]! + g * tokenEmbeddings.value.data[embeddingIndex]!;
          embeddingGradient[embeddingIndex] = embeddingGradient[embeddingIndex]! + g * hiddenStates.value.data[hiddenIndex]!;
        }
      }
    }
    if (!hiddenStates.grad) hiddenStates.grad = new Float32Array(hiddenGradient.length);
    if (!tokenEmbeddings.grad) tokenEmbeddings.grad = new Float32Array(embeddingGradient.length);
    for (let i = 0; i < hiddenGradient.length; i += 1) {
      hiddenStates.grad[i] = hiddenStates.grad[i]! + hiddenGradient[i]!;
    }
    // Embedding gradients also receive the input-token lookup gradient.
    for (let i = 0; i < embeddingGradient.length; i += 1) {
      tokenEmbeddings.grad[i] = tokenEmbeddings.grad[i]! + embeddingGradient[i]!;
    }
  });
}

export function differentiableBersaForward(
  tape: GradientTape,
  tokenIds: readonly number[],
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
): ADTensor {
  if (weights.blocks.length !== config.layerCount
    || weights.finalNormScale.value.data.length !== config.hiddenSize
    || weights.finalNormBias.value.data.length !== config.hiddenSize) {
    throw new Error("Differentiable model weights do not match the configuration.");
  }
  let hidden = adTokenPositionEmbedding(
    tape, tokenIds, weights.tokenEmbeddings, weights.positionEmbeddings, config,
  );
  for (const block of weights.blocks) {
    hidden = differentiableTransformerBlockCheckpointedForward(tape, hidden, block, config.attentionHeadCount);
  }
  hidden = adLayerNorm(tape, hidden, weights.finalNormScale, weights.finalNormBias);
  return adTiedVocabularyProjection(tape, hidden, weights.tokenEmbeddings);
}
