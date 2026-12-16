/**
 * Deterministic BERSA epoch trainer and validation evaluator.
 * Runs on caller-provided weights; no remote model, dataset or compute service.
 */
import type { BersaModelConfig } from "./architecture";
import { GradientTape } from "./autograd";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import { differentiableBersaForward } from "./autograd-model";
import type { BersaTrainingExample } from "./dataset";
import { createAdamWState, tokenCrossEntropy, type AdamWConfig, type AdamWState } from "./training";
import { trainBersaSequenceStep } from "./train-step";
import { encodeBersaTrainingCheckpoint } from "./training-checkpoint";

export interface BersaTrainingOptions {
  readonly epochs: number;
  readonly shuffleSeed?: number;
  readonly maxTrainingExamplesPerEpoch?: number;
  readonly optimizerConfig?: AdamWConfig;
  /** Completed epochs before this call; keeps shuffle order deterministic on resume. */
  readonly startingEpoch?: number;
  /** Called after each completed epoch with metrics and a durable checkpoint. */
  readonly onEpochEnd?: (snapshot: BersaEpochSnapshot) => void;
}

export interface BersaEpochSnapshot {
  readonly metrics: BersaEpochMetrics;
  readonly languageMetrics: readonly BersaGroupedEvaluation[];
  readonly dossierMetrics: readonly BersaGroupedEvaluation[];
  readonly checkpointBytes: Uint8Array;
}

export interface BersaEpochMetrics {
  readonly epoch: number;
  readonly trainingLoss: number;
  readonly validationLoss: number | null;
  readonly validationPerplexity: number | null;
  readonly examplesTrained: number;
  readonly optimizerStep: number;
  /** Present on streaming runs that compute held-out subgroup diagnostics. */
  readonly validationByLanguage?: readonly BersaGroupedEvaluation[];
  readonly validationByDossier?: readonly BersaGroupedEvaluation[];
}

export interface BersaTrainingResult {
  readonly history: readonly BersaEpochMetrics[];
  readonly optimizerState: AdamWState;
}

export interface BersaEvaluation {
  readonly loss: number;
  readonly perplexity: number;
  readonly examplesEvaluated: number;
  readonly tokenCount: number;
}

function validateExamples(examples: readonly BersaTrainingExample[], config: BersaModelConfig): void {
  for (const example of examples) {
    if (example.inputTokenIds.length === 0
      || example.inputTokenIds.length !== example.targetTokenIds.length
      || example.inputTokenIds.length > config.maximumSequenceLength) {
      throw new Error("Dataset example sequence shape is incompatible with model context.");
    }
  }
}

export function evaluateBersaExamples(
  examples: readonly BersaTrainingExample[],
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
): BersaEvaluation {
  if (examples.length === 0) {
    return { loss: 0, perplexity: 1, examplesEvaluated: 0, tokenCount: 0 };
  }
  validateExamples(examples, config);
  let totalLoss = 0;
  let tokenCount = 0;
  for (const example of examples) {
    const tape = new GradientTape();
    try {
      const logits = differentiableBersaForward(tape, example.inputTokenIds, config, weights);
      const result = tokenCrossEntropy(
        logits.value.data,
        logits.value.rows,
        logits.value.columns,
        example.targetTokenIds,
      );
      totalLoss += result.loss * example.targetTokenIds.length;
      tokenCount += example.targetTokenIds.length;
    } finally {
      // Evaluation never backpropagates; drop captured activations before the next example.
      tape.release();
    }
  }
  const loss = totalLoss / tokenCount;
  return {
    loss,
    perplexity: Math.exp(Math.min(loss, 80)),
    examplesEvaluated: examples.length,
    tokenCount,
  };
}


export interface BersaGroupedEvaluation extends BersaEvaluation {
  readonly groupId: string;
}

/** Evaluate held-out examples separately by language or dossier. */
export function evaluateBersaExamplesByGroup(
  examples: readonly BersaTrainingExample[],
  groupBy: "language" | "dossier",
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
): readonly BersaGroupedEvaluation[] {
  const groups = new Map<string, BersaTrainingExample[]>();
  for (const example of examples) {
    const groupId = groupBy === "language"
      ? example.language
      : (example.dossierId ?? "general");
    const group = groups.get(groupId) ?? [];
    group.push(example);
    groups.set(groupId, group);
  }
  return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right))
    .map(([groupId, group]) => ({
      groupId,
      ...evaluateBersaExamples(group, config, weights),
    }));
}

