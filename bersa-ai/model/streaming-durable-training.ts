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
import type { BersaEpochMetrics, BersaGroupedEvaluation } from "./trainer";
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
  /** Revalidate external authorization immediately before each epoch starts. */
  readonly beforeEpoch?: (epoch: number) => void | Promise<void>;
}

export interface BersaStreamingTrainingResult {
  /** Final in-memory weights after the last completed epoch. */
  readonly weights: DifferentiableBersaModelWeights;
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
  if (!example || typeof example.recordId !== "string" || !example.recordId.trim()
    || typeof example.language !== "string" || !/^[a-z]{2,3}(?:-[A-Z]{2})?$/u.test(example.language)
    || (example.dossierId !== undefined
      && (typeof example.dossierId !== "string" || !example.dossierId.trim()))
    || !Array.isArray(example.inputTokenIds) || !Array.isArray(example.targetTokenIds)
    || example.inputTokenIds.length === 0
    || example.inputTokenIds.length !== example.targetTokenIds.length
    || example.inputTokenIds.length > config.maximumSequenceLength) {
    throw new Error("Streaming dataset example is incompatible with the BERSA model context or metadata.");
  }
  for (const tokenId of [...example.inputTokenIds, ...example.targetTokenIds]) {
    if (!Number.isSafeInteger(tokenId) || tokenId < 0 || tokenId >= config.vocabularySize) {
      throw new Error("Streaming dataset example contains a token outside the BERSA vocabulary.");
    }
  }
}

/** Deterministic reservoir sampling: memory never exceeds the requested cap. */
function exampleGroupKey(example: BersaTrainingExample): string {
  return `${example.dossierId ?? "general"}\\u0000${example.language}`;
}

