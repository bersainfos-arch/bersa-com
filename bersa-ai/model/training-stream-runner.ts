/**
 * Bounded-memory batch training from a deterministic, re-readable source.
 * Only the current batch is retained; checkpoints are saved after each batch.
 */
import type { BersaModelConfig } from "./architecture";
import { GradientTape } from "./autograd";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { BersaTrainingExample } from "./dataset";
import type { BersaArtifactStore } from "./artifact-store";
import { decodeBersaTrainingCheckpoint, encodeBersaTrainingCheckpoint } from "./training-checkpoint";
import { BERSA_ADAMW_DEFAULTS, createAdamWState, type AdamWConfig, type AdamWState } from "./training";
import { trainBersaSequenceStep } from "./train-step";
import type { BersaEpochMetrics } from "./trainer";
import { evaluateBersaExampleStream, evaluateBersaExampleStreamByGroup } from "./training-stream-evaluation";
import { loadBersaTrainingSession, saveBersaTrainingSession, type BersaTrainingSessionManifest } from "./training-session-store";
import { fingerprintBersaTrainingStream } from "./training-stream-fingerprint";

export interface BersaStreamingBatchOptions {
  readonly sessionId: string;
  readonly modelName: string;
  readonly batchSize?: number;
  readonly shuffleSeed?: number;
  readonly optimizerConfig?: AdamWConfig;
  readonly statusAfterRun?: "paused" | "completed";
  readonly onBatchSaved?: (value: { batch: number; totalBatches: number; metrics: BersaEpochMetrics; manifest: BersaTrainingSessionManifest }) => void;
}
export interface BersaStreamingBatchResult {
  readonly manifest: BersaTrainingSessionManifest;
  readonly weights: DifferentiableBersaModelWeights;
  readonly optimizerState: AdamWState;
  readonly batchesCompleted: number;
  readonly nextBatch: number;
}

export async function runBersaStreamingBatches(
  store: BersaArtifactStore,
  readTrainingExamples: () => Iterable<BersaTrainingExample>,
  readValidationExamples: () => Iterable<BersaTrainingExample>,
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
  options: BersaStreamingBatchOptions,
  initialOptimizerState: AdamWState = createAdamWState(),
  initialCompletedBatch = 0,
): Promise<BersaStreamingBatchResult> {
  const batchSize = options.batchSize ?? 32;
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 4096) {
    throw new Error("BERSA streaming batch size must be between 1 and 4096.");
  }
  if (!Number.isSafeInteger(initialCompletedBatch) || initialCompletedBatch < 0) {
    throw new Error("Completed batch cursor must be non-negative.");
  }
  const seed = options.shuffleSeed ?? 1;
  const fingerprint = fingerprintBersaTrainingStream(readTrainingExamples, readValidationExamples, config, batchSize, seed);
  let count = 0;
  for (const _example of readTrainingExamples()) count += 1;
  const totalBatches = Math.ceil(count / batchSize);
  if (initialCompletedBatch > totalBatches) throw new Error("Resume cursor exceeds the streaming corpus.");

  const optimizerConfig = options.optimizerConfig ?? BERSA_ADAMW_DEFAULTS;
  let optimizerState = initialOptimizerState;
  let manifest: BersaTrainingSessionManifest | null = null;
  let completed = initialCompletedBatch;
  let batch: BersaTrainingExample[] = [];
  let batchIndex = 0;
  let skippedExamples = 0;
  const examplesToSkip = initialCompletedBatch * batchSize;

  const trainBatch = async (items: BersaTrainingExample[], index: number) => {
    let weightedLoss = 0;
    let tokens = 0;
    for (const example of items) {
      if (!example.inputTokenIds.length || example.inputTokenIds.length !== example.targetTokenIds.length
        || example.inputTokenIds.length > config.maximumSequenceLength) {
        throw new Error("Streaming example is incompatible with model context.");
      }
      const step = trainBersaSequenceStep(example.inputTokenIds, example.targetTokenIds, config, weights, optimizerState, optimizerConfig);
      weightedLoss += step.loss * step.tokenCount;
      tokens += step.tokenCount;
    }
    if (!tokens || !Number.isFinite(weightedLoss)) throw new Error("Invalid loss or empty token batch.");
    const validation = evaluateBersaExampleStream(readValidationExamples(), config, weights);
    const metrics: BersaEpochMetrics = {
      epoch: index + 1,
      trainingLoss: weightedLoss / tokens,
      validationLoss: validation.examplesEvaluated ? validation.loss : null,
      validationPerplexity: validation.examplesEvaluated ? validation.perplexity : null,
      examplesTrained: items.length,
      optimizerStep: optimizerState.step,
    };
    const checkpointBytes = encodeBersaTrainingCheckpoint(config, weights, optimizerState, optimizerConfig, undefined, index + 1);
    manifest = await saveBersaTrainingSession(store, {
      sessionId: options.sessionId,
      modelName: options.modelName,
      status: index + 1 === totalBatches ? (options.statusAfterRun ?? "paused") : "running",
      checkpointBytes,
      metrics,
      languageMetrics: evaluateBersaExampleStreamByGroup(readValidationExamples(), "language", config, weights),
      dossierMetrics: evaluateBersaExampleStreamByGroup(readValidationExamples(), "dossier", config, weights),
      corpusFingerprint: fingerprint,
    });
    completed = index + 1;
    options.onBatchSaved?.({ batch: completed, totalBatches, metrics, manifest });
  };

  for (const example of readTrainingExamples()) {
    if (skippedExamples < examplesToSkip) {
      skippedExamples += 1;
      if (skippedExamples === examplesToSkip) batchIndex = initialCompletedBatch;
      continue;
    }
    batch.push(example);
    if (batch.length === batchSize) {
      await trainBatch(batch, batchIndex);
      batch = [];
      batchIndex += 1;
    }
  }
  if (batch.length && batchIndex >= initialCompletedBatch) await trainBatch(batch, batchIndex);
  if (!manifest) manifest = (await loadBersaTrainingSession(store, options.sessionId)).manifest;
  return { manifest, weights, optimizerState, batchesCompleted: completed - initialCompletedBatch, nextBatch: completed };
}

export async function resumeBersaStreamingBatches(
  store: BersaArtifactStore,
  sessionId: string,
  readTrainingExamples: () => Iterable<BersaTrainingExample>,
  readValidationExamples: () => Iterable<BersaTrainingExample>,
  config: BersaModelConfig,
  options: Omit<BersaStreamingBatchOptions, "sessionId" | "modelName">,
): Promise<BersaStreamingBatchResult> {
  const saved = await loadBersaTrainingSession(store, sessionId);
  const fingerprint = fingerprintBersaTrainingStream(
    readTrainingExamples, readValidationExamples, config, options.batchSize ?? 32, options.shuffleSeed ?? 1,
  );
  if (saved.manifest.corpusFingerprint !== fingerprint) {
    throw new Error("Training corpus changed; streaming resume was refused.");
  }
  const restored = decodeBersaTrainingCheckpoint(saved.checkpointBytes, config, new GradientTape());
  if (restored.completedEpoch !== saved.manifest.completedEpoch
    || restored.optimizerState.step !== saved.manifest.optimizerStep) {
    throw new Error("Training session manifest and checkpoint progress do not match; resume was refused.");
  }
  return runBersaStreamingBatches(store, readTrainingExamples, readValidationExamples, config, restored.weights,
    { ...options, sessionId, modelName: saved.manifest.modelName,
      optimizerConfig: options.optimizerConfig ?? restored.optimizerConfig },
    restored.optimizerState, saved.manifest.completedEpoch);
}
