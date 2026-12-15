/**
 * Continual-learning safeguards for BERSA-LM.
 *
 * Replay examples must come from prior authorized TRAIN splits only.
 * Validation examples are never accepted by these functions.
 */
import type { BersaTrainingExample } from "./dataset";
import type { BersaGroupedEvaluation } from "./trainer";

export interface BersaReplayBufferOptions {
  readonly maximumExamples: number;
  readonly seed?: number;
}

export interface BersaReplayBuffer {
  readonly format: "BERSA-REPLAY-BUFFER";
  readonly version: 1;
  readonly createdAt: string;
  readonly source: "authorized-training-splits";
  readonly examples: readonly BersaTrainingExample[];
  readonly groupCounts: Readonly<Record<string, number>>;
}

function exampleKey(example: BersaTrainingExample): string {
  return [
    example.recordId,
    example.language,
    example.dossierId ?? "general",
    example.inputTokenIds.join(","),
    example.targetTokenIds.join(","),
  ].join("|");
}

function validateExamples(examples: readonly BersaTrainingExample[]): void {
  for (const example of examples) {
    if (!example.recordId.trim() || !example.language.trim()
      || example.inputTokenIds.length === 0
      || example.inputTokenIds.length !== example.targetTokenIds.length
      || example.inputTokenIds.some((token) => !Number.isSafeInteger(token) || token < 0)
      || example.targetTokenIds.some((token) => !Number.isSafeInteger(token) || token < 0)) {
      throw new Error("Invalid BERSA replay training example.");
    }
  }
}

function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const result = [...items];
  let state = seed >>> 0 || 1;
  for (let index = result.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const target = state % (index + 1);
    [result[index], result[target]] = [result[target]!, result[index]!];
  }
  return result;
}

/**
 * Build a deterministic, stratified replay memory. Sampling rotates across
 * language+dossier groups so a large domain cannot erase smaller domains.
 */
export function buildBersaReplayBuffer(
  priorTrainingExamples: readonly BersaTrainingExample[],
  options: BersaReplayBufferOptions,
  createdAt = new Date().toISOString(),
): BersaReplayBuffer {
  if (!Number.isSafeInteger(options.maximumExamples) || options.maximumExamples <= 0) {
    throw new Error("Replay buffer capacity must be a positive integer.");
  }
  if (!Number.isFinite(Date.parse(createdAt))) throw new Error("Replay buffer timestamp is invalid.");
  validateExamples(priorTrainingExamples);
  const unique = new Map<string, BersaTrainingExample>();
  for (const example of priorTrainingExamples) {
    const key = exampleKey(example);
    if (!unique.has(key)) unique.set(key, {
      ...example,
      inputTokenIds: [...example.inputTokenIds],
      targetTokenIds: [...example.targetTokenIds],
    });
  }
  const groups = new Map<string, BersaTrainingExample[]>();
  for (const example of unique.values()) {
    const groupId = `${example.language}::${example.dossierId ?? "general"}`;
    const group = groups.get(groupId) ?? [];
    group.push(example);
    groups.set(groupId, group);
  }
  const seed = options.seed ?? 1;
  const groupIds = seededShuffle([...groups.keys()].sort(), seed);
  for (const [index, groupId] of groupIds.entries()) {
    groups.set(groupId, seededShuffle(groups.get(groupId)!, seed + index + groupId.length));
  }

  const selected: BersaTrainingExample[] = [];
  const groupCounts: Record<string, number> = {};
  let cursor = 0;
  while (selected.length < options.maximumExamples) {
    let added = false;
    for (const groupId of groupIds) {
      const group = groups.get(groupId)!;
      if (cursor < group.length && selected.length < options.maximumExamples) {
        selected.push(group[cursor]!);
        groupCounts[groupId] = (groupCounts[groupId] ?? 0) + 1;
        added = true;
      }
    }
    if (!added) break;
    cursor += 1;
  }
  return {
    format: "BERSA-REPLAY-BUFFER",
    version: 1,
    createdAt,
    source: "authorized-training-splits",
    examples: selected,
    groupCounts,
  };
}

