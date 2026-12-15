import { describe, expect, it } from "vitest";
import { prepareTrainingCorpus, type CorpusInputRecord } from "../src/corpus-preparation";
import type { BersaArtifactStore } from "./artifact-store";
import { appendBersaPreparedCorpusBatch } from "./corpus-batch-store";
import { BERSA_TRAINING_DOSSIERS } from "./training-dossiers";
import { createBersaStoredCorpusRecordReader, streamBersaStoredCorpusRecords } from "./stored-corpus-record-stream";

function memoryStore(): BersaArtifactStore {
  const values = new Map<string, Uint8Array>();
  return {
    get: async (key) => values.get(key) ?? null,
    put: async (key, value) => { values.set(key, value.slice()); },
  };
}
function input(id: string): CorpusInputRecord {
  return {
    id, title: "Document " + id,
    text: "Contenu scientifique suffisamment long pour vérifier le flux documentaire " + id + ".",
    language: "fr", authorization: "cc-by", includeInTraining: true,
    attribution: "Source attribuée", sourceUrl: "https://example.org/" + id,
    rightsReview: {
      reviewId: "review-" + id, reviewerId: "test-reviewer",
      reviewedAt: "2026-12-15T12:00:00.000Z", authorization: "cc-by",
      evidenceUrl: "https://creativecommons.org/licenses/by/4.0/",
      evidenceDescription: "Synthetic test fixture; license evidence is mocked.",
      commercialUseConfirmed: true, derivativeUseConfirmed: true,
    },
  };
}
describe("BERSA stored corpus record stream", () => {
  it("yields persisted records batch by batch after the admission gate", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "stream-test" };
    for (let index = 0; index < BERSA_TRAINING_DOSSIERS.length; index += 1) {
      const dossier = BERSA_TRAINING_DOSSIERS[index]!;
      const records = prepareTrainingCorpus([input("record-" + index)]).records
        .map((record) => ({ ...record, dossierId: dossier.id }));
      await appendBersaPreparedCorpusBatch(store, storage, {
        dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
        records, rejectedCount: 0,
      });
    }
    const options = {
      store, storage, minimumRecordsPerDossier: 1,
      minimumTrainingRecords: 0, minimumValidationRecords: 0, minimumTestRecords: 0,
    };
    const reader = createBersaStoredCorpusRecordReader(options);
    const firstPass: string[] = [];
    for await (const record of reader()) firstPass.push(record.id);
    const secondPass: string[] = [];
    for await (const record of reader()) secondPass.push(record.id);
    expect(firstPass).toHaveLength(10);
    expect(secondPass).toEqual(firstPass);
  });

  it("refuses a manifest batch key that does not match its dossier path", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "bad-key-test" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const records = prepareTrainingCorpus([input("bad-key-record")]).records
      .map((record) => ({ ...record, dossierId: dossier.id }));
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records, rejectedCount: 0,
    });
    const manifestKey = "corpus/bad-key-test/manifest.json";
    const manifestBytes = await store.get(manifestKey);
    if (!manifestBytes) throw new Error("Test manifest was not persisted.");
    const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
    manifest.batches[0].contentKey = "corpus/other/batches/general/00000001.json";
    await store.put(manifestKey, new TextEncoder().encode(JSON.stringify(manifest)));
    await expect(async () => {
      for await (const _record of streamBersaStoredCorpusRecords({
        store, storage, auditBeforeEachPass: false,
      })) { /* consume */ }
    }).rejects.toThrow("Invalid BERSA corpus batch metadata");
  });
});
