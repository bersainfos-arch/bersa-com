import { describe, expect, it } from "vitest";
import type { BersaTrainingExample } from "./dataset";
import {
  assessBersaForgetting,
  buildBersaReplayBuffer,
  composeBersaContinualTrainingSet,
} from "./continual-learning";
import type { BersaGroupedEvaluation } from "./trainer";

const example = (recordId: string, language: string, dossierId: string): BersaTrainingExample => ({
  recordId, language, dossierId,
  inputTokenIds: [1, 2, 3],
  targetTokenIds: [2, 3, 4],
});

const metric = (groupId: string, loss: number): BersaGroupedEvaluation => ({
  groupId, loss, perplexity: Math.exp(loss), examplesEvaluated: 10, tokenCount: 30,
});

describe("BERSA continual learning", () => {
  it("builds a deterministic replay buffer with representation across groups", () => {
    const examples = [
      ...Array.from({ length: 8 }, (_, i) => example(`fr-law-${i}`, "fr", "law-governance")),
      ...Array.from({ length: 3 }, (_, i) => example(`ln-edu-${i}`, "ln", "education")),
      ...Array.from({ length: 3 }, (_, i) => example(`sw-science-${i}`, "sw", "science")),
    ];
    const first = buildBersaReplayBuffer(examples, { maximumExamples: 6, seed: 42 },
      "2026-12-15T12:00:00.000Z");
    const second = buildBersaReplayBuffer(examples, { maximumExamples: 6, seed: 42 },
      "2026-12-15T12:00:00.000Z");
    expect(first.examples.map((item) => item.recordId)).toEqual(second.examples.map((item) => item.recordId));
    expect(Object.keys(first.groupCounts)).toHaveLength(3);
    expect(first.examples).toHaveLength(6);
  });

  it("removes duplicate examples when combining replay and new training data", () => {
    const oldExample = example("record-001", "fr", "education");
    const replay = buildBersaReplayBuffer([oldExample], { maximumExamples: 10 });
    const combined = composeBersaContinualTrainingSet(
      [oldExample, example("record-002", "fr", "science")], replay,
    );
    expect(combined).toHaveLength(2);
  });

  it("detects degradation in a previously learned domain", () => {
    const result = assessBersaForgetting(
      [metric("fr::education", 1), metric("fr::law", 1.2)],
      [metric("fr::education", 1.1), metric("fr::law", 2)],
      {
        maximumAbsoluteLossIncrease: 0.3,
        maximumRelativeLossIncrease: 0.25,
        requiredGroups: ["fr::education", "fr::law"],
      },
    );
    expect(result.passed).toBe(false);
    expect(result.failures).toContain("Potential catastrophic forgetting detected in group: fr::law.");
  });

  it("fails closed when a required legacy evaluation group is missing", () => {
    const result = assessBersaForgetting(
      [metric("fr::education", 1), metric("ln::education", 1)],
      [metric("fr::education", 1)],
      {
        maximumAbsoluteLossIncrease: 0.2,
        maximumRelativeLossIncrease: 0.2,
        requiredGroups: ["fr::education", "ln::education"],
      },
    );
    expect(result.passed).toBe(false);
    expect(result.failures).toContain("Missing baseline or current evaluation for legacy group: ln::education.");
  });

  it("rejects an invalid replay capacity", () => {
    expect(() => buildBersaReplayBuffer([], { maximumExamples: 0 })).toThrow("positive integer");
  });
});
