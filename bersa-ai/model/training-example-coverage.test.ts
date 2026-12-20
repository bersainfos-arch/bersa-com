import { describe, expect, it } from "vitest";
import { BERSA_TRAINING_DOSSIERS } from "./training-dossiers";
import { assertBersaGeneratedAsyncExampleCoverage, assertBersaGeneratedExampleCoverage, assertBersaHeldOutExampleCoverage, countBersaGeneratedAsyncExamples } from "./training-example-coverage";
import type { BersaTrainingExample } from "./dataset";

function example(dossierId: string, index: number): BersaTrainingExample {
  return { recordId: `${dossierId}-${index}`, dossierId, language: "fr", inputTokenIds: [1], targetTokenIds: [2] };
}

describe("BERSA generated next-token example coverage", () => {
  it("counts actual examples across all ten dossiers without imposing a 1,000-example quota", () => {
    const splits = BERSA_TRAINING_DOSSIERS.map((dossier) =>
      Array.from({ length: 1_000 }, (_, index) => example(dossier.id, index)));
    const report = assertBersaGeneratedExampleCoverage(splits);
    expect(report.total).toBe(10_000);
    expect(Object.values(report.byDossier).every((count) => count === 1_000)).toBe(true);
  });

  it("blocks only when a required dossier has no usable training example", () => {
    const splits = BERSA_TRAINING_DOSSIERS.map((dossier) =>
      Array.from({ length: dossier.id === "general" ? 0 : 1 }, (_, index) => example(dossier.id, index)));
    expect(() => assertBersaGeneratedExampleCoverage(splits)).toThrow("generated next-token examples");
  });

  it("allows a one-document pilot to require one example in its actual dossier only", async () => {
    const streams = [async function* () {
      yield example("law-governance", 1);
    }];
    const report = await assertBersaGeneratedAsyncExampleCoverage(streams, 1, ["law-governance"]);
    expect(report.total).toBe(1);
    expect(report.byDossier["law-governance"]).toBe(1);
    expect(() => assertBersaGeneratedExampleCoverage(
      [Array.from({ length: 1 }, () => example("law-governance", 2))],
      1,
      ["general"],
    )).toThrow("generated next-token examples");
  });

  it("returns partial asynchronous coverage for audit diagnostics without opening the training gate", async () => {
    const streams = BERSA_TRAINING_DOSSIERS.map((dossier) => async function* () {
      const count = dossier.id === "general" ? 7 : 0;
      for (let index = 0; index < count; index += 1) yield example(dossier.id, index);
    });
    const report = await countBersaGeneratedAsyncExamples(streams);
    expect(report.total).toBe(7);
    expect(report.byDossier["general"]).toBe(7);
    expect(report.byDossier["education"]).toBe(0);
  });

  it("blocks candidate training when either independent evaluation split has fewer than 100 examples", () => {
    expect(() => assertBersaHeldOutExampleCoverage(99, 100)).toThrow("held-out evaluation coverage is insufficient");
    expect(() => assertBersaHeldOutExampleCoverage(100, 99)).toThrow("held-out evaluation coverage is insufficient");
    expect(assertBersaHeldOutExampleCoverage(100, 100)).toEqual({
      validationExamples: 100,
      testExamples: 100,
    });
  });

  it("counts repeatable asynchronous streams without materializing their contents", async () => {
    const streams = BERSA_TRAINING_DOSSIERS.map((dossier) => async function* () {
      for (let index = 0; index < 1_000; index += 1) yield example(dossier.id, index);
    });
    const report = await assertBersaGeneratedAsyncExampleCoverage(streams);
    expect(report.total).toBe(10_000);
  });
});
