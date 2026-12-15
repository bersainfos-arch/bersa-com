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
  type GradientTape,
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
