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
  selectBalancedBersaExamples,
  type BersaEpochMetrics,
} from "./trainer";
import {
  loadBersaTrainingSession,
  saveBersaTrainingSession,
  type BersaTrainingSessionManifest,
} from "./training-session-store";


/** Stable 32-bit fingerprint over ordered examples and model/training settings. */
export function fingerprintBersaTrainingCorpus(
  examples: readonly BersaTrainingExample[],
  config: BersaModelConfig,
  batchSize: number,
  seed: number,
): string {
  let hash = 0x811c9dc5;
  const update = (value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    hash ^= 0xff;
    hash = Math.imul(hash, 0x01000193);
  };
  update(JSON.stringify(config));
  update(String(batchSize));
  update(String(seed));
  for (const example of examples) {
    update(example.recordId);
    update(example.language);
    update(example.dossierId ?? "general");
    update(example.inputTokenIds.join(","));
    update(example.targetTokenIds.join(","));
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export interface BersaBatchTrainingOptions {
  readonly sessionId: string;
  readonly modelName: string;
  readonly batchSize?: number;
  readonly shuffleSeed?: number;
  readonly optimizerConfig?: AdamWConfig;
  readonly startingBatch?: number;
  readonly statusAfterRun?: "paused" | "completed";
  /** Called only after the batch checkpoint has been durably saved. */
  readonly onBatchSaved?: (progress: { batch: number; totalBatches: number; metrics: BersaEpochMetrics; manifest: BersaTrainingSessionManifest }) => void;
}

export interface BersaBatchTrainingResult {
  readonly manifest: BersaTrainingSessionManifest;
  readonly weights: DifferentiableBersaModelWeights;
  readonly optimizerState: AdamWState;
  readonly batchesCompleted: number;
  readonly nextBatch: number;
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
  const corpusFingerprint = fingerprintBersaTrainingCorpus([...trainingExamples, ...validationExamples], config, batchSize, seed);
  // Build the deterministic balanced order once, not once per batch.
  // This avoids repeatedly shuffling and allocating the complete training set.
  const ordered = selectBalancedBersaExamples(trainingExamples, trainingExamples.length, seed);
  const optimizerConfig = options.optimizerConfig ?? BERSA_ADAMW_DEFAULTS;

  for (let batchIndex = initialCompletedBatch; batchIndex < totalBatches; batchIndex += 1) {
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
    if (tokenCount === 0 || !Number.isFinite(weightedLoss)) {
      throw new Error("BERSA batch produced no valid training tokens or a non-finite loss.");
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
      corpusFingerprint,
    });
    completed = batchIndex + 1;
    options.onBatchSaved?.({ batch: completed, totalBatches, metrics, manifest });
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
  const batchSize = options.batchSize ?? 32;
  const seed = options.shuffleSeed ?? 1;
  const currentFingerprint = fingerprintBersaTrainingCorpus(
    [...trainingExamples, ...validationExamples], config, batchSize, seed,
  );
  if (!saved.manifest.corpusFingerprint) {
    throw new Error("This legacy training session has no corpus fingerprint; start a new session to guarantee a safe resume.");
  }
  if (saved.manifest.corpusFingerprint !== currentFingerprint) {
    throw new Error("Training data or training settings changed since the checkpoint; resume was refused.");
  }
  const restored = decodeBersaTrainingCheckpoint(saved.checkpointBytes, config, new GradientTape());
  if (restored.completedEpoch !== saved.manifest.completedEpoch
    || restored.optimizerState.step !== saved.manifest.optimizerStep) {
    throw new Error("Training session manifest and checkpoint progress do not match; resume was refused.");
  }
  return runBersaTrainingBatches(
    store, trainingExamples, validationExamples, config, restored.weights,
    { ...options, sessionId, modelName: saved.manifest.modelName,
      optimizerConfig: options.optimizerConfig ?? restored.optimizerConfig },
    restored.optimizerState, saved.manifest.completedEpoch,
  );
}
