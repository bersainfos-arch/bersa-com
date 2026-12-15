/**
 * Checkpointed batch runner for the native BERSA trainer.
 *
 * It updates the model one bounded batch at a time and publishes a durable
 * checkpoint before advancing. Inputs must already be the train split;
 * validation and test examples are never accepted as training data here.
 */
import type { BersaModelConfig } from "./architecture";
import { GradientTape } from "./autograd";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { BersaTrainingExample } from "./dataset";
import type { BersaArtifactStore } from "./artifact-store";
import {
  decodeBersaTrainingCheckpoint,
  encodeBersaTrainingCheckpoint,
} from "./training-checkpoint";
import {
  BERSA_ADAMW_DEFAULTS,
  createAdamWState,
  type AdamWConfig,
  type AdamWState,
} from "./training";
import { trainBersaSequenceStep } from "./train-step";
import {
  evaluateBersaExamples,
  evaluateBersaExamplesByGroup,
  type BersaEpochMetrics,
} from "./trainer";
import {
  loadBersaTrainingSession,
  saveBersaTrainingSession,
  type BersaTrainingSessionManifest,
} from "./training-session-store";

export interface BersaBatchTrainingOptions {
  readonly sessionId: string;
  readonly modelName: string;
  readonly batchSize?: number;
  readonly shuffleSeed?: number;
  readonly optimizerConfig?: AdamWConfig;
  readonly startingBatch?: number;
  readonly statusAfterRun?: "paused" | "completed";
}

export interface BersaBatchTrainingResult {
  readonly manifest: BersaTrainingSessionManifest;
  readonly weights: DifferentiableBersaModelWeights;
  readonly optimizerState: AdamWState;
  readonly batchesCompleted: number;
  readonly nextBatch: number;
}

function orderedBatch(
  examples: readonly BersaTrainingExample[],
  batchNumber: number,
  seed: number,
): BersaTrainingExample[] {
  const copy = [...examples];
  let state = (seed + batchNumber) >>> 0 || 1;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

/**
 * Train examples in bounded batches. Each completed batch is saved before the
 * next begins, so interruption loses at most the currently executing batch.
 * The session's completedEpoch field represents the completed batch number
 * for this runner (not a full pass/epoch over the corpus).
 */
export async function runBersaTrainingBatches(
  store: BersaArtifactStore,
  trainingExamples: readonly BersaTrainingExample[],
  validationExamples: readonly BersaTrainingExample[],
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
  options: BersaBatchTrainingOptions,
  initialOptimizerState: AdamWState = createAdamWState(),
  initialCompletedBatch = 0,
): Promise<BersaBatchTrainingResult> {
  const batchSize = options.batchSize ?? 32;
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 4096) {
    throw new Error("BERSA training batch size must be between 1 and 4096 examples.");
  }
  if (!Number.isSafeInteger(initialCompletedBatch) || initialCompletedBatch < 0) {
    throw new Error("Completed batch cursor must be a non-negative safe integer.");
  }
  if (!trainingExamples.length) throw new Error("Training split is empty.");
  for (const example of trainingExamples) {
    if (!example.inputTokenIds.length
      || example.inputTokenIds.length !== example.targetTokenIds.length
      || example.inputTokenIds.length > config.maximumSequenceLength) {
      throw new Error("Training example is incompatible with the configured model context.");
    }
  }
  const totalBatches = Math.ceil(trainingExamples.length / batchSize);
  if (initialCompletedBatch > totalBatches) {
    throw new Error("Completed batch cursor exceeds the current training dataset.");
  }

  let optimizerState = initialOptimizerState;
  let manifest: BersaTrainingSessionManifest | null = null;
  let completed = initialCompletedBatch;
  const seed = options.shuffleSeed ?? 1;
  const optimizerConfig = options.optimizerConfig ?? BERSA_ADAMW_DEFAULTS;

  for (let batchIndex = initialCompletedBatch; batchIndex < totalBatches; batchIndex += 1) {
    const ordered = orderedBatch(trainingExamples, batchIndex, seed);
    const batch = ordered.slice(batchIndex * batchSize, (batchIndex + 1) * batchSize);
    let weightedLoss = 0;
    let tokenCount = 0;
    for (const example of batch) {
      const step = trainBersaSequenceStep(
        example.inputTokenIds, example.targetTokenIds, config, weights,
        optimizerState, optimizerConfig,
      );
      weightedLoss += step.loss * step.tokenCount;
      tokenCount += step.tokenCount;
    }
    const validation = evaluateBersaExamples(validationExamples, config, weights);
    const metrics: BersaEpochMetrics = {
      epoch: batchIndex + 1,
      trainingLoss: weightedLoss / tokenCount,
      validationLoss: validation.examplesEvaluated ? validation.loss : null,
      validationPerplexity: validation.examplesEvaluated ? validation.perplexity : null,
      examplesTrained: batch.length,
      optimizerStep: optimizerState.step,
    };
    const checkpointBytes = encodeBersaTrainingCheckpoint(
      config, weights, optimizerState, optimizerConfig, undefined, batchIndex + 1,
    );
    const isLast = batchIndex + 1 === totalBatches;
    manifest = await saveBersaTrainingSession(store, {
      sessionId: options.sessionId,
      modelName: options.modelName,
      status: isLast ? (options.statusAfterRun ?? "paused") : "running",
      checkpointBytes,
      metrics,
      languageMetrics: evaluateBersaExamplesByGroup(validationExamples, "language", config, weights),
      dossierMetrics: evaluateBersaExamplesByGroup(validationExamples, "dossier", config, weights),
    });
    completed = batchIndex + 1;
  }

  if (!manifest) {
    const saved = await loadBersaTrainingSession(store, options.sessionId);
    manifest = saved.manifest;
  }
  return {
    manifest,
    weights,
    optimizerState,
    batchesCompleted: completed - initialCompletedBatch,
    nextBatch: completed,
  };
}

/** Restore model and AdamW state, then continue after the last saved batch. */
export async function resumeBersaTrainingBatches(
  store: BersaArtifactStore,
  sessionId: string,
  trainingExamples: readonly BersaTrainingExample[],
  validationExamples: readonly BersaTrainingExample[],
  config: BersaModelConfig,
  options: Omit<BersaBatchTrainingOptions, "sessionId" | "modelName">,
): Promise<BersaBatchTrainingResult> {
  const saved = await loadBersaTrainingSession(store, sessionId);
  const restored = decodeBersaTrainingCheckpoint(saved.checkpointBytes, config, new GradientTape());
  return runBersaTrainingBatches(
    store, trainingExamples, validationExamples, config, restored.weights,
    { ...options, sessionId, modelName: saved.manifest.modelName,
      optimizerConfig: options.optimizerConfig ?? restored.optimizerConfig },
    restored.optimizerState, saved.manifest.completedEpoch,
  );
}