function createGroupRandom(seed: number, groupId: string): () => number {
  let state = (seed ^ groupId.length) >>> 0 || 1;
  for (let index = 0; index < groupId.length; index += 1) {
    state = Math.imul(state ^ groupId.charCodeAt(index), 0x45d9f3b) >>> 0;
  }
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

/**
 * Two-pass stratified reservoir. It counts the exact dossier/language groups,
 * allocates a bounded quota to each, then samples each group independently.
 * A group is never silently starved: if the requested cap is smaller than the
 * number of observed groups, training stops with an explicit error.
 */
export async function sampleBalancedBersaExamplesFromAsyncStream(
  source: () => AsyncIterable<BersaTrainingExample>,
  limit: number,
  seed: number,
  config: BersaModelConfig,
): Promise<{ examples: BersaTrainingExample[]; seen: number; groupCounts: Readonly<Record<string, number>> }> {
  if (!Number.isSafeInteger(limit) || limit <= 0) {
    throw new Error("Balanced streaming example cap must be a positive integer.");
  }
  const counts = new Map<string, number>();
  let seen = 0;
  for await (const example of source()) {
    validateExample(example, config);
    const key = exampleGroupKey(example);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    seen += 1;
  }
  if (seen === 0) return { examples: [], seen: 0, groupCounts: {} };
  const groupIds = [...counts.keys()].sort();
  if (groupIds.length > limit) {
    throw new Error("BERSA training example cap is smaller than the number of dossier/language groups.");
  }

  const quotas = new Map<string, number>(groupIds.map((id) => [id, 0]));
  let remaining = Math.min(limit, seen);
  let active = groupIds.filter((id) => (counts.get(id) ?? 0) > 0);
  while (remaining > 0 && active.length > 0) {
    const base = Math.max(1, Math.floor(remaining / active.length));
    let allocated = 0;
    for (const id of active) {
      const room = (counts.get(id) ?? 0) - quotas.get(id)!;
      const amount = Math.min(room, base, remaining - allocated);
      if (amount > 0) {
        quotas.set(id, quotas.get(id)! + amount);
        allocated += amount;
      }
      if (allocated === remaining) break;
    }
    if (allocated === 0) break;
    remaining -= allocated;
    active = active.filter((id) => quotas.get(id)! < (counts.get(id) ?? 0));
  }

  const reservoirs = new Map<string, BersaTrainingExample[]>(
    groupIds.map((id) => [id, []]),
  );
  const observed = new Map<string, number>();
  const randomByGroup = new Map(groupIds.map((id) => [id, createGroupRandom(seed, id)]));
  for await (const example of source()) {
    validateExample(example, config);
    const key = exampleGroupKey(example);
    const quota = quotas.get(key);
    if (quota === undefined || quota === 0) continue;
    const count = (observed.get(key) ?? 0) + 1;
    observed.set(key, count);
    const reservoir = reservoirs.get(key)!;
    if (reservoir.length < quota) reservoir.push(example);
    else {
      const index = Math.floor(randomByGroup.get(key)!() * count);
      if (index < quota) reservoir[index] = example;
    }
  }

  for (const id of groupIds) {
    if ((observed.get(id) ?? 0) !== counts.get(id)) {
      throw new Error("BERSA training stream changed between balanced sampling passes.");
    }
  }

  const result: BersaTrainingExample[] = [];
  const selectedGroups = groupIds.filter((id) => (reservoirs.get(id)?.length ?? 0) > 0);
  let cursor = 0;
  while (true) {
    let added = false;
    for (const id of selectedGroups) {
      const group = reservoirs.get(id)!;
      if (cursor < group.length) {
        result.push(group[cursor]!);
        added = true;
      }
    }
    if (!added) break;
    cursor += 1;
  }
  return {
    examples: result,
    seen,
    groupCounts: Object.fromEntries(counts),
  };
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

export interface BersaGroupedAsyncEvaluation {
  readonly overall: { readonly loss: number; readonly perplexity: number | null; readonly examples: number; readonly tokens: number };
  readonly byLanguage: readonly BersaGroupedEvaluation[];
  readonly byDossier: readonly BersaGroupedEvaluation[];
}

/** One-pass held-out evaluation with simultaneous language and dossier metrics. */
export async function evaluateBersaAsyncExamplesWithGroups(
  source: AsyncIterable<BersaTrainingExample>,
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
): Promise<BersaGroupedAsyncEvaluation> {
  type Accumulator = { loss: number; tokens: number; examples: number };
  const languages = new Map<string, Accumulator>();
  const dossiers = new Map<string, Accumulator>();
  const overall: Accumulator = { loss: 0, tokens: 0, examples: 0 };
  const add = (target: Accumulator, loss: number, tokens: number) => {
    target.loss += loss * tokens;
    target.tokens += tokens;
    target.examples += 1;
  };

  for await (const example of source) {
    validateExample(example, config);
    const tape = new GradientTape();
    try {
      const logits = differentiableBersaForward(tape, example.inputTokenIds, config, weights);
      const result = tokenCrossEntropy(
        logits.value.data, logits.value.rows, logits.value.columns, example.targetTokenIds,
      );
      const tokenCount = example.targetTokenIds.length;
      add(overall, result.loss, tokenCount);
      const language = languages.get(example.language) ?? { loss: 0, tokens: 0, examples: 0 };
      add(language, result.loss, tokenCount);
      languages.set(example.language, language);
      const dossierId = example.dossierId ?? "general";
      const dossier = dossiers.get(dossierId) ?? { loss: 0, tokens: 0, examples: 0 };
      add(dossier, result.loss, tokenCount);
      dossiers.set(dossierId, dossier);
    } finally {
      tape.release();
    }
  }

  const toMetrics = (groupId: string, value: Accumulator): BersaGroupedEvaluation => ({
    groupId,
    loss: value.tokens ? value.loss / value.tokens : 0,
    perplexity: value.tokens ? Math.exp(Math.min(value.loss / value.tokens, 80)) : 1,
    examplesEvaluated: value.examples,
    tokenCount: value.tokens,
  });
  const languageTotals = [...languages.values()].reduce(
    (totals, value) => ({ examples: totals.examples + value.examples, tokens: totals.tokens + value.tokens }),
    { examples: 0, tokens: 0 },
  );
  const dossierTotals = [...dossiers.values()].reduce(
    (totals, value) => ({ examples: totals.examples + value.examples, tokens: totals.tokens + value.tokens }),
    { examples: 0, tokens: 0 },
  );
  if (languageTotals.examples !== overall.examples || languageTotals.tokens !== overall.tokens
    || dossierTotals.examples !== overall.examples || dossierTotals.tokens !== overall.tokens) {
    throw new Error("BERSA grouped validation metrics do not reconcile with the overall held-out set.");
  }
  const loss = overall.tokens ? overall.loss / overall.tokens : 0;
  return {
    overall: {
      loss,
      perplexity: overall.tokens ? Math.exp(Math.min(loss, 80)) : null,
      examples: overall.examples,
      tokens: overall.tokens,
    },
    byLanguage: [...languages.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([id, value]) => toMetrics(id, value)),
    byDossier: [...dossiers.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([id, value]) => toMetrics(id, value)),
  };
}

/** Convenience projection for callers that need only one subgroup dimension. */
export async function evaluateBersaAsyncExamplesByGroup(
  source: () => AsyncIterable<BersaTrainingExample>,
  groupBy: "language" | "dossier",
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
): Promise<readonly BersaGroupedEvaluation[]> {
  const result = await evaluateBersaAsyncExamplesWithGroups(source(), config, weights);
  return groupBy === "language" ? result.byLanguage : result.byDossier;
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
    await options.beforeEpoch?.(epoch + 1);
    const sampled = await sampleBalancedBersaExamplesFromAsyncStream(
      createTrainingStream,
      options.maximumTrainingExamplesPerEpoch,
      (options.shuffleSeed ?? 1) + epoch,
      config,
    );
    if (!sampled.seen) throw new Error("Streaming BERSA training source yielded no examples.");
    const selected = sampled.examples;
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
    const groupedValidation = await evaluateBersaAsyncExamplesWithGroups(
      createValidationStream(), config, weights,
    );
    const validation = groupedValidation.overall;
    const validationByLanguage = groupedValidation.byLanguage;
    const validationByDossier = groupedValidation.byDossier;
    const metrics: BersaEpochMetrics = {
      epoch: epoch + 1,
      trainingLoss: weightedLoss / tokenCount,
      validationLoss: validation.tokens ? validation.loss : null,
      validationPerplexity: validation.perplexity,
      examplesTrained: selected.length,
      optimizerStep: optimizerState.step,
      validationByLanguage,
      validationByDossier,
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
  return { weights, history, optimizerState, latestCheckpointKey };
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
