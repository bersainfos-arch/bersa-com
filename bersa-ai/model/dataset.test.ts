import { describe, expect, it } from "vitest";
import { buildBersaDataset, prepareBersaDatasetStream, streamBersaDatasetExamples } from "./dataset";
import type { PreparedCorpusRecord } from "../src/corpus-preparation";

function record(id: string, text: string, split: PreparedCorpusRecord["split"]): PreparedCorpusRecord {
  return {
    id, title: id, text, language: "fr", authorization: "cc-by",
    contentFingerprint: id.padEnd(8, "0").slice(0, 8),
    split, characterCount: text.length,
  };
}

describe("BERSA leakage-aware dataset builder", () => {
  it("trains tokenizer only on train records and keeps validation/test separate", () => {
    const records = [
      record("train-1", "Le savoir scientifique permet de comprendre le monde et de progresser.", "train"),
      record("validation-1", "Le validation contient un symbole Ω qui ne doit pas entraîner le vocabulaire.", "validation"),
      record("test-1", "Le test indépendant mesure les performances du modèle BERSA.", "test"),
    ];
    const dataset = buildBersaDataset(records, 128, 8, 8);
    expect(dataset.splits.train.recordCount).toBe(1);
    expect(dataset.splits.validation.recordCount).toBe(1);
    expect(dataset.splits.test.recordCount).toBe(1);
    expect(dataset.splits.train.examples.length).toBeGreaterThan(0);
    expect(dataset.splits.validation.examples.every((example) => example.recordId === "validation-1")).toBe(true);
    expect(dataset.tokenizer.encode("Ω")).toEqual([dataset.tokenizer.unknownTokenId]);
  });

  it("creates aligned next-token inputs and targets", () => {
    const dataset = buildBersaDataset([
      record("train-1", "La recherche scientifique produit des connaissances vérifiables.", "train"),
    ], 96, 6, 6);
    const example = dataset.splits.train.examples[0]!;
    expect(example.inputTokenIds).toHaveLength(6);
    expect(example.targetTokenIds).toHaveLength(6);
    expect(example.targetTokenIds.slice(0, -1)).toEqual(example.inputTokenIds.slice(1));
  });

  it("requires an authorized training split", () => {
    expect(() => buildBersaDataset([
      record("validation-1", "Ce document est réservé à la validation du modèle BERSA.", "validation"),
    ], 64, 4)).toThrow("training-split record");
  });
  it("streams examples without materializing the full split", () => {
    const records = [
      record("train-a", "La science vérifie les hypothèses par des méthodes rigoureuses.", "train"),
      record("train-b", "La connaissance progresse grâce à la recherche et à l'observation.", "train"),
    ];
    const dataset = buildBersaDataset(records, 128, 5, 5);
    const streamed = [...streamBersaDatasetExamples(records, dataset.tokenizer, 5, 5)];
    expect(streamed).toEqual(dataset.splits.train.examples);
    expect(streamed.every((example) => example.inputTokenIds.length === 5
      && example.targetTokenIds.length === 5)).toBe(true);
  });

  it("prepares independent repeatable train, validation and test streams", () => {
    const records = [
      record("train-stream", "La science développe le savoir par observation.", "train"),
      record("validation-stream", "La validation mesure la qualité des résultats.", "validation"),
      record("test-stream", "Le test mesure la généralisation du modèle.", "test"),
    ];
    const prepared = prepareBersaDatasetStream(() => records, 128, 5, 5);
    const train = [...prepared.createTrainingExamples()];
    const validation = [...prepared.createValidationExamples()];
    const test = [...prepared.createTestExamples()];
    expect(train.length).toBeGreaterThan(0);
    expect(validation.every((example) => example.recordId === "validation-stream")).toBe(true);
    expect(test.every((example) => example.recordId === "test-stream")).toBe(true);
    expect([...prepared.createTrainingExamples()]).toEqual(train);
  });

});
