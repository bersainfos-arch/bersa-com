/**
 * Streaming evaluation for BERSA-LM.
 * Aggregates metrics without retaining validation examples in memory.
 */
import type { BersaModelConfig } from "./architecture";
import { GradientTape } from "./autograd";
import { differentiableBersaForward } from "./autograd-model";
import type { BersaTrainingExample } from "./dataset";
import { tokenCrossEntropy } from "./training";
import type { BersaEvaluation, BersaGroupedEvaluation } from "./trainer";

interface MetricAccumulator {
  lossSum: number;
  tokenCount: number;
  exampleCount: number;
}
function addExample(
  example: BersaTrainingExample,
  config: BersaModelConfig,
  weights: Parameters<typeof differentiableBersaForward>[3],
): number {
  if (!example.inputTokenIds.length
    || example.inputTokenIds.length !== example.targetTokenIds.length
    || example.inputTokenIds.length > config.maximumSequenceLength) {
    throw new Error("Validation example is incompatible with model context.");
  }
  const tape = new GradientTape();
  try {
    const logits = differentiableBersaForward(tape, example.inputTokenIds, config, weights);
    const result = tokenCrossEntropy(
      logits.value.data, logits.value.rows, logits.value.columns, example.targetTokenIds,
    );
    return result.loss * example.targetTokenIds.length;
  } finally {
    // Evaluation never backpropagates; release every example's graph immediately.
    tape.release();
  }
}
function toEvaluation(value: MetricAccumulator): BersaEvaluation {
  if (!value.exampleCount || !value.tokenCount) {
    return { loss: 0, perplexity: 1, examplesEvaluated: 0, tokenCount: 0 };
  }
  const loss = value.lossSum / value.tokenCount;
  return {
    loss,
    perplexity: Math.exp(Math.min(loss, 80)),
    examplesEvaluated: value.exampleCount,
    tokenCount: value.tokenCount,
  };
}

export function evaluateBersaExampleStream(
  examples: Iterable<BersaTrainingExample>,
  config: BersaModelConfig,
  weights: Parameters<typeof differentiableBersaForward>[3],
): BersaEvaluation {
  const totals: MetricAccumulator = { lossSum: 0, tokenCount: 0, exampleCount: 0 };
  for (const example of examples) {
    totals.lossSum += addExample(example, config, weights);
    totals.tokenCount += example.targetTokenIds.length;
    totals.exampleCount += 1;
  }
  return toEvaluation(totals);
}

export function evaluateBersaExampleStreamByGroup(
  examples: Iterable<BersaTrainingExample>,
  groupBy: "language" | "dossier",
  config: BersaModelConfig,
  weights: Parameters<typeof differentiableBersaForward>[3],
): readonly BersaGroupedEvaluation[] {
  const groups = new Map<string, MetricAccumulator>();
  for (const example of examples) {
    const id = groupBy === "language" ? example.language : (example.dossierId ?? "general");
    const metric = groups.get(id) ?? { lossSum: 0, tokenCount: 0, exampleCount: 0 };
    metric.lossSum += addExample(example, config, weights);
    metric.tokenCount += example.targetTokenIds.length;
    metric.exampleCount += 1;
    groups.set(id, metric);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([groupId, metric]) => ({ groupId, ...toEvaluation(metric) }));
}
