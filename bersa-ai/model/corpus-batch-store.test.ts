import { describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBersaFilesystemArtifactStore } from "./filesystem-artifact-store.server";
import { appendBersaCorpusRejectionDiagnostics, appendBersaPreparedCorpusBatch, filterBersaCorpusDuplicates, markBersaCorpusRecordsRemoved, readBersaCorpusStoreManifest, readBersaPreparedCorpusBatch, rebuildBersaCorpusDocumentIndexes } from "./corpus-batch-store";
import type { BersaArtifactStore } from "./artifact-store";
import { corpusFingerprint, type PreparedCorpusRecord } from "../src/corpus-preparation";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key)?.slice() ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value.slice()); }
}

const record: PreparedCorpusRecord = {
  id: "record-1",
  title: "Source scientifique",
  text: "Un contenu scientifique suffisamment long, vérifié et autorisé pour constituer une donnée du corpus BERSA.",
  language: "fr",
  authorization: "cc-by",
  sourceUrl: "https://example.org/source",
  attribution: "Auteur identifié — CC BY",
  dossierId: "science",
  contentFingerprint: corpusFingerprint("Un contenu scientifique suffisamment long, vérifié et autorisé pour constituer une donnée du corpus BERSA."),
  rightsReview: {
    reviewId: "review-record-1", reviewerId: "test-reviewer",
    reviewedAt: "2026-12-15T12:00:00.000Z", authorization: "cc-by",
    evidenceUrl: "https://creativecommons.org/licenses/by/4.0/",
    evidenceDescription: "Synthetic test evidence only.",
    commercialUseConfirmed: true, derivativeUseConfirmed: true,
  },
  split: "train",
  characterCount: "Un contenu scientifique suffisamment long, vérifié et autorisé pour constituer une donnée du corpus BERSA.".length,
};

