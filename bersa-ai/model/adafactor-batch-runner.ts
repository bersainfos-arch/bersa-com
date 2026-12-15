/**
 * Durable bounded-batch training runner using native BERSA Adafactor.
 * Kept additive so existing AdamW sessions and callers remain compatible.
 */
import type { BersaModelConfig } from "./architecture";
import { GradientTape } from "./autograd";
import { decodeBersaCheckpointChunks } from "./checkpoint";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { BersaTrainingExample } from "./dataset";
import type { BersaArtifactStore } from "./artifact-store";
import {
  BERSA_ADAFACTOR_DEFAULTS, createAdafactorState,
  type AdafactorConfig, type AdafactorState,
} from "./training";
import {
  decodeBersaAdafactorCheckpoint, encodeBersaAdafactorCheckpointChunks,
} from "./adafactor-checkpoint";
import { trainBersaSequenceStepWithAdafactor } from "./train-step";
import { BERSA_TRAINING_MEMORY_LIMIT_BYTES, planBersaAdafactorSequenceLength, type BersaTrainingMemoryPlan } from "./adafactor-memory-budget";
import {
  evaluateBersaExamples, evaluateBersaExamplesByGroup, selectBalancedBersaExamples,
  type BersaEpochMetrics,
} from "./trainer";
import {
  loadBersaTrainingSession, openBersaTrainingSessionCheckpointStream, saveBersaTrainingSessionChunks,
  type BersaTrainingSessionManifest,
} from "./training-session-store";

export interface BersaAdafactorBatchOptions {
  readonly sessionId: string;
  readonly modelName: string;
  readonly batchSize?: number;
  readonly shuffleSeed?: number;
  readonly optimizerConfig?: AdafactorConfig;
  /** Hard preflight ceiling; defaults to one GiB. */
  readonly memoryBudgetBytes?: number;
  readonly onBatchSaved?: (progress: {
    batch: number; totalBatches: number; metrics: BersaEpochMetrics;
    manifest: BersaTrainingSessionManifest;
  }) => void;
}

export interface BersaAdafactorBatchResult {
  readonly manifest: BersaTrainingSessionManifest;
  readonly weights: DifferentiableBersaModelWeights;
  readonly optimizerState: AdafactorState;
  readonly batchesCompleted: number;
  readonly nextBatch: number;
  readonly memoryPlan: BersaTrainingMemoryPlan;
}

