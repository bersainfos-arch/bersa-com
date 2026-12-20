/**
 * Durable asynchronous epoch runner for native BERSA training.
 * Persists model weights and AdamW moments after every completed epoch.
 * It deliberately accepts prepared examples; bounded corpus-to-example streaming
 * remains a separate stage and is not claimed by this runner.
 */
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaModelConfig } from "./architecture";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { BersaTrainingExample } from "./dataset";
import {
  evaluateBersaExamples,
  selectBalancedBersaExamples,
  type BersaEpochMetrics,
} from "./trainer";
import { trainBersaSequenceStep } from "./train-step";
import {
  BERSA_ADAMW_DEFAULTS,
  createAdamWState,
  type AdamWConfig,
  type AdamWState,
} from "./training";
import {
  decodeBersaTrainingCheckpoint,
  encodeBersaTrainingCheckpoint,
} from "./training-checkpoint";
import { GradientTape } from "./autograd";

export interface BersaDurableTrainingOptions {
  readonly store: BersaArtifactStore;
  readonly checkpointPrefix: string;
  readonly epochs: number;
  readonly startingEpoch?: number;
  readonly shuffleSeed?: number;
  readonly maxTrainingExamplesPerEpoch?: number;
  readonly optimizerConfig?: AdamWConfig;
  readonly optimizerState?: AdamWState;
  readonly onEpochSaved?: (metrics: BersaEpochMetrics, checkpointKey: string) => void | Promise<void>;
}

export interface BersaDurableTrainingResult {
  readonly history: readonly BersaEpochMetrics[];
  readonly optimizerState: AdamWState;
  readonly latestCheckpointKey: string;
}

function safePrefix(value: string): string {
  const prefix = value.replace(/^\/+|\/+$/g, "");
  if (!prefix || prefix.length > 180 || prefix.includes("..") || prefix.includes("\\")) {
    throw new Error("Invalid BERSA durable checkpoint prefix.");
  }
  return prefix;
}

/** Train by epoch and await durable checkpoint publication before continuing. */
export async function trainBersaModelWithDurableCheckpoints(
  trainingExamples: readonly BersaTrainingExample[],
  validationExamples: readonly BersaTrainingExample[],
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
  options: BersaDurableTrainingOptions,
): Promise<BersaDurableTrainingResult> {
  if (!Number.isSafeInteger(options.epochs) || options.epochs <= 0) {
    throw new Error("Durable training epochs must be a positive integer.");
  }
  if (!trainingExamples.length) throw new Error("Durable training requires training examples.");
  const prefix = safePrefix(options.checkpointPrefix);
  const start = options.startingEpoch ?? 0;
  if (!Number.isSafeInteger(start) || start < 0) throw new Error("Invalid durable training starting epoch.");
  const limit = options.maxTrainingExamplesPerEpoch ?? trainingExamples.length;
  if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error("Invalid durable training example limit.");

  const optimizerConfig = options.optimizerConfig ?? BERSA_ADAMW_DEFAULTS;
  const optimizerState = options.optimizerState ?? createAdamWState();
  const history: BersaEpochMetrics[] = [];
  let latestCheckpointKey = "";

  for (let index = 0; index < options.epochs; index += 1) {
    const epochIndex = start + index;
    const selected = selectBalancedBersaExamples(
      trainingExamples, limit, (options.shuffleSeed ?? 1) + epochIndex,
    );
    let weightedLoss = 0;
    let tokenCount = 0;
    for (const example of selected) {
      const result = trainBersaSequenceStep(
        example.inputTokenIds, example.targetTokenIds, config, weights,
        optimizerState, optimizerConfig,
      );
      weightedLoss += result.loss * result.tokenCount;
      tokenCount += result.tokenCount;
    }
    if (!tokenCount) throw new Error("Durable training epoch produced no target tokens.");
    const validation = validationExamples.length
      ? evaluateBersaExamples(validationExamples, config, weights) : null;
    const metrics: BersaEpochMetrics = {
      epoch: epochIndex + 1,
      trainingLoss: weightedLoss / tokenCount,
      validationLoss: validation?.loss ?? null,
      validationPerplexity: validation?.perplexity ?? null,
      examplesTrained: selected.length,
      optimizerStep: optimizerState.step,
    };
    const checkpoint = encodeBersaTrainingCheckpoint(
      config, weights, optimizerState, optimizerConfig, new Date().toISOString(), metrics.epoch,
    );
    const checkpointKey = `${prefix}/epoch-${String(metrics.epoch).padStart(8, "0")}.bersackp`;
    await options.store.put(checkpointKey, checkpoint, {
      "content-type": "application/octet-stream",
      "bersa-format": "training-checkpoint-v1",
    });
    const journal = {
      format: "BERSA-TRAINING-JOURNAL",
      version: 1,
      completedEpoch: metrics.epoch,
      optimizerStep: metrics.optimizerStep,
      checkpointKey,
      metrics,
      updatedAt: new Date().toISOString(),
    };
    await options.store.put(`${prefix}/latest.json`, new TextEncoder().encode(JSON.stringify(journal)), {
      "content-type": "application/json",
      "bersa-format": "training-journal-v1",
      "bersa-mutable": "true",
    });
    history.push(metrics);
    latestCheckpointKey = checkpointKey;
    await options.onEpochSaved?.(metrics, checkpointKey);
  }
  return { history, optimizerState, latestCheckpointKey };
}