describe("BERSA durable corpus batch store", () => {
  it("persists the payload before publishing a consistent manifest", async () => {
    const store = new MemoryStore();
    const manifest = await appendBersaPreparedCorpusBatch(store, { prefix: "corpus", corpusId: "run-001" }, {
      dossierId: "science",
      batchNumber: 1,
      firstLine: 1,
      lastLine: 1,
      records: [record],
      rejectedCount: 2,
    });

    expect(manifest.acceptedRecords).toBe(1);
    expect(manifest.rejectedRecords).toBe(2);
    const restored = await readBersaPreparedCorpusBatch(store, manifest.batches[0]!.contentKey);
    expect(restored[0]?.contentFingerprint).toBe(record.contentFingerprint);
    expect((await readBersaCorpusStoreManifest(store, { prefix: "corpus", corpusId: "run-001" }))?.batches).toHaveLength(1);
  });

  it("persists rejection diagnostics without creating an empty batch or changing accepted totals", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "rejection-diagnostics" };
    const manifest = await appendBersaCorpusRejectionDiagnostics(store, options, {
      dossierId: "general",
      rejectedCount: 2,
      reasons: [
        { reason: "Texte corrompu : caractère de remplacement.", count: 1 },
        { reason: "Titre absent.", count: 1 },
      ],
    });
    expect(manifest.acceptedRecords).toBe(0);
    expect(manifest.rejectedRecords).toBe(0);
    expect(manifest.batches).toHaveLength(0);
    expect(manifest.rejectionDiagnostics?.[0]?.rejectedCount).toBe(2);
    expect(manifest.rejectionDiagnostics?.[0]?.reasons).toHaveLength(2);
    const restored = await readBersaCorpusStoreManifest(store, options);
    expect(restored?.rejectionDiagnostics).toEqual(manifest.rejectionDiagnostics);
  });

  it("persists records with an undetermined-language tag", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "undetermined-language" };
    const undetermined: PreparedCorpusRecord = { ...record, id: "record-und", language: "und" };
    const manifest = await appendBersaPreparedCorpusBatch(store, options, {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [undetermined], rejectedCount: 0,
    });
    const restored = await readBersaPreparedCorpusBatch(store, manifest.batches[0]!.contentKey);
    expect(restored[0]?.language).toBe("und");
    expect(manifest.acceptedRecords).toBe(1);
  });

  it("appends successive batches through the private filesystem artifact store", async () => {
    const root = await mkdtemp(join(tmpdir(), "bersa-corpus-filesystem-"));
    try {
      const store = createBersaFilesystemArtifactStore({ rootDirectory: root });
      const options = { prefix: "corpus", corpusId: "bersa-filesystem-run-001" };
      const first = await appendBersaPreparedCorpusBatch(store, options, {
        dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
        records: [record], rejectedCount: 0,
      });
      const secondText = "Un second contenu scientifique autorisé et distinct, destiné à vérifier la publication atomique du manifeste.";
      const secondRecord: PreparedCorpusRecord = {
        ...record,
        id: "record-2",
        title: "Deuxième source scientifique",
        text: secondText,
        sourceUrl: "https://example.org/source-2",
        contentFingerprint: corpusFingerprint(secondText),
        characterCount: secondText.length,
      };
      const second = await appendBersaPreparedCorpusBatch(store, options, {
        dossierId: "science", batchNumber: 2, firstLine: 2, lastLine: 2,
        records: [secondRecord], rejectedCount: 0,
      });
      expect(first.acceptedRecords).toBe(1);
      expect(second.acceptedRecords).toBe(2);
      expect(second.batches).toHaveLength(2);
      const persisted = await readBersaCorpusStoreManifest(store, options);
      expect(persisted?.acceptedRecords).toBe(2);
      expect(persisted?.batches.map((batch) => batch.batchNumber)).toEqual([1, 2]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("returns the same manifest for an identical retry and refuses changed content", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "run-001" };
    const input = { dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1, records: [record], rejectedCount: 0 };
    const first = await appendBersaPreparedCorpusBatch(store, options, input);
    const retry = await appendBersaPreparedCorpusBatch(store, options, input);
    expect(retry).toEqual(first);
    const changedText = record.text + " Modification.";
    await expect(appendBersaPreparedCorpusBatch(store, options, {
      ...input, records: [{ ...record, text: changedText, characterCount: changedText.length,
        contentFingerprint: corpusFingerprint(changedText) }],
    })).rejects.toThrow("already exists with different content");
  });

  it("validates the storage namespace before reading duplicate indexes", async () => {
    let reads = 0;
    const store: BersaArtifactStore = {
      get: async () => { reads += 1; return null; },
      put: async () => undefined,
    };
    await expect(filterBersaCorpusDuplicates(store, {
      prefix: "../outside", corpusId: "unsafe",
    }, [record], null)).rejects.toThrow("Invalid BERSA corpus storage identifier");
    expect(reads).toBe(0);
  });

  it("detects duplicates across previously committed batches without rejecting new content", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "cross-batch-dedup" };
    await appendBersaPreparedCorpusBatch(store, options, {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [record], rejectedCount: 0,
    });
    const newText = "Un nouveau texte scientifique distinct, vérifié et autorisé pour enrichir le corpus documentaire BERSA.";
    const newRecord: PreparedCorpusRecord = {
      ...record,
      id: "record-new",
      title: "Nouvelle source scientifique",
      text: newText,
      contentFingerprint: corpusFingerprint(newText),
      sourceUrl: "https://example.org/new-source",
      characterCount: newText.length,
    };
    const result = await filterBersaCorpusDuplicates(store, options, [
      { ...record, id: "record-replayed" },
      newRecord,
    ]);
    expect(result.duplicates).toHaveLength(1);
    expect(result.duplicates[0]?.id).toBe("record-replayed");
    expect(result.records.map((item) => item.id)).toEqual(["record-new"]);

    const crossDossier = await filterBersaCorpusDuplicates(store, options, [{
      ...record, id: "same-content-in-education", dossierId: "education",
    }]);
    expect(crossDossier.records).toHaveLength(0);
    expect(crossDossier.duplicates.map((item) => item.id)).toEqual(["same-content-in-education"]);
  });

  it("removes a deleted document from future training without rewriting immutable batches", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "delete-tombstone" };
    const first = await appendBersaPreparedCorpusBatch(store, options, {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [record], rejectedCount: 0,
    });
    expect(first.acceptedRecords).toBe(1);

    await expect(markBersaCorpusRecordsRemoved(store, options, ["record-1"])).resolves.toBe(1);
    const removedManifest = await readBersaCorpusStoreManifest(store, options);
    expect(removedManifest?.removedRecordIds).toEqual(["record-1"]);

    const reimported: PreparedCorpusRecord = { ...record, id: "record-2" };
    const deduplicated = await filterBersaCorpusDuplicates(store, options, [reimported]);
    expect(deduplicated.records.map((item) => item.id)).toEqual(["record-2"]);
    expect(deduplicated.duplicates).toHaveLength(0);

    const second = await appendBersaPreparedCorpusBatch(store, options, {
      dossierId: "science", batchNumber: 2, firstLine: 2, lastLine: 2,
      records: deduplicated.records, rejectedCount: 0,
    });
    expect(second.acceptedRecords).toBe(2);
    expect(second.removedRecordIds).toEqual(["record-1"]);
  });

  it("recovers an identical orphan payload after an interrupted manifest publish", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "run-recovery" };
    const input = {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [record], rejectedCount: 0,
    };
    const orphanKey = "corpus/run-recovery/batches/science/00000001.json";
    store.values.set(orphanKey, new TextEncoder().encode(JSON.stringify(input.records)));
    const manifest = await appendBersaPreparedCorpusBatch(store, options, input);
    expect(manifest.acceptedRecords).toBe(1);
    expect(manifest.batches).toHaveLength(1);
  });

  it("replaces changed orphan payloads only when no committed manifest references them", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "changed-orphan-recovery" };
    const key = "corpus/changed-orphan-recovery/batches/science/00000001.json";
    const staleText = "Ancien contenu orphelin provenant d'une préparation interrompue.";
    store.values.set(key, new TextEncoder().encode(JSON.stringify([{
      ...record, text: staleText, characterCount: staleText.length,
      contentFingerprint: corpusFingerprint(staleText),
    }])));
    const manifest = await appendBersaPreparedCorpusBatch(store, options, {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [record], rejectedCount: 0,
    });
    expect(manifest.acceptedRecords).toBe(1);
    const restored = await readBersaPreparedCorpusBatch(store, key, manifest.batches[0]!.payloadSha256);
    expect(restored).toEqual([record]);
  });

  it("ignores orphan index markers until the batch manifest is committed", async () => {
    const values = new Map<string, Uint8Array>();
    let failManifestOnce = true;
    const store: BersaArtifactStore = {
      get: async (key) => values.get(key)?.slice() ?? null,
      put: async (key, value) => {
        if (key.endsWith("/manifest.json") && failManifestOnce) {
          failManifestOnce = false;
          throw new Error("simulated manifest interruption");
        }
        values.set(key, value.slice());
      },
    };
    const options = { prefix: "corpus", corpusId: "orphan-index-recovery" };
    const input = {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [record], rejectedCount: 0,
    };
    await expect(appendBersaPreparedCorpusBatch(store, options, input))
      .rejects.toThrow("simulated manifest interruption");
    const filtered = await filterBersaCorpusDuplicates(store, options, [record]);
    expect(filtered.records).toHaveLength(1);
    expect(filtered.duplicates).toHaveLength(0);
    const recovered = await appendBersaPreparedCorpusBatch(store, options, input);
    expect(recovered.acceptedRecords).toBe(1);
  });

  it("returns the published manifest for an identical retry", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "run-idempotent" };
    const input = {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [record], rejectedCount: 0,
    };
    const first = await appendBersaPreparedCorpusBatch(store, options, input);
    const retry = await appendBersaPreparedCorpusBatch(store, options, input);
    expect(retry).toEqual(first);
    expect(retry.acceptedRecords).toBe(1);
  });

  it("rejects a record whose stored fingerprint does not match its text", async () => {
    const store = new MemoryStore();
    await expect(appendBersaPreparedCorpusBatch(store, { prefix: "corpus", corpusId: "bad-fingerprint" }, {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [{ ...record, contentFingerprint: "0000000000000000" }], rejectedCount: 0,
    })).rejects.toThrow("invalid content fingerprint");
  });

  it("rejects duplicate IDs or content inside one batch", async () => {
    const store = new MemoryStore();
    await expect(appendBersaPreparedCorpusBatch(store, { prefix: "corpus", corpusId: "duplicate-batch" }, {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 2,
      records: [record, { ...record, id: "record-2" }], rejectedCount: 0,
    })).rejects.toThrow("duplicate record IDs or content");
  });

  it("rejects records from a different dossier", async () => {
    const store = new MemoryStore();
    await expect(appendBersaPreparedCorpusBatch(store, { prefix: "corpus", corpusId: "run-001" }, {
      dossierId: "education",
      batchNumber: 1,
      firstLine: 1,
      lastLine: 1,
      records: [record],
      rejectedCount: 0,
    })).rejects.toThrow("another dossier");
  });

  it("rejects unsafe corpus identifiers", async () => {
    const store = new MemoryStore();
    await expect(readBersaCorpusStoreManifest(store, { prefix: "../outside", corpusId: "run-001" }))
      .rejects.toThrow("Invalid BERSA corpus storage identifier");
  });
  it("rejects a manifest that redirects a batch outside its configured namespace", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "run-tampered" };
    const valid = await appendBersaPreparedCorpusBatch(store, options, {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [record], rejectedCount: 0,
    });
    const tampered = {
      ...valid,
      batches: [{ ...valid.batches[0]!, contentKey: "books/foreign/batches/science/00000001.json" }],
    };
    store.values.set("corpus/run-tampered/manifest.json", new TextEncoder().encode(JSON.stringify(tampered)));
    await expect(readBersaCorpusStoreManifest(store, options))
      .rejects.toThrow("Invalid BERSA corpus batch metadata");
  });

  it("rejects duplicate dossier batch identities and unknown dossiers", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "run-invalid" };
    const valid = await appendBersaPreparedCorpusBatch(store, options, {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [record], rejectedCount: 0,
    });
    const invalid = {
      ...valid,
      batches: [
        ...valid.batches,
        { ...valid.batches[0]!, contentKey: "corpus/run-invalid/batches/education/00000001.json", dossierId: "unknown" },
      ],
    };
    store.values.set("corpus/run-invalid/manifest.json", new TextEncoder().encode(JSON.stringify(invalid)));
    await expect(readBersaCorpusStoreManifest(store, options))
      .rejects.toThrow("Invalid BERSA corpus batch metadata");
  });

  it("accepts persisted records without human rights-review evidence", async () => {
    const store = new MemoryStore();
    const key = "corpus/run-without-legal-proof/batches/science/00000001.json";
    const { rightsReview: _optionalReview, ...withoutReview } = record;
    store.values.set(key, new TextEncoder().encode(JSON.stringify([withoutReview])));
    await expect(readBersaPreparedCorpusBatch(store, key)).resolves.toHaveLength(1);
  });

  it("refuses to bless a legacy batch without a trusted original SHA-256", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "legacy-checksum-refusal" };
    const input = {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [record], rejectedCount: 0,
    };
    const first = await appendBersaPreparedCorpusBatch(store, options, input);
    const legacy = JSON.parse(JSON.stringify(first)) as typeof first;
    delete (legacy.batches[0] as unknown as Record<string, unknown>)["payloadSha256"];
    const legacyBytes = new TextEncoder().encode(JSON.stringify(legacy));
    store.values.set("corpus/legacy-checksum-refusal/manifest.json", legacyBytes);
    await expect(appendBersaPreparedCorpusBatch(store, options, input))
      .rejects.toThrow("no trusted SHA-256");
    expect(store.values.get("corpus/legacy-checksum-refusal/manifest.json")).toEqual(legacyBytes);
  });

  it("publishes a SHA-256 payload fingerprint and rejects post-publication batch replacement", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "payload-sha256" };
    const manifest = await appendBersaPreparedCorpusBatch(store, options, {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [record], rejectedCount: 0,
    });
    const batch = manifest.batches[0]!;
    expect(batch.payloadSha256).toMatch(/^[a-f0-9]{64}$/);
    await expect(readBersaPreparedCorpusBatch(store, batch.contentKey, batch.payloadSha256))
      .resolves.toHaveLength(1);

    const changedText = record.text + " Ajout non autorisé.";
    store.values.set(batch.contentKey, new TextEncoder().encode(JSON.stringify([{
      ...record, text: changedText, characterCount: changedText.length,
      contentFingerprint: corpusFingerprint(changedText),
    }])));
    await expect(readBersaPreparedCorpusBatch(store, batch.contentKey, batch.payloadSha256))
      .rejects.toThrow("payload SHA-256 does not match");
  });

  it("rechecks persisted text fingerprint and character count on every batch read", async () => {
    const store = new MemoryStore();
    const key = "corpus/tampered-text/batches/science/00000001.json";
    store.values.set(key, new TextEncoder().encode(JSON.stringify([{
      ...record, contentFingerprint: "0000000000000000",
    }])));
    await expect(readBersaPreparedCorpusBatch(store, key))
      .rejects.toThrow("altered, corrupted or inconsistent source text");
    store.values.set(key, new TextEncoder().encode(JSON.stringify([{
      ...record, characterCount: record.characterCount + 1,
    }])));
    await expect(readBersaPreparedCorpusBatch(store, key))
      .rejects.toThrow("altered, corrupted or inconsistent source text");
  });

  it("rejects persisted replacement-character corruption even with a matching fingerprint", async () => {
    const store = new MemoryStore();
    const corrupted = record.text + " \uFFFD";
    const key = "corpus/corrupted-persisted-text/batches/science/00000001.json";
    store.values.set(key, new TextEncoder().encode(JSON.stringify([{
      ...record, text: corrupted, characterCount: corrupted.length,
      contentFingerprint: corpusFingerprint(corrupted),
    }])));
    await expect(readBersaPreparedCorpusBatch(store, key))
      .rejects.toThrow("altered, corrupted or inconsistent source text");
  });

  it("rejects persisted source URLs and rights evidence that are not safe public references", async () => {
    const store = new MemoryStore();
    const key = "corpus/tampered-rights/batches/science/00000001.json";
    store.values.set(key, new TextEncoder().encode(JSON.stringify([{
      ...record, sourceUrl: "javascript:alert(1)",
    }])));
    await expect(readBersaPreparedCorpusBatch(store, key))
      .rejects.toThrow("invalid source URL");
    store.values.set(key, new TextEncoder().encode(JSON.stringify([{
      ...record, rightsReview: { reviewId: "legacy-partial-review" },
    }])));
    await expect(readBersaPreparedCorpusBatch(store, key)).resolves.toHaveLength(1);
  });

  it("rejects persisted records with invalid content fingerprints", async () => {
    const store = new MemoryStore();
    const key = "corpus/run-malformed/batches/science/00000001.json";
    store.values.set(key, new TextEncoder().encode(JSON.stringify([{
      ...record,
      contentFingerprint: "not-a-sha256",
    }])));
    await expect(readBersaPreparedCorpusBatch(store, key))
      .rejects.toThrow("invalid prepared record");
  });

  it("creates a durable document index for every admitted source", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "document-index" };
    const indexedRecord: PreparedCorpusRecord = {
      ...record,
      sourceMetadata: { mediaType: "application/pdf", pageCount: 12 },
    };
    await appendBersaPreparedCorpusBatch(store, options, {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [indexedRecord], rejectedCount: 0,
    });
    const bytes = await store.get("corpus/document-index/index/documents/record-1.json");
    expect(bytes).not.toBeNull();
    const index = JSON.parse(new TextDecoder().decode(bytes!));
    expect(index).toMatchObject({
      format: "BERSA-CORPUS-DOCUMENT-INDEX",
      documentId: "record-1",
      dossierId: "science",
      contentFingerprint: record.contentFingerprint,
      mediaType: "application/pdf",
      characterCount: record.text.length,
    });
    expect(index.contentKey).toBe("corpus/document-index/batches/science/00000001.json");
  });

  it("rebuilds all missing document indexes from checksum-verified committed batches", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "document-index-rebuild" };
    const input = {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [{ ...record, sourceMetadata: { mediaType: "application/pdf" } }],
      rejectedCount: 0,
    };
    await appendBersaPreparedCorpusBatch(store, options, input);
    store.values.delete("corpus/document-index-rebuild/index/documents/record-1.json");
    store.values.delete("corpus/document-index-rebuild/index/ids/record-1.json");
    store.values.delete("corpus/document-index-rebuild/index/content/" + encodeURIComponent(record.contentFingerprint) + ".json");

    const report = await rebuildBersaCorpusDocumentIndexes(store, options);
    expect(report).toEqual({ scannedRecords: 1, indexedRecords: 1, removedRecords: 0, unverifiedRecords: 0 });
    const bytes = await store.get("corpus/document-index-rebuild/index/documents/record-1.json");
    expect(JSON.parse(new TextDecoder().decode(bytes!))).toMatchObject({
      documentId: "record-1", mediaType: "application/pdf", active: true,
    });
  });

  it("repairs malformed deduplication pointers instead of blocking a valid document", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "repair-index" };
    store.values.set("corpus/repair-index/index/ids/record-1.json", new TextEncoder().encode("{broken"));
    store.values.set(
      "corpus/repair-index/index/content/" + encodeURIComponent(record.contentFingerprint) + ".json",
      new TextEncoder().encode(JSON.stringify({ invalid: true })),
    );
    const result = await filterBersaCorpusDuplicates(store, options, [record], null);
    expect(result.records).toEqual([record]);
    expect(result.duplicates).toHaveLength(0);
    await appendBersaPreparedCorpusBatch(store, options, {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [record], rejectedCount: 0,
    });
    const repaired = await store.get("corpus/repair-index/index/documents/record-1.json");
    expect(repaired).not.toBeNull();
    expect(JSON.parse(new TextDecoder().decode(repaired!)).documentId).toBe("record-1");
  });

  it("rebuilds a missing document index on an idempotent retry", async () => {
    const store = new MemoryStore();
    const options = { prefix: "corpus", corpusId: "index-retry" };
    const input = {
      dossierId: "science", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: [record], rejectedCount: 0,
    };
    await appendBersaPreparedCorpusBatch(store, options, input);
    store.values.delete("corpus/index-retry/index/documents/record-1.json");
    await appendBersaPreparedCorpusBatch(store, options, input);
    expect(store.values.has("corpus/index-retry/index/documents/record-1.json")).toBe(true);
    expect((await readBersaCorpusStoreManifest(store, options))?.acceptedRecords).toBe(1);
  });

});
