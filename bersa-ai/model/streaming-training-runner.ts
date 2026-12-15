/**
 * Memory-bounded training runner for the admitted asynchronous BERSA dataset.
 * Training examples are accumulated only up to batchSize. Validation is
 * streamed for metrics and never passed to an optimizer.
 */
import type { BersaModelConfig } from "./architecture";
import { GradientTape } from "./autograd";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { BersaTrainingExample } from "./dataset";
import type { BersaArtifactStore } from "./artifact-store";
import { differentiableBersaForward } from "./autograd-model";
import { tokenCrossEntropy } from "./training";
import {
  BERSA_ADAMW_DEFAULTS, createAdamWState,
  type AdamWConfig, type AdamWState,
} from "./training";
import { trainBersaSequenceStep } from "./train-step";
import { saveBersaTrainingSession, type BersaTrainingSessionManifest } from "./training-session-store";
import { encodeBersaTrainingCheckpoint } from "./training-checkpoint";

export interface BersaStreamingTrainingOptions {
  readonly sessionId: string;
  readonly modelName: string;
  readonly corpusFingerprint: string;
  readonly batchSize?: number;
  readonly startingBatch?: number;
  readonly optimizerConfig?: AdamWConfig;
  readonly statusAfterRun?: "paused" | "completed";
  readonly onBatchSaved?: (progress: { batch: number; examplesTrained: number; metrics: {
    epoch: number; trainingLoss: number; validationLoss: number | null;
    validationPerplexity: number | null; examplesTrained: number; optimizerStep: number;
  }; manifest: BersaTrainingSessionManifest }) => void | Promise<void>;
}

export interface BersaStreamingTrainingResult {
  readonly manifest: BersaTrainingSessionManifest;
  readonly optimizerState: AdamWState;
  readonly batchesCompleted: number;
  readonly nextBatch: number;
}

function fingerprint(value: string): string {
  let left = 0x811c9dc5;
  let right = 0x9e3779b9;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    left = Math.imul(left ^ code, 0x01000193);
    right = Math.imul(right ^ (code + i), 0x85ebca6b);
  }
  return (left >>> 0).toString(16).padStart(8, "0")
    + (right >>> 0).toString(16).padStart(8, "0");
}

async function evaluateStream(
  examples: AsyncIterable<BersaTrainingExample>,
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
): Promise<{ loss: number; perplexity: number; examplesEvaluated: number }> {
  let totalLoss = 0;
  let tokens = 0;
  let count = 0;
  for await (const example of examples) {
    if (!example.inputTokenIds.length
      || example.inputTokenIds.length !== example.targetTokenIds.length
      || example.inputTokenIds.length > config.maximumSequenceLength) {
      throw new Error("Validation example is incompatible with model context.");
    }
    const tape = new GradientTape();
    try {
      const logits = differentiableBersaForward(tape, example.inputTokenIds, config, weights);
      const result = tokenCrossEntropy(logits.value.data, logits.value.rows, logits.value.columns, example.targetTokenIds);
      totalLoss += result.loss * example.targetTokenIds.length;
      tokens += example.targetTokenIds.length;
      count += 1;
    } finally {
      tape.release();
    }
  }
  const loss = tokens ? totalLoss / tokens : 0;
  return { loss, perplexity: Math.exp(Math.min(loss, 80)), examplesEvaluated: count };
}

/**
 * Each invocation consumes a finite segment of the training stream and saves
 * a checkpoint after every batch. Resume callers must supply the same admitted
 * corpus fingerprint and deterministic stream ordering.
 */
export async function runBersaStreamingTrainingBatches(
  store: BersaArtifactStore,
  trainingExamples: AsyncIterable<BersaTrainingExample>,
  createValidationExamples: () => AsyncIterable<BersaTrainingExample>,
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
  options: BersaStreamingTrainingOptions,
  optimizerState: AdamWState = createAdamWState(),
): Promise<BersaStreamingTrainingResult> {
  const batchSize = options.batchSize ?? 16;
  const startingBatch = options.startingBatch ?? 0;
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 4096
    || !Number.isSafeInteger(startingBatch) || startingBatch < 0) {
    throw new Error("Invalid BERSA streaming batch size or resume cursor.");
  }
  if (!/^[a-f0-9]{8,64}$/i.test(options.corpusFingerprint)) {
    throw new Error("A stable admitted corpus fingerprint is required for streaming training.");
  }
  const optimizerConfig = options.optimizerConfig ?? BERSA_ADAMW_DEFAULTS;
  const sessionFingerprint = fingerprint([
    options.corpusFingerprint, JSON.stringify(config), String(batchSize),
    String(optimizerConfig.learningRate), String(optimizerConfig.beta1),
    String(optimizerConfig.beta2), String(optimizerConfig.epsilon),
    String(optimizerConfig.weightDecay), String(optimizerConfig.maxGradientNorm),
  ].join("|"));

  const iterator = trainingExamples[Symbol.asyncIterator]();
  let skipped = 0;
  while (skipped < startingBatch * batchSize) {
    const item = await iterator.next();
    if (item.done) throw new Error("Resume cursor exceeds the current training stream.");
    skipped += 1;
  }

  let completed = startingBatch;
  let manifest: BersaTrainingSessionManifest | null = null;
  let trainedAny = false;
  while (true) {
    const batch: BersaTrainingExample[] = [];
    while (batch.length < batchSize) {
      const item = await iterator.next();
      if (item.done) break;
      const example = item.value;
      if (!example.inputTokenIds.length
        || example.inputTokenIds.length !== example.targetTokenIds.length
        || example.inputTokenIds.length > config.maximumSequenceLength) {
        throw new Error("Training example is incompatible with model context.");
      }
      batch.push(example);
    }
    if (!batch.length) break;
    trainedAny = true;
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
    if (!tokenCount || !Number.isFinite(weightedLoss)) {
      throw new Error("BERSA streaming batch produced invalid loss or no target tokens.");
    }
    const validation = await evaluateStream(createValidationExamples(), config, weights);
    completed += 1;
    const metrics = {
      epoch: completed,
      trainingLoss: weightedLoss / tokenCount,
      validationLoss: validation.examplesEvaluated ? validation.loss : null,
      validationPerplexity: validation.examplesEvaluated ? validation.perplexity : null,
      examplesTrained: batch.length,
      optimizerStep: optimizerState.step,
    };
    const checkpointBytes = encodeBersaTrainingCheckpoint(
      config, weights, optimizerState, optimizerConfig, undefined, completed,
    );
    manifest = await saveBersaTrainingSession(store, {
      sessionId: options.sessionId,
      modelName: options.modelName,
      status: options.statusAfterRun ?? "paused",
      checkpointBytes,
      metrics,
      languageMetrics: [],
      dossierMetrics: [],
      corpusFingerprint: sessionFingerprint,
      completedBatch: completed,
    });
    await options.onBatchSaved?.({ batch: completed, examplesTrained: batch.length, metrics, manifest });
    if (batch.length < batchSize) break;
  }
  if (!trainedAny) throw new Error("BERSA streaming training produced no batches.");
  return { manifest: manifest!, optimizerState, batchesCompleted: completed - startingBatch, nextBatch: completed };
}