/** Restore weights and AdamW moments from a persisted checkpoint. */
export async function readBersaDurableTrainingCheckpoint(
  store: BersaArtifactStore,
  checkpointKey: string,
): Promise<Uint8Array> {
  const key = checkpointKey.trim();
  if (!key || key.includes("..") || key.startsWith("/") || key.includes("\\")) {
    throw new Error("Invalid BERSA checkpoint key.");
  }
  const bytes = await store.get(key);
  if (!bytes) throw new Error("BERSA durable training checkpoint was not found.");
  return bytes;
}


export interface BersaDurableResumeOptions extends Omit<BersaDurableTrainingOptions,
  "startingEpoch" | "optimizerState" | "optimizerConfig"> {
  readonly config: BersaModelConfig;
}

/**
 * Restores the last published checkpoint and resumes at the next epoch.
 * The journal is treated as a pointer only; its checkpoint payload is decoded
 * and validated before any further optimization step.
 */
export async function resumeBersaModelTrainingFromLatestCheckpoint(
  trainingExamples: readonly BersaTrainingExample[],
  validationExamples: readonly BersaTrainingExample[],
  options: BersaDurableResumeOptions,
): Promise<BersaDurableTrainingResult & {
  readonly weights: DifferentiableBersaModelWeights;
  readonly resumedFromEpoch: number;
}> {
  const prefix = safePrefix(options.checkpointPrefix);
  const journalBytes = await options.store.get(`${prefix}/latest.json`);
  if (!journalBytes) throw new Error("BERSA training journal was not found; cannot resume.");
  let journal: unknown;
  try {
    journal = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(journalBytes));
  } catch {
    throw new Error("BERSA training journal is invalid JSON.");
  }
  if (!journal || typeof journal !== "object") {
    throw new Error("BERSA training journal has an invalid structure.");
  }
  const entry = journal as Record<string, unknown>;
  if (entry["format"] !== "BERSA-TRAINING-JOURNAL" || entry["version"] !== 1
    || !Number.isSafeInteger(entry["completedEpoch"]) || (entry["completedEpoch"] as number) < 1
    || !Number.isSafeInteger(entry["optimizerStep"]) || (entry["optimizerStep"] as number) < 1
    || typeof entry["checkpointKey"] !== "string") {
    throw new Error("BERSA training journal metadata is invalid.");
  }
  const checkpointKey = entry["checkpointKey"];
  if (!checkpointKey.startsWith(`${prefix}/epoch-`) || !checkpointKey.endsWith(".bersackp")) {
    throw new Error("BERSA training journal checkpoint path is invalid.");
  }
  const checkpointBytes = await readBersaDurableTrainingCheckpoint(options.store, checkpointKey);
  const restored = decodeBersaTrainingCheckpoint(checkpointBytes, options.config, new GradientTape());
  if (restored.completedEpoch !== entry["completedEpoch"] || restored.optimizerState.step !== entry["optimizerStep"]) {
    throw new Error("BERSA checkpoint and training journal are inconsistent.");
  }
  const resumed = await trainBersaModelWithDurableCheckpoints(
    trainingExamples,
    validationExamples,
    options.config,
    restored.weights,
    {
      store: options.store,
      checkpointPrefix: prefix,
      epochs: options.epochs,
      startingEpoch: restored.completedEpoch,
      ...(options.shuffleSeed !== undefined ? { shuffleSeed: options.shuffleSeed } : {}),
      ...(options.maxTrainingExamplesPerEpoch !== undefined
        ? { maxTrainingExamplesPerEpoch: options.maxTrainingExamplesPerEpoch } : {}),
      optimizerConfig: restored.optimizerConfig,
      optimizerState: restored.optimizerState,
      ...(options.onEpochSaved ? { onEpochSaved: options.onEpochSaved } : {}),
    },
  );
  return {
    ...resumed,
    weights: restored.weights,
    resumedFromEpoch: restored.completedEpoch,
  };
}
