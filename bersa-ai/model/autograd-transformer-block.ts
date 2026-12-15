/**
 * Differentiable BERSA decoder block.
 * Every trainable matrix and normalization vector is represented on the tape.
 */
import {
  adAdd,
  adCausalAttention,
  adGelu,
  adLayerNorm,
  adLinear,
  type ADTensor,
  GradientTape,
} from "./autograd";

export interface DifferentiableTransformerBlockWeights {
  readonly attentionNormScale: ADTensor;
  readonly attentionNormBias: ADTensor;
  readonly queryWeights: ADTensor;
  readonly queryBias: ADTensor;
  readonly keyWeights: ADTensor;
  readonly keyBias: ADTensor;
  readonly valueWeights: ADTensor;
  readonly valueBias: ADTensor;
  readonly attentionOutputWeights: ADTensor;
  readonly attentionOutputBias: ADTensor;
  readonly feedForwardNormScale: ADTensor;
  readonly feedForwardNormBias: ADTensor;
  readonly feedForwardUpWeights: ADTensor;
  readonly feedForwardUpBias: ADTensor;
  readonly feedForwardDownWeights: ADTensor;
  readonly feedForwardDownBias: ADTensor;
}

export function differentiableTransformerBlockForward(
  tape: GradientTape,
  input: ADTensor,
  weights: DifferentiableTransformerBlockWeights,
  attentionHeadCount: number,
): ADTensor {
  const normalized = adLayerNorm(
    tape, input, weights.attentionNormScale, weights.attentionNormBias,
  );
  const query = adLinear(tape, normalized, weights.queryWeights, weights.queryBias);
  const key = adLinear(tape, normalized, weights.keyWeights, weights.keyBias);
  const value = adLinear(tape, normalized, weights.valueWeights, weights.valueBias);
  const attended = adCausalAttention(tape, query, key, value, attentionHeadCount);
  const projected = adLinear(
    tape, attended, weights.attentionOutputWeights, weights.attentionOutputBias,
  );
  const attentionResidual = adAdd(tape, input, projected);

  const normalizedFeedForward = adLayerNorm(
    tape,
    attentionResidual,
    weights.feedForwardNormScale,
    weights.feedForwardNormBias,
  );
  const expanded = adLinear(
    tape,
    normalizedFeedForward,
    weights.feedForwardUpWeights,
    weights.feedForwardUpBias,
  );
  const activated = adGelu(tape, expanded);
  const contracted = adLinear(
    tape,
    activated,
    weights.feedForwardDownWeights,
    weights.feedForwardDownBias,
  );
  return adAdd(tape, attentionResidual, contracted);
}

/**
 * Memory-saving block checkpoint: retain only the block output during the
 * forward pass, then recompute this block during reverse-mode backpropagation.
 * Parameter gradients are accumulated into the original model tensors.
 */
export function differentiableTransformerBlockCheckpointedForward(
  tape: GradientTape,
  input: ADTensor,
  weights: DifferentiableTransformerBlockWeights,
  attentionHeadCount: number,
): ADTensor {
  const forwardTape = new GradientTape();
  const forwardInput = forwardTape.variable(input.value);
  let forwardOutput: ADTensor;
  try {
    forwardOutput = differentiableTransformerBlockForward(
      forwardTape, forwardInput, weights, attentionHeadCount,
    );
  } finally {
    // Only the output matrix is retained by the outer tape; discard forward activations.
    forwardTape.release();
  }

  return tape.recordOperation(forwardOutput.value, (gradient) => {
    const recomputeTape = new GradientTape();
    const recomputeInput = recomputeTape.variable(input.value);
    try {
      const recomputedOutput = differentiableTransformerBlockForward(
        recomputeTape, recomputeInput, weights, attentionHeadCount,
      );
      recomputeTape.backward(recomputedOutput, gradient);

      const inputGradient = recomputeInput.grad;
      if (!inputGradient) return;
      if (!input.grad) input.grad = new Float32Array(inputGradient.length);
      for (let index = 0; index < inputGradient.length; index += 1) {
        input.grad[index] = input.grad[index]! + inputGradient[index]!;
      }
    } finally {
      // Parameter/input gradients have been accumulated; captured scratch buffers are disposable.
      recomputeTape.release();
    }
  });
}
