import { describe, expect, it } from "vitest";
import { selectBalancedBersaExamples } from "./trainer";
import type { BersaTrainingExample } from "./dataset";

const example = (id: string, dossierId: string): BersaTrainingExample => ({
  recordId: id,
  language: "fr",
  dossierId,
  inputTokenIds: [1, 2],
  targetTokenIds: [2, 3],
});

describe("balanced BERSA dossier sampling", () => {
  it("selects round-robin across available dossiers under an epoch cap", () => {
    const examples = [
      ...Array.from({ length: 8 }, (_, i) => example("general-" + i, "general")),
      ...Array.from({ length: 3 }, (_, i) => example("science-" + i, "science")),
      ...Array.from({ length: 2 }, (_, i) => example("law-" + i, "law-governance")),
    ];
    const selected = selectBalancedBersaExamples(examples, 9, 7);
    const counts = selected.reduce<Record<string, number>>((acc, item) => {
      const key = item.dossierId ?? "general";
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {});
    expect(selected).toHaveLength(9);
    expect(counts["general"]).toBe(3);
    expect(counts["science"]).toBe(3);
    expect(counts["law-governance"]).toBe(2);
  });

  it("returns all examples when the cap exceeds corpus size", () => {
    const examples = [example("a", "general"), example("b", "science")];
    expect(selectBalancedBersaExamples(examples, 20, 1)).toHaveLength(2);
  });

  it("rejects invalid caps", () => {
    expect(() => selectBalancedBersaExamples([], 0, 1)).toThrow("positive integer");
  });

  it("is deterministic for the same seed", () => {
    const examples = [
      example("a", "general"),
      example("b", "general"),
      example("c", "science"),
      example("d", "law-governance"),
    ];
    const first = selectBalancedBersaExamples(examples, 4, 42).map((item) => item.recordId);
    const second = selectBalancedBersaExamples(examples, 4, 42).map((item) => item.recordId);
    expect(first).toEqual(second);
  });
});
