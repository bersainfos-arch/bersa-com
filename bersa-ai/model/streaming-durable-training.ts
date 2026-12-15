/**
 * Bounded-memory native BERSA training over repeatable async dataset streams.
 * Only a bounded per-epoch reservoir and one validation example are retained.
 */
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaModelConfig } from "./architecture";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { BersaTrainingExample } from "./dataset";
import { GradientTape } from "./autograd";
import { differentiableBersaForward } from "./autograd-model";
import { selectBalancedBersaExamples, type BersaEpochMetrics } from "./trainer";
import { trainBersaSequenceStep } from "./train-step";
import {
  BERSA_ADAMW_DEFAULTS,
  createAdamWState,
  tokenCrossEntropy,
  type AdamWConfig,
  type AdamWState,
} from "./training";
import {
  decodeBersaTrainingCheckpoint,
  encodeBersaTrainingCheckpoint,
} from "./training-checkpoint";
import { readBersaDurableTrainingCheckpoint } from "./durable-training-runner";

export interface BersaStreamingTrainingOptions {
  readonly store: BersaArtifactStore;
  readonly checkpointPrefix: string;
  readonly epochs: number;
  readonly maximumTrainingExamplesPerEpoch: number;
  readonly shuffleSeed?: number;
  readonly optimizerConfig?: AdamWConfig;
  readonly optimizerState?: AdamWState;
  readonly startingEpoch?: number;
  readonly onEpochSaved?: (metrics: BersaEpochMetrics, checkpointKey: string) => void | Promise<void>;
}

export interface BersaStreamingTrainingResult {
  readonly history: readonly BersaEpochMetrics[];
  readonly optimizerState: AdamWState;
  readonly latestCheckpointKey: string;
}

function validatePrefix(value: string): string {
  const prefix = value.replace(/^\/+|\/+$/g, "");
  if (!prefix || prefix.length > 180 || prefix.includes("..") || prefix.includes("\\")) {
    throw new Error("Invalid BERSA streaming checkpoint prefix.");
  }
  return prefix;
}

function validateExample(example: BersaTrainingExample, config: BersaModelConfig): void {
  if (!example || !Array.isArray(example.inputTokenIds) || !Array.isArray(example.targetTokenIds)
    || example.inputTokenIds.length === 0
    || example.inputTokenIds.length !== example.targetTokenIds.length
    || example.inputTokenIds.length > config.maximumSequenceLength) {
    throw new Error("Streaming dataset example is incompatible with the BERSA model context.");
  }
}

/** Deterministic reservoir sampling: memory never exceeds the requested cap. */
async function reservoirSample(
  source: AsyncIterable<BersaTrainingExample>,
  limit: number,
  seed: number,
  config: BersaModelConfig,
): Promise<{ examples: BersaTrainingExample[]; seen: number }> {
  let state = seed >>> 0 || 1;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
  const reservoir: BersaTrainingExample[] = [];
  let seen = 0;
  for await (const example of source) {
    validateExample(example, config);
    seen += 1;
    if (reservoir.length < limit) reservoir.push(example);
    else {
      const index = Math.floor(random() * seen);
      if (index < limit) reservoir[index] = example;
    }
  }
  return { examples: reservoir, seen };
}

export async function evaluateBersaAsyncExamples(
  source: AsyncIterable<BersaTrainingExample>,
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
): Promise<{ loss: number; perplexity: number | null; examples: number; tokens: number }> {
  let totalLoss = 0;
  let tokenCount = 0;
  let examples = 0;
  for await (const example of source) {
    validateExample(example, config);
    const tape = new GradientTape();
    try {
      const logits = differentiableBersaForward(tape, example.inputTokenIds, config, weights);
      const result = tokenCrossEntropy(
        logits.value.data, logits.value.rows, logits.value.columns, example.targetTokenIds,
      );
      totalLoss += result.loss * example.targetTokenIds.length;
      tokenCount += example.targetTokenIds.length;
      examples += 1;
    } finally {
      tape.release();
    }
  }
  const loss = tokenCount ? totalLoss / tokenCount : 0;
  return {
    loss,
    perplexity: tokenCount ? Math.exp(Math.min(loss, 80)) : null,
    examples,
    tokens: tokenCount,
  };
}

/**
 * Each epoch reopens the corpus stream. The source callback must return the
 * same audited training split for every epoch; validation is streamed separately.
 */
