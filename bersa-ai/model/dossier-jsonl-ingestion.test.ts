import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import { ingestBersaDossierJsonlToStore } from "./dossier-jsonl-ingestion";
import { readBersaPreparedCorpusBatch } from "./corpus-batch-store";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key)?.slice() ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value.slice()); }
}

const document = (id: string, authorization = "cc-by", sourceUrl?: string) => JSON.stringify({
  id,
  title: "Document de recherche",
  text: "Ce document présente une analyse suffisamment détaillée pour être évaluée et intégrée au corpus scientifique indépendant de BERSA.",
  language: "fr",
  authorization,
  includeInTraining: true,
  attribution: "Auteur et licence explicitement indiqués",
  ...(sourceUrl ? { sourceUrl } : {}),
});

async function* source(lines: string[]) {
  for (const line of lines) yield `${line}\n`;
}

describe("BERSA JSONL durable ingestion", () => {
  it("persists only records passing rights, attribution and source checks", async () => {
    const store = new MemoryStore();
    const report = await ingestBersaDossierJsonlToStore("science", source([
      document("accepted", "cc-by", "https://example.org/paper"),
      document("unknown-rights", "unknown", "https://example.org/unknown"),
      document("missing-source"),
    ]), {
      store,
      storage: { prefix: "corpus", corpusId: "ingestion-001" },
      recordsPerBatch: 10,
    });

    expect(report.newlyAcceptedRecords).toBe(1);
    expect(report.newlyRejectedRecords).toBe(2);
    expect(report.manifest.acceptedRecords).toBe(1);
    expect(report.manifest.rejectedRecords).toBe(2);
    const stored = await readBersaPreparedCorpusBatch(store, report.manifest.batches[0]!.contentKey);
    expect(stored.map((record) => record.id)).toEqual(["accepted"]);
    expect(stored[0]?.authorization).toBe("cc-by");
  });

  it("refuses to overwrite a previously persisted batch", async () => {
    const store = new MemoryStore();
    const storage = { prefix: "corpus", corpusId: "ingestion-002" };
    await ingestBersaDossierJsonlToStore("science", source([
      document("one", "cc-by", "https://example.org/one"),
    ]), { store, storage, recordsPerBatch: 1 });

    await expect(ingestBersaDossierJsonlToStore("science", source([
      document("two", "cc-by", "https://example.org/two"),
    ]), { store, storage, recordsPerBatch: 1 })).rejects.toThrow("already exists");
  });
});