function fingerprintAdafactorCorpus(
  examples: readonly BersaTrainingExample[], config: BersaModelConfig, batchSize: number, seed: number,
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
  update(JSON.stringify(config)); update(String(batchSize)); update(String(seed));
  for (const example of examples) {
    update(example.recordId); update(example.language); update(example.dossierId ?? "general");
    update(example.inputTokenIds.join(",")); update(example.targetTokenIds.join(","));
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function validateBatchInputs(
  trainingExamples: readonly BersaTrainingExample[], config: BersaModelConfig, batchSize: number,
): void {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 4096) {
    throw new Error("BERSA Adafactor batch size must be between 1 and 4096 examples.");
  }
  if (!trainingExamples.length) throw new Error("BERSA Adafactor training split is empty.");
  for (const example of trainingExamples) {
    if (!example.inputTokenIds.length || example.inputTokenIds.length !== example.targetTokenIds.length
      || example.inputTokenIds.length > config.maximumSequenceLength) {
      throw new Error("BERSA Adafactor example is incompatible with the model context.");
    }
  }
}

/** Each batch checkpoint is persisted before the next batch starts. */
export async function runBersaAdafactorTrainingBatches(
  store: BersaArtifactStore,
  trainingExamples: readonly BersaTrainingExample[],
  validationExamples: readonly BersaTrainingExample[],
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
  options: BersaAdafactorBatchOptions,
  initialOptimizerState: AdafactorState = createAdafactorState(),
  initialCompletedBatch = 0,
): Promise<BersaAdafactorBatchResult> {
  const batchSize = options.batchSize ?? 1;
  validateBatchInputs(trainingExamples, config, batchSize);
  const memoryPlan = planBersaAdafactorSequenceLength(
    config, options.memoryBudgetBytes ?? BERSA_TRAINING_MEMORY_LIMIT_BYTES,
  );
  if (!memoryPlan.fits) throw new Error("BERSA-LM cannot fit even a one-token sequence within the memory budget.");
  for (const example of [...trainingExamples, ...validationExamples]) {
    if (example.inputTokenIds.length > memoryPlan.sequenceLength) {
      throw new Error(`Training example ${example.recordId} exceeds the ${memoryPlan.sequenceLength}-token memory plan. Rebuild the dataset with shorter windows; no content was truncated.`);
    }
  }
  if (!Number.isSafeInteger(initialCompletedBatch) || initialCompletedBatch < 0) {
    throw new Error("BERSA Adafactor completed-batch cursor is invalid.");
  }
  const totalBatches = Math.ceil(trainingExamples.length / batchSize);
  if (initialCompletedBatch > totalBatches) throw new Error("BERSA Adafactor cursor exceeds dataset length.");
  const seed = options.shuffleSeed ?? 1;
  const fingerprint = fingerprintAdafactorCorpus(
    [...trainingExamples, ...validationExamples], config, batchSize, seed,
  ) + `-mem${memoryPlan.budgetBytes}-seq${memoryPlan.sequenceLength}`;
  const ordered = selectBalancedBersaExamples(trainingExamples, trainingExamples.length, seed);
  const optimizerConfig = options.optimizerConfig ?? BERSA_ADAFACTOR_DEFAULTS;
  let completed = initialCompletedBatch;
  // Adafactor mutates this state in place; keep one explicit session state
  // across every example and every saved batch.
  const optimizerState = initialOptimizerState;
  let manifest: BersaTrainingSessionManifest | null = null;

  for (let batchIndex = initialCompletedBatch; batchIndex < totalBatches; batchIndex += 1) {
    const batch = ordered.slice(batchIndex * batchSize, (batchIndex + 1) * batchSize);
    let weightedLoss = 0;
    let tokenCount = 0;
    for (const example of batch) {
      const expectedStep = optimizerState.step + 1;
      const result = trainBersaSequenceStepWithAdafactor(
        example.inputTokenIds, example.targetTokenIds, config, weights, optimizerState, optimizerConfig,
      );
      if (result.optimizerStep !== expectedStep || optimizerState.step !== expectedStep) {
        throw new Error("BERSA Adafactor optimizer state did not advance exactly once for the training example.");
      }
      weightedLoss += result.loss * result.tokenCount;
      tokenCount += result.tokenCount;
    }
    if (!tokenCount || !Number.isFinite(weightedLoss)) {
      throw new Error("BERSA Adafactor batch produced invalid training metrics.");
    }
    const validation = evaluateBersaExamples(validationExamples, config, weights);
    const isLast = batchIndex + 1 === totalBatches;
    const metrics: BersaEpochMetrics = {
      // This runner completes one epoch over its ordered dataset.
      epoch: isLast ? 1 : 0, trainingLoss: weightedLoss / tokenCount,
      validationLoss: validation.examplesEvaluated ? validation.loss : null,
      validationPerplexity: validation.examplesEvaluated ? validation.perplexity : null,
      examplesTrained: batch.length, optimizerStep: optimizerState.step,
    };
    const checkpointChunks = encodeBersaAdafactorCheckpointChunks(
      config, weights, optimizerState, optimizerConfig, undefined, metrics.epoch, batchIndex + 1,
    );
    manifest = await saveBersaTrainingSessionChunks(store, {
      sessionId: options.sessionId, modelName: options.modelName,
      status: isLast ? "paused" : "running", checkpointChunks, metrics,
      languageMetrics: evaluateBersaExamplesByGroup(validationExamples, "language", config, weights),
      dossierMetrics: evaluateBersaExamplesByGroup(validationExamples, "dossier", config, weights),
      corpusFingerprint: fingerprint, completedBatch: batchIndex + 1,
    });
    completed = batchIndex + 1;
    options.onBatchSaved?.({ batch: completed, totalBatches, metrics, manifest });
  }
  if (!manifest) manifest = (await loadBersaTrainingSession(store, options.sessionId)).manifest;
  return {
    manifest, weights, optimizerState,
    batchesCompleted: completed - initialCompletedBatch, nextBatch: completed, memoryPlan,
  };
}

/** Restore the Adafactor state and continue at the next saved batch. */
export async function resumeBersaAdafactorTrainingBatches(
  store: BersaArtifactStore,
  sessionId: string,
  trainingExamples: readonly BersaTrainingExample[],
  validationExamples: readonly BersaTrainingExample[],
  config: BersaModelConfig,
  options: Omit<BersaAdafactorBatchOptions, "sessionId" | "modelName">,
): Promise<BersaAdafactorBatchResult> {
  const saved = await openBersaTrainingSessionCheckpointStream(store, sessionId);
  const batchSize = options.batchSize ?? 1;
  validateBatchInputs(trainingExamples, config, batchSize);
  const seed = options.shuffleSeed ?? 1;
  const memoryPlan = planBersaAdafactorSequenceLength(
    config, options.memoryBudgetBytes ?? BERSA_TRAINING_MEMORY_LIMIT_BYTES,
  );
  if (!memoryPlan.fits) throw new Error("BERSA-LM cannot fit within the resumed memory budget.");
  for (const example of [...trainingExamples, ...validationExamples]) {
    if (example.inputTokenIds.length > memoryPlan.sequenceLength) {
      throw new Error(`Training example ${example.recordId} exceeds the resumed memory plan; rebuild the dataset without truncating content.`);
    }
  }
  const fingerprint = fingerprintAdafactorCorpus(
    [...trainingExamples, ...validationExamples], config, batchSize, seed,
  ) + `-mem${memoryPlan.budgetBytes}-seq${memoryPlan.sequenceLength}`;
  if (!saved.manifest.corpusFingerprint || saved.manifest.corpusFingerprint !== fingerprint) {
    throw new Error("BERSA Adafactor training data or settings changed; resume was refused.");
  }
  const checkpoint = await decodeBersaCheckpointChunks(saved.checkpointChunks);
  const restored = decodeBersaAdafactorCheckpoint(checkpoint, config, new GradientTape());
  const savedBatch = saved.manifest.completedBatch ?? restored.completedBatch;
  if (restored.completedEpoch !== saved.manifest.completedEpoch
    || restored.completedBatch !== savedBatch
    || restored.optimizerState.step !== saved.manifest.optimizerStep) {
    throw new Error("BERSA Adafactor session manifest and checkpoint do not match.");
  }
  return runBersaAdafactorTrainingBatches(
    store, trainingExamples, validationExamples, config, restored.weights,
    { ...options, sessionId, modelName: saved.manifest.modelName,
      optimizerConfig: options.optimizerConfig ?? restored.optimizerConfig },
    restored.optimizerState, savedBatch,
  );
}
