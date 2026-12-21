import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import { ingestBersaDossierJsonlToStore } from "./dossier-jsonl-ingestion";
import { readBersaPreparedCorpusBatch } from "./corpus-batch-store";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key)?.slice() ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value.slice()); }
}

async function candidateId(url: string): Promise<string> {
  const canonical = new URL(url);
  canonical.hash = "";
  const bytes = new TextEncoder().encode("science\n" + canonical.toString());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function document(id: string, authorization = "unknown", sourceUrl?: string, includeInTraining = true) {
  return JSON.stringify({
    id,
    title: "Document de recherche",
    text: "Ce document " + id + " présente une analyse suffisamment détaillée pour être évaluée et intégrée au corpus scientifique indépendant de BERSA.",
    language: "fr",
    authorization,
    includeInTraining,
    attribution: "Auteur ou source institutionnelle identifiée",
    ...(sourceUrl ? { sourceUrl, candidateId: await candidateId(sourceUrl) } : {}),
  });
}
async function* source(lines: string[]) {
  for (const line of lines) yield `${line}\n`;
}

describe("BERSA JSONL durable ingestion", () => {
  it("imports traceable documents without requiring a licence decision or human review", async () => {
    const store = new MemoryStore();
    const report = await ingestBersaDossierJsonlToStore("science", source([
      await document("cc-by-source", "cc-by", "https://example.org/paper"),
      await document("unknown-source", "unknown", "https://example.org/unknown"),
      await document("missing-source"),
    ]), {
      store,
      storage: { prefix: "corpus", corpusId: "ingestion-001" },
      recordsPerBatch: 10,
    });

    expect(report.newlyAcceptedRecords).toBe(2);
    expect(report.newlyRejectedRecords).toBe(1);
    expect(report.processedRecordIds).toContain("cc-by-source");
    expect(report.processedRecordIds).toContain("unknown-source");
    expect(report.processedRecordIds).not.toContain("missing-source");
    expect(report.manifest.acceptedRecords).toBe(2);
    expect(report.manifest.rejectedRecords).toBe(1);
    expect(report.rejectionReasons).toContainEqual({
      reason: "URL de provenance absente : une source traçable est obligatoire.", count: 1,
    });
    const stored = await readBersaPreparedCorpusBatch(store, report.manifest.batches[0]!.contentKey);
    expect(stored.map((record) => record.id)).toEqual(["cc-by-source", "unknown-source"]);
    expect(stored[1]?.authorization).toBe("unknown");
  });

  it("persists the exact extracted text and quarantine metadata into the durable batch", async () => {
    const store = new MemoryStore();
    const sourceUrl = "https://example.org/full-document";
    const exactText = "  Étude BERSA — caractères accentués : é, à, œ.\r\nSection suivante avec ponctuation ; et retours conservés.  ";
    const sourceMetadata = {
      authors: ["Auteur principal"],
      doi: "10.1234/bersa.2026",
      mediaType: "application/pdf",
      pageCount: 24,
      originalSha256: "c".repeat(64),
      extractionMethod: "native",
    };
    const record = {
      id: "full-document",
      title: "Étude intégrale",
      text: exactText,
      language: "fr",
      authorization: "unknown",
      includeInTraining: true,
      attribution: "Notice bibliographique et source",
      sourceUrl,
      candidateId: await candidateId(sourceUrl),
      sourceMetadata,
    };
    const report = await ingestBersaDossierJsonlToStore("science", source([JSON.stringify(record)]), {
      store,
      storage: { prefix: "corpus", corpusId: "preserve-document" },
      recordsPerBatch: 10,
    });
    expect(report.newlyAcceptedRecords).toBe(1);
    const stored = await readBersaPreparedCorpusBatch(store, report.manifest.batches[0]!.contentKey);
    expect(stored[0]?.text).toBe(exactText);
    expect(stored[0]?.characterCount).toBe(exactText.length);
    expect(stored[0]?.sourceMetadata).toEqual(sourceMetadata);
  });

  it("ingests a document above one million characters with the ten-million default", async () => {
    const store = new MemoryStore();
    const sourceUrl = "https://example.org/large-default-document";
    const base = JSON.parse(await document("large-default", "unknown", sourceUrl)) as Record<string, unknown>;
    const paragraphA = "Le document présente les règles de droit administratif et les principes de fonctionnement des institutions publiques. ";
    const paragraphB = "La procédure garantit la motivation des décisions, la transparence et le contrôle juridictionnel des actes. ";
    let text = "";
    while (text.length < 1_000_100) text += paragraphA + paragraphB;
    base["text"] = text.slice(0, 1_000_100);
    const report = await ingestBersaDossierJsonlToStore("science", source([JSON.stringify(base)]), {
      store,
      storage: { prefix: "corpus", corpusId: "large-default-document" },
      recordsPerBatch: 1,
    });
    expect(report.newlyAcceptedRecords).toBe(1);
    const stored = await readBersaPreparedCorpusBatch(store, report.manifest.batches[0]!.contentKey);
    expect(stored[0]?.text.length).toBe(1_000_100);
  });

  it("persists rejection reasons without publishing an empty training batch", async () => {
    const store = new MemoryStore();
    const report = await ingestBersaDossierJsonlToStore("science", source([
      await document("missing-provenance"),
    ]), {
      store,
      storage: { prefix: "corpus", corpusId: "no-empty-batch" },
      recordsPerBatch: 10,
    });
    expect(report.newlyAcceptedRecords).toBe(0);
    expect(report.manifest.batches).toHaveLength(0);
    expect(report.manifest.acceptedRecords).toBe(0);
    expect(report.manifest.rejectionDiagnostics?.[0]?.reasons).toContainEqual({
      reason: "Identifiant de candidat absent : la source ne peut pas être reliée au registre.", count: 1,
    });
  });

  it("refuses to overwrite a previously persisted batch", async () => {
    const store = new MemoryStore();
    const storage = { prefix: "corpus", corpusId: "ingestion-002" };
    await ingestBersaDossierJsonlToStore("science", source([
      await document("one", "unknown", "https://example.org/one"),
    ]), { store, storage, recordsPerBatch: 1 });

    await expect(ingestBersaDossierJsonlToStore("science", source([
      await document("two", "unknown", "https://example.org/two"),
    ]), { store, storage, recordsPerBatch: 1 })).rejects.toThrow("already exists");
  });

  it("appends newly added documents with stable batch numbers and skips exact retries", async () => {
    const store = new MemoryStore();
    const storage = { prefix: "corpus", corpusId: "incremental-append" };
    const first = await document("incremental-one", "cc-by", "https://example.org/incremental-one");
    const second = await document("incremental-two", "cc-by", "https://example.org/incremental-two");
    const initial = await ingestBersaDossierJsonlToStore("science", source([first]), {
      store, storage, recordsPerBatch: 1, appendOnly: true,
    });
    const appended = await ingestBersaDossierJsonlToStore("science", source([second]), {
      store, storage, recordsPerBatch: 1, appendOnly: true,
    });
    expect(initial.manifest.acceptedRecords).toBe(1);
    expect(appended.newlyAcceptedRecords).toBe(1);
    expect(appended.manifest.acceptedRecords).toBe(2);
    expect(appended.manifest.batches.map((batch) => batch.batchNumber)).toEqual([1, 2]);
    const replay = await ingestBersaDossierJsonlToStore("science", source([second]), {
      store, storage, recordsPerBatch: 1, appendOnly: true,
    });
    expect(replay.newlyAcceptedRecords).toBe(0);
    expect(replay.importedBatches).toBe(0);
    expect(replay.manifest.batches).toHaveLength(2);
  });

  it("skips an immutable orphan batch left by an interrupted append", async () => {
    const store = new MemoryStore();
    const storage = { prefix: "corpora", corpusId: "orphan-recovery" };
    const orphanKey = "corpora/orphan-recovery/batches/science/00000001.json";
    const orphanBytes = new TextEncoder().encode(JSON.stringify([{ id: "orphaned-partial-upload" }]));
    store.values.set(orphanKey, orphanBytes);
    const report = await ingestBersaDossierJsonlToStore("science", source([
      await document("after-interruption", "unknown", "https://example.org/after-interruption"),
    ]), { store, storage, recordsPerBatch: 1, appendOnly: true });
    expect(report.newlyAcceptedRecords).toBe(1);
    expect(report.manifest.batches.map((batch) => batch.batchNumber)).toEqual([2]);
    expect(store.values.get(orphanKey)).toEqual(orphanBytes);
    expect(store.values.has("corpora/orphan-recovery/batches/science/00000002.json")).toBe(true);
  });

  it("records a tampered source identity without publishing an empty batch", async () => {
    const store = new MemoryStore();
    const tampered = JSON.parse(await document(
      "tampered", "unknown", "https://example.org/real-source",
    )) as Record<string, unknown>;
    tampered["sourceUrl"] = "https://example.org/another-source";

    const report = await ingestBersaDossierJsonlToStore(
      "science",
      source([JSON.stringify(tampered)]),
      {
        store,
        storage: { prefix: "corpus", corpusId: "ingestion-tampered-source" },
        recordsPerBatch: 10,
      },
    );
    expect(report.manifest.batches).toHaveLength(0);
    expect(report.manifest.rejectionDiagnostics?.[0]?.reasons[0]?.reason)
      .toContain("La source ne correspond pas à l'identifiant du candidat enregistré");
  });;

  it("records explicit exclusion without publishing an empty batch", async () => {
    const store = new MemoryStore();
    const report = await ingestBersaDossierJsonlToStore("science", source([
      await document("excluded", "unknown", "https://example.org/excluded", false),
    ]), {
      store,
      storage: { prefix: "corpus", corpusId: "ingestion-excluded" },
      recordsPerBatch: 10,
    });
    expect(report.manifest.batches).toHaveLength(0);
    expect(report.manifest.rejectionDiagnostics?.[0]?.reasons[0]?.reason)
      .toContain("Inclusion dans l'entraînement non autorisée explicitement");
  });;
});