function shuffleExamples(
  examples: readonly BersaTrainingExample[],
  seed: number,
): BersaTrainingExample[] {
  const shuffled = [...examples];
  let state = seed >>> 0 || 1;
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const target = state % (index + 1);
    [shuffled[index], shuffled[target]] = [shuffled[target]!, shuffled[index]!];
  }
  return shuffled;
}


/**
 * Deterministic round-robin selection across dossiers. When a per-epoch cap
 * is configured, no single dossier can consume the entire epoch while another
 * dossier still has examples available.
 */
export function selectBalancedBersaExamples(
  examples: readonly BersaTrainingExample[],
  limit: number,
  seed: number,
): BersaTrainingExample[] {
  if (!Number.isSafeInteger(limit) || limit <= 0) {
    throw new Error("Balanced example limit must be a positive integer.");
  }
  const groups = new Map<string, BersaTrainingExample[]>();
  for (const example of examples) {
    const dossierId = example.dossierId ?? "general";
    const group = groups.get(dossierId) ?? [];
    group.push(example);
    groups.set(dossierId, group);
  }
  const dossierIds = [...groups.keys()].sort();
  let state = seed >>> 0 || 1;
  for (let index = dossierIds.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const target = state % (index + 1);
    [dossierIds[index], dossierIds[target]] = [dossierIds[target]!, dossierIds[index]!];
  }
  for (const id of dossierIds) {
    const group = groups.get(id)!;
    groups.set(id, shuffleExamples(group, seed ^ id.length));
  }
  const selected: BersaTrainingExample[] = [];
  let cursor = 0;
  while (selected.length < limit) {
    let added = false;
    for (const id of dossierIds) {
      const group = groups.get(id)!;
      if (cursor < group.length && selected.length < limit) {
        selected.push(group[cursor]!);
        added = true;
      }
    }
    if (!added) break;
    cursor += 1;
  }
  return selected;
}

export function trainBersaModel(
  trainingExamples: readonly BersaTrainingExample[],
  validationExamples: readonly BersaTrainingExample[],
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
  options: BersaTrainingOptions,
  optimizerState: AdamWState = createAdamWState(),
): BersaTrainingResult {
  if (!Number.isSafeInteger(options.epochs) || options.epochs <= 0) {
    throw new Error("Training epoch count must be a positive integer.");
  }
  if (trainingExamples.length === 0) throw new Error("At least one training example is required.");
  validateExamples(trainingExamples, config);
  validateExamples(validationExamples, config);

  const seed = options.shuffleSeed ?? 1;
  const startingEpoch = options.startingEpoch ?? 0;
  if (!Number.isSafeInteger(startingEpoch) || startingEpoch < 0) {
    throw new Error("Starting epoch must be a non-negative safe integer.");
  }
  const limit = options.maxTrainingExamplesPerEpoch ?? trainingExamples.length;
  if (!Number.isSafeInteger(limit) || limit <= 0) {
    throw new Error("Maximum training examples per epoch must be a positive integer.");
  }

  const history: BersaEpochMetrics[] = [];
  for (let epochIndex = 0; epochIndex < options.epochs; epochIndex += 1) {
    const epoch = startingEpoch + epochIndex;
    const ordered = selectBalancedBersaExamples(trainingExamples, limit, seed + epoch);
    let totalLoss = 0;
    let tokenCount = 0;
    for (const example of ordered) {
      const result = trainBersaSequenceStep(
        example.inputTokenIds,
        example.targetTokenIds,
        config,
        weights,
        optimizerState,
        options.optimizerConfig,
      );
      totalLoss += result.loss * result.tokenCount;
      tokenCount += result.tokenCount;
    }
    const validation = validationExamples.length > 0
      ? evaluateBersaExamples(validationExamples, config, weights)
      : null;
    const metrics: BersaEpochMetrics = {
      epoch: epoch + 1,
      trainingLoss: totalLoss / tokenCount,
      validationLoss: validation?.loss ?? null,
      validationPerplexity: validation?.perplexity ?? null,
      examplesTrained: ordered.length,
      optimizerStep: optimizerState.step,
    };
    history.push(metrics);
    if (options.onEpochEnd) {
      const languageMetrics = evaluateBersaExamplesByGroup(validationExamples, "language", config, weights);
      const dossierMetrics = evaluateBersaExamplesByGroup(validationExamples, "dossier", config, weights);
      const checkpointBytes = encodeBersaTrainingCheckpoint(
        config, weights, optimizerState, options.optimizerConfig, undefined, metrics.epoch,
      );
      options.onEpochEnd({ metrics, languageMetrics, dossierMetrics, checkpointBytes });
    }
  }
  return { history, optimizerState };
}
