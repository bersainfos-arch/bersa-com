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
async function document(id: string, authorization = "cc-by", sourceUrl?: string) {
  return JSON.stringify({
    id,
    title: "Document de recherche",
    text: "Ce document présente une analyse suffisamment détaillée pour être évaluée et intégrée au corpus scientifique indépendant de BERSA.",
    language: "fr",
    authorization,
    includeInTraining: true,
    attribution: "Auteur et licence explicitement indiqués",
    ...(sourceUrl ? { sourceUrl, candidateId: await candidateId(sourceUrl) } : {}),
  });
}
const rightsEvidence = {
  reviewId: "123e4567-e89b-12d3-a456-426614174000",
  reviewerId: "test-human-reviewer",
  reviewedAt: "2026-12-15T12:00:00.000Z",
  authorization: "cc-by",
  evidenceUrl: "https://creativecommons.org/licenses/by/4.0/",
  evidenceDescription: "Licence vérifiée dans la fixture de test du registre humain.",
  commercialUseConfirmed: true as const,
  derivativeUseConfirmed: true as const,
};
const rightsEvidenceProvider = {
  getApprovedCorpusEvidence: async () => rightsEvidence,
};

async function* source(lines: string[]) {
  for (const line of lines) yield `${line}\n`;
}

describe("BERSA JSONL durable ingestion", () => {
  it("persists only records passing rights, attribution and source checks", async () => {
    const store = new MemoryStore();
    const report = await ingestBersaDossierJsonlToStore("science", source([
      await document("accepted", "cc-by", "https://example.org/paper"),
      await document("unknown-rights", "unknown", "https://example.org/unknown"),
      await document("missing-source"),
    ]), {
      store,
      storage: { prefix: "corpus", corpusId: "ingestion-001" },
      recordsPerBatch: 10,
      rightsEvidenceProvider,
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
      await document("one", "cc-by", "https://example.org/one"),
    ]), { store, storage, recordsPerBatch: 1, rightsEvidenceProvider });

    await expect(ingestBersaDossierJsonlToStore("science", source([
      await document("two", "cc-by", "https://example.org/two"),
    ]), { store, storage, recordsPerBatch: 1, rightsEvidenceProvider })).rejects.toThrow("already exists");
  });

  it("rejects a tampered source identity before consulting the rights ledger", async () => {
    const store = new MemoryStore();
    const tampered = JSON.parse(await document(
      "tampered", "cc-by", "https://example.org/real-source",
    )) as Record<string, unknown>;
    tampered["sourceUrl"] = "https://example.org/another-source";

    const report = await ingestBersaDossierJsonlToStore(
      "science",
      source([JSON.stringify(tampered)]),
      {
        store,
        storage: { prefix: "corpus", corpusId: "ingestion-tampered-source" },
        recordsPerBatch: 10,
        rightsEvidenceProvider: {
          getApprovedCorpusEvidence: async () => {
            throw new Error("The rights ledger must not be queried for a mismatched source identity.");
          },
        },
      },
    );

    expect(report.newlyAcceptedRecords).toBe(0);
    expect(report.newlyRejectedRecords).toBe(1);
    expect(report.manifest.acceptedRecords).toBe(0);
    expect(report.manifest.rejectedRecords).toBe(1);
  });

  it("persists no record when the authoritative rights ledger is unavailable", async () => {
    const store = new MemoryStore();
    const report = await ingestBersaDossierJsonlToStore(
      "science",
      source([await document("ledger-unavailable", "cc-by", "https://example.org/ledger")]),
      {
        store,
        storage: { prefix: "corpus", corpusId: "ingestion-ledger-unavailable" },
        recordsPerBatch: 10,
        rightsEvidenceProvider: {
          getApprovedCorpusEvidence: async () => {
            throw new Error("Rights ledger unavailable.");
          },
        },
      },
    );

    expect(report.newlyAcceptedRecords).toBe(0);
    expect(report.newlyRejectedRecords).toBe(1);
    expect(report.manifest.acceptedRecords).toBe(0);
    expect(report.manifest.rejectedRecords).toBe(1);
  });

  it("resumes an identical final batch without double-counting accepted or rejected records", async () => {
    const store = new MemoryStore();
    const storage = { prefix: "corpus", corpusId: "ingestion-resume-identical" };
    const input = source([
      await document("resume-one", "cc-by", "https://example.org/resume-one"),
      await document("resume-unknown", "unknown", "https://example.org/resume-unknown"),
    ]);
    const first = await ingestBersaDossierJsonlToStore("science", input, {
      store, storage, recordsPerBatch: 10, rightsEvidenceProvider,
    });
    const replay = await ingestBersaDossierJsonlToStore("science", source([
      await document("resume-one", "cc-by", "https://example.org/resume-one"),
      await document("resume-unknown", "unknown", "https://example.org/resume-unknown"),
    ]), {
      store, storage, recordsPerBatch: 10, rightsEvidenceProvider,
    });

    expect(first.manifest.acceptedRecords).toBe(1);
    expect(first.manifest.rejectedRecords).toBe(1);
    expect(replay.manifest).toEqual(first.manifest);
    expect(replay.newlyAcceptedRecords).toBe(0);
    expect(replay.newlyRejectedRecords).toBe(0);
    expect(replay.manifest.acceptedRecords).toBe(1);
    expect(replay.manifest.rejectedRecords).toBe(1);
  });

  it("refuses to resume a final batch when replayed source content differs", async () => {
    const store = new MemoryStore();
    const storage = { prefix: "corpus", corpusId: "ingestion-resume-changed" };
    await ingestBersaDossierJsonlToStore("science", source([
      await document("resume-original", "cc-by", "https://example.org/resume-original"),
    ]), { store, storage, recordsPerBatch: 10, rightsEvidenceProvider });

    await expect(ingestBersaDossierJsonlToStore("science", source([
      await document("resume-modified", "cc-by", "https://example.org/resume-modified"),
    ]), { store, storage, recordsPerBatch: 10, rightsEvidenceProvider }))
      .rejects.toThrow("already exists with different content");
  });
});
