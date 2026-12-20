import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import { openBersaAdmittedCorpusSource, prepareBersaStoredCorpusDataset } from "./stored-corpus-dataset";
import { appendBersaPreparedCorpusBatch, markBersaCorpusRecordsRemoved } from "./corpus-batch-store";
import { corpusFingerprint, type PreparedCorpusRecord } from "../src/corpus-preparation";

function emptyStore(): BersaArtifactStore {
  return { get: async () => null, put: async () => undefined };
}

describe("BERSA admitted stored dataset bridge", () => {
  it("does not yield tombstoned quarantine documents to the training dataset", async () => {
    const values = new Map<string, Uint8Array>();
    const store: BersaArtifactStore = {
      get: async (key) => values.get(key)?.slice() ?? null,
      put: async (key, value) => { values.set(key, value.slice()); },
    };
    const storage = { prefix: "corpus", corpusId: "dataset-delete-tombstone" };
    const makeRecord = (id: string, text: string): PreparedCorpusRecord => ({
      id, title: "Source " + id, text, language: "fr", authorization: "cc-by",
      sourceUrl: "https://example.org/" + id, attribution: "Source attribuée",
      dossierId: "science", contentFingerprint: corpusFingerprint(text),
      split: "train", characterCount: text.length,
    });
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 2,
      records: [
        makeRecord("keep-this", "Contenu scientifique conservé et suffisamment détaillé pour le test du corpus BERSA."),
        makeRecord("remove-this", "Contenu scientifique supprimé et exclu du prochain entraînement BERSA."),
      ],
      rejectedCount: 0,
    });
    await markBersaCorpusRecordsRemoved(store, storage, ["remove-this"]);
    const source = await openBersaAdmittedCorpusSource(store, storage, {
      allowSingleDocumentPilot: true,
      minimumRecordsPerDossier: 1,
      minimumTrainingRecords: 0,
      minimumValidationRecords: 0,
      minimumTestRecords: 0,
    });
    const yielded: string[] = [];
    for await (const record of source.readRecords()) yielded.push(record.id);
    expect(source.admission.acceptedRecords).toBe(1);
    expect(yielded).toEqual(["keep-this"]);
  });

  it("refuses to prepare tokenized data when no admitted corpus manifest exists", async () => {
    await expect(prepareBersaStoredCorpusDataset(
      emptyStore(),
      { prefix: "corpus", corpusId: "missing" },
      {
        minimumRecordsPerDossier: 1,
        minimumTrainingRecords: 0,
        minimumValidationRecords: 0,
        minimumTestRecords: 0,
      },
    )).rejects.toThrow("BERSA training blocked");
  });
});
