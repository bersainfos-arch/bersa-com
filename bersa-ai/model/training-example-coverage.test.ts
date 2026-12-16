import { describe, expect, it } from "vitest";
import { BERSA_TRAINING_DOSSIERS } from "./training-dossiers";
import { assertBersaGeneratedAsyncExampleCoverage, assertBersaGeneratedExampleCoverage } from "./training-example-coverage";
import type { BersaTrainingExample } from "./dataset";

function example(dossierId: string, index: number): BersaTrainingExample {
  return { recordId: `${dossierId}-${index}`, dossierId, language: "fr", inputTokenIds: [1], targetTokenIds: [2] };
}

describe("BERSA generated next-token example coverage", () => {
  it("counts examples rather than source records and enforces 1,000 in each of ten dossiers", () => {
    const splits = BERSA_TRAINING_DOSSIERS.map((dossier) =>
      Array.from({ length: 1_000 }, (_, index) => example(dossier.id, index)));
    const report = assertBersaGeneratedExampleCoverage(splits);
    expect(report.total).toBe(10_000);
    expect(Object.values(report.byDossier).every((count) => count === 1_000)).toBe(true);
  });

  it("blocks when generated next-token examples are below target", () => {
    const splits = BERSA_TRAINING_DOSSIERS.map((dossier) =>
      Array.from({ length: dossier.id === "general" ? 999 : 1_000 }, (_, index) => example(dossier.id, index)));
    expect(() => assertBersaGeneratedExampleCoverage(splits)).toThrow("generated next-token examples");
  });

  it("counts repeatable asynchronous streams without materializing their contents", async () => {
    const streams = BERSA_TRAINING_DOSSIERS.map((dossier) => async function* () {
      for (let index = 0; index < 1_000; index += 1) yield example(dossier.id, index);
    });
    const report = await assertBersaGeneratedAsyncExampleCoverage(streams);
    expect(report.total).toBe(10_000);
  });
});
