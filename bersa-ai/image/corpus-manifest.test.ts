import { describe, expect, it } from "vitest";
import {
  createBersaImageCorpusManifest,
  verifyBersaImageCorpusManifest,
} from "./corpus-manifest";
import {
  registerBersaImageCandidate,
  reviewBersaImageCandidate,
} from "./corpus-registry";
import type { BersaImageCorpusCandidate } from "./corpus-admission";

const candidate: BersaImageCorpusCandidate = {
  candidateId: "manifest-01",
  sourceUri: "https://example.org/image",
  origin: "public-corpus",
  assetSha256: "d".repeat(64),
  caption: "A public landscape",
  creator: "Creator",
  rightsHolder: "Rights holder",
  rightsBasis: "open-license",
  licenseOrPermissionId: "CC-BY-4.0",
  evidenceReference: "https://example.org/license",
  trainingScopeConfirmed: true,
  privacy: "public",
  explicitTrainingConsent: false,
  attributionRequired: true,
  attributionText: "Creator, CC BY 4.0",
};

function approvedEntry(id = candidate.candidateId, digest = candidate.assetSha256) {
  const pending = registerBersaImageCandidate({ ...candidate, candidateId: id, assetSha256: digest });
  return reviewBersaImageCandidate(pending, "approved", {
    reviewerId: "rights-reviewer",
    note: "Rights evidence reviewed.",
    reviewedAt: "2026-12-15T11:00:00.000Z",
  });
}

describe("BERSA Image corpus manifest", () => {
  it("includes only explicitly approved candidates and is verifiable", () => {
    const pending = registerBersaImageCandidate({ ...candidate, candidateId: "pending-01" });
    const manifest = createBersaImageCorpusManifest(
      [pending, approvedEntry()],
      "2026-12-15T12:00:00.000Z",
    );
    expect(manifest.recordCount).toBe(1);
    expect(manifest.records[0]?.candidateId).toBe("manifest-01");
    expect(verifyBersaImageCorpusManifest(manifest)).toBe(true);
  });

  it("produces a stable hash regardless of input order", () => {
    const first = approvedEntry("a");
    const second = approvedEntry("b", "e".repeat(64));
    const left = createBersaImageCorpusManifest([first, second], "2026-12-15T12:00:00.000Z");
    const right = createBersaImageCorpusManifest([second, first], "2026-12-15T12:00:00.000Z");
    expect(left.manifestSha256).toBe(right.manifestSha256);
  });

  it("detects manifest tampering and duplicate candidate ids", () => {
    const manifest = createBersaImageCorpusManifest(
      [approvedEntry()],
      "2026-12-15T12:00:00.000Z",
    );
    const firstRecord = manifest.records[0];
    expect(firstRecord).toBeDefined();
    if (!firstRecord) throw new Error("Expected one manifest record.");
    expect(verifyBersaImageCorpusManifest({
      ...manifest,
      records: [{ ...firstRecord, caption: "Altered caption" }],
    })).toBe(false);
    expect(() => createBersaImageCorpusManifest(
      [approvedEntry("same-id", "d".repeat(64)), approvedEntry("same-id", "e".repeat(64))],
      "2026-12-15T12:00:00.000Z",
    )).toThrow("Duplicate BERSA Image candidate identifier");
  });

  it("rejects malformed or incomplete serialized records without throwing", () => {
    const manifest = createBersaImageCorpusManifest(
      [approvedEntry()],
      "2026-12-15T12:00:00.000Z",
    );
    const first = manifest.records[0];
    if (!first) throw new Error("Expected one manifest record.");
    expect(verifyBersaImageCorpusManifest({
      ...manifest,
      records: [{ ...first, sourceUri: "http://insecure.example/image" }],
    })).toBe(false);
    expect(verifyBersaImageCorpusManifest({
      ...manifest,
      records: [null as unknown as typeof first],
    })).toBe(false);
    expect(verifyBersaImageCorpusManifest({
      ...manifest,
      records: [{ ...first, attributionText: null, attributionRequired: true }],
    })).toBe(false);
  });

  it("rejects invalid timestamps", () => {
    expect(() => createBersaImageCorpusManifest([], "invalid"))
      .toThrow("BERSA Image manifest requires a valid creation timestamp.");
  });
});
