import { describe, expect, it } from "vitest";
import { corpusFingerprint, prepareTrainingCorpus, type CorpusInputRecord } from "../src/corpus-preparation";
import type { BersaArtifactStore } from "./artifact-store";
import { appendBersaPreparedCorpusBatch } from "./corpus-batch-store";
import { assertBersaStoredCorpusAdmitted, assessBersaStoredCorpusAdmission } from "./stored-corpus-admission";
import { BERSA_TRAINING_DOSSIERS } from "./training-dossiers";

function memoryStore(): BersaArtifactStore {
  const values = new Map<string, Uint8Array>();
  return {
    get: async (key) => values.get(key) ?? null,
    put: async (key, value) => { values.set(key, value.slice()); },
  };
}
function record(id: string, dossierId: string): CorpusInputRecord {
  return {
    id, title: "Document " + id,
    text: "Contenu scientifique suffisamment long pour le dossier " + dossierId + ", référence " + id + ".",
    language: "fr", authorization: "cc-by", includeInTraining: true,
    attribution: "Source ouverte attribuée", sourceUrl: "https://example.org/" + id,
    rightsReview: {
      reviewId: "review-" + id, reviewerId: "human-reviewer",
      reviewedAt: "2026-12-15T12:00:00.000Z", authorization: "cc-by",
      evidenceUrl: "https://creativecommons.org/licenses/by/4.0/",
      evidenceDescription: "Licence consultée et conditions d'utilisation vérifiées.",
      commercialUseConfirmed: true, derivativeUseConfirmed: true,
    },
  };
}
describe("BERSA stored corpus admission", () => {
  it("audits every dossier from persisted batches", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "audit-test" };
    for (let index = 0; index < BERSA_TRAINING_DOSSIERS.length; index += 1) {
      const dossier = BERSA_TRAINING_DOSSIERS[index]!;
      const prepared = prepareTrainingCorpus([record("doc-" + index, dossier.id)]).records
        .map((item) => ({ ...item, dossierId: dossier.id }));
      await appendBersaPreparedCorpusBatch(store, storage, {
        dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
        records: prepared, rejectedCount: 0,
      });
    }
    const options = { minimumRecordsPerDossier: 1, minimumTrainingRecords: 0,
      minimumValidationRecords: 0, minimumTestRecords: 0 };
    const report = await assessBersaStoredCorpusAdmission(store, storage, options);
    expect(report.passed).toBe(true);
    expect(report.acceptedRecords).toBe(10);
    expect(report.requiredRecords).toBe(10);
    await expect(assertBersaStoredCorpusAdmitted(store, storage, options)).resolves.toMatchObject({ passed: true });
  });
  it("rejects a manifest that points a batch outside its corpus namespace", async () => {
    const values = new Map<string, Uint8Array>();
    const store: BersaArtifactStore = {
      get: async (key) => values.get(key)?.slice() ?? null,
      put: async (key, value) => { values.set(key, value.slice()); },
    };
    const storage = { prefix: "corpus", corpusId: "tampered-path" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const prepared = prepareTrainingCorpus([record("tampered-doc", dossier.id)]).records
      .map((item) => ({ ...item, dossierId: dossier.id }));
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    });
    const manifestKey = "corpus/tampered-path/manifest.json";
    const manifest = JSON.parse(new TextDecoder().decode(values.get(manifestKey)!));
    manifest.batches[0].contentKey = "other-corpus/batches/science/00000001.json";
    values.set(manifestKey, new TextEncoder().encode(JSON.stringify(manifest)));
    values.set("other-corpus/batches/science/00000001.json",
      new TextEncoder().encode(JSON.stringify(prepared)));

    await expect(assessBersaStoredCorpusAdmission(store, storage, {
      minimumRecordsPerDossier: 1, minimumTrainingRecords: 0,
      minimumValidationRecords: 0, minimumTestRecords: 0,
    })).rejects.toThrow("Invalid BERSA corpus batch metadata");
  });

  it("blocks documents without a human rights-evidence record", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "missing-rights-proof" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const prepared = prepareTrainingCorpus([record("unreviewed-doc", dossier.id)]).records
      .map((item) => {
        const { rightsReview: _rightsReview, ...withoutRightsReview } = item;
        return { ...withoutRightsReview, dossierId: dossier.id };
      });
    await expect(appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    })).rejects.toThrow("fully rights-reviewed");
  });

  it("blocks corrupted text introduced after corpus preparation", async () => {
    const values = new Map<string, Uint8Array>();
    const store: BersaArtifactStore = {
      get: async (key) => values.get(key)?.slice() ?? null,
      put: async (key, value) => { values.set(key, value.slice()); },
    };
    const storage = { prefix: "corpus", corpusId: "tampered-text" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const prepared = prepareTrainingCorpus([record("tampered-text-doc", dossier.id)]).records
      .map((item) => ({ ...item, dossierId: dossier.id }));
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    });
    const key = "corpus/tampered-text/batches/general/00000001.json";
    const saved = JSON.parse(new TextDecoder().decode(values.get(key)!));
    saved[0].text += String.fromCharCode(0xfffd);
    saved[0].characterCount += 1;
    values.set(key, new TextEncoder().encode(JSON.stringify(saved)));
    const report = await assessBersaStoredCorpusAdmission(store, storage, {
      minimumRecordsPerDossier: 1, minimumTrainingRecords: 0,
      minimumValidationRecords: 0, minimumTestRecords: 0,
    });
    expect(report.passed).toBe(false);
    expect(report.failures.some((failure) => failure.includes("Texte corrompu"))).toBe(true);
  });
  it("blocks persisted records from the same canonical source split across datasets", async () => {
    const values = new Map<string, Uint8Array>();
    const store: BersaArtifactStore = {
      get: async (key) => values.get(key)?.slice() ?? null,
      put: async (key, value) => { values.set(key, value.slice()); },
    };
    const storage = { prefix: "corpus", corpusId: "source-split-leak" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const inputs = [
      { ...record("same-source-a", dossier.id), sourceUrl: "https://example.org/paper?utm_source=first" },
      { ...record("same-source-b", dossier.id), sourceUrl: "https://EXAMPLE.org/paper/?utm_source=second",
        text: "Un second contenu de recherche distinct, suffisamment long pour le corpus documentaire BERSA." },
    ];
    const prepared = prepareTrainingCorpus(inputs).records.map((item) => ({ ...item, dossierId: dossier.id }));
    expect(prepared).toHaveLength(2);
    expect(prepared[0]!.split).toBe(prepared[1]!.split);
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 2,
      records: prepared, rejectedCount: 0,
    });
    const key = "corpus/source-split-leak/batches/general/00000001.json";
    const saved = JSON.parse(new TextDecoder().decode(values.get(key)!));
    saved[1].split = saved[0].split === "train" ? "test" : "train";
    values.set(key, new TextEncoder().encode(JSON.stringify(saved)));
    const report = await assessBersaStoredCorpusAdmission(store, storage, {
      minimumRecordsPerDossier: 1, minimumTrainingRecords: 0,
      minimumValidationRecords: 0, minimumTestRecords: 0,
    });
    expect(report.passed).toBe(false);
    expect(report.failures.some((failure) => failure.includes("Fuite entre partitions"))).toBe(true);
  });
  it("refuses corrupted source text before writing a corpus batch", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "corrupted-before-write" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const prepared = prepareTrainingCorpus([record("corrupted-before-write-doc", dossier.id)]).records
      .map((item) => {
        const text = item.text + String.fromCharCode(0xfffd);
        return { ...item, text, characterCount: text.length, contentFingerprint: corpusFingerprint(text),
          dossierId: dossier.id };
      });
    await expect(appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    })).rejects.toThrow("corrupted or inconsistent source text");
  });
  it("blocks when a dossier is below threshold", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "incomplete-test" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const prepared = prepareTrainingCorpus([record("only-one", dossier.id)]).records
      .map((item) => ({ ...item, dossierId: dossier.id }));
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    });
    const options = { minimumRecordsPerDossier: 2, minimumTrainingRecords: 0,
      minimumValidationRecords: 0, minimumTestRecords: 0 };
    const report = await assessBersaStoredCorpusAdmission(store, storage, options);
    expect(report.passed).toBe(false);
    expect(report.failures.some((failure) => failure.includes("manquant"))).toBe(true);
    await expect(assertBersaStoredCorpusAdmitted(store, storage, options)).rejects.toThrow("BERSA training blocked");
  });
});
