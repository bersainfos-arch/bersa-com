import { describe, expect, it } from "vitest";
import { persistApprovedBersaReview } from "./approved-review-persistence";
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaSourceReviewRecord } from "./source-review-store";

class MemoryStore implements BersaArtifactStore {
  private values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key) ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value.slice()); }
}

function review(): BersaSourceReviewRecord {
  const extractedText = "Document scientifique validé pour le corpus BERSA. ".repeat(8);
  return {
    format: "BERSA-SOURCE-REVIEW", version: 1, reviewId: "rev-science-001",
    dossierId: "science", sourceUrl: "https://papers.example.org/study",
    title: "Étude validée", authors: ["Auteur scientifique"],
    declaredRights: "cc-by", rightsEvidence: "Licence déclarée et vérifiée",
    extractedText, extractedCharacters: extractedText.length,
    extractionFormat: "html", extractionStatus: "extracted",
    discoveredAt: "2026-01-01T00:00:00.000Z", trainingEligible: false,
    decision: { status: "approved", reviewerId: "reviewer-1",
      reviewedAt: "2026-01-02T00:00:00.000Z", authorization: "cc-by",
      evidenceUrl: "https://papers.example.org/license",
      evidenceDescription: "Licence CC BY confirmée",
      commercialUseConfirmed: true, derivativeUseConfirmed: true },
  };
}

describe("approved review durable persistence", () => {
  it("stores an approved record with its provenance in a durable batch", async () => {
    const store = new MemoryStore();
    const record = review();
    await store.put("review/source-review/queue/rev-science-001.json",
      new TextEncoder().encode(JSON.stringify(record)));
    const result = await persistApprovedBersaReview("rev-science-001", {
      store, language: "fr", includeInTraining: true,
      reviewQueue: { prefix: "review", queueId: "queue" },
      corpus: { prefix: "corpus", corpusId: "native-v1" },
    });
    expect(result.accepted).toBe(true);
    expect(result.duplicate).toBe(false);
    expect(result.acceptedRecords).toBe(1);
    expect(result.contentKey).toContain("science");
  });

  it("refuses pending records", async () => {
    const store = new MemoryStore();
    const pending = { ...review(), decision: { status: "pending" as const } };
    await store.put("review/source-review/queue/rev-science-001.json",
      new TextEncoder().encode(JSON.stringify(pending)));
    await expect(persistApprovedBersaReview("rev-science-001", {
      store, language: "fr", includeInTraining: true,
      reviewQueue: { prefix: "review", queueId: "queue" },
      corpus: { prefix: "corpus", corpusId: "native-v1" },
    })).rejects.toThrow("explicitly approved");
  });

  it("rejects duplicate content without increasing the corpus count", async () => {
    const store = new MemoryStore();
    const first = review();
    await store.put("review/source-review/queue/rev-science-001.json",
      new TextEncoder().encode(JSON.stringify(first)));
    const options = {
      store, language: "fr", includeInTraining: true as const,
      reviewQueue: { prefix: "review", queueId: "queue" },
      corpus: { prefix: "corpus", corpusId: "native-v1" },
    };
    await persistApprovedBersaReview(first.reviewId, options);
    const second = { ...first, reviewId: "rev-science-002" };
    await store.put("review/source-review/queue/rev-science-002.json",
      new TextEncoder().encode(JSON.stringify(second)));
    const result = await persistApprovedBersaReview(second.reviewId, options);
    expect(result.duplicate).toBe(true);
    expect(result.acceptedRecords).toBe(1);
  });
});