/** Combine new data with replay data while removing exact duplicate examples. */
export function composeBersaContinualTrainingSet(
  newTrainingExamples: readonly BersaTrainingExample[],
  replayBuffer: BersaReplayBuffer,
): readonly BersaTrainingExample[] {
  if (replayBuffer.format !== "BERSA-REPLAY-BUFFER" || replayBuffer.version !== 1
    || replayBuffer.source !== "authorized-training-splits" || !Array.isArray(replayBuffer.examples)) {
    throw new Error("Unsupported or unsafe BERSA replay buffer.");
  }
  validateExamples(newTrainingExamples);
  validateExamples(replayBuffer.examples);
  const combined = new Map<string, BersaTrainingExample>();
  for (const example of [...replayBuffer.examples, ...newTrainingExamples]) {
    const key = exampleKey(example);
    if (!combined.has(key)) combined.set(key, example);
  }
  return [...combined.values()];
}

export interface BersaForgettingPolicy {
  readonly maximumAbsoluteLossIncrease: number;
  readonly maximumRelativeLossIncrease: number;
  readonly requiredGroups: readonly string[];
}

export interface BersaForgettingAssessment {
  readonly passed: boolean;
  readonly failures: readonly string[];
  readonly groups: readonly {
    readonly groupId: string;
    readonly previousLoss: number;
    readonly currentLoss: number;
    readonly absoluteIncrease: number;
    readonly relativeIncrease: number;
  }[];
}

/** Compare the same held-out legacy evaluation groups before and after training. */
export function assessBersaForgetting(
  previous: readonly BersaGroupedEvaluation[],
  current: readonly BersaGroupedEvaluation[],
  policy: BersaForgettingPolicy,
): BersaForgettingAssessment {
  if (!Number.isFinite(policy.maximumAbsoluteLossIncrease) || policy.maximumAbsoluteLossIncrease < 0
    || !Number.isFinite(policy.maximumRelativeLossIncrease) || policy.maximumRelativeLossIncrease < 0
    || policy.requiredGroups.length === 0) {
    throw new Error("Invalid BERSA forgetting policy.");
  }
  const validate = (groups: readonly BersaGroupedEvaluation[]) => {
    const map = new Map<string, BersaGroupedEvaluation>();
    for (const group of groups) {
      if (!group.groupId || map.has(group.groupId)
        || !Number.isFinite(group.loss) || group.loss < 0
        || !Number.isSafeInteger(group.examplesEvaluated) || group.examplesEvaluated <= 0) {
        throw new Error("Invalid BERSA forgetting evaluation groups.");
      }
      map.set(group.groupId, group);
    }
    return map;
  };
  const previousById = validate(previous);
  const currentById = validate(current);
  const failures: string[] = [];
  const results: BersaForgettingAssessment["groups"][number][] = [];
  for (const groupId of policy.requiredGroups) {
    const before = previousById.get(groupId);
    const after = currentById.get(groupId);
    if (!before || !after) {
      failures.push(`Missing baseline or current evaluation for legacy group: ${groupId}.`);
      continue;
    }
    const absoluteIncrease = after.loss - before.loss;
    const relativeIncrease = before.loss > 0 ? absoluteIncrease / before.loss : (absoluteIncrease > 0 ? Infinity : 0);
    results.push({
      groupId,
      previousLoss: before.loss,
      currentLoss: after.loss,
      absoluteIncrease,
      relativeIncrease,
    });
    if (absoluteIncrease > policy.maximumAbsoluteLossIncrease
      || relativeIncrease > policy.maximumRelativeLossIncrease) {
      failures.push(`Potential catastrophic forgetting detected in group: ${groupId}.`);
    }
  }
  return { passed: failures.length === 0, failures, groups: results };
}
