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

  it("reclassifies legacy und language labels consistently with corpus admission", async () => {
    const values = new Map<string, Uint8Array>();
    const store: BersaArtifactStore = {
      get: async (key) => values.get(key)?.slice() ?? null,
      put: async (key, value) => { values.set(key, value.slice()); },
    };
    const storage = { prefix: "corpus", corpusId: "dataset-language-reclassification" };
    const text = "Le présent document expose les principes fondamentaux de la recherche scientifique. " +
      "Dans le cadre de cette étude, nous analysons les méthodes utilisées pour établir les résultats. " +
      "Les données sont présentées selon une approche rigoureuse et peuvent être vérifiées par les lecteurs. " +
      "Cette analyse permet de comprendre les enjeux, les objectifs et les conséquences de la démarche.";
    const record: PreparedCorpusRecord = {
      id: "legacy-und-french", title: "Document français historique", text, language: "und",
      authorization: "cc-by", sourceUrl: "https://example.org/legacy-und-french",
      attribution: "Source attribuée", dossierId: "science",
      contentFingerprint: corpusFingerprint(text), split: "train", characterCount: text.length,
    };
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [record], rejectedCount: 0,
    });
    const source = await openBersaAdmittedCorpusSource(store, storage, {
      allowSingleDocumentPilot: true, minimumRecordsPerDossier: 1,
      minimumTrainingRecords: 0, minimumValidationRecords: 0, minimumTestRecords: 0,
    });
    const yielded: PreparedCorpusRecord[] = [];
    for await (const item of source.readRecords()) yielded.push(item);
    expect(yielded).toHaveLength(1);
    expect(yielded[0]?.language).toBe("fr");
    // Reclassification is an in-memory diagnostic; persisted source bytes remain unchanged.
    const persisted = await openBersaAdmittedCorpusSource(store, storage, {
      allowSingleDocumentPilot: true, minimumRecordsPerDossier: 1,
      minimumTrainingRecords: 0, minimumValidationRecords: 0, minimumTestRecords: 0,
    });
    const reread: PreparedCorpusRecord[] = [];
    for await (const item of persisted.readRecords()) reread.push(item);
    expect(reread[0]?.language).toBe("fr");
    expect(reread[0]?.contentFingerprint).toBe(record.contentFingerprint);
  });

  it("exposes repaired partition assignments in one bounded record pass", async () => {
    const values = new Map<string, Uint8Array>();
    const store: BersaArtifactStore = {
      get: async (key) => values.get(key)?.slice() ?? null,
      put: async (key, value) => { values.set(key, value.slice()); },
    };
    const storage = { prefix: "corpus", corpusId: "dataset-one-pass-partitions" };
    const repeated = "La recherche scientifique analyse les données, les méthodes et les résultats. ";
    const makeRecord = (id: string): PreparedCorpusRecord => {
      // Put the source-specific identity at the beginning as well as the end.
      // This makes the fixtures robust against accidental weak-hash collisions
      // when long documents share an identical prefix.
      const text = "Document scientifique distinct " + id + ". " + repeated.repeat(18)
        + " Fin du document " + id + ".";
      return {
        id, title: "Source " + id, text, language: "fr", authorization: "cc-by",
        sourceUrl: "https://example.org/" + id, attribution: "Source attribuée",
        dossierId: "science", contentFingerprint: corpusFingerprint(text),
        split: "train", characterCount: text.length,
      };
    };
    const records = [makeRecord("source-a"), makeRecord("source-b"), makeRecord("source-c")];
    expect(new Set(records.map((record) => record.contentFingerprint)).size).toBe(3);
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 3,
      records,
      rejectedCount: 0,
    });
    const dataset = await prepareBersaStoredCorpusDataset(store, storage, {
      minimumRecordsPerDossier: 1,
      minimumTrainingRecords: 0,
      minimumValidationRecords: 0,
      minimumTestRecords: 0,
      requiredDossierIds: ["science"],
      requiredLanguagesByDossier: { science: ["fr"] },
      vocabularySize: 512,
      sequenceLength: 8,
      stride: 8,
      repairMissingEvaluationSplits: true,
      minimumTrainingSourceGroups: 1,
      minimumValidationSourceGroups: 1,
      minimumTestSourceGroups: 1,
    });
    const partitionedRecords: PreparedCorpusRecord[] = [];
    for await (const record of dataset.readPartitionedRecords()) partitionedRecords.push(record);
    expect(partitionedRecords).toHaveLength(3);
    expect(new Set(partitionedRecords.map((record) => record.split))).toEqual(new Set(["train", "validation", "test"]));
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
