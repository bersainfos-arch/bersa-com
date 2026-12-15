/**
 * One complete BERSA next-token training step.
 * Requires initialized model tensors and a corpus-derived token sequence.
 */
import type { BersaModelConfig } from "./architecture";
import { GradientTape, type ADTensor } from "./autograd";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import { differentiableBersaForward } from "./autograd-model";
import { adamWStep, createAdamWState, type AdamWConfig, type AdamWState, type AdafactorParameter, adafactorStep, createAdafactorState, type AdafactorConfig, type AdafactorState, tokenCrossEntropy } from "./training";

export interface BersaTrainingStepResult {
  readonly loss: number;
  readonly gradientNorm: number;
  readonly appliedGradientNorm: number;
  readonly optimizerStep: number;
  readonly tokenCount: number;
}

function resetModelGradients(weights: DifferentiableBersaModelWeights): void {
  const tensors: ADTensor[] = [
    weights.tokenEmbeddings, weights.positionEmbeddings,
    weights.finalNormScale, weights.finalNormBias,
  ];
  for (const block of weights.blocks) {
    tensors.push(
      block.attentionNormScale, block.attentionNormBias,
      block.queryWeights, block.queryBias, block.keyWeights, block.keyBias,
      block.valueWeights, block.valueBias,
      block.attentionOutputWeights, block.attentionOutputBias,
      block.feedForwardNormScale, block.feedForwardNormBias,
      block.feedForwardUpWeights, block.feedForwardUpBias,
      block.feedForwardDownWeights, block.feedForwardDownBias,
    );
  }
  for (const tensor of tensors) tensor.grad = null;
}

export function getBersaTrainableParameters(weights: DifferentiableBersaModelWeights): AdafactorParameter[] {
  const parameters: AdafactorParameter[] = [];
  const add = (name: string, tensor: ADTensor) => {
    parameters.push({
      name,
      values: tensor.value.data,
      gradients: tensor.grad ?? new Float32Array(tensor.value.data.length),
      rows: tensor.value.rows,
      columns: tensor.value.columns,
    });
  };
  add("token_embeddings", weights.tokenEmbeddings);
  add("position_embeddings", weights.positionEmbeddings);
  add("final_norm_scale", weights.finalNormScale);
  add("final_norm_bias", weights.finalNormBias);
  for (const [index, block] of weights.blocks.entries()) {
    const prefix = `blocks.${index}.`;
    add(prefix + "attention_norm_scale", block.attentionNormScale);
    add(prefix + "attention_norm_bias", block.attentionNormBias);
    add(prefix + "query_weights", block.queryWeights);
    add(prefix + "query_bias", block.queryBias);
    add(prefix + "key_weights", block.keyWeights);
    add(prefix + "key_bias", block.keyBias);
    add(prefix + "value_weights", block.valueWeights);
    add(prefix + "value_bias", block.valueBias);
    add(prefix + "attention_output_weights", block.attentionOutputWeights);
    add(prefix + "attention_output_bias", block.attentionOutputBias);
    add(prefix + "feed_forward_norm_scale", block.feedForwardNormScale);
    add(prefix + "feed_forward_norm_bias", block.feedForwardNormBias);
    add(prefix + "feed_forward_up_weights", block.feedForwardUpWeights);
    add(prefix + "feed_forward_up_bias", block.feedForwardUpBias);
    add(prefix + "feed_forward_down_weights", block.feedForwardDownWeights);
    add(prefix + "feed_forward_down_bias", block.feedForwardDownBias);
  }
  return parameters;
}

export function trainBersaSequenceStepWithAdafactor(
  tokenIds: readonly number[], targetTokenIds: readonly number[], config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights, optimizerState: AdafactorState = createAdafactorState(),
  optimizerConfig?: AdafactorConfig,
): BersaTrainingStepResult {
  if (tokenIds.length !== targetTokenIds.length || tokenIds.length === 0) {
    throw new Error("Input and target sequences must have the same non-zero length.");
  }
  resetModelGradients(weights);
  const tape = new GradientTape();
  try {
    const logits = differentiableBersaForward(tape, tokenIds, config, weights);
    const loss = tokenCrossEntropy(logits.value.data, logits.value.rows, logits.value.columns, targetTokenIds);
    tape.backward(logits, loss.gradient);
    const update = adafactorStep(getBersaTrainableParameters(weights), optimizerState, optimizerConfig);
    return { loss: loss.loss, gradientNorm: update.gradientNorm,
      appliedGradientNorm: update.appliedGradientNorm, optimizerStep: update.step, tokenCount: tokenIds.length };
  } finally {
    // The optimizer has consumed the gradients; release captured activations deterministically.
    tape.release();
    resetModelGradients(weights);
  }
}

export function trainBersaSequenceStep(
  tokenIds: readonly number[],
  targetTokenIds: readonly number[],
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
  optimizerState: AdamWState = createAdamWState(),
  optimizerConfig?: AdamWConfig,
): BersaTrainingStepResult {
  if (tokenIds.length !== targetTokenIds.length || tokenIds.length === 0) {
    throw new Error("Input and target sequences must have the same non-zero length.");
  }
  resetModelGradients(weights);
  const tape = new GradientTape();
  try {
    const logits = differentiableBersaForward(tape, tokenIds, config, weights);
    const loss = tokenCrossEntropy(
      logits.value.data,
      logits.value.rows,
      logits.value.columns,
      targetTokenIds,
    );
    tape.backward(logits, loss.gradient);
    const update = adamWStep(getBersaTrainableParameters(weights), optimizerState, optimizerConfig);
    return {
      loss: loss.loss,
      gradientNorm: update.gradientNorm,
      appliedGradientNorm: update.appliedGradientNorm,
      optimizerStep: update.step,
      tokenCount: tokenIds.length,
    };
  } finally {
    // The optimizer has consumed the gradients; release captured activations deterministically.
    tape.release();
    resetModelGradients(weights);
  }
}
