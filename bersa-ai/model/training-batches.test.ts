import { describe, expect, it } from "vitest";
import { prepareTrainingCorpus, type CorpusInputRecord } from "../src/corpus-preparation";
import { streamBersaCorpusTrainingBatches } from "./training-batches";

function record(id: string, dossierId: string, language: string): CorpusInputRecord {
  return {
    id, title: id,
    text: `Ce document de formation ${id} contient assez de texte pour être accepté dans le corpus BERSA.`,
    language, dossierId, authorization: "cc-by", includeInTraining: true,
    sourceUrl: `https://example.org/${id}`, attribution: "Source CC BY",
    rightsReview: {
      reviewId: "review-" + id, reviewerId: "test-reviewer",
      reviewedAt: "2026-12-15T12:00:00.000Z", authorization: "cc-by",
      evidenceUrl: "https://creativecommons.org/licenses/by/4.0/",
      evidenceDescription: "Synthetic test fixture; license evidence is mocked.",
      commercialUseConfirmed: true, derivativeUseConfirmed: true,
    },
  };
}
const prepared = prepareTrainingCorpus([
  record("a1", "general", "fr"), record("a2", "general", "fr"),
  record("b1", "education", "sw"), record("b2", "education", "sw"),
  record("c1", "law-governance", "fr"), record("c2", "law-governance", "en"),
]).records;

describe("BERSA resumable corpus batches", () => {
  it("emits bounded batches and accounts for every record", () => {
    const batches = [...streamBersaCorpusTrainingBatches(prepared, { recordsPerBatch: 2 })];
    expect(batches.map((batch) => batch.records.length)).toEqual([2, 2, 2]);
    expect(batches.flatMap((batch) => batch.records).map((item) => item.id).sort())
      .toEqual(prepared.map((item) => item.id).sort());
    expect(batches.at(-1)?.isFinalBatch).toBe(true);
  });

  it("resumes from the persisted cursor without repeating prior records", () => {
    const iterator = streamBersaCorpusTrainingBatches(prepared, { recordsPerBatch: 2, seed: 7 });
    const first = iterator.next().value!;
    const rest = [...streamBersaCorpusTrainingBatches(prepared, {
      recordsPerBatch: 2, cursor: first.nextCursor,
    })];
    const ids = [...first.records, ...rest.flatMap((batch) => batch.records)].map((item) => item.id);
    expect(new Set(ids).size).toBe(prepared.length);
    expect(ids).toHaveLength(prepared.length);
  });

  it("rejects incompatible cursors and duplicate input identifiers", () => {
    const first = [...streamBersaCorpusTrainingBatches(prepared, { recordsPerBatch: 1 })][0]!;
    expect(() => [...streamBersaCorpusTrainingBatches(prepared.slice(0, -1), {
      recordsPerBatch: 1, cursor: first.nextCursor,
    })]).toThrow("incompatible");
    expect(() => [...streamBersaCorpusTrainingBatches([prepared[0]!, prepared[0]!])])
      .toThrow("duplicate record ID");
  });

  it("reports dossier and language composition for each batch", () => {
    const batch = [...streamBersaCorpusTrainingBatches(prepared, { recordsPerBatch: 3 })][0]!;
    expect(Object.values(batch.dossierCounts).reduce((a, b) => a + b, 0)).toBe(3);
    expect(Object.values(batch.languageCounts).reduce((a, b) => a + b, 0)).toBe(3);
  });
});