export async function trainBersaModelFromAsyncStreams(
  createTrainingStream: () => AsyncIterable<BersaTrainingExample>,
  createValidationStream: () => AsyncIterable<BersaTrainingExample>,
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
  options: BersaStreamingTrainingOptions,
): Promise<BersaStreamingTrainingResult> {
  if (!Number.isSafeInteger(options.epochs) || options.epochs <= 0
    || !Number.isSafeInteger(options.maximumTrainingExamplesPerEpoch)
    || options.maximumTrainingExamplesPerEpoch <= 0) {
    throw new Error("Streaming training epochs and per-epoch example cap must be positive integers.");
  }
  const prefix = validatePrefix(options.checkpointPrefix);
  const start = options.startingEpoch ?? 0;
  if (!Number.isSafeInteger(start) || start < 0) throw new Error("Invalid streaming training starting epoch.");
  const optimizerConfig = options.optimizerConfig ?? BERSA_ADAMW_DEFAULTS;
  const optimizerState = options.optimizerState ?? createAdamWState();
  const history: BersaEpochMetrics[] = [];
  let latestCheckpointKey = "";

  for (let epochIndex = 0; epochIndex < options.epochs; epochIndex += 1) {
    const epoch = start + epochIndex;
    const sampled = await reservoirSample(
      createTrainingStream(),
      options.maximumTrainingExamplesPerEpoch,
      (options.shuffleSeed ?? 1) + epoch,
      config,
    );
    if (!sampled.seen) throw new Error("Streaming BERSA training source yielded no examples.");
    const selected = selectBalancedBersaExamples(
      sampled.examples, sampled.examples.length, (options.shuffleSeed ?? 1) + epoch,
    );
    let weightedLoss = 0;
    let tokenCount = 0;
    for (const example of selected) {
      const result = trainBersaSequenceStep(
        example.inputTokenIds, example.targetTokenIds, config, weights, optimizerState, optimizerConfig,
      );
      weightedLoss += result.loss * result.tokenCount;
      tokenCount += result.tokenCount;
    }
    if (tokenCount === 0 || !Number.isFinite(weightedLoss)) {
      throw new Error("Streaming BERSA epoch produced invalid loss or no target tokens.");
    }
    const validation = await evaluateBersaAsyncExamples(createValidationStream(), config, weights);
    const metrics: BersaEpochMetrics = {
      epoch: epoch + 1,
      trainingLoss: weightedLoss / tokenCount,
      validationLoss: validation.tokens ? validation.loss : null,
      validationPerplexity: validation.perplexity,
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
      sampling: { method: "reservoir", seenExamples: sampled.seen, retainedExamples: sampled.examples.length },
    };
    await options.store.put(`${prefix}/latest.json`, new TextEncoder().encode(JSON.stringify(journal)), {
      "content-type": "application/json",
      "bersa-format": "training-journal-v1",
    });
    history.push(metrics);
    latestCheckpointKey = checkpointKey;
    await options.onEpochSaved?.(metrics, checkpointKey);
  }
  return { history, optimizerState, latestCheckpointKey };
}


/** Restore the last streaming checkpoint, including AdamW moments, then continue. */
export async function resumeBersaStreamingTrainingFromLatestCheckpoint(
  createTrainingStream: () => AsyncIterable<BersaTrainingExample>,
  createValidationStream: () => AsyncIterable<BersaTrainingExample>,
  config: BersaModelConfig,
  options: BersaStreamingTrainingOptions,
): Promise<BersaStreamingTrainingResult & {
  readonly weights: DifferentiableBersaModelWeights;
  readonly resumedFromEpoch: number;
}> {
  const prefix = validatePrefix(options.checkpointPrefix);
  const journalBytes = await options.store.get(`${prefix}/latest.json`);
  if (!journalBytes) throw new Error("BERSA streaming training journal was not found.");
  let journal: unknown;
  try {
    journal = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(journalBytes));
  } catch {
    throw new Error("BERSA streaming training journal is invalid JSON.");
  }
  if (!journal || typeof journal !== "object") {
    throw new Error("BERSA streaming training journal has an invalid structure.");
  }
  const entry = journal as Record<string, unknown>;
  if (entry["format"] !== "BERSA-TRAINING-JOURNAL" || entry["version"] !== 1
    || !Number.isSafeInteger(entry["completedEpoch"]) || (entry["completedEpoch"] as number) < 1
    || !Number.isSafeInteger(entry["optimizerStep"]) || (entry["optimizerStep"] as number) < 1
    || typeof entry["checkpointKey"] !== "string") {
    throw new Error("BERSA streaming training journal metadata is invalid.");
  }
  const checkpointKey = entry["checkpointKey"];
  if (!checkpointKey.startsWith(`${prefix}/epoch-`) || !checkpointKey.endsWith(".bersackp")) {
    throw new Error("BERSA streaming journal checkpoint path is invalid.");
  }
  const bytes = await readBersaDurableTrainingCheckpoint(options.store, checkpointKey);
  const restored = decodeBersaTrainingCheckpoint(bytes, config, new GradientTape());
  if (restored.completedEpoch !== entry["completedEpoch"] || restored.optimizerState.step !== entry["optimizerStep"]) {
    throw new Error("BERSA streaming checkpoint and journal are inconsistent.");
  }
  const resumed = await trainBersaModelFromAsyncStreams(
    createTrainingStream,
    createValidationStream,
    config,
    restored.weights,
    {
      ...options,
      startingEpoch: restored.completedEpoch,
      optimizerConfig: restored.optimizerConfig,
      optimizerState: restored.optimizerState,
    },
  );
  return { ...resumed, weights: restored.weights, resumedFromEpoch: restored.completedEpoch };
}
