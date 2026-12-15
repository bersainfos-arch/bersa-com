import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaSourceCandidate } from "./dossier-source-discovery";
import type { BersaCandidateVerification } from "./source-candidate-verification";
import { extractBersaDocumentText } from "./dossier-document-extraction";
import {
  decideBersaSourceRights,
  enqueueBersaSourceForHumanReview,
  readBersaSourceReviewRecord,
} from "./source-review-store";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key) ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value.slice()); }
}

const longText = "Cette publication scientifique expose une méthode documentée, des observations vérifiables et une discussion détaillée des résultats. ".repeat(5);
const candidate = {
  dossierId: "science", title: "Étude scientifique", url: "https://example.org/paper",
  provider: "crossref", excerpt: "Notice bibliographique",
  discoveryStatus: "candidate_only", rightsStatus: "not_assessed",
  fullTextStatus: "not_retrieved", trainingEligible: false,
} as unknown as BersaSourceCandidate;
const verification = {
  dossierId: "science", requestedUrl: candidate.url, finalUrl: candidate.url,
  declaredRights: "cc-by", rightsEvidence: "Licence CC BY déclarée",
  fetchedCharacters: 0, verificationStatus: "metadata_inspected",
  trainingAuthorization: "unknown", trainingEligible: false, warnings: [],
} as unknown as BersaCandidateVerification;
const extraction = extractBersaDocumentText(longText, "text/plain");

describe("BERSA human source-review queue", () => {
  it("persists extracted source material as pending and never training eligible", async () => {
    const store = new MemoryStore();
    const record = await enqueueBersaSourceForHumanReview(store, { prefix: "corpus", queueId: "main" }, {
      candidate, verification, extraction, reviewId: "paper-001",
    });
    expect(record.decision.status).toBe("pending");
    expect(record.trainingEligible).toBe(false);
    expect((await readBersaSourceReviewRecord(store, { prefix: "corpus", queueId: "main" }, "paper-001"))?.extractedText).toContain("publication scientifique");
  });

  it("requires explicit evidence and commercial plus derivative rights for approval", async () => {
    const store = new MemoryStore();
    await enqueueBersaSourceForHumanReview(store, { prefix: "corpus", queueId: "main" }, {
      candidate, verification, extraction, reviewId: "paper-002",
    });
    await expect(decideBersaSourceRights(store, { prefix: "corpus", queueId: "main" }, "paper-002", {
      status: "approved", reviewerId: "reviewer-1", reviewedAt: new Date().toISOString(),
      authorization: "cc-by", evidenceUrl: "https://creativecommons.org/licenses/by/4.0/",
      evidenceDescription: "", commercialUseConfirmed: true, derivativeUseConfirmed: true,
    })).rejects.toThrow("explicit evidence");
  });

  it("records a documented decision but does not mark the source automatically trainable", async () => {
    const store = new MemoryStore();
    await enqueueBersaSourceForHumanReview(store, { prefix: "corpus", queueId: "main" }, {
      candidate, verification, extraction, reviewId: "paper-003",
    });
    const approved = await decideBersaSourceRights(store, { prefix: "corpus", queueId: "main" }, "paper-003", {
      status: "approved", reviewerId: "reviewer-1", reviewedAt: new Date().toISOString(),
      authorization: "cc-by", evidenceUrl: "https://creativecommons.org/licenses/by/4.0/",
      evidenceDescription: "Notice de licence vérifiée par le responsable documentaire.",
      commercialUseConfirmed: true, derivativeUseConfirmed: true,
    });
    expect(approved.decision.status).toBe("approved");
    expect(approved.trainingEligible).toBe(false);
    await expect(decideBersaSourceRights(store, { prefix: "corpus", queueId: "main" }, "paper-003", {
      status: "rejected", reviewerId: "reviewer-2", reviewedAt: new Date().toISOString(), reason: "Révision",
    })).rejects.toThrow("immutable");
  });

  it("rejects short or unextracted source text before persistence", async () => {
    const store = new MemoryStore();
    await expect(enqueueBersaSourceForHumanReview(store, { prefix: "corpus", queueId: "main" }, {
      candidate, verification,
      extraction: extractBersaDocumentText("Trop court", "text/plain"),
      reviewId: "paper-004",
    })).rejects.toThrow("incomplete");
  });
});